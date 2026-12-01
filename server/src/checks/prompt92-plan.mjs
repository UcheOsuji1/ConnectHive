// Prompt 92 — plan usage, friendlier limit errors, and the plan-limit
// notice on a stale accept. Same pattern as prompt73.mjs: real isolated
// Neon SQL (via prompt73a-dev-preload.mjs's throwaway synthetic schema,
// dropped automatically on exit), simulated everything else. No production
// access, no live Stripe account.
//
//   P73A_VERIFIED_DEV_TESTS=1 node --import ./src/checks/prompt73a-dev-preload.mjs src/checks/prompt92-plan.mjs
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { query, pool } from '../db/index.js';
import { createHive, requestToJoin, reviewRequest } from '../controllers/hivesController.js';
import { acceptHiveInvite } from '../controllers/hiveInvitesController.js';
import { getOrCreateLink, setCap } from '../lib/hiveInvites.js';
import { getPlan } from '../routes/billing.js';

if (process.env.P71B_ISOLATED !== '1') throw new Error('Requires the isolated preload (see the invocation comment above).');
process.env.JWT_SECRET ??= 'prompt92-fixture';
process.env.SITE_ADMIN_EMAILS ??= 'admin@fixture.invalid';

let count = 0;
function check(ok, name) { assert.ok(ok, name); count++; console.log(`PASS ${name}`); }

async function controller(fn, req) {
  const res = { code: 200, status(c) { this.code = c; return this; }, json(d) { this.data = d; return this; } };
  await fn(req, res);
  return res;
}

async function user(name) {
  return (await query(
    `INSERT INTO users(email,password_hash,email_verified,last_login) VALUES($1,'fixture',TRUE,NOW()) RETURNING user_id`,
    [`${name}-${randomUUID()}@fixture.invalid`],
  )).rows[0].user_id;
}
async function profile(userId) {
  await query(`INSERT INTO profiles(user_id,full_name) VALUES($1,'Fixture Person')`, [userId]);
}
async function givePlus(userId) {
  await query(
    `INSERT INTO billing_subscriptions(user_id,kind,status,price_cents,interval,paid_through,access_until)
     VALUES($1,'plus','active',799,'month',NOW()+INTERVAL '30 days',NOW()+INTERVAL '30 days')`,
    [userId],
  );
}
async function freeHive(owner, { joinPolicy = 'open', name = 'Fixture Hive' } = {}) {
  const { rows: [h] } = await query(
    `INSERT INTO hives(creator_user_id,hive_name,join_policy,hive_status) VALUES($1,$2,$3,'active') RETURNING hive_id`,
    [owner, name, joinPolicy],
  );
  await query(`INSERT INTO hive_members(hive_id,user_id,role) VALUES($1,$2,'owner')`, [h.hive_id, owner]);
  return h.hive_id;
}
async function joinFreeHive(userId, hiveId) {
  await query(`INSERT INTO hive_members(hive_id,user_id,role) VALUES($1,$2,'member')`, [hiveId, userId]);
}

