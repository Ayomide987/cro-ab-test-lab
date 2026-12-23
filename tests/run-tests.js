'use strict';
/* Tests for the CRO A/B Test Lab. Run: npm test
   All experiment data is synthetic; these tests verify the maths and the
   decision logic, not any real-world result. */
const assert = require('assert');
const S = require('../src/stats');
const { experiments } = require('../src/data');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok - ' + name); }
  catch (err) { failed++; console.log('FAIL - ' + name + ': ' + err.message); }
}
const near = (actual, expected, tol, label) =>
  assert.ok(Math.abs(actual - expected) <= tol,
    (label || '') + ' expected ~' + expected + ' ±' + tol + ', got ' + actual);

/* --- normal distribution vs known values --- */
test('normalCdf matches known values', () => {
  near(S.normalCdf(0), 0.5, 1e-6);
  near(S.normalCdf(1.96), 0.975, 0.0005);
  near(S.normalCdf(-1.96), 0.025, 0.0005);
  near(S.normalCdf(2.576), 0.995, 0.0005);
});
test('normalQuantile matches known values and inverts the CDF', () => {
  near(S.normalQuantile(0.975), 1.96, 0.001);
  near(S.normalQuantile(0.8), 0.8416, 0.001);
  near(S.normalQuantile(0.5), 0, 1e-6);
  near(S.normalCdf(S.normalQuantile(0.9)), 0.9, 1e-6);
});

/* --- sample size / power --- */
test('sample size: 5% baseline, +20% relative MDE, alpha .05, power .8', () => {
  const n = S.sampleSizePerArm({ baseline: 0.05, relativeMde: 0.2 });
  assert.ok(n >= 8000 && n <= 8300, 'expected ~8.1k per arm, got ' + n);
});
test('sample size grows as MDE shrinks and as power rises', () => {
  const big = S.sampleSizePerArm({ baseline: 0.05, relativeMde: 0.1 });
  const small = S.sampleSizePerArm({ baseline: 0.05, relativeMde: 0.2 });
  assert.ok(big > 3 * small, 'halving MDE should roughly quadruple n');
  const p90 = S.sampleSizePerArm({ baseline: 0.05, relativeMde: 0.2, power: 0.9 });
  assert.ok(p90 > small);
});
test('achievedPower inverts sampleSizePerArm', () => {
  const n = S.sampleSizePerArm({ baseline: 0.05, relativeMde: 0.2 });
  near(S.achievedPower({ baseline: 0.05, relativeMde: 0.2, nPerArm: n }), 0.8, 0.01);
  assert.ok(S.achievedPower({ baseline: 0.05, relativeMde: 0.2, nPerArm: n / 4 }) < 0.5);
});
test('sample size rejects impossible inputs', () => {
  assert.throws(() => S.sampleSizePerArm({ baseline: 0, relativeMde: 0.2 }));
  assert.throws(() => S.sampleSizePerArm({ baseline: 0.9, relativeMde: 0.2 }));
});

/* --- two-proportion z-test --- */
test('z-test on the synthetic winner matches hand calculation', () => {
  // A 250/5000 = 5.0%, B 315/5000 = 6.3%; pooled 5.65%, z = 2.82, p = 0.0049
  const z = S.twoProportionZ({ visitors: 5000, conversions: 250 }, { visitors: 5000, conversions: 315 });
  near(z.rateA, 0.05, 1e-9); near(z.rateB, 0.063, 1e-9);
  near(z.z, 2.82, 0.01); near(z.pValue, 0.0049, 0.0005);
  near(z.relativeLift, 0.26, 0.001);
  assert.ok(z.ci95[0] > 0, 'CI should exclude zero for the winner');
});
test('z-test on identical arms gives z=0, p=1', () => {
  const z = S.twoProportionZ({ visitors: 1000, conversions: 50 }, { visitors: 1000, conversions: 50 });
  near(z.z, 0, 1e-9); near(z.pValue, 1, 1e-6);
});
test('synthetic null is not significant', () => {
  const exp = experiments.find((e) => e.scenario === 'null');
  const z = S.twoProportionZ(exp.a, exp.b);
  assert.ok(z.pValue > 0.05, 'null p=' + z.pValue);
  assert.ok(z.ci95[0] < 0 && z.ci95[1] > 0, 'null CI should straddle zero');
});

