# CRO A/B Test Lab

**Lab project** by **Ayomide Titus Alonge** (Ibadan, Nigeria) — digital marketing / CRO track of my portfolio.
**All data is synthetic.** Every experiment, visitor count and conversion below is invented to demonstrate method. No real test ran, no client is described, and no result is claimed.

An experimentation toolkit that treats statistics as a decision discipline: pre-registered hypotheses, powered sample sizes, sample-ratio-mismatch (SRM) checks, frequentist *and* Bayesian readouts, guardrail metrics, and a simulation that shows why peeking at p-values manufactures false winners. Zero dependencies — Node built-ins + vanilla HTML/CSS/JS. The statistics engine (`src/stats.js`) is shared between the browser UI and the Node tests, so the tested code is the shipped code.

## Run it

```bash
npm start          # http://127.0.0.1:4182
npm test           # 28 tests
```

No install step; there are no dependencies.

## What's inside

1. **Hypothesis builder** — forces the five parts weak tests skip: change, audience, primary metric, mechanism ("because…"), and a guardrail that can veto shipping.
2. **Sample-size / power calculator** — two-proportion normal approximation, two-sided α, with the formula stated in the UI:
   `n = [z₁₋α/2·√(2p̄(1−p̄)) + z_power·√(p₁(1−p₁)+p₂(1−p₂))]² / (p₂−p₁)²` per arm.
   Example: a 5% baseline and a +20% relative MDE at α = 0.05, power = 0.8 needs **8,158 visitors per arm**. Halving the MDE roughly quadruples the sample — the calculator makes "let's just test a button colour" confront its runtime.
3. **Randomisation by consistent hashing** — `hash(experimentId + unitId)` bucketed into [0, 1). Same unit, same experiment → same variant with no database lookup; a different experiment id re-randomises, so concurrent tests don't correlate. Allocation share is a threshold, so ramps (10% → 50%) only ever *add* units to B.
4. **Experiment analysis** — three synthetic scenarios (below) with a two-proportion z-test, 95% CI, Bayesian beta-binomial posterior (uniform prior; P(B better) and expected loss of shipping), SRM chi-square check, guardrails, exploratory segments, and a generated Markdown **decision report**.
5. **Peeking simulation** — seeded Monte Carlo of true-null experiments. Judging once at the end rejects at ~5% (as α promises); checking 20 times and stopping at the first p < 0.05 rejects at **~25%** in the default simulation. Every one of those "wins" is noise.

## The three synthetic scenarios

| Scenario | A | B | Readout | Correct decision |
|---|---|---|---|---|
| Checkout trust badges (true winner) | 250/5,000 = 5.0% | 315/5,000 = 6.3% | z = 2.82, p = 0.0049, +26% relative; P(B better) ≈ 99.8% | **Ship B** (guardrails OK) |
| Headline rewrite (null) | 250/5,000 = 5.0% | 255/5,000 = 5.1% | p = 0.82, CI straddles zero; P(B better) ≈ 59% | **Inconclusive** — keep A |
| Pricing redesign (SRM-broken) | 310/6,200 = 5.0% | 228/3,800 = 6.0% | p = 0.032 looks significant, but allocation is 62/38 against a 50/50 design: χ² = 576, SRM p ≈ 0 | **Do not decide** — sample is corrupted; investigate and re-run |

The third scenario is the point of the lab: a broken redirect dropped variant traffic, B "wins", and shipping on that readout would be deciding on a biased sample. SRM is checked *before* the p-value is allowed to mean anything, and the decision report refuses to recommend shipping.

## Method notes & pitfalls this lab encodes

- **Pre-register**: hypothesis, primary metric, MDE, sample size, and stopping rule before launch. The report generator assumes these exist.
- **Power honestly**: underpowered tests don't just miss winners — the "significant" results they do produce exaggerate the effect (winner's curse).
- **Peeking**: optional stopping inflates false positives several-fold (simulated above). Fixes: fixed horizon, or sequential methods built for monitoring (alpha-spending, always-valid p-values, Bayesian expected-loss thresholds set in advance).
- **SRM first**: allocation mismatch means randomisation or logging is broken. No analysis rescues a corrupted sample.
- **Guardrails can veto**: a primary-metric win that tanks order value, refunds, or performance is not a win.
- **Segments are exploratory**: post-hoc slicing multiplies false positives. Segment findings are leads for the next pre-registered test, not decision evidence.
- **Frequentist + Bayesian together**: the p-value answers "is this distinguishable from noise?"; P(B better) and expected loss answer "what do I risk by shipping?" — the second is usually the business question.
- **Whole weeks**: run through full day-of-week cycles; novelty and primacy effects make early reads unrepresentative.

## Tests

`npm test` — **28 passed, 0 failed**. Coverage: normal CDF/quantile against known values; sample size (range, MDE/power monotonicity, power inversion, invalid inputs); z-test against hand calculation; beta CDF against known values; Bayesian winner/null/identical-arm behaviour; SRM balanced, broken (χ² = 576 exactly), and ramp allocations; hashing determinism, ~50/50 split over 10,000 units, 10% allocation, cross-experiment independence; peeking false-positive inflation bounds and seed determinism; decision-report verdicts for all three scenarios; fixture integrity (segments sum to arm totals, synthetic labelling).

## Limitations

- Normal approximations throughout; exact/binomial methods matter at very low conversion counts.
- Bayesian readout uses a uniform Beta(1,1) prior and a single metric — no hierarchical/segment modelling, no revenue (non-binary) metrics, no CUPED/variance reduction.
- Hashing demo uses FNV-1a + a MurmurHash finaliser; production assignment also needs identity resolution, bot filtering, and exposure logging — the parts that usually break.
- The peeking simulation assumes independent checks on accumulating data and a naive stopping rule; it demonstrates direction and rough magnitude, not a universal constant.
- Synthetic fixtures demonstrate method only. They say nothing about any real site, audience, or uplift.

## Production next steps

Wire assignment + exposure events into an analytics pipeline with SRM alerting on live allocation; add sequential-testing support (alpha-spending or always-valid inference) so dashboards can be watched safely; support continuous/revenue metrics with delta-method or bootstrap intervals; pre-registration templates stored with the experiment; holdout-based incrementality checks for shipped winners; integration with a feature-flag/experimentation platform (e.g. GrowthBook, Statsig, Optimizely) rather than hand-rolled bucketing.

## Interview talking points

- Why the SRM-broken test must not ship even at p = 0.03 — and what you'd investigate first (redirects, caching, bot filters, logging asymmetry).
- How you'd size a test when traffic can't power the MDE stakeholders want: bigger change, closer metric, higher-traffic surface, or accept a larger MDE explicitly.
- Peeking: why "we stopped when it hit significance" invalidates the error rate, and which sequential method you'd put in its place.
- When expected loss beats p-values for a ship decision, and how you'd set the loss threshold with a business owner.
- Consistent hashing vs stored assignment: trade-offs for ramps, mutual exclusion layers, and cross-device identity.