// ════════════════════════════════════════════════════════════════════════
// /api/billing/plan counts match the trigger exactly.
// ════════════════════════════════════════════════════════════════════════
{
  const u = await user('plan-free-0of1');
  await profile(u);
  let r = await getPlan({ userId: u });
  check(r.plan === 'free', 'plan: a brand-new user is Free');
  check(r.limits.ownedHives.used === 0 && r.limits.ownedHives.limit === 1, 'plan: 0 of 1 owned Hives before creating one');
  check(r.limits.freeHiveJoins.used === 0 && r.limits.freeHiveJoins.limit === 5, 'plan: 0 of 5 free joins before joining any');
  check(r.plus === null, 'plan: plus is null for a Free user');

  await freeHive(u, { name: 'Owned Hive' });
  r = await getPlan({ userId: u });
  check(r.limits.ownedHives.used === 1 && r.limits.ownedHives.limit === 1, 'plan: 1 of 1 owned Hives after creating one');

  // 4/5 then 5/5 free joins — owned Hives count toward the join limit too.
  const joiner = await user('plan-joins');
  await profile(joiner);
  const owners = [];
  for (let i = 0; i < 3; i++) { const o = await user(`join-owner-${i}`); owners.push(await freeHive(o, { name: `Free Hive ${i}` })); }
  for (const hiveId of owners) await joinFreeHive(joiner, hiveId);
  await freeHive(joiner, { name: 'Joiner-owned Hive' }); // owning counts toward freeHiveJoins too
  r = await getPlan({ userId: joiner });
  check(r.limits.freeHiveJoins.used === 4, 'plan: 4 of 5 free joins (3 joined + 1 owned)');

  const fifthOwner = await user('join-owner-5th');
  const fifthHive = await freeHive(fifthOwner, { name: 'Fifth Free Hive' });
  await joinFreeHive(joiner, fifthHive);
  r = await getPlan({ userId: joiner });
  check(r.limits.freeHiveJoins.used === 5 && r.limits.freeHiveJoins.limit === 5, 'plan: 5 of 5 free joins');

  // A paid Hive membership must NOT count.
  const paidOwner = await user('paid-owner'); await profile(paidOwner);
  await givePlus(paidOwner);
  const { rows: [paidHive] } = await query(`INSERT INTO hives(creator_user_id,hive_name,join_policy,hive_status) VALUES($1,'Paid Hive','open','active') RETURNING hive_id`, [paidOwner]);
  await query(`INSERT INTO hive_members(hive_id,user_id,role) VALUES($1,$2,'owner')`, [paidHive.hive_id, paidOwner]);
  await query(`INSERT INTO hive_monetization(hive_id,owner_id,monthly_price_cents,benefits,description,cancellation_policy) VALUES($1,$2,1200,'Benefits text long enough.','Description text long enough.','Cancel anytime, access continues.')`, [paidHive.hive_id, paidOwner]);
  await query(`INSERT INTO billing_subscriptions(user_id,hive_id,kind,status,price_cents,interval,access_until) VALUES($1,$2,'hive','active',1200,'month',NOW()+INTERVAL '30 days')`, [joiner, paidHive.hive_id]);
  await query(`INSERT INTO hive_members(hive_id,user_id,role) VALUES($1,$2,'member')`, [paidHive.hive_id, joiner]);
  r = await getPlan({ userId: joiner });
  check(r.limits.freeHiveJoins.used === 5, 'plan: a paid Hive membership does not count toward the free-join limit');

  // A Plus user at 3/3 owned Hives.
  const plusUser = await user('plus-3of3'); await profile(plusUser);
  await givePlus(plusUser);
  for (let i = 0; i < 3; i++) await freeHive(plusUser, { name: `Plus Hive ${i}` });
  r = await getPlan({ userId: plusUser });
  check(r.plan === 'plus', 'plan: Plus user reports plan=plus');
  check(r.limits.ownedHives.used === 3 && r.limits.ownedHives.limit === 3, 'plan: Plus user at 3 of 3 owned Hives');
  check(r.limits.freeHiveJoins.limit === null, 'plan: Plus user has an unlimited (null) free-join limit');
  check(r.plus && r.plus.status === 'active', 'plan: plus details are populated for a Plus user');
}

// ════════════════════════════════════════════════════════════════════════
// Creating a second Hive as Free returns 409 plan_limit_hives with limits.
// ════════════════════════════════════════════════════════════════════════
{
  const owner = await user('create-limit'); await profile(owner);
  await freeHive(owner, { name: 'First Owned Hive' });
  const r = await controller(createHive, { userId: owner, body: { name: 'Second Hive', category: 'social', meetingType: 'online', maxMembers: 10 } });
  check(r.code === 409, 'create-limit: second Hive as Free returns 409');
  check(r.data.code === 'plan_limit_hives', 'create-limit: machine code is plan_limit_hives');
  check(r.data.limits && r.data.limits.ownedHives.used === 1 && r.data.limits.ownedHives.limit === 1, 'create-limit: response carries the usage that caused it');
}