/* --- Bayesian beta-binomial --- */
test('betaCdf matches known values', () => {
  near(S.betaCdf(0.5, 2, 2), 0.5, 1e-9);
  near(S.betaCdf(0.3, 1, 1), 0.3, 1e-9); // uniform prior
  near(S.betaCdf(0, 5, 5), 0, 1e-12);
  near(S.betaCdf(1, 5, 5), 1, 1e-12);
});
test('Bayesian: winner has P(B better) > 0.99 and tiny expected loss', () => {
  const exp = experiments.find((e) => e.scenario === 'true-winner');
  const b = S.bayesianComparison(exp.a, exp.b);
  assert.ok(b.probBBetter > 0.99, 'P=' + b.probBBetter);
  assert.ok(b.expectedLossChoosingB < 0.0001);
  assert.ok(b.expectedLossChoosingA > 0.01);
});
test('Bayesian: identical arms give P(B better) = 0.5', () => {
  const b = S.bayesianComparison({ visitors: 1000, conversions: 50 }, { visitors: 1000, conversions: 50 });
  near(b.probBBetter, 0.5, 0.01);
  near(b.expectedLossChoosingA, b.expectedLossChoosingB, 1e-6);
});
test('Bayesian: null stays near coin-flip, losses are symmetric-ish', () => {
  const exp = experiments.find((e) => e.scenario === 'null');
  const b = S.bayesianComparison(exp.a, exp.b);
  assert.ok(b.probBBetter > 0.4 && b.probBBetter < 0.75, 'P=' + b.probBBetter);
});

/* --- SRM --- */
test('SRM: balanced 50/50 allocation is not flagged', () => {
  const s = S.srmCheck(5000, 5000, 0.5);
  near(s.chi2, 0, 1e-9); assert.strictEqual(s.flagged, false);
});
test('SRM: synthetic 62/38 split is flagged with chi2 = 576', () => {
  const s = S.srmCheck(6200, 3800, 0.5);
  near(s.chi2, 576, 0.01);
  assert.ok(s.pValue < 0.001); assert.strictEqual(s.flagged, true);
});
test('SRM: intended 90/10 ramp respected, not flagged', () => {
  assert.strictEqual(S.srmCheck(9000, 1000, 0.1).flagged, false);
  assert.strictEqual(S.srmCheck(5000, 5000, 0.1).flagged, true);
});

/* --- consistent hashing --- */
test('hashing is deterministic for the same unit + experiment', () => {
  for (const unit of ['user-1', 'user-12345', 'anon-xyz']) {
    assert.strictEqual(S.assignVariant('exp-a', unit), S.assignVariant('exp-a', unit));
    assert.strictEqual(S.bucketFor('exp-a', unit), S.bucketFor('exp-a', unit));
  }
});
test('buckets land in [0, 1) and split ~50/50 over 10k units', () => {
  let bCount = 0;
  for (let i = 0; i < 10000; i++) {
    const bucket = S.bucketFor('exp-a', 'user-' + i);
    assert.ok(bucket >= 0 && bucket < 1);
    if (S.assignVariant('exp-a', 'user-' + i) === 'B') bCount++;
  }
  const share = bCount / 10000;
  assert.ok(share > 0.47 && share < 0.53, 'B share ' + share);
});
test('allocation share is honoured (10% ramp)', () => {
  let bCount = 0;
  for (let i = 0; i < 10000; i++) {
    if (S.assignVariant('exp-a', 'user-' + i, 0.1) === 'B') bCount++;
  }
  const share = bCount / 10000;
  assert.ok(share > 0.08 && share < 0.12, 'B share ' + share);
});
test('different experiments re-randomise the same units', () => {
  let same = 0;
  for (let i = 0; i < 2000; i++) {
    if (S.assignVariant('exp-a', 'user-' + i) === S.assignVariant('exp-b', 'user-' + i)) same++;
  }
  const frac = same / 2000;
  assert.ok(frac > 0.42 && frac < 0.58, 'agreement ' + frac + ' should be ~50%');
});

