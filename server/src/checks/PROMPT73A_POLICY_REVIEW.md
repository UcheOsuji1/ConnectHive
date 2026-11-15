# Prompt 73A: business and professional review packet

> November 8 update: owner provisional launch decisions are implemented in
> `src/lib/launchPolicy.js` and documented in `../../release/PROVISIONAL_POLICY.md`.
> Refund windows, proportional fee reversals and U.S.-only scope are provisionally
> decided; legal/tax review and final owner release approval remain pending. The
> original decision register below is historical, not a claim those choices are
> still unanswered or professionally approved.


17 October 2026. **Draft; no legal/tax/business approval claimed.**
Read with `PROMPT73A_STRIPE_ADR.md` and the original Subscription and Paid Hive Plan.
The Terms page remains explicitly draft; consent-policy version is unchanged.

## Rules preserved and proposed disclosures

Approved product prices are Plus $7.99/month or $69.99/year; Free $0. Paid Hive
prices are owner-configured monthly USD amounts with ongoing benefits. Plus is
separate from paid Hive membership; members need no Plus. Monetization requires
Plus, current Stripe verification and staff approval. Quotas remain one/three
created active Hives and five/unlimited free memberships for Free/Plus. Paid
memberships consume no free slots. Paid admission follows verified payment.

Before paid-Hive Checkout show the actual operator, recurring amount, monthly
renewal, ongoing benefits, owner cancellation terms, cancellation in Settings →
Billing & Subscriptions, paid-through access and owner refund responsibility.
The offer now includes the owner's profile name; staff must verify this reflects
the contracting operator, including business identity and contact information.
Never call a return redirect proof of payment. The activation screen waits for
verified server state. Cancellation stops future renewals after Stripe confirms;
access normally continues to paid-through. A saved but unconfirmed cancellation
is explicitly pending and retried. Full current-period refunds revoke refunded
access; partial refunds retain it. Disputes require review rather than automatic
irreversible revocation.

Draft Terms now clarify recorded refund requests, owner responses and Stripe
processing, escalation through platform reports/support, statutory consumer
rights, and retention/account-deletion review. Account deletion cannot erase
financial obligations. A response in TrueHive neither sends money nor waives
rights. Retention periods, lawful basis, contact channel and escalation deadlines
require approval before the draft is published as binding text.

## Decision register

All recommendations below are **pending**, unless expressly marked existing.

| Decision / approver | Recommended default and reason | Alternatives / consequences |
| --- | --- | --- |
| Charge model / business + finance + Stripe | Retain Standard/direct charges for independent owner benefits and Dashboard refunds. | Destination or separate transfers need redesigned reconciliation and loss operations. |
| Merchant/operator / counsel + business | Identify paid-Hive owner as service operator; platform operates Plus. Verify actual contracts and presentation. | Platform merchant role changes consumer, tax and financial duties; labels alone cannot decide liability. |
| Geography / counsel + Stripe | Explicitly approved US pilot, subject to seller and customer eligibility validation. | International expansion needs tax/country/payment-method review; code currently has no approved country allowlist. |
| Costs / finance | Owner bears actual connected-account costs under agreement; platform bears its own costs. | Absorbing or subsidizing costs changes margins and disclosures. |
| Application-fee refunds / finance + counsel | Proportional return for approved service-failure refunds. | Retain/all-return policies need lawful disclosure and operational handling; no automatic promise currently made. |
| Grace/dunning / business + operations | Existing three-day past-due/unpaid access grace anchored to paid-through; canceled access receives no additional grace. | Longer grace increases unpaid access; shorter grace disrupts members. Confirm Stripe terminal collection action and retries separately. |
| Disputes / operations + counsel | Owner evidence, platform oversight and defined escalation deadline. | Platform-handled evidence needs access, staffing and liability agreement. No deadline silently invented. |
| Safety closure / trust & safety + counsel | Block new purchases immediately; preserve records; decide continued safe access and lawful refunds case by case. | Immediate access revocation versus paid-period access requires approved safety and refund workflow. Normal closure is period-end, not a substitute for emergency moderation. |
| Benefits / business + staff | Existing substantive ongoing benefits, clear descriptions and cancellation terms; staff reviews revisions. | One-time event purchases require a different product and refund contract. |
| Tax/reporting / tax professional | Determine obligations before enabling paid sales; approve registrations and seller data requirements. | A tax engine does not by itself discharge registration/reporting duties. |
| Plus refunds / support + counsel | Define platform support, review criteria, deadlines and statutory exceptions. | Owner Hive-refund workflow does not cover platform Plus refunds. |
| Retention/deletion / privacy counsel | Retain financial/audit records only for approved statutory/operational schedule with access controls. | Indefinite blanket retention or premature erasure both introduce risk; no duration is invented here. |

## Professional compliance checklist

Launch jurisdiction is not confirmed. California/US is a **review assumption**,
not a conclusion about every customer's applicable law.

- Counsel: recurring-billing disclosures, affirmative consent evidence, durable
  acknowledgments/receipts, online cancellation, reminders and material changes.
  Evaluate California's amended automatic-renewal requirements effective July
  2025 against both Plus and owner offerings. Current in-app acknowledgment alone
  is not certification that every required consent/notice has been implemented.
  [California Attorney General guidance](https://www.oag.ca.gov/news/press-releases/attorney-general-bonta-issues-consumer-alert-california%E2%80%99s-automatic-renewal-law).
- Counsel: federal ROSCA/FTC Act, state consumer law and marketplace/operator
  representations. The 2024 FTC negative-option rule was vacated; do not treat
  that rule as current law. Review the actual applicable obligations and the
  [FTC rule docket](https://www.ftc.gov/legal-library/browse/rules/negative-option-rule)
  and [2026 rulemaking notice](https://search.ftc.gov/news-events/news/press-releases/2026/03/ftc-seeks-public-comment-response-advance-notice-proposed-rulemaking-regarding-negative-option).
- Counsel: owner agreement, lawful refund terms, chargeback responsibilities,
  complaint escalation, safety suspensions and refunds for unavailable benefits.
  Confirm accessible customer contact and owner identity before publication.
- Tax professional: sales-tax treatment of memberships/services, marketplace
  facilitator duties, nexus, information reporting, invoices, non-US restrictions
  and whether Stripe Tax or other tooling is required.
- Privacy counsel/security: Stripe/platform data roles, disclosures, retention
  schedule, deletion exceptions and least-privilege staff financial access.
- Business + counsel: approve final Terms and notices; then deliberately bump
  consent version and verify acceptance, receipts and cancellation notices.
  Email delivery has not been tested in this task.

No contractual draft purports to eliminate statutory consumer rights, Stripe
agreement obligations, or all platform liability.