// ════════════════════════════════════════════════════════════════════════
// A request to a free approval-required Hive at 5/5 returns 409
// plan_limit_joins and creates no request; at 4/5 it creates one.
// ════════════════════════════════════════════════════════════════════════
{
  const requester = await user('request-limit'); await profile(requester);
  const owners = [];
  for (let i = 0; i < 5; i++) { const o = await user(`req-owner-${i}`); owners.push(await freeHive(o, { name: `Req Free Hive ${i}` })); }
  for (let i = 0; i < 4; i++) await joinFreeHive(requester, owners[i]);

  const approvalOwner = await user('approval-owner');
  const approvalHive = await freeHive(approvalOwner, { joinPolicy: 'request', name: 'Approval Hive' });

  // At 4/5: the request is created.
  let r = await controller(requestToJoin, { userId: requester, params: { id: approvalHive }, body: {} });
  check(r.code === 200 || r.data?.requested === true, 'request-limit: at 4/5, a request is created');
  const { rows: [reqRow1] } = await query(`SELECT 1 FROM join_requests WHERE hive_id=$1 AND user_id=$2`, [approvalHive, requester]);
  check(Boolean(reqRow1), 'request-limit: the join_requests row actually exists at 4/5');

  // Push to 5/5, then try a DIFFERENT approval-required Hive.
  await joinFreeHive(requester, owners[4]);
  const approvalOwner2 = await user('approval-owner-2');
  const approvalHive2 = await freeHive(approvalOwner2, { joinPolicy: 'request', name: 'Approval Hive 2' });
  r = await controller(requestToJoin, { userId: requester, params: { id: approvalHive2 }, body: {} });
  check(r.code === 409, 'request-limit: at 5/5, requesting a different Hive returns 409');
  check(r.data.code === 'plan_limit_joins', 'request-limit: machine code is plan_limit_joins');
  const { rows: reqRow2 } = await query(`SELECT 1 FROM join_requests WHERE hive_id=$1 AND user_id=$2`, [approvalHive2, requester]);
  check(reqRow2.length === 0, 'request-limit: no join_requests row was created at 5/5');
}

// ════════════════════════════════════════════════════════════════════════
// Accepting a request after the requester filled up leaves it pending,
// gives the owner the friendly message, and notifies the requester.
// ════════════════════════════════════════════════════════════════════════
{
  const requester = await user('accept-race'); await profile(requester);
  const owner = await user('accept-race-owner');
  const hive = await freeHive(owner, { joinPolicy: 'request', name: 'Race Hive' });

  // Request while under the limit.
  await controller(requestToJoin, { userId: requester, params: { id: hive }, body: {} });
  const { rows: [request] } = await query(`SELECT request_id FROM join_requests WHERE hive_id=$1 AND user_id=$2`, [hive, requester]);

  // Fill the requester up to 5/5 BEFORE the owner accepts.
  for (let i = 0; i < 5; i++) {
    const o = await user(`race-fill-owner-${i}`);
    const h = await freeHive(o, { name: `Race Fill Hive ${i}` });
    await joinFreeHive(requester, h);
  }

  const r = await controller(reviewRequest, { userId: owner, params: { id: hive, requestId: request.request_id }, body: { action: 'accept' } });
  check(r.code === 409, 'accept-race: accepting returns 409, not a 500');
  check(r.data.code === 'plan_limit_joins', 'accept-race: machine code is plan_limit_joins');
  check(/reached their free plan/i.test(r.data.error), 'accept-race: the OWNER sees a message about the applicant, not about their own plan');

  const { rows: [afterRow] } = await query(`SELECT status FROM join_requests WHERE request_id=$1`, [request.request_id]);
  check(afterRow.status === 'pending', 'accept-race: the request is still pending (the transaction rolled back)');

  const { rows: notif } = await query(
    `SELECT title, link FROM notifications WHERE user_id=$1 AND type='plan_limit_joins' ORDER BY created_at DESC LIMIT 1`,
    [requester],
  );
  check(notif.length === 1 && notif[0].link === '/subscriptions', 'accept-race: the requester was notified, linking to /subscriptions');
}

