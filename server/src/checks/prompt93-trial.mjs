// Prompt 93 — 7-day free trial for TrueHive Plus. Same pattern as
// prompt73.mjs/prompt92-plan.mjs: real isolated Neon SQL (via
// prompt73a-dev-preload.mjs's throwaway synthetic schema, dropped
// automatically on exit), simulated Stripe. No production access, no live
// Stripe account, no real email send (RESEND_API_KEY is forced empty by the
// preload, so sendPlusTrialEndingEmail's underlying send is a safe no-op).
//
//   P73A_VERIFIED_DEV_TESTS=1 node --import ./src/checks/prompt73a-dev-preload.mjs src/checks/prompt93-trial.mjs
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { query, pool } from '../db/index.js';
import { checkout, cancelSubscription } from '../lib/billingService.js';
import { processEvent } from '../lib/billingEvents.js';
import { enqueueVerifiedEvent, drainBillingInbox } from '../lib/billingInbox.js';
import { hasPlus, plusTrialEligible } from '../lib/billingStore.js';
import { PLUS_PRICES } from '../lib/billingPolicy.js';
import { getPlan } from '../routes/billing.js';
import { sendTrialReminders } from '../jobs/billingJob.js';

if (process.env.P71B_ISOLATED !== '1') throw new Error('Requires the isolated preload (see the invocation comment above).');
process.env.BILLING_ENABLED = 'test';
process.env.STRIPE_SECRET_KEY = 'sk_test_fixture';

let count = 0;
function check(ok, name) { assert.ok(ok, name); count++; console.log(`PASS ${name}`); }

async function user(name) {
  return (await query(
    `INSERT INTO users(email,password_hash,email_verified,last_login) VALUES($1,'fixture',TRUE,NOW()) RETURNING user_id`,
    [`${name}-${randomUUID()}@fixture.invalid`],
  )).rows[0].user_id;
}

// ── Simulated Stripe ─────────────────────────────────────────────────────────
const accounts = new Map(), liveSubs = new Map(), invoices = new Map(), sessions = new Map(), calls = [];
const now = Math.floor(Date.now() / 1000);
const connected = { id: 'acct_owner', charges_enabled: true, payouts_enabled: true, details_submitted: true, capabilities: { card_payments: 'active', transfers: 'active' }, requirements: { currently_due: [], pending_verification: [] } };
let catalogHiveId;
const sdk = {
  accounts: { retrieve: async id => accounts.get(id) },
  prices: { list: async (_params, options) => options?.stripeAccount
    ? { has_more: false, data: [{ id: 'price_hive_fixture', active: true, currency: 'usd', unit_amount: 1200, type: 'recurring', recurring: { interval: 'month', interval_count: 1 }, metadata: { truehive_hive_id: catalogHiveId }, product: { active: true } }] }
    : { has_more: false, data: Object.entries(PLUS_PRICES).map(([interval, amount]) => ({ id: `price_plus_${interval}`, active: true, currency: 'usd', unit_amount: amount, recurring: { interval, interval_count: 1 }, product: { active: true, name: 'TrueHive Plus' } })) } },
  checkout: { sessions: {
    create: async (params, options) => { calls.push({ params, options }); const id = `cs_${params.client_reference_id}`; const session = { id, url: 'https://checkout.stripe.com/fixture', status: 'open', ...params }; sessions.set(id, session); return session; },
    retrieve: async id => sessions.get(id),
    expire: async id => { sessions.get(id).status = 'expired'; return sessions.get(id); },
  } },
  subscriptions: {
    retrieve: async id => { const s = liveSubs.get(id); if (!s) throw new Error('Unknown mock subscription'); return structuredClone(s); },
    update: async (id, params) => { Object.assign(liveSubs.get(id), params); return structuredClone(liveSubs.get(id)); },
  },
  invoices: { retrieve: async id => structuredClone(invoices.get(id)) },
};
let seq = 0;
const event = (type, obj, account = 'platform', created = now) => ({ id: `evt_fixture_${++seq}`, type, created, livemode: false, account: account === 'platform' ? undefined : account, data: { object: obj } });

