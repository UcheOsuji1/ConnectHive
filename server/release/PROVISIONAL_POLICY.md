# Provisional launch policy - owner decisions recorded

Version: `2026-11-08-provisional-1`. Status: **PROVISIONAL; legal, tax and final
production-release approval pending.** No professional review is claimed.

Implemented configuration/helpers: `server/src/lib/launchPolicy.js`, re-exported
by the existing billingPolicy module. Nothing in these helpers authorizes a refund,
changes access, contacts Stripe or enables live billing.

| Area | Owner's provisional decision |
| --- | --- |
| Initial monthly Plus refund | Full-refund requests accepted for review within seven days of verified initial payment |
| Initial annual Plus refund | Full-refund requests accepted for review within fourteen days of verified initial payment |
| Accidental renewal | Requests within 48 hours eligible for review; not the initial-purchase window |
| Exceptions | Duplicate charges, unauthorized transactions, significant service failures, legal requirements; outside-window requests are reviewable, not automatically denied |
| Partial Plus refund | Case-by-case approval |
| Cancellation | Anytime request; stop future recurrence and retain paid-period access unless a successful full refund revokes it |
| Ordinary Paid Hive refund | Owner handles request, with platform oversight |
| Platform intervention | Fraud, service non-delivery, disputes, policy violations, legally required refunds |
| Full approved Hive refund | Return the full actual 10% application fee |
| Partial approved Hive refund | Return the proportional actual application fee |
| Costs | Processing costs, dispute fees and merchant liabilities recorded separately; not presumed reimbursed |
| Launch scope | USD, United States customers; verified U.S.-based Connect sellers only |

Engineering boundary convention: elapsed UTC hours from the verified payment,
inclusive deadline (seven/fourteen days or 48 hours); no browser timezone or DST
adjustment. No new legal right or refund entitlement is invented by that timing
convention. Evidence classification must come from trusted invoice/payment reads:
a renewal cannot be mislabeled initial, and a profile date is not payment proof.
Unverified payment returns a verification-required assessment. Every assessment
requires review and returns `refundAuthorized: false`; no refund-execution endpoint
was added. This does not broaden ordinary Hive refund eligibility beyond the
owner's disclosed policy and applicable rights.

Fee calculation uses actual original gross/application-fee cents and cumulative
verified customer-refund cents. Round cumulative proportional fee to nearest cent;
full refund returns the exact remaining fee. Existing fee reversals are subtracted,
so split/repeated/delayed assessments cannot multiply rounding. Over-reversal is
flagged for reconciliation, never used to invent a negative refund. Per-charge
serialization and Stripe idempotency remain necessary at any future execution
boundary; pure calculations alone do not serialize money operations.

U.S.-only eligibility rejects missing/foreign billing countries, unverified U.S.
sellers and non-USD currency. Live Checkout requires a billing address and cards;
pre-payment blocking is enforced by externally configured Radar rules on each
collecting account. The backend requires a current staff-recorded verification of
those controls before purchasing/publication, and rejects missing/foreign paid
country evidence before access activation. Direct-charge accounts use their own
rules, not the platform's. See README.md for the exact rule and verification action.
An attestation is not automated Radar inspection or a guarantee of residency;
controls must be configured/maintained during the approved release. No live rule,
account or payment has been configured here. No IP/profile assertion is used.

## Responsibilities and genuine remaining owner actions

- Owner: provisional business choices are now recorded; final launch approval is
  still required after professional and engineering gates.
- Qualified U.S. business/privacy attorney, then owner: merchant liability,
  refund/cancellation wording, Terms, consent, privacy and financial retention.
- Qualified CPA/tax adviser, then owner: tax/reporting and launch obligations.
- Engineering: implementation/tests; live-mode boundary enforcement, approved
  jurisdiction checks, consent/receipt integration and deployment validation.

The existing three-day renewal grace and tested access/refund mechanics remain
unchanged. Published Terms/consent are not replaced with this provisional document
or represented as attorney-approved. Actual fees and access continue to reconcile
from real verified objects, not the requested policy outcome.

Natural retry exhaustion remains a documented real-acceptance gap. Owner may
approve one separately bounded automated fixture or explicitly accept the stated
risk/reduced scope; no additional payment is authorized by these policy decisions.
No manual card entry is requested. Secure production account/hosting access,
professional approvals and explicit release authorization remain pending.

## Verification

All 26 non-financial regression groups PASS: 313 existing server/offline checks,
seven release guards, 58 new policy checks, 84 billing UI checks in each of three
browsers, and 27 sanitization checks: **657 checks total**. Client build PASS;
client/server audits zero vulnerabilities. New policy checks include exact
refund-window boundaries, exceptions, cumulative fee rounding/replays, amount
validation, missing/non-US geography, retained cancellation access and full-refund
revocation. SQL/security/lifecycle checks retain their existing isolated scope;
no new Stripe-origin financial acceptance is claimed.

Machine results: provisional-policy-validation.json. Raw logs are ignored under
server/sandbox.local/regressions and release. No payment, refund, protected-record
change, shared migration, live activation, deployment or push was performed.

Live-capable integration now replaces the earlier test-only engineering gate.
Activation remains disabled until the exact live identities, namespace, catalog,
country controls and approval references pass preflight; no live access occurred.

Current release engineering validation supersedes the historical check count above:
see [release checklist](README.md) and live-release-validation.json. Approved live
configuration is implemented but remains inactive. External country-blocking
controls, professional approvals and explicit release authorization are required.
