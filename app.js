'use strict';
/* UI wiring for the CRO A/B Test Lab. All maths lives in src/stats.js,
   which is the same file the Node tests exercise. Data is synthetic. */
(function () {
  const S = window.CroStats;
  const experiments = window.CroData.experiments;
  const $ = (id) => document.getElementById(id);
  const pct = (x, d = 2) => (x * 100).toFixed(d) + '%';

  /* 1 · hypothesis builder */
  $('hyp-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    $('hyp-out').textContent = S.buildHypothesis({
      change: f.get('change'), audience: f.get('audience'), metric: f.get('metric'),
      direction: f.get('direction'), mechanism: f.get('mechanism'), guardrail: f.get('guardrail'),
    });
  });

  /* 2 · sample size */
  $('size-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      const baseline = Number(f.get('baseline')) / 100;
      const relativeMde = Number(f.get('mde')) / 100;
      const alpha = Number(f.get('alpha'));
      const power = Number(f.get('power'));
      const daily = Number(f.get('daily'));
      const n = S.sampleSizePerArm({ baseline, relativeMde, alpha, power });
      const days = Math.ceil((2 * n) / daily);
      $('size-out').textContent =
        n.toLocaleString() + ' visitors per arm (' + (2 * n).toLocaleString() +
        ' total) to detect a ' + f.get('mde') + '% relative lift on a ' +
        f.get('baseline') + '% baseline at α=' + alpha + ', power=' + power +
        '. At ' + daily.toLocaleString() + ' visitors/day that is ~' + days +
        ' days. Run whole weeks to cover day-of-week cycles; do not stop early on a peek.';
    } catch (err) {
      $('size-out').textContent = 'Check inputs: ' + err.message;
    }
  });

  /* 3 · assignment */
  $('assign-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const shareB = Number(f.get('share')) / 100;
    const bucket = S.bucketFor(f.get('experiment'), f.get('unit'));
    const variant = S.assignVariant(f.get('experiment'), f.get('unit'), shareB);
    $('assign-out').textContent =
      'Bucket ' + bucket.toFixed(4) + ' → variant ' + variant +
      ' (B gets buckets < ' + shareB.toFixed(2) + '). Re-running gives the same answer; ' +
      'changing the experiment id re-randomises this unit.';
  });

  /* 4 · experiment analysis */
  const tabs = $('exp-tabs');
  function verdictClass(exp) {
    const srm = S.srmCheck(exp.a.visitors, exp.b.visitors, exp.intendedShareB);
    const z = S.twoProportionZ(exp.a, exp.b);
    if (srm.flagged) return ['hold', 'DO NOT DECIDE — SRM flagged. The sample is corrupted; investigate and re-run.'];
    if (z.pValue < 0.05 && z.absoluteDiff > 0) return ['ship', 'SHIP B — significant lift, guardrails within threshold.'];
    if (z.pValue < 0.05) return ['hold', 'DO NOT SHIP — B is significantly worse.'];
    return ['flat', 'INCONCLUSIVE — keep A, or re-run bigger if the opportunity justifies it.'];
  }
  function renderExperiment(exp) {
    const z = S.twoProportionZ(exp.a, exp.b);
    const bayes = S.bayesianComparison(exp.a, exp.b);
    const srm = S.srmCheck(exp.a.visitors, exp.b.visitors, exp.intendedShareB);
    const [cls, verdict] = verdictClass(exp);
    const segRows = exp.segments.map((s) => {
      const sz = S.twoProportionZ(s.a, s.b);
      return '<tr><td>' + s.name + '</td><td>' + pct(sz.rateA) + '</td><td>' +
        pct(sz.rateB) + '</td><td>' + s.note + '</td></tr>';
    }).join('');
    const guardRows = exp.guardrails.map((g) =>
      '<tr><td>' + g.name + '</td><td>' + g.a + '</td><td>' + g.b + '</td><td>' +
      g.threshold + '</td><td>' + g.status + '</td></tr>').join('');
    $('exp-panel').innerHTML =
      '<p><strong>Hypothesis:</strong> ' + exp.hypothesis + '</p>' +
      '<table><thead><tr><th>Arm</th><th>Visitors</th><th>Conversions</th><th>' +
      exp.primaryMetric + '</th></tr></thead><tbody>' +
      '<tr><td>A (control)</td><td>' + exp.a.visitors.toLocaleString() + '</td><td>' +
      exp.a.conversions + '</td><td>' + pct(z.rateA) + '</td></tr>' +
      '<tr><td>B (variant)</td><td>' + exp.b.visitors.toLocaleString() + '</td><td>' +
      exp.b.conversions + '</td><td>' + pct(z.rateB) + '</td></tr></tbody></table>' +
      '<ul>' +
      '<li>Absolute difference ' + pct(z.absoluteDiff) + ' (95% CI ' + pct(z.ci95[0]) +
      ' to ' + pct(z.ci95[1]) + '); relative lift ' + pct(z.relativeLift, 1) + '</li>' +
      '<li>Frequentist: z = ' + z.z.toFixed(2) + ', p = ' + z.pValue.toFixed(4) + '</li>' +
      '<li>Bayesian: P(B better) = ' + pct(bayes.probBBetter, 1) +
      '; expected loss of shipping B = ' + pct(bayes.expectedLossChoosingB, 3) + '</li>' +
      '<li>SRM: χ² = ' + srm.chi2.toFixed(2) + ', p = ' + srm.pValue.toFixed(4) +
      (srm.flagged ? ' — <strong>FLAGGED</strong>' : ' — allocation matches design') + '</li>' +
      '</ul>' +
      '<h3>Guardrails</h3><table><thead><tr><th>Metric</th><th>A</th><th>B</th>' +
      '<th>Threshold</th><th>Status</th></tr></thead><tbody>' + guardRows + '</tbody></table>' +
      '<h3>Segments (exploratory)</h3><table><thead><tr><th>Segment</th><th>A</th><th>B</th>' +
      '<th>Note</th></tr></thead><tbody>' + segRows + '</tbody></table>' +
      '<p class="verdict ' + cls + '">' + verdict + '</p>';
    $('report-out').textContent = S.decisionReport(exp);
  }
  experiments.forEach((exp, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('role', 'tab');
    btn.textContent = exp.name;
    btn.setAttribute('aria-selected', i === 0 ? 'true' : 'false');
    btn.addEventListener('click', () => {
      tabs.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', 'false'));
      btn.setAttribute('aria-selected', 'true');
      renderExperiment(exp);
    });
    tabs.appendChild(btn);
  });
  renderExperiment(experiments[0]);

  $('copy-report').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($('report-out').textContent);
      $('copy-status').textContent = 'Copied.';
    } catch {
      $('copy-status').textContent = 'Copy failed — select the report text manually.';
    }
  });

  /* 5 · peeking simulation */
  $('peek-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const trials = Math.min(5000, Math.max(100, Number(f.get('trials')) || 1000));
    const checks = Math.min(50, Math.max(1, Number(f.get('checks')) || 20));
    $('peek-out').textContent = 'Running ' + trials.toLocaleString() + ' null experiments…';
    // Let the message paint before the synchronous simulation.
    setTimeout(() => {
      const r = S.simulatePeeking({ trials, checks, seed: 42 });
      $('peek-out').textContent =
        'True null, α = 0.05. Judging once at the end: false positives ' +
        pct(r.fixedHorizonFalsePositiveRate, 1) + ' (as advertised). ' +
        'Peeking at all ' + checks + ' checks and stopping at first p < 0.05: ' +
        pct(r.naiveFalsePositiveRate, 1) + ' — roughly ' +
        (r.naiveFalsePositiveRate / 0.05).toFixed(1) +
        '× the promised error rate. Every one of those "wins" is noise.';
    }, 30);
  });
})();
