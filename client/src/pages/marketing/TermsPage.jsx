import { Link } from 'react-router-dom';
import usePageMeta from '../../hooks/usePageMeta';

export default function TermsPage() {
  usePageMeta('Terms of Service', 'TrueHive\'s terms of service: the rules governing your use of the platform.');

  return (
    <>
      <section className="section">
        <div className="container" style={{ maxWidth: '760px' }}>
          <span className="label">Terms of Service</span>
          <h1 className="section-heading" style={{ fontSize: 'clamp(1.8rem, 3vw, 2.4rem)' }}>Terms of Service</h1>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-light)', marginBottom: '40px' }}>
            Last updated: November 2026
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '40px' }}>

            <div>
              <h2 style={{ fontSize: '1.3rem', marginBottom: '12px' }}>1. Acceptance</h2>
              <p>TrueHive is operated by True Hive LLC, a California limited liability company ("TrueHive," "we," or "us"). By creating an account or using TrueHive, you agree to these terms. If you do not agree, do not use the platform.</p>
            </div>

            <div>
              <h2 style={{ fontSize: '1.3rem', marginBottom: '12px' }}>2. Your account</h2>
              <p style={{ marginBottom: '12px' }}>You are responsible for maintaining the security of your account. Do not share your credentials with others.</p>
              <p>You must be 18 years of age or older to use TrueHive. By creating an account, you represent that you meet this requirement.</p>
            </div>

            <div>
              <h2 style={{ fontSize: '1.3rem', marginBottom: '12px' }}>3. Acceptable use</h2>
              <p style={{ marginBottom: '12px' }}>You agree not to use TrueHive to:</p>
              <ul style={{ paddingLeft: '20px', display: 'flex', flexDirection: 'column', gap: '8px', color: 'var(--text-muted)' }}>
                <li>Harass, threaten, or abuse other members</li>
                <li>Post content that is defamatory, fraudulent, or illegal</li>
                <li>Scrape, automate, or otherwise access the platform in ways not authorized by these terms</li>
                <li>Impersonate other people or entities</li>
                <li>Attempt to circumvent the platform's access controls or security measures</li>
              </ul>
            </div>

            <div>
              <h2 style={{ fontSize: '1.3rem', marginBottom: '12px' }}>4. Content you create</h2>
              <p style={{ marginBottom: '12px' }}>You retain ownership of the content you post to TrueHive. By posting, you grant TrueHive a non-exclusive license to display that content to other members as part of operating the platform.</p>
              <p>You are responsible for the content you post. TrueHive does not pre-screen content but reserves the right to remove content that violates these terms.</p>
            </div>

            <div>
              <h2 style={{ fontSize: '1.3rem', marginBottom: '12px' }}>5. Hive communities</h2>
              <p>Hive owners are responsible for the communities they create and moderate. TrueHive is not a party to disputes between members within a Hive and is not responsible for the conduct of Hive owners or members.</p>
            </div>

            <div>
              <h2 style={{ fontSize: '1.3rem', marginBottom: '12px' }}>6. Termination</h2>
              <p>TrueHive may suspend or terminate accounts that violate these terms. You may request account deletion from Account Settings after canceling future renewals and resolving applicable paid Hive obligations. Deletion takes effect immediately — your access ends right away — but the account itself is held for 30 days before permanent removal, so logging back in during that window cancels the deletion and restores it. Questions about deletion: <a href="mailto:hello@truehive.app" style={{ color: 'var(--gold-dark)' }}>hello@truehive.app</a>.</p>
            </div>

            <div>
              <h2 style={{ fontSize: '1.3rem', marginBottom: '12px' }}>7. Disclaimer and limitation of liability</h2>
              <p style={{ marginBottom: '12px' }}>TrueHive is provided "as is" without warranty of any kind. We do not guarantee uninterrupted access or error-free operation.</p>
              <p>To the maximum extent permitted by applicable law, TrueHive shall not be liable for indirect, incidental, or consequential damages arising from your use of the platform.</p>
            </div>

            <div>
              <h2 style={{ fontSize: '1.3rem', marginBottom: '12px' }}>8. Changes to these terms</h2>
              <p>We may update these terms. Material changes will be communicated via the email associated with your account.</p>
            </div>

            <div>
              <h2 style={{ fontSize: '1.3rem', marginBottom: '12px' }}>9. Contact</h2>
              <p>Questions about these terms: <a href="mailto:hello@truehive.app" style={{ color: 'var(--gold-dark)' }}>hello@truehive.app</a></p>
            </div>

          </div>
        </div>
      </section>

      <section className="section"><div className="container" style={{ maxWidth: 800 }}>
        <h2>Proposed subscription and paid membership terms</h2>
        <p><strong>Draft for legal review before live billing activation.</strong> The following billing provisions have not been legally approved.</p>
        <p>TrueHive Plus ($7.99 monthly or $69.99 annually) and paid Hive memberships are distinct subscriptions. Paid Hive members do not need Plus. Plus renews at the chosen interval; paid Hive memberships renew monthly at the price disclosed before Checkout until canceled.</p>
        <p><strong>Free trial.</strong> TrueHive Plus may offer a 7-day free trial, limited to one trial per account. A payment card is collected at checkout; no charge occurs during the trial. Cancel before the trial ends in Billing &amp; Subscriptions and you will not be charged. If not canceled, the first charge occurs when the trial ends, at the price and interval selected at checkout.</p>
        <p>Cancel in Account &amp; Settings before renewal to stop future billing. Cancellation normally takes effect at the end of the paid period, with access retained through the paid-through date. Failed renewals retain previously paid access with a three-day grace period. Refunds, moderation decisions, or other applicable policies may change access.</p>
        <p>Hive owners provide their own ongoing benefits and are responsible for member-facing obligations and handling refund requests, subject to applicable law and Stripe/platform procedures. Members can contact the owner through the Hive’s About page. TrueHive retains a 10% platform fee on paid Hive subscription revenue. Processing fees are separate; refunds, disputes, chargebacks, and payout adjustments may reduce owner proceeds. Estimated proceeds are not guaranteed payouts.</p>
        <p>Payment and financial audit records may be retained after account deletion for applicable legal, tax, dispute, and fraud-prevention obligations. Final retention periods and notices require legal review. Owner identification and responsible-operator disclosures must be verified before live publication.</p>
        <p>Closing a paid Hive disables new subscriptions and cancels future renewals while preserving each member’s paid-through access and historical billing records. Owners must resolve outstanding subscriptions, refunds, disputes, and payouts before account deletion. Safety and fraud restrictions may require separate access and refund review. Financial responsibility depends on the Stripe Connect account and charge configuration; these terms do not disclaim obligations imposed by law.</p>
      </div></section>
      <section className="final-cta">
        <div className="container">
          <h2>Questions about these terms?</h2>
          <p className="section-sub">Email us. We're a small team and we respond personally.</p>
          <div className="final-cta-btns">
            <a href="mailto:hello@truehive.app?subject=Terms question" className="btn btn-primary btn-lg">Contact us</a>
            <Link to="/privacy" className="btn btn-ghost-light btn-lg">Privacy Policy</Link>
          </div>
        </div>
      </section>
    </>
  );
}