// Starts an eligible user's Plus Checkout, binds a Stripe subscription with a
// 7-day trial, and reconciles the $0 invoice.paid event that Stripe fires the
// moment trial checkout completes — leaving the subscription 'trialing'.
async function startTrial(interval = 'month') {
  const u = await user('trial-user');
  await checkout(u, { interval }, sdk);
  const local = (await query(`SELECT * FROM billing_subscriptions WHERE user_id=$1 AND kind='plus'`, [u])).rows[0];
  const session = sessions.get(`cs_${local.id}`);
  const trialEnd = now + 7 * 86400;
  const live = {
    id: `sub_${local.id}`, metadata: { truehive_subscription_id: local.id }, customer: `cus_${local.id}`,
    status: 'trialing', cancel_at_period_end: false, trial_end: trialEnd,
    items: { data: [{ quantity: 1, price: { id: `price_plus_${interval}`, unit_amount: PLUS_PRICES[interval], currency: 'usd', recurring: { interval, interval_count: 1 } } }] },
    latest_invoice: { id: `in_${local.id}_0`, subscription: `sub_${local.id}`, status: 'paid', amount_paid: 0, paid_out_of_band: false, lines: { data: [{ period: { end: trialEnd } }] }, charge: null },
  };
  liveSubs.set(live.id, live);
  invoices.set(live.latest_invoice.id, live.latest_invoice);
  session.subscription = live.id; session.status = 'complete';
  const inboxEvent = event('invoice.paid', { id: live.latest_invoice.id, subscription: live.id });
  await enqueueVerifiedEvent(inboxEvent);
  const drained = await drainBillingInbox(payload => processEvent(payload, sdk));
  return { u, local, live, trialEnd, inboxEventId: inboxEvent.id, drained };
}