/* --- peeking simulation --- */
test('peeking inflates false positives far above alpha; fixed horizon does not', () => {
  const r = S.simulatePeeking({ trials: 1000, checks: 20, seed: 42 });
  assert.ok(r.naiveFalsePositiveRate > 0.15,
    'naive FPR ' + r.naiveFalsePositiveRate + ' should be >> 0.05');
  assert.ok(r.fixedHorizonFalsePositiveRate > 0.02 && r.fixedHorizonFalsePositiveRate < 0.09,
    'fixed FPR ' + r.fixedHorizonFalsePositiveRate + ' should be ~0.05');
  assert.ok(r.naiveFalsePositiveRate > 2.5 * r.fixedHorizonFalsePositiveRate);
});
test('single check (no peeking) keeps FPR near alpha', () => {
  const r = S.simulatePeeking({ trials: 1000, checks: 1, perCheckPerArm: 2000, seed: 7 });
  assert.ok(r.naiveFalsePositiveRate < 0.09, 'FPR ' + r.naiveFalsePositiveRate);
  near(r.naiveFalsePositiveRate, r.fixedHorizonFalsePositiveRate, 1e-9);
});
test('peeking simulation is deterministic for a fixed seed', () => {
  const a = S.simulatePeeking({ trials: 200, checks: 10, seed: 99 });
  const b = S.simulatePeeking({ trials: 200, checks: 10, seed: 99 });
  assert.deepStrictEqual(a, b);
});

/* --- hypothesis + report --- */
test('hypothesis builder includes change, metric, mechanism, guardrail', () => {
  const h = S.buildHypothesis({
    change: 'add trust badges', audience: 'first-time buyers',
    metric: 'checkout completion', direction: 'increase',
    mechanism: 'payment anxiety causes drop-off', guardrail: 'average order value',
  });
  for (const part of ['add trust badges', 'first-time buyers', 'checkout completion',
    'increase', 'payment anxiety', 'average order value']) {
    assert.ok(h.includes(part), 'missing: ' + part);
  }
});
test('decision report: winner recommends ship, labelled synthetic', () => {
  const exp = experiments.find((e) => e.scenario === 'true-winner');
  const report = S.decisionReport(exp);
  assert.ok(report.includes('SYNTHETIC'));
  assert.ok(report.includes('SHIP B'));
  assert.ok(report.includes('Guardrail'));
});
test('decision report: null is inconclusive', () => {
  const exp = experiments.find((e) => e.scenario === 'null');
  assert.ok(S.decisionReport(exp).includes('INCONCLUSIVE'));
});
test('decision report: SRM-broken refuses to decide despite p < 0.05', () => {
  const exp = experiments.find((e) => e.scenario === 'srm-broken');
  const z = S.twoProportionZ(exp.a, exp.b);
  assert.ok(z.pValue < 0.05, 'fixture must look significant, p=' + z.pValue);
  const report = S.decisionReport(exp);
  assert.ok(report.includes('DO NOT DECIDE'));
  assert.ok(report.includes('FLAGGED'));
});
test('all fixtures are labelled synthetic and segments sum to arm totals', () => {
  for (const exp of experiments) {
    assert.ok(/synthetic/i.test(exp.name), exp.id + ' name must say synthetic');
    for (const arm of ['a', 'b']) {
      const segVisitors = exp.segments.reduce((sum, s) => sum + s[arm].visitors, 0);
      const segConv = exp.segments.reduce((sum, s) => sum + s[arm].conversions, 0);
      assert.strictEqual(segVisitors, exp[arm].visitors, exp.id + ' ' + arm + ' visitors');
      assert.strictEqual(segConv, exp[arm].conversions, exp.id + ' ' + arm + ' conversions');
    }
  }
});

console.log('\n' + passed + ' passed, ' + failed + ' failed, ' + (passed + failed) + ' total');
process.exit(failed ? 1 : 0);
