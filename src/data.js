/*
 * Synthetic experiment fixtures for the CRO A/B Test Lab.
 * Every number below is INVENTED to demonstrate method: one true winner,
 * one null result, one SRM-broken test. No real experiment, client, or
 * result is claimed anywhere in this lab.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CroData = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const experiments = [
    {
      id: 'checkout-trust-badges',
      name: 'Checkout trust badges (synthetic winner)',
      scenario: 'true-winner',
      primaryMetric: 'Checkout completion rate',
      hypothesis: 'If we add payment-security trust badges beside the pay button for ' +
        'first-time buyers, then checkout completion will increase, because payment ' +
        'anxiety is the top drop-off reason in exit surveys. We will not ship if ' +
        'average order value degrades beyond its guardrail threshold.',
      intendedShareB: 0.5,
      a: { visitors: 5000, conversions: 250 },
      b: { visitors: 5000, conversions: 315 },
      guardrails: [
        { name: 'Average order value (₦)', a: '18,420', b: '18,310', threshold: 'no drop > 3%', status: 'OK' },
        { name: 'Refund rate', a: '2.1%', b: '2.2%', threshold: 'no rise > 0.5pp', status: 'OK' },
        { name: 'Page load p75 (s)', a: '2.4', b: '2.5', threshold: 'no rise > 0.3s', status: 'OK' },
      ],
      segments: [
        { name: 'Mobile', a: { visitors: 3100, conversions: 140 }, b: { visitors: 3050, conversions: 186 }, note: 'Largest lift; badges sit above the fold on mobile.' },
        { name: 'Desktop', a: { visitors: 1900, conversions: 110 }, b: { visitors: 1950, conversions: 129 }, note: 'Smaller lift; desktop buyers already saw footer badges.' },
      ],
    },
    {
      id: 'headline-rewrite',
      name: 'Landing headline rewrite (synthetic null)',
      scenario: 'null',
      primaryMetric: 'Signup conversion rate',
      hypothesis: 'If we replace the feature-led headline with a benefit-led one for ' +
        'paid-search visitors, then signup conversion will increase, because visitors ' +
        'bounce when the value proposition is unclear. We will not ship if bounce ' +
        'rate degrades beyond its guardrail threshold.',
      intendedShareB: 0.5,
      a: { visitors: 5000, conversions: 250 },
      b: { visitors: 5000, conversions: 255 },
      guardrails: [
        { name: 'Bounce rate', a: '61%', b: '60%', threshold: 'no rise > 2pp', status: 'OK' },
        { name: 'Time on page (s)', a: '48', b: '49', threshold: 'no drop > 10%', status: 'OK' },
      ],
      segments: [
        { name: 'Paid search', a: { visitors: 2800, conversions: 154 }, b: { visitors: 2750, conversions: 160 }, note: 'Flat — the audience the hypothesis targeted.' },
        { name: 'Organic', a: { visitors: 2200, conversions: 96 }, b: { visitors: 2250, conversions: 95 }, note: 'Flat.' },
      ],
    },
    {
      id: 'pricing-page-redirect',
      name: 'Pricing page redesign (synthetic SRM-broken)',
      scenario: 'srm-broken',
      primaryMetric: 'Trial start rate',
      hypothesis: 'If we simplify the pricing table from four tiers to three for ' +
        'all visitors, then trial starts will increase, because choice overload ' +
        'delays decisions. We will not ship if support ticket volume degrades ' +
        'beyond its guardrail threshold.',
      intendedShareB: 0.5,
      // Designed 50/50 but logged 62/38: a redirect bug dropped variant
      // traffic. B "wins" on rate — and the correct decision is still
      // "do not decide", because the sample itself is corrupted.
      a: { visitors: 6200, conversions: 310 },
      b: { visitors: 3800, conversions: 228 },
      guardrails: [
        { name: 'Support tickets / 1k visitors', a: '4.2', b: '4.6', threshold: 'no rise > 20%', status: 'OK (but data untrustworthy)' },
      ],
      segments: [
        { name: 'Mobile', a: { visitors: 3900, conversions: 176 }, b: { visitors: 2100, conversions: 118 }, note: 'Allocation skew worst on mobile — redirect bug was mobile-only.' },
        { name: 'Desktop', a: { visitors: 2300, conversions: 134 }, b: { visitors: 1700, conversions: 110 }, note: 'Also skewed; smaller.' },
      ],
    },
  ];

  return { experiments, synthetic: true };
});
