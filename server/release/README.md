# Prompt 73 release checklist

**RELEASED 2026-11-26: deployed (`4c6a899`) and live purchases enabled.** See
[PROMPT73B_FINAL_REPORT.md](PROMPT73B_FINAL_REPORT.md) for the outcome and the
open items: attorney/CPA review and attorney-approved Terms are pending, alerts
aren't configured, and the country-control review expires around Dec 26, 2026.
The checklist below is kept as the release record and for re-runs.

## Required owner actions

- [ ] Obtain attorney review of merchant liability, final Terms/consent, privacy
  and retention; CPA/tax review of the U.S./USD launch; then approve the resulting
  policies. Existing provisional refund windows and fee-reversal choices are
  recorded and need not be decided again. Record approval references securely.
- [ ] Confirm the production Render API/worker, Vercel project, Neon endpoint,
  branch/database and live Stripe platform; provide authorized secure access.
  Complete Stripe business activation if outstanding. Do not paste credentials
  into chat. Confirm required Radar custom-rule capability/costs for each
  collecting account. Direct-charge sellers configure their own account's rules.
- [ ] Record disposition of the existing natural retry-exhaustion gap: accept its
  documented risk/reduced scope or separately authorize one automated fixture.
  Cleanup cancellation was not exhaustion. No further payment is requested or
  authorized by this checklist. BILLING_RETRY_DISPOSITION_REFERENCE is required.
- [ ] Explicitly authorize the coordinated production backup/migration, push,
  deployment and activation, conditional on the preflight below passing. Nothing
  in this packet grants that authorization.

## Approved release execution (engineering/operator)

1. Freeze the exact candidate and confirm auto-deploy controls before pushing main.
   Preserve the prior deployed commit and configuration. Vercel root `client`,
   build `npm run build`, output `dist`, `VITE_API_URL=https://api.truehive.app`;
   retain SPA rewrites. Render root `server`, Node >=22.12, build
   `npm ci --omit=dev`, API `npm start`, one worker `npm run billing:worker`.
   API uses `BILLING_WORKER_MODE=external`; worker shares the verified DB/Stripe
   environment. Do not import the template as duplicate Render services.
2. Apply `production.env.example` through secret managers, preserving existing
   auth/mail/storage settings. Live processing uses `BILLING_ENABLED=live`; keep
   **BILLING_PURCHASES_ENABLED=0** until activation. Require exact platform,
   Neon endpoint/branch/database, separate live signing secrets, pinned monthly/
   annual price IDs and legal/tax/owner/retry references. No sandbox data/IDs or
   keys may be copied to production. Runtime verifies DB public schema, Stripe
   account and balance mode, then a durable single-platform database binding.
3. Configure the two live HTTPS snapshot webhook destinations in
   stripe-catalog-plan.json, API version 2025-02-24.acacia, platform versus Connect
   scope, and store each secret securely. Confirm the live Connect platform and
   owner onboarding settings and approved receipt/renewal/failed-payment emails. No destination or live resource has been created
   here. With approved live credentials and short-lived release approval, run:
   `node release/prepare-live.mjs --execute --catalog --approved-release=2026-11-08-provisional-1`
   from `server`. It reuses/provisions only the $7.99/month and $69.99/year Plus
   catalog and prints safe IDs, never keys. Set the returned live price IDs.
4. Before any production schema write, retain a Neon recovery branch/restore point
   and encrypted custom-format pg_dump; record timestamp/LSN and migration ledger.
   Verify restoration on a separate authorized recovery database. Rehearse the
   exact migration files there, including historical 001-008 if actually pending.
   Set the verified backup and migration-approval references and release expiry
   (at most 24 hours). With BILLING_DEPLOY_APPROVED=1, Render pre-deploy runs
   `node release/predeploy.mjs`: guarded migration then explicit namespace binding.
   Migration 013 adds live environment/country-control tables, mode-enforced inbox
   and consent evidence columns. It neither adopts sandbox records nor erases
   financial history. Binding refuses a nonempty, previously unbound billing DB.
   Baseline DDL is transactional; numbered migrations retain per-file transactions;
   an advisory lock serializes migration runs. No shared/production migration ran.
5. Deploy the API/client and worker with purchases paused. Verify API health,
   worker heartbeat, durable retries, cancellation queue and reconciliation.
   Publish attorney-approved legal text before any paid Checkout; do not publish
   draft text as professionally approved. Existing authenticated consent and
   Stripe-required billing Terms consent apply; live Checkout records the accepted
   billing policy version/time before paid entitlement is granted.
