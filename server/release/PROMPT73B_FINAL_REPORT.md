# Prompt 73B — final report: live billing release

**Status: RELEASED. Live purchasing is on.** TrueHive Plus was bought on a real
card in production and is active. Paid Hive purchases are live in code but not
yet available, because no seller account has passed its country-control review.

The owner chose to launch before the professional reviews were done:
**attorney review, CPA review and attorney-approved published Terms are still
pending**, and **alerts aren't configured yet**. Both are listed under Open items.

Date: November 26, 2026 (Pacific). Release policy version: `2026-11-08-provisional-1`.
Released commit: `4c6a899`.

## Outcome

| Item | Result |
| --- | --- |
| Part 4 (release execution, [README](README.md) steps 1–8) | Done |
| Backup | Neon branch `pre-billing-live-2026-11-25`, created from production at about 5:40 PM PT on Nov 25, just before the `4c6a899` deploy. Auto-delete is off. **The restore has not been test-verified.** |
| Migration | The Render deploy log for `4c6a899` shows `✓ APPLY 013_live_billing_environment.sql` and `Live namespace bound; purchases remain controlled independently.` |
| Live catalog | Product `truehive_plus_live_v1` with a $7.99 monthly price and a $69.99 annual price. The price IDs are in Render env `STRIPE_PLUS_MONTHLY_PRICE_ID` / `STRIPE_PLUS_ANNUAL_PRICE_ID`. |
| Webhooks | Platform → `https://api.truehive.app/api/billing/webhooks/platform`; Connect → `https://api.truehive.app/api/billing/webhooks/connect`. Both use Snapshot payloads, API version `2025-02-24.acacia`, 19 events (the set listed in [stripe-catalog-plan.json](stripe-catalog-plan.json)). |
| Radar (platform) | Plus plan. Block rule "Block non-US billing address" at 100%. Platform controls for direct charges set to "Both", and renewals are screened. |
| Platform country control | Recorded 2026-11-26 at about 00:35 PT via `POST /api/billing/admin/country-controls/:accountId` (control version `us-billing-country-block-v1`). **Expires around Dec 26, 2026.** |
| Billing worker | `connecthive-billing-worker`, a separate Render background worker, live. |
| Preflight (`prepare-live.mjs --execute --check`) | **PASS**, after the platform country control was recorded |
| `BILLING_PURCHASES_ENABLED` | `1`, deployed on the API |
| Deploy approval cleared | `BILLING_DEPLOY_APPROVED=0` and `BILLING_RELEASE_EXPIRES_AT` removed. The Pre-Deploy Command is back to `npm run db:migrate && npm run db:backfill-coords`. The runtime policy, legal, tax, retry and backup references were kept. |
| Live smoke test | TrueHive Plus monthly, **$7.99**, bought on the owner's own account. Shows **Active, paid through Dec 26, 2026**. It will be **kept**: it's the owner's own subscription and won't be refunded. |
| Production API health | 200 three times, 10 s apart (2026-11-27 01:00–01:01 UTC) |
| Billing routes signed out | `GET /api/billing/summary` → 401 (deployed and auth-gated) |

All rows except the last two were reported by the owner from the Render, Neon
and Stripe dashboards. The last two were checked from this repo without signing
in.

What the smoke test proves: Plus only shows Active with a paid-through date after
the signed Stripe events and reconciliation run. So this one purchase exercised
the full live path end to end: live Checkout through the Radar rule, the platform
webhook, the worker, entitlement and the paid-through date. That covers the live
catalog's $7.99 monthly price, the platform country control and the
purchases-enabled gate. It doesn't cover the annual price, the Connect webhook
or Paid Hive direct charges.

## What shipped (engineering, from earlier parts)

- Live billing environment and release guard: `billingMode.js`,
  `billingRuntime.js`, `billingAvailability.js`. The runtime checks the database
  schema, the Stripe account and balance mode, and a durable single-platform
  database binding before taking payments.
- Migration 013 (`013_live_billing_environment.sql`): the live-environment and
  country-control tables, mode-enforced inbox and consent evidence columns. It
  doesn't adopt sandbox records and doesn't erase financial history.
- Launch policy (`launchPolicy.js`, [PROVISIONAL_POLICY.md](PROVISIONAL_POLICY.md)):
  USD and U.S. customers only, and verified U.S. sellers only. Refund windows:
  7 days monthly, 14 days annual, 48 hours for an accidental renewal. The 10%
  Hive fee is returned in full or in proportion on an approved refund.
- Pre-release validation (Nov 9): 28 regression groups, **706 checks PASS**,
  including 84 billing UI checks in each of Chromium, Firefox and WebKit.
  Client build PASS; both dependency audits had zero vulnerabilities. Details:
  [live-release-validation.json](live-release-validation.json).

## Open items

1. **Attorney review, CPA review and attorney-approved published Terms are
   pending.** The owner made a provisional decision to launch without them. The
   README's step 5 gate (publish attorney-approved legal text before any paid
   Checkout) was therefore not met. The live Terms are the owner's provisional
   text, not text an attorney has approved. Get the reviews done and publish the
   approved Terms.
2. **Alerts aren't configured.** Set them up for worker heartbeat > 120 s,
   quarantine, unknown dispute balances, and cancellation backlog > 5 minutes.
   Until then, a stalled worker or a stuck cancellation will only show up if
   someone looks. No failover or alert-delivery drill has been performed.
3. **The country-control review expires around Dec 26, 2026** (30 days after it
   was recorded at 00:35 PT on Nov 26). If it lapses, new purchases stop
   automatically; existing subscriptions keep working. Re-verify the Radar rule
   and re-record the control before then. Set a reminder for about Dec 22.
4. **The backup restore hasn't been tested.** The branch
   `pre-billing-live-2026-11-25` exists, but no one has proved a restore from it
   works. Rehearse one on a separate recovery database.
5. **Paid Hives:** each connected seller account needs its own Radar Block rule
   and its own country-control record before its Hive can sell. Today only the
   platform account has one.
6. **Natural retry exhaustion** is still an untested real-world path. Its
   accepted-risk disposition is held in `BILLING_RETRY_DISPOSITION_REFERENCE`.
7. **Smoke-test subscription:** kept on purpose. It renews for $7.99 on
   Dec 26, 2026. That renewal will be the first real off-session charge through
   the Radar rule and the renewal webhooks, so check it went through cleanly.

## Repo status updated

`README.md` and the release JSON files used to say "not deployed / not
activated". Each JSON now opens with a `releaseStatus` block pointing at this
report, and the catalog plan and migrations manifest are marked executed/applied.
The rest of each JSON file is the Nov 8–9 pre-release record, left exactly as it
was verified.

## Rollback (unchanged)

Set `BILLING_PURCHASES_ENABLED=0` to pause **new** purchases. Leave live
processing, webhook secrets, the worker and reconciliation running for existing
subscriptions. Never restore an old database over live Stripe transactions, and
never roll back to the old test-only handler. Database recovery starts from
branch `pre-billing-live-2026-11-25`, needs separate approval, and isn't a money
reversal. Full procedure: [README.md](README.md#rollback).
