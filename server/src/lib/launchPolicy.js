// Owner-provided provisional decisions, 2026-11-08. Not legal/tax/release approval.
const freeze = value => {
  if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
};
export const LAUNCH_POLICY = freeze({
  version: '2026-11-08-provisional-1',
  status: 'provisional',
  approvals: { businessDecisions: 'provisional_owner_decision', legal: 'pending', tax: 'pending', finalOwnerRelease: 'pending' },
  plus: {
    initialRefundDays: { month: 7, year: 14 }, accidentalRenewalReviewHours: 48,
    exceptions: ['duplicate_charge', 'unauthorized_transaction', 'significant_service_failure', 'legal_requirement'],
    partialRefunds: 'case_by_case', windowBasis: 'elapsed_utc_from_verified_payment',
  },
  hive: {
    ordinaryRefunds: 'owner_with_platform_oversight',
    platformIntervention: ['fraud', 'service_non_delivery', 'dispute', 'policy_violation', 'legal_requirement'],
    fullRefundFeeReversal: 'full', partialRefundFeeReversal: 'proportional',
    feeRounding: 'nearest_cent_on_cumulative_refunded_amount_full_refund_returns_remainder',
    processingAndDisputeCosts: 'record_separately_not_assumed_returned',
  },
  cancellation: { timing: 'period_end', access: 'through_paid_period_unless_successful_full_refund_revokes' },
  geography: { sellerCountries: ['US'], customerCountries: ['US'], currencies: ['usd'], verifiedConnectSellerRequired: true },
  responsibility: { businessAndRelease: 'TrueHive owner', legal: 'qualified US business/privacy attorney then owner', tax: 'qualified CPA/tax adviser then owner', engineering: 'Codex' },
});

// Assessment only: callers must obtain payment evidence from trusted Stripe/ledger
// reads. No decision here approves a refund, moves money, or changes entitlement.
export function assessPlusRefund({ paymentVerified, interval, transactionType, paidAt, requestedAt, reason, partial = false }) {
  if (typeof partial !== 'boolean') throw Error('Invalid partial refund indicator');
  const result = code => ({ code, manualReviewRequired: true, policyVersion: LAUNCH_POLICY.version, refundAuthorized: false });
  if (paymentVerified !== true) return result('payment_verification_required');
  if (!Object.hasOwn(LAUNCH_POLICY.plus.initialRefundDays, interval) || !['initial', 'renewal'].includes(transactionType)) throw Error('Invalid refund transaction classification');
  const time = value => {
    if (!(value instanceof Date || (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value)))) throw Error('Invalid payment/request timestamp');
    const n = new Date(value).getTime(); if (!Number.isFinite(n)) throw Error('Invalid payment/request timestamp'); return n;
  };
  const elapsed = time(requestedAt) - time(paidAt);
  if (elapsed < 0) throw Error('Refund request precedes verified payment');
  if (LAUNCH_POLICY.plus.exceptions.includes(reason)) return result('exception_review');
  if (partial) return result('partial_review');
  if (transactionType === 'initial' && elapsed <= LAUNCH_POLICY.plus.initialRefundDays[interval] * 86400000) return result('initial_standard_window');
  if (transactionType === 'renewal' && reason === 'accidental_renewal' && elapsed <= LAUNCH_POLICY.plus.accidentalRenewalReviewHours * 3600000) return result('accidental_renewal_review_window');
  return result('outside_standard_window_review');
}

// Pure cumulative amount plan; an authorized operator still must refund the
// actual fee separately and reconcile Stripe objects. Splits cannot multiply
// rounding, and a final full refund returns the fee's remaining cents.
export function applicationFeeReversalPlan({ grossCents, feeCents, customerRefundedCents, feeRefundedCents = 0 }) {
  for (const n of [grossCents, feeCents, customerRefundedCents, feeRefundedCents]) if (!Number.isSafeInteger(n) || n < 0) throw Error('Invalid monetary amount');
  if (!grossCents || feeCents > grossCents || customerRefundedCents > grossCents || feeRefundedCents > feeCents) throw Error('Inconsistent refund amounts');
  const gross = BigInt(grossCents), numerator = BigInt(feeCents) * BigInt(customerRefundedCents);
  const target = Number((2n * numerator + gross) / (2n * gross));
  return { expectedTotalFeeRefundCents: target, additionalFeeRefundCents: Math.max(0, target - feeRefundedCents), overReversed: feeRefundedCents > target, executionAuthorized: false };
}

// Only verified billing/Connect country evidence should be passed here; an IP,
// profile location, browser locale or client assertion does not establish it.
export function assessLaunchGeography({ kind, currency, customerCountry, sellerCountry, sellerVerified }) {
  if (!['plus', 'hive'].includes(kind)) throw Error('Invalid subscription kind');
  if (currency !== 'usd') return { eligible: false, reason: 'usd_only' };
  if (customerCountry !== 'US') return { eligible: false, reason: 'verified_us_customer_required' };
  if (kind === 'hive' && (sellerCountry !== 'US' || sellerVerified !== true)) return { eligible: false, reason: 'verified_us_connect_seller_required' };
  return { eligible: true, reason: 'within_provisional_scope' };
}