6. Configure and verify this **Block**, not Review, Radar rule on the platform and
   every approved direct-charge connected account:
   `Block if is_missing(:billing_address_country:) OR :billing_address_country: != 'US'`
   Ensure allow rules/lists cannot bypass it and it covers initial and off-session
   renewal charges; verify with supported rule testing, not a new manual payment.
   Standard/full-Dashboard direct charges use the seller's rules, not the platform's.
   Disclose account-wide restrictions to the seller; do not enable an account
   that cannot maintain the required controls.
   Have authenticated verified staff record the control/evidence through
   `POST /api/billing/admin/country-controls/:accountId` with controlVersion
   `us-billing-country-block-v1`, blockNonUS/blockMissingCountry/noAllowRuleBypass/
   coversRenewals all true and a non-secret evidenceReference. This records external
   verification; it does not configure or inspect Radar automatically. Review is
   valid for 30 days; unreviewed/expired accounts cannot accept new purchases.
   Restrict live methods to cards; billing address is required. Signed/current
   payment reconciliation also rejects foreign/missing country evidence. No IP or
   profile location is treated as billing proof. Maintain the controls after launch.
7. Run `node release/prepare-live.mjs --execute --check --approved-release=2026-11-08-provisional-1`.
   It checks namespace/platform identity, pinned catalog, country controls, recent
   worker success, quarantine and overdue tasks without charging. Configure alerts
   on heartbeat >120 seconds, quarantine, unknown dispute balances and cancellation
   backlog >5 minutes. Clear only BILLING_DEPLOY_APPROVED/release expiry after release; retain the
   runtime policy/legal/tax/owner/retry references. No production
   failover or alert-delivery drill is claimed from local tests.
8. Only under the explicit activation approval and after all checks pass, set
   BILLING_PURCHASES_ENABLED=1 on the API. Confirm Plus/Paid Hive purchasing is
   visible only where available; verified U.S. live owners require Plus, Connect,
   country-control review and staff-approved offerings. The existing 10% fee and
   account/Hive-bound catalog reuse remain. Observe the first legitimate customer
   purchase and signed activation/accounting; no agent-created live charge is
   authorized or needed for this preparation.

## Rollback

Immediately pause NEW purchases using BILLING_PURCHASES_ENABLED=0. Keep live
processing, webhook secrets, worker and reconciliation enabled for existing paid
obligations. Loss of platform charge/payout eligibility pauses purchases without
stopping signed-event processing. Before any live charge, restore the recorded
previous application on compatible additive schema if needed. After live charges,
roll back only to a compatible LIVE-capable backend/worker, never the old test-only
handler. Do not restore an old database over new Stripe transactions or drop audit
history. Financial remediation requires separate authorization; schema rollback is
not a money reversal. Backup restoration requires separately approved recovery.

Configuration files: production.env.example, render-services.yaml.example,
vercel-settings.json, stripe-catalog-plan.json, migrations-manifest.json.
`prepare-live.mjs` without --execute is a credential-free plan. No release script
was executed against production. Live checks use mocks and isolated Neon dev SQL;
they do not certify actual live deployment or country-rule configuration.

References: [Radar country attributes](https://docs.stripe.com/radar/rules/supported-attributes),
[missing/allow-rule behavior](https://docs.stripe.com/radar/rules/reference),
[direct-charge Radar scope](https://docs.stripe.com/connect/radar),
[Render deploys](https://render.com/docs/deploys),
[Neon backup](https://neon.com/docs/manage/backup-pg-dump).

## Final local verification

November 9, 2026: all 28 non-financial regression groups PASS, **706 checks**
including 84 billing checks in each of Chromium, Firefox and WebKit. Client build
PASS (existing bundle-size warning); both dependency audits report zero
vulnerabilities. Live contracts use simulated Stripe objects with real SDK
signatures/local HTTP and isolated Neon dev SQL. They are not actual live
acceptance. Exact breakdown and hashes: live-release-validation.json.
No shared migration, protected financial-record mutation, new payment/refund,
production access, push, deployment or live activation occurred.

Superseded on 2026-11-26 by the production release: see
[PROMPT73B_FINAL_REPORT.md](PROMPT73B_FINAL_REPORT.md).