try {
  // ════════════════════════════════════════════════════════════════════════
  // Checkout: trial_period_days only for an eligible Plus checkout.
  // ════════════════════════════════════════════════════════════════════════
  {
    const u = await user('eligible');
    check(await plusTrialEligible(u), 'eligibility: a brand-new user is trial-eligible');
    await checkout(u, { interval: 'month' }, sdk);
    const call = calls.at(-1);
    check(call.params.subscription_data.trial_period_days === 7, 'checkout: an eligible Plus checkout carries trial_period_days: 7');
    check(call.params.payment_method_collection === 'always', 'checkout: an eligible trial checkout always collects a card');
    check(/Free for 7 days/.test(call.params.custom_text.terms_of_service_acceptance.message), 'checkout: consent text mentions the trial when one applies');
  }
  {
    // Already used their trial.
    const u = await user('used-trial');
    await query('UPDATE users SET plus_trial_used_at=NOW() WHERE user_id=$1', [u]);
    check(!await plusTrialEligible(u), 'eligibility: a user who already used a trial is ineligible');
    await checkout(u, { interval: 'month' }, sdk);
    const call = calls.at(-1);
    check(!call.params.subscription_data.trial_period_days, 'checkout: a used-trial user gets no trial_period_days');
    check(!call.params.payment_method_collection, 'checkout: a used-trial user gets no forced card collection');
    check(!/Free for 7 days/.test(call.params.custom_text.terms_of_service_acceptance.message), 'checkout: consent text omits trial wording when none applies');
  }
  {
    // A Plus subscriber from before trials existed — paid, never trialed.
    const u = await user('prior-payer');
    const { rows: [priorSub] } = await query(
      `INSERT INTO billing_subscriptions(user_id,kind,status,price_cents,interval,paid_through,access_until)
       VALUES($1,'plus','canceled',799,'month',NOW()-INTERVAL '60 days',NOW()-INTERVAL '30 days') RETURNING id`,
      [u],
    );
    await query(`INSERT INTO billing_invoices(stripe_account_id,stripe_invoice_id,subscription_id,amount_paid_cents,paid_through) VALUES('platform','in_prior_fixture',$1,799,NOW()-INTERVAL '60 days')`, [priorSub.id]);
    check(!await plusTrialEligible(u), 'eligibility: a historical paid Plus invoice makes a user ineligible even with plus_trial_used_at still null');
    await checkout(u, { interval: 'month' }, sdk);
    const call = calls.at(-1);
    check(!call.params.subscription_data.trial_period_days, 'checkout: a user with a historical paid invoice gets no trial');
  }
  {
    // Paid-Hive checkouts never get a trial, even for an eligible buyer.
    const hiveOwner = await user('hive-owner');
    await query(`INSERT INTO billing_subscriptions(user_id,kind,status,price_cents,interval,paid_through,access_until) VALUES($1,'plus','active',799,'month',NOW()+INTERVAL '30 days',NOW()+INTERVAL '30 days')`, [hiveOwner]);
    const { rows: [hiveRow] } = await query(`INSERT INTO hives(creator_user_id,hive_name,join_policy,hive_status) VALUES($1,'Paid Fixture Hive','open','active') RETURNING hive_id`, [hiveOwner]);
    catalogHiveId = hiveRow.hive_id;
    await query(`INSERT INTO hive_members(hive_id,user_id,role) VALUES($1,$2,'owner')`, [catalogHiveId, hiveOwner]);
    await query(`INSERT INTO hive_monetization(hive_id,owner_id,state,monthly_price_cents,benefits,description,cancellation_policy,revision,approved_revision)
      VALUES($1,$2,'active',1200,'Benefits text long enough to pass validation.','Description text long enough to pass validation.','Cancel anytime, access continues through the paid period.',1,1)`, [catalogHiveId, hiveOwner]);
    await query(`INSERT INTO billing_accounts(user_id,stripe_account_id,status) VALUES($1,'acct_owner','connected')`, [hiveOwner]);
    accounts.set('acct_owner', connected);
    const hiveBuyer = await user('hive-buyer');
    await checkout(hiveBuyer, { hiveId: catalogHiveId }, sdk);
    const call = calls.at(-1);
    check(!call.params.subscription_data.trial_period_days && !call.params.payment_method_collection, 'checkout: a paid-Hive checkout never gets a trial');
  }

  // ════════════════════════════════════════════════════════════════════════
  // Reconciliation: a $0 trial invoice grants access until trial_end,
  // records the trial used, and is NOT quarantined.
  // ════════════════════════════════════════════════════════════════════════
  let trialingCase;
  {
    const { u, local, trialEnd, inboxEventId, drained } = await startTrial('month');
    trialingCase = { u, local, trialEnd };
    check(drained === 1, 'reconcile: the trial invoice.paid event was drained');
    const { rows: [inboxRow] } = await query('SELECT processed_at,failed_at FROM billing_event_inbox WHERE event_id=$1', [inboxEventId]);
    check(inboxRow.processed_at !== null && inboxRow.failed_at === null, 'reconcile: the $0 trial invoice event processed cleanly — not quarantined');
    const { rows: [sub] } = await query('SELECT status,paid_through,access_until FROM billing_subscriptions WHERE id=$1', [local.id]);
    check(sub.status === 'trialing', 'reconcile: subscription status is trialing');
    check(sub.paid_through === null, 'reconcile: paid_through stays null — nothing has been paid yet');
    check(Math.abs(new Date(sub.access_until).getTime() - trialEnd * 1000) < 2000, 'reconcile: access_until equals trial_end');
    const { rows: [userRow] } = await query('SELECT plus_trial_used_at FROM users WHERE user_id=$1', [u]);
    check(userRow.plus_trial_used_at !== null, 'reconcile: plus_trial_used_at was recorded');
    check(await hasPlus(u), 'reconcile: a trialing subscription grants Plus access');
    const { rows: invoiceRows } = await query('SELECT 1 FROM billing_invoices WHERE subscription_id=$1', [local.id]);
    check(invoiceRows.length === 0, 'reconcile: the $0 trial invoice was never recorded as a billing_invoices row');
  }

  // ════════════════════════════════════════════════════════════════════════
  // Conversion: day-7 paid invoice moves the subscription to active, with
  // paid_through from the invoice — and goes through the real recordInvoice
  // path (proven by the billing_invoices row the $0 trial invoice never got).
  // ════════════════════════════════════════════════════════════════════════
  let convertedCase;
  {
    const { u, local, live } = await startTrial('month');
    convertedCase = { u };
    const paidThroughEnd = now + 37 * 86400;
    live.status = 'active'; live.cancel_at_period_end = false;
    live.latest_invoice = { id: `in_${local.id}_convert`, subscription: live.id, status: 'paid', amount_paid: 799, paid_out_of_band: false, lines: { data: [{ period: { end: paidThroughEnd } }] }, charge: { id: `ch_${local.id}_convert`, amount: 799, amount_refunded: 0, refunded: false, invoice: `in_${local.id}_convert`, balance_transaction: { fee_details: [{ type: 'stripe_fee', amount: 54 }] } } };
    invoices.set(live.latest_invoice.id, live.latest_invoice);
    await processEvent(event('invoice.paid', { id: live.latest_invoice.id, subscription: live.id }), sdk);
    const { rows: [sub] } = await query('SELECT status,paid_through,access_until FROM billing_subscriptions WHERE id=$1', [local.id]);
    check(sub.status === 'active', 'convert: day-7 paid invoice moves the subscription to active');
    check(Math.abs(new Date(sub.paid_through).getTime() - paidThroughEnd * 1000) < 2000, 'convert: paid_through comes from the real invoice period');
    check(new Date(sub.access_until).getTime() === new Date(sub.paid_through).getTime(), 'convert: access_until follows the real payment, not the trial');
    const { rows: [invoiceRow] } = await query('SELECT amount_paid_cents FROM billing_invoices WHERE subscription_id=$1', [local.id]);
    check(Number(invoiceRow.amount_paid_cents) === 799, 'convert: the real paid invoice went through recordInvoice (assertUsPaidInvoice included) — unlike the $0 trial invoice');
  }

  // ════════════════════════════════════════════════════════════════════════
  // Cancelling during the trial: no charge, access ends at trial_end, no
  // grace period.
  // ════════════════════════════════════════════════════════════════════════
  let cancelledCase;
  {
    const { u, local, live, trialEnd } = await startTrial('month');
    await cancelSubscription(u, local.id, sdk);
    let row = (await query('SELECT status,access_until,cancel_at_period_end,paid_through FROM billing_subscriptions WHERE id=$1', [local.id])).rows[0];
    check(row.cancel_at_period_end === true, 'cancel-trial: cancel_at_period_end is set');
    check(row.status === 'trialing', "cancel-trial: Stripe keeps status 'trialing' until trial_end even once cancelled");
    check(Math.abs(new Date(row.access_until).getTime() - trialEnd * 1000) < 2000, 'cancel-trial: access is retained through trial_end, not cut short');
    check(row.paid_through === null, 'cancel-trial: still no charge has occurred');
    // Trial actually ends: Stripe auto-cancels with no invoice at all.
    live.status = 'canceled'; live.cancel_at_period_end = false;
    await processEvent(event('customer.subscription.updated', { id: live.id }), sdk);
    row = (await query('SELECT status,access_until,paid_through FROM billing_subscriptions WHERE id=$1', [local.id])).rows[0];
    cancelledCase = { u };
    check(row.status === 'canceled', 'cancel-trial: subscription reaches canceled at trial_end');
    check(row.access_until === null, 'cancel-trial: access ends at trial_end, no grace');
    check(row.paid_through === null, 'cancel-trial: confirmed no charge ever happened');
    const { rows: invoiceRows } = await query('SELECT 1 FROM billing_invoices WHERE subscription_id=$1', [local.id]);
    check(invoiceRows.length === 0, 'cancel-trial: no invoice was ever recorded for this subscription');
  }

  // ════════════════════════════════════════════════════════════════════════
  // Trial fails to pay on day 7: no grace period (paidThrough is null).
  // ════════════════════════════════════════════════════════════════════════
  {
    const { u, local, live } = await startTrial('month');
    live.status = 'past_due'; live.cancel_at_period_end = false;
    live.latest_invoice = { id: `in_${local.id}_failed`, status: 'open', amount_paid: 0 };
    await processEvent(event('invoice.payment_failed', { subscription: live.id }), sdk);
    const { rows: [row] } = await query('SELECT status,access_until,paid_through FROM billing_subscriptions WHERE id=$1', [local.id]);
    check(row.status === 'past_due', 'trial-nonpay: status reflects the failed charge');
    check(row.paid_through === null, 'trial-nonpay: paid_through is still null');
    check(row.access_until === null, 'trial-nonpay: the past_due/unpaid grace branch cannot fire with paidThrough null — access ends immediately, no grace');
    check(!await hasPlus(u), 'trial-nonpay: no Plus entitlement remains');
  }

  // ════════════════════════════════════════════════════════════════════════
  // Day-5 reminder: exactly once across two concurrent runs, only in the
  // 36–60h window, never for a cancelled trial.
  // ════════════════════════════════════════════════════════════════════════
  {
    async function trialingRow(userId, hours, cancelled = false) {
      const { rows: [row] } = await query(
        `INSERT INTO billing_subscriptions(user_id,kind,status,price_cents,interval,access_until,cancel_at_period_end)
         VALUES($1,'plus','trialing',799,'month',NOW()+($2 * INTERVAL '1 hour'),$3) RETURNING id`,
        [userId, hours, cancelled],
      );
      return row.id;
    }
    const inWindowUser = await user('remind-inwindow');
    const tooSoonUser = await user('remind-toosoon');
    const tooFarUser = await user('remind-toofar');
    const cancelledUser = await user('remind-cancelled');
    const inWindowSubId = await trialingRow(inWindowUser, 48);
    await trialingRow(tooSoonUser, 10);
    await trialingRow(tooFarUser, 70);
    await trialingRow(cancelledUser, 48, true);

    const [a, b] = await Promise.all([sendTrialReminders(), sendTrialReminders()]);
    check(a + b === 1, 'reminder: exactly one reminder sent across two concurrent runs');
    const { rows: claimed } = await query('SELECT 1 FROM billing_subscriptions WHERE id=$1 AND trial_reminder_sent_at IS NOT NULL', [inWindowSubId]);
    check(claimed.length === 1, 'reminder: the in-window, non-cancelled trial was the one claimed');
    const { rows: untouched } = await query('SELECT 1 FROM billing_subscriptions WHERE user_id=ANY($1::uuid[]) AND trial_reminder_sent_at IS NULL', [[tooSoonUser, tooFarUser, cancelledUser]]);
    check(untouched.length === 3, 'reminder: out-of-window and cancelled trials were never claimed');
    const { rows: notif } = await query(`SELECT title,link FROM notifications WHERE user_id=$1 AND type='billing' ORDER BY created_at DESC LIMIT 1`, [inWindowUser]);
    check(notif.length === 1 && notif[0].link === '/settings/billing' && /trial ends/i.test(notif[0].title), 'reminder: in-app notification created, linking to Billing & Subscriptions');

    // Idempotent re-run: the already-claimed row is never claimed twice.
    const again = await sendTrialReminders();
    check(again === 0, 'reminder: a third run claims nothing further');
  }

  // ════════════════════════════════════════════════════════════════════════
  // GET /api/billing/plan trial values.
  // ════════════════════════════════════════════════════════════════════════
  {
    const u = await user('plan-new');
    const r = await getPlan({ userId: u });
    check(r.trial.available === true && r.trial.days === 7 && r.trial.endsAt === null, 'plan: a new user is trial-eligible with no endsAt');
  }
  {
    const r = await getPlan({ userId: trialingCase.u });
    check(r.trial.available === false, 'plan: a currently-trialing user shows trial.available=false (plan is already plus)');
    check(r.plus.status === 'trialing', 'plan: plus.status is trialing');
    check(Math.abs(new Date(r.trial.endsAt).getTime() - trialingCase.trialEnd * 1000) < 2000, 'plan: trial.endsAt matches the real trial_end');
  }
  {
    const r = await getPlan({ userId: convertedCase.u });
    check(r.trial.available === false, 'plan: a converted (paid) Plus user shows trial.available=false');
    check(r.trial.endsAt === null, 'plan: a converted Plus user has no trial.endsAt — they are no longer trialing');
  }
  {
    const r = await getPlan({ userId: cancelledCase.u });
    check(r.plan === 'free', 'plan: a trialed-then-cancelled user is back on Free once the trial ends');
    check(r.trial.available === false, 'plan: a user who already trialed (even if cancelled) is never eligible again');
    check(r.trial.endsAt === null, 'plan: no endsAt once the subscription is fully canceled');
  }

  console.log(`\nPROMPT93: ${count} checks passed. Stripe simulated; SQL real on the isolated dev fixture schema. No production access, no live Stripe account, no real email sent.`);
} finally {
  await pool.end();
}