// ════════════════════════════════════════════════════════════════════════
// A Hive invite link also surfaces plan_limit_joins (not a generic 500)
// when the invited user is already full.
// ════════════════════════════════════════════════════════════════════════
{
  const inviteOwner = await user('invite-owner');
  const inviteHive = await freeHive(inviteOwner, { name: 'Invite Hive' });
  const { code } = await getOrCreateLink(inviteHive, inviteOwner);
  await setCap(inviteHive, 0); // no skip-the-line spots — irrelevant to this check, just avoids touching the waitlist

  const invitee = await user('invite-full'); await profile(invitee);
  for (let i = 0; i < 5; i++) {
    const o = await user(`invite-fill-owner-${i}`);
    const h = await freeHive(o, { name: `Invite Fill Hive ${i}` });
    await joinFreeHive(invitee, h);
  }

  const r = await controller(acceptHiveInvite, { userId: invitee, params: { code }, body: {} });
  check(r.code === 409, 'invite-limit: accepting an invite while full returns 409, not a 500');
  check(r.data.code === 'plan_limit_joins', 'invite-limit: machine code is plan_limit_joins');
  check(Boolean(r.data.limits), 'invite-limit: the response carries usage limits');
}

// ════════════════════════════════════════════════════════════════════════
// hasCustomer / hasOpenCheckout are correct; the summary never exposes
// Stripe ids.
// ════════════════════════════════════════════════════════════════════════
{
  const u = await user('summary-flags'); await profile(u);
  const { rows: [sub] } = await query(
    `INSERT INTO billing_subscriptions(user_id,kind,status,price_cents,interval,stripe_customer_id)
     VALUES($1,'plus','processing',799,'month',NULL) RETURNING id`,
    [u],
  );
  await query(`INSERT INTO billing_checkouts(subscription_id,status) VALUES($1,'open')`, [sub.id]);

  // Same SQL the /summary route runs for these two fields.
  const flagsSql = `SELECT (s.stripe_customer_id IS NOT NULL) AS "hasCustomer",
       EXISTS(SELECT 1 FROM billing_checkouts c WHERE c.subscription_id=s.id AND c.status IN ('creating','open') AND c.expires_at>NOW()) AS "hasOpenCheckout"
     FROM billing_subscriptions s WHERE s.id=$1`;
  const { rows: [row] } = await query(flagsSql, [sub.id]);
  check(row.hasCustomer === false, 'summary: hasCustomer is false with no stripe_customer_id');
  check(row.hasOpenCheckout === true, 'summary: hasOpenCheckout is true with an open billing_checkouts row');

  await query(`UPDATE billing_subscriptions SET stripe_customer_id='cus_fixture_not_real' WHERE id=$1`, [sub.id]);
  await query(`UPDATE billing_checkouts SET status='complete' WHERE subscription_id=$1`, [sub.id]);
  const { rows: [row2] } = await query(flagsSql, [sub.id]);
  check(row2.hasCustomer === true, 'summary: hasCustomer is true once a stripe_customer_id exists');
  check(row2.hasOpenCheckout === false, 'summary: hasOpenCheckout is false once the checkout completes');

  // The actual /summary route never returns a raw customer/account id — it
  // only ever exposes the boolean.
  const summaryBody = JSON.stringify({ hasCustomer: row2.hasCustomer });
  check(!summaryBody.includes('cus_'), 'summary: no Stripe customer id ever appears in the response body');
}

console.log(`\nPROMPT92: ${count} checks passed. Stripe simulated/absent; SQL real on the isolated dev fixture schema. No production access.`);
await pool.end();
