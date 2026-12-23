/*
 * CRO A/B Test Lab — statistics engine.
 * Shared by the browser UI and the Node test suite (UMD), so the code that
 * is tested is the code that ships. Zero dependencies.
 *
 * All data used with this engine in the lab is SYNTHETIC. Nothing here
 * describes a real experiment, client, or result.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CroStats = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- normal distribution ---------- */

  // Abramowitz & Stegun 7.1.26 erf approximation (|error| <= 1.5e-7).
  function erf(x) {
    const sign = x < 0 ? -1 : 1;
    const ax = Math.abs(x);
    const t = 1 / (1 + 0.3275911 * ax);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
    return sign * y;
  }

  function normalCdf(z) {
    return 0.5 * (1 + erf(z / Math.SQRT2));
  }

  // Acklam's inverse-normal approximation, refined with one Halley step.
  function normalQuantile(p) {
    if (!(p > 0 && p < 1)) throw new Error('normalQuantile: p must be in (0, 1)');
    const a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285984469534e+02,
      1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
    const b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02,
      6.680131188771972e+01, -1.328068155288572e+01];
    const c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00,
      -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
    const d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00,
      3.754408661907416e+00];
    const pLow = 0.02425;
    let q, r, x;
    if (p < pLow) {
      q = Math.sqrt(-2 * Math.log(p));
      x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
        ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    } else if (p <= 1 - pLow) {
      q = p - 0.5;
      r = q * q;
      x = (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q /
        (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
    } else {
      q = Math.sqrt(-2 * Math.log(1 - p));
      x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
        ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    }
    // One Halley refinement step against our own CDF.
    const e = normalCdf(x) - p;
    const u = e * Math.sqrt(2 * Math.PI) * Math.exp((x * x) / 2);
    return x - u / (1 + (x * u) / 2);
  }

  /* ---------- sample size / power ---------- */

  /*
   * Per-arm sample size for a two-proportion test (normal approximation):
   *
   *   n = [ z(1-a/2)*sqrt(2*pBar*(1-pBar))
   *         + z(power)*sqrt(p1*(1-p1) + p2*(1-p2)) ]^2 / (p2 - p1)^2
   *
   * where p1 = baseline rate, p2 = baseline * (1 + relativeMde),
   * pBar = (p1 + p2) / 2. Two-sided alpha.
   */
  function sampleSizePerArm({ baseline, relativeMde, alpha = 0.05, power = 0.8 }) {
    if (!(baseline > 0 && baseline < 1)) throw new Error('baseline must be in (0, 1)');
    if (!(relativeMde > 0)) throw new Error('relativeMde must be > 0');
    const p1 = baseline;
    const p2 = baseline * (1 + relativeMde);
    if (p2 >= 1) throw new Error('baseline * (1 + relativeMde) must be < 1');
    const pBar = (p1 + p2) / 2;
    const zAlpha = normalQuantile(1 - alpha / 2);
    const zPower = normalQuantile(power);
    const numerator = Math.pow(
      zAlpha * Math.sqrt(2 * pBar * (1 - pBar)) +
      zPower * Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2)), 2);
    return Math.ceil(numerator / Math.pow(p2 - p1, 2));
  }

  // Power achieved at a given per-arm n (inverse of the formula above).
  function achievedPower({ baseline, relativeMde, nPerArm, alpha = 0.05 }) {
    const p1 = baseline;
    const p2 = baseline * (1 + relativeMde);
    const pBar = (p1 + p2) / 2;
    const zAlpha = normalQuantile(1 - alpha / 2);
    const z = (Math.sqrt(nPerArm) * Math.abs(p2 - p1) -
      zAlpha * Math.sqrt(2 * pBar * (1 - pBar))) /
      Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2));
    return normalCdf(z);
  }

  /* ---------- two-proportion z-test ---------- */

  function twoProportionZ(a, b) {
    // a, b: { visitors, conversions }
    const pA = a.conversions / a.visitors;
    const pB = b.conversions / b.visitors;
    const pooled = (a.conversions + b.conversions) / (a.visitors + b.visitors);
    const sePooled = Math.sqrt(pooled * (1 - pooled) * (1 / a.visitors + 1 / b.visitors));
    const z = sePooled === 0 ? 0 : (pB - pA) / sePooled;
    const pValue = 2 * (1 - normalCdf(Math.abs(z)));
    // Unpooled SE for the confidence interval on the difference.
    const seDiff = Math.sqrt(pA * (1 - pA) / a.visitors + pB * (1 - pB) / b.visitors);
    const diff = pB - pA;
    const margin = normalQuantile(0.975) * seDiff;
    return {
      rateA: pA, rateB: pB,
      absoluteDiff: diff,
      relativeLift: pA === 0 ? null : diff / pA,
      z, pValue,
      ci95: [diff - margin, diff + margin],
    };
  }

  /* ---------- Bayesian beta-binomial ---------- */

  function logGamma(x) {
    // Lanczos approximation.
    const coef = [0.99999999999980993, 676.5203681218851, -1259.1392167224028,
      771.32342877765313, -176.61502916214059, 12.507343278686905,
      -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
    if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - logGamma(1 - x);
    x -= 1;
    let acc = coef[0];
    for (let i = 1; i < coef.length; i++) acc += coef[i] / (x + i);
    const t = x + coef.length - 1.5;
    return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(acc);
  }

  function betaLogPdf(x, alpha, beta) {
    if (x <= 0 || x >= 1) return -Infinity;
    return (alpha - 1) * Math.log(x) + (beta - 1) * Math.log(1 - x) -
      (logGamma(alpha) + logGamma(beta) - logGamma(alpha + beta));
  }

  // Regularised incomplete beta via continued fraction (Numerical Recipes).
  function betaCdf(x, alpha, beta) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    const bt = Math.exp(logGamma(alpha + beta) - logGamma(alpha) - logGamma(beta) +
      alpha * Math.log(x) + beta * Math.log(1 - x));
    function betacf(a, b, xx) {
      const MAXIT = 200, EPS = 3e-12, FPMIN = 1e-300;
      const qab = a + b, qap = a + 1, qam = a - 1;
      let c = 1, d = 1 - (qab * xx) / qap;
      if (Math.abs(d) < FPMIN) d = FPMIN;
      d = 1 / d;
      let h = d;
      for (let m = 1; m <= MAXIT; m++) {
        const m2 = 2 * m;
        let aa = (m * (b - m) * xx) / ((qam + m2) * (a + m2));
        d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
        c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
        d = 1 / d; h *= d * c;
        aa = (-(a + m) * (qab + m) * xx) / ((a + m2) * (qap + m2));
        d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
        c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
        d = 1 / d;
        const del = d * c;
        h *= del;
        if (Math.abs(del - 1) < EPS) break;
      }
      return h;
    }
    if (x < (alpha + 1) / (alpha + beta + 2)) {
      return (bt * betacf(alpha, beta, x)) / alpha;
    }
    return 1 - (bt * betacf(beta, alpha, 1 - x)) / beta;
  }

  /*
   * Posterior with a uniform Beta(1,1) prior per arm:
   *   theta_arm ~ Beta(1 + conversions, 1 + visitors - conversions)
   * P(B > A) = integral of f_B(x) * F_A(x) dx, by Simpson's rule.
   * Expected loss of choosing B = E[max(theta_A - theta_B, 0)], computed
   * as integral of F_B(x) * (1 - F_A(x)) dx. Symmetric for choosing A.
   */
  function bayesianComparison(a, b) {
    const aA = 1 + a.conversions, bA = 1 + a.visitors - a.conversions;
    const aB = 1 + b.conversions, bB = 1 + b.visitors - b.conversions;
    const N = 2000; // even, for Simpson
    const h = 1 / N;
    let probB = 0, lossB = 0, lossA = 0;
    for (let i = 0; i <= N; i++) {
      const x = i * h;
      const w = i === 0 || i === N ? 1 : (i % 2 === 1 ? 4 : 2);
      const cdfA = betaCdf(x, aA, bA);
      const cdfB = betaCdf(x, aB, bB);
      const pdfB = Math.exp(betaLogPdf(x, aB, bB));
      probB += w * pdfB * cdfA;
      lossB += w * cdfB * (1 - cdfA);
      lossA += w * cdfA * (1 - cdfB);
    }
    return {
      probBBetter: (probB * h) / 3,
      expectedLossChoosingB: (lossB * h) / 3,
      expectedLossChoosingA: (lossA * h) / 3,
      posteriorMeanA: aA / (aA + bA),
      posteriorMeanB: aB / (aB + bB),
    };
  }

  /* ---------- SRM (sample ratio mismatch) ---------- */

  // Chi-square goodness-of-fit against the intended allocation, 1 df.
  // p = 2 * (1 - Phi(sqrt(chi2))) for 1 degree of freedom.
  function srmCheck(visitorsA, visitorsB, intendedShareB = 0.5) {
    const total = visitorsA + visitorsB;
    const expectedB = total * intendedShareB;
    const expectedA = total - expectedB;
    const chi2 = Math.pow(visitorsA - expectedA, 2) / expectedA +
      Math.pow(visitorsB - expectedB, 2) / expectedB;
    const pValue = 2 * (1 - normalCdf(Math.sqrt(chi2)));
    return { chi2, pValue, expectedA, expectedB, flagged: pValue < 0.001 };
  }

  /* ---------- consistent-hashing randomisation ---------- */

  // FNV-1a 32-bit + MurmurHash3 finaliser for good bit dispersion.
  function hashString(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return h >>> 0;
  }

  // Deterministic bucket in [0, 1) for a unit in an experiment. Same unit +
  // same experiment always lands in the same bucket; changing the
  // experiment id re-randomises (no cross-experiment correlation).
  function bucketFor(experimentId, unitId) {
    return hashString(experimentId + ':' + unitId) / 4294967296;
  }

  function assignVariant(experimentId, unitId, shareB = 0.5) {
    return bucketFor(experimentId, unitId) < shareB ? 'B' : 'A';
  }

  /* ---------- seeded RNG + peeking simulation ---------- */

  function mulberry32(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /*
   * Simulates NULL experiments (both arms identical) that are checked
   * repeatedly. "Naive" = stop and declare a winner the first time
   * p < alpha at any check. "Fixed horizon" = only judge at the final
   * check. Under the null both should reject at rate alpha; naive
   * peeking inflates the false-positive rate several-fold.
   */
  function simulatePeeking({ trials = 1000, checks = 20, perCheckPerArm = 100, rate = 0.05, alpha = 0.05, seed = 42 } = {}) {
    const rand = mulberry32(seed);
    let naiveFalsePositives = 0;
    let fixedFalsePositives = 0;
    for (let t = 0; t < trials; t++) {
      let convA = 0, convB = 0, naiveHit = false;
      for (let check = 1; check <= checks; check++) {
        for (let i = 0; i < perCheckPerArm; i++) {
          if (rand() < rate) convA++;
          if (rand() < rate) convB++;
        }
        const n = check * perCheckPerArm;
        const { pValue } = twoProportionZ(
          { visitors: n, conversions: convA },
          { visitors: n, conversions: convB });
        if (pValue < alpha) naiveHit = true;
        if (check === checks && pValue < alpha) fixedFalsePositives++;
      }
      if (naiveHit) naiveFalsePositives++;
    }
    return {
      trials, checks, perCheckPerArm, rate, alpha,
      naiveFalsePositiveRate: naiveFalsePositives / trials,
      fixedHorizonFalsePositiveRate: fixedFalsePositives / trials,
    };
  }

  /* ---------- hypothesis + decision report ---------- */

  function buildHypothesis({ change, audience, metric, direction, mechanism, guardrail }) {
    return 'If we ' + change + ' for ' + audience + ', then ' + metric +
      ' will ' + direction + ', because ' + mechanism +
      '. We will not ship if ' + guardrail + ' degrades beyond its guardrail threshold.';
  }

  function pct(x, digits = 2) {
    return (x * 100).toFixed(digits) + '%';
  }

  function decisionReport(exp) {
    const z = twoProportionZ(exp.a, exp.b);
    const bayes = bayesianComparison(exp.a, exp.b);
    const srm = srmCheck(exp.a.visitors, exp.b.visitors, exp.intendedShareB ?? 0.5);
    let recommendation;
    if (srm.flagged) {
      recommendation = 'DO NOT DECIDE — sample ratio mismatch detected. The randomisation or ' +
        'logging is broken; investigate and re-run. Any "result" here is untrustworthy.';
    } else if (z.pValue < 0.05 && z.absoluteDiff > 0) {
      recommendation = 'SHIP B, subject to guardrails below staying within threshold.';
    } else if (z.pValue < 0.05 && z.absoluteDiff < 0) {
      recommendation = 'DO NOT SHIP — B is significantly worse on the primary metric.';
    } else {
      recommendation = 'INCONCLUSIVE — no significant difference. Keep A (the cheaper default), ' +
        'or re-run with a larger sample / stronger change if the opportunity justifies it.';
    }
    const lines = [];
    lines.push('# Decision report — ' + exp.name);
    lines.push('');
    lines.push('> SYNTHETIC LAB DATA. This experiment never ran; the numbers are invented ' +
      'to demonstrate method. No real result is claimed.');
    lines.push('');
    lines.push('**Hypothesis:** ' + exp.hypothesis);
    lines.push('');
    lines.push('## Primary metric: ' + exp.primaryMetric);
    lines.push('');
    lines.push('| Arm | Visitors | Conversions | Rate |');
    lines.push('|---|---:|---:|---:|');
    lines.push('| A (control) | ' + exp.a.visitors + ' | ' + exp.a.conversions + ' | ' + pct(z.rateA) + ' |');
    lines.push('| B (variant) | ' + exp.b.visitors + ' | ' + exp.b.conversions + ' | ' + pct(z.rateB) + ' |');
    lines.push('');
    lines.push('- Absolute difference: ' + pct(z.absoluteDiff) +
      ' (95% CI ' + pct(z.ci95[0]) + ' to ' + pct(z.ci95[1]) + ')');
    lines.push('- Relative lift: ' + (z.relativeLift === null ? 'n/a' : pct(z.relativeLift, 1)));
    lines.push('- Two-proportion z-test: z = ' + z.z.toFixed(2) + ', p = ' + z.pValue.toFixed(4));
    lines.push('- Bayesian: P(B better than A) = ' + pct(bayes.probBBetter, 1) +
      '; expected loss of shipping B = ' + pct(bayes.expectedLossChoosingB, 3));
    lines.push('');
    lines.push('## Data quality');
    lines.push('');
    lines.push('- SRM check: chi2 = ' + srm.chi2.toFixed(2) + ', p = ' + srm.pValue.toFixed(4) +
      (srm.flagged ? ' — **FLAGGED** (p < 0.001): allocation does not match design.' : ' — allocation matches design.'));
    lines.push('');
    lines.push('## Guardrail metrics');
    lines.push('');
    lines.push('| Guardrail | A | B | Threshold | Status |');
    lines.push('|---|---:|---:|---|---|');
    for (const g of exp.guardrails) {
      lines.push('| ' + g.name + ' | ' + g.a + ' | ' + g.b + ' | ' + g.threshold + ' | ' + g.status + ' |');
    }
    lines.push('');
    lines.push('## Segments (exploratory — not decision-grade)');
    lines.push('');
    lines.push('| Segment | A rate | B rate | Note |');
    lines.push('|---|---:|---:|---|');
    for (const s of exp.segments) {
      const sz = twoProportionZ(s.a, s.b);
      lines.push('| ' + s.name + ' | ' + pct(sz.rateA) + ' | ' + pct(sz.rateB) + ' | ' + s.note + ' |');
    }
    lines.push('');
    lines.push('Segment differences are hypothesis-generating only: slicing after the fact ' +
      'multiplies false positives. Pre-register segments or treat as leads for the next test.');
    lines.push('');
    lines.push('## Recommendation');
    lines.push('');
    lines.push(recommendation);
    lines.push('');
    return lines.join('\n');
  }

  return {
    erf, normalCdf, normalQuantile,
    sampleSizePerArm, achievedPower,
    twoProportionZ, bayesianComparison, betaCdf,
    srmCheck, hashString, bucketFor, assignVariant,
    mulberry32, simulatePeeking,
    buildHypothesis, decisionReport,
  };
});
