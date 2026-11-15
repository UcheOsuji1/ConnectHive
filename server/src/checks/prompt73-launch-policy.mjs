import assert from 'node:assert/strict';
import { LAUNCH_POLICY, assessPlusRefund, applicationFeeReversalPlan, assessLaunchGeography } from '../lib/billingPolicy.js';
import { subscriptionAccess } from '../lib/billingPolicy.js';
import { billingAvailability } from '../lib/billingAvailability.js';
let checks = 0;
const check = (name, fn) => { fn(); checks++; console.log('PASS ' + name); };
const paidAt = '2026-11-01T12:00:00Z';
const base = { paymentVerified: true, interval: 'month', transactionType: 'initial', paidAt, requestedAt: paidAt, reason: 'ordinary_request' };
const after = ms => new Date(Date.parse(paidAt) + ms).toISOString();
check('provisional owner decisions never imply legal/tax/release approval', () => {
  assert.equal(LAUNCH_POLICY.status, 'provisional');
  for (const k of ['legal','tax','finalOwnerRelease']) assert.equal(LAUNCH_POLICY.approvals[k], 'pending');
});
check('nested configuration immutable', () => { assert.throws(() => { LAUNCH_POLICY.geography.customerCountries.push('CA'); }); assert.throws(() => { LAUNCH_POLICY.plus.initialRefundDays.month = 99; }); });
for (const [interval,days] of [['month',7],['year',14]]) {
  for (const [offset,expected] of [[-1,'initial_standard_window'],[0,'initial_standard_window'],[1,'outside_standard_window_review']]) {
    check(`${interval} refund deadline offset ${offset} ms`, () => assert.equal(assessPlusRefund({...base,interval,requestedAt:after(days*86400000+offset)}).code, expected));
  }
}
for (const interval of ['month','year']) for (const [offset,expected] of [[-1,'accidental_renewal_review_window'],[0,'accidental_renewal_review_window'],[1,'outside_standard_window_review']]) {
  check(`${interval} accidental renewal 48h offset ${offset} ms`, () => assert.equal(assessPlusRefund({...base,interval,transactionType:'renewal',reason:'accidental_renewal',requestedAt:after(48*3600000+offset)}).code, expected));
}
check('ordinary renewal does not inherit initial-purchase refund window', () => assert.equal(assessPlusRefund({...base,transactionType:'renewal'}).code,'outside_standard_window_review'));
for (const reason of LAUNCH_POLICY.plus.exceptions) check(`exception review outside standard window: ${reason}`, () => assert.equal(assessPlusRefund({...base,requestedAt:after(90*86400000),reason}).code,'exception_review'));
check('partial Plus refund is case-by-case review', () => assert.equal(assessPlusRefund({...base,partial:true,requestedAt:after(90*86400000)}).code,'partial_review'));
check('no verified payment evidence never accepts refund eligibility', () => assert.equal(assessPlusRefund({...base,paymentVerified:false,reason:'legal_requirement'}).code,'payment_verification_required'));
check('assessments never authorize a financial operation', () => assert.equal(assessPlusRefund(base).refundAuthorized,false));
for (const patch of [{interval:'week'},{transactionType:'unknown'},{paidAt:null},{requestedAt:'invalid'},{requestedAt:'2026-11-01T12:00:00'},{partial:'false'},{requestedAt:after(-1)}]) check('reject malformed or inconsistent evidence '+JSON.stringify(patch), () => assert.throws(() => assessPlusRefund({...base,...patch})));
const plan = (customerRefundedCents, feeRefundedCents=0) => applicationFeeReversalPlan({grossCents:1200,feeCents:120,customerRefundedCents,feeRefundedCents});
check('full Hive refund returns full actual fee', () => assert.equal(plan(1200).additionalFeeRefundCents,120));
check('partial Hive refund returns proportional fee', () => assert.equal(plan(300).additionalFeeRefundCents,30));
check('full refund after partial returns only remaining fee', () => assert.equal(plan(1200,30).additionalFeeRefundCents,90));
check('already reversed fee is not refunded twice', () => assert.equal(plan(300,30).additionalFeeRefundCents,0));
check('out-of-order lower refund amount cannot reverse fee twice', () => { assert.equal(plan(100,30).additionalFeeRefundCents,0); assert.equal(plan(100,30).overReversed,true); });
check('plan cannot execute or authorize refunds', () => assert.equal(plan(1200).executionAuthorized,false));
check('zero platform fee stays zero', () => assert.equal(applicationFeeReversalPlan({grossCents:799,feeCents:0,customerRefundedCents:799}).additionalFeeRefundCents,0));
check('cumulative rounding is monotonic and final full refund returns exact fee', () => {
  for (const grossCents of [1,3,7,799,1200]) {
    const feeCents=Math.round(grossCents/10);let previous=0,total=0;
    for(let customerRefundedCents=0;customerRefundedCents<=grossCents;customerRefundedCents++) {
      const p=applicationFeeReversalPlan({grossCents,feeCents,customerRefundedCents,feeRefundedCents:previous});
      assert(p.expectedTotalFeeRefundCents>=previous);total+=p.additionalFeeRefundCents;previous=p.expectedTotalFeeRefundCents;
    }
    assert.equal(total,feeCents);
  }
});
check('safe integer limits do not overflow proportional multiplication', () => assert.equal(applicationFeeReversalPlan({grossCents:Number.MAX_SAFE_INTEGER,feeCents:900719925474099,customerRefundedCents:Number.MAX_SAFE_INTEGER}).additionalFeeRefundCents,900719925474099));
for (const patch of [{grossCents:0},{feeCents:1201},{customerRefundedCents:1201},{feeRefundedCents:121},{customerRefundedCents:-1},{feeCents:1.5},{feeCents:NaN}]) check('invalid amount rejected '+JSON.stringify(patch), () => assert.throws(() => applicationFeeReversalPlan({grossCents:1200,feeCents:120,customerRefundedCents:300,...patch})));
const geo={kind:'hive',currency:'usd',customerCountry:'US',sellerCountry:'US',sellerVerified:true};
check('verified US owner and US member within scope', () => assert.equal(assessLaunchGeography(geo).eligible,true));
check('US Plus customer needs no Connect seller', () => assert.equal(assessLaunchGeography({kind:'plus',currency:'usd',customerCountry:'US'}).eligible,true));
for (const patch of [{customerCountry:'CA'},{customerCountry:undefined},{sellerCountry:'CA'},{sellerCountry:undefined},{sellerVerified:false},{sellerVerified:undefined},{currency:'eur'}]) check('geographic restriction '+JSON.stringify(patch), () => assert.equal(assessLaunchGeography({...geo,...patch}).eligible,false));
check('invalid product kind fails closed', () => assert.throws(() => assessLaunchGeography({...geo,kind:'unknown'})));
check('canceled paid subscription retains access before boundary', () => assert.equal(subscriptionAccess({status:'canceled',access_until:'2026-12-01T00:00:00Z'},Date.parse(paidAt)),true));
check('successful full refund overrides retained paid period', () => assert.equal(subscriptionAccess({status:'refunded',access_revoked:true,access_until:'2026-12-01T00:00:00Z'},Date.parse(paidAt)),false));
check('production/live flags still cannot enable purchases', () => assert.equal(billingAvailability({NODE_ENV:'production',BILLING_ENABLED:'live',STRIPE_SECRET_KEY:'sk_live_fixture'}).purchasesEnabled,false));
console.log(`LAUNCH POLICY: ${checks} checks PASS; no network, database, refund or payment operations.`);
