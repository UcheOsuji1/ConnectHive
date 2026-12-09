import { Link } from 'react-router-dom';
import usePageMeta from '../../hooks/usePageMeta';

const EMAIL = 'hello@truehive.app';

function Mail({ subject }) {
  const href = subject
    ? `mailto:${EMAIL}?subject=${encodeURIComponent(subject)}`
    : `mailto:${EMAIL}`;
  return <a href={href} style={{ color: 'var(--gold-dark)' }}>{EMAIL}</a>;
}

function Section({ title, children }) {
  return (
    <div className="legal-section">
      <h2 style={{ fontSize: '1.3rem', marginBottom: '12px' }}>{title}</h2>
      {children}
    </div>
  );
}

function Sub({ children }) {
  return <h3 className="legal-subhead">{children}</h3>;
}

function LegalTable({ caption, columns, rows }) {
  return (
    <div className="legal-table-wrap" role="region" aria-label={caption} tabIndex={0}>
      <table className={columns.length > 2 ? 'legal-table legal-table--wide' : 'legal-table'}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>{columns.map((c) => <th key={c} scope="col">{c}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row[0]}>
              {row.map((cell, i) =>
                i === 0
                  ? <th key={i} scope="row">{cell}</th>
                  : <td key={i}>{cell}</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function List({ items }) {
  return (
    <ul className="legal-list">
      {items.map((item, i) => <li key={i}>{item}</li>)}
    </ul>
  );
}

/* ---------- Table data ---------- */

const DATA_YOU_GIVE = [
  ['Account data', 'Name, email address, a hashed password (we never store your password in plain text), date of birth, and whether you signed up through Google.'],
  ['Waitlist data', 'Your place in line, your general location, and the friends you invite with your referral link.'],
  ['Profile data', 'Display name, profile and cover photos, quote or bio, city or approximate location, interests, skills, roles you offer or seek, professional details, and links you add.'],
  ['Gender', 'If you choose to share it, your gender, kept private. We use it only to let you join Hives with a gender policy (for example, a women-only Hive). Other members don\u2019t see it.'],
  ['Content', 'Posts, comments, reactions, Hive chat messages, direct messages, photos and files you upload, Hive plans, tasks, documents and anything else you create.'],
  ['Hive activity', 'Hives you create, join, follow or request to join; join requests and the answers you give; roles and spots in Project Hives; invites you send or use.'],
  ['Identity verification', 'Information needed to confirm your identity and verify your email before you create a Hive.'],
  ['Purchase data', 'What you bought (TrueHive Plus or a paid Hive), the date, price, billing country and payment status. Card details go straight to Stripe; we don\u2019t store full card numbers. Hive owners who get paid give payout details to Stripe, not to us.'],
  ['Support data', 'Messages you send us, reports you submit about other members or content, and reports others submit about you.'],
];

const DATA_FROM_USE = [
  ['Usage data', 'Pages you visit, buttons you use, when you sign in, and the features you use, linked to an account ID rather than your email.'],
  ['Technical data', 'IP address, browser and device type, operating system, error reports and the time of each request.'],
  ['Location data', 'Your approximate location from your profile, or your device\u2019s precise location if you allow it, so we can show Hives within your chosen distance. You can turn device location off at any time.'],
  ['Matching scores and insights', 'Compatibility scores between you and Hives or other members, and the reasons behind them, calculated from your profile and activity.'],
  ['Connections', 'People you\u2019re connected to through shared Hives, and people and Hives you follow.'],
];

const PURPOSES = [
  ['Provide the Service', 'Create and maintain your account, run the waitlist and referrals, show your profile, run Hive chat, posts, DMs, connections and follows, send account emails (verification, password reset, notifications)', 'Performance of our contract with you'],
  ['Match you with Hives and people', 'Score how well you fit a Hive and other members, explain why, show Hives near you, help Project Hive owners find people with the skills they need', 'Performance of our contract; consent for precise location and gender'],
  ['Process payments', 'Charge for TrueHive Plus and paid Hives, run free trials, handle refunds and disputes, pay out Hive owners, limit payments to the countries we serve', 'Performance of our contract; legal obligations (tax and accounting)'],
  ['Keep TrueHive safe', 'Verify identity and email before Hive creation, enforce the 18+ age rule, review reports, block spam, fraud and abuse, protect accounts', 'Legitimate interest in member safety; legal obligations'],
  ['Improve the Service', 'Measure which pages and features are used, fix errors, test changes, improve the matching engine', 'Legitimate interest in improving TrueHive'],
  ['Communicate with you', 'Answer your questions, announce changes to this policy or our terms, and, if you opt in, send product news', 'Performance of our contract; consent for marketing'],
  ['Meet legal duties', 'Keep records, respond to lawful requests, and establish or defend legal claims', 'Legal obligations; legitimate interest'],
];

const PROVIDERS = [
  ['Vercel', 'Serves the TrueHive website', 'Visitor IP addresses and requests'],
  ['Render', 'Runs our API server', 'All data sent to the Service'],
  ['Neon', 'Hosts our database', 'Account, profile, Hive, content and message data'],
  ['Cloudinary', 'Stores uploaded photos and files', 'Photos and files you upload'],
  ['Resend', 'Sends account emails', 'Email address and email content'],
  ['Google', 'Optional Google sign-in; our business email', 'Name, email and profile photo if you use it; emails you send us'],
  ['Stripe', 'Payments, subscriptions, refunds and payouts to Hive owners', 'Payment, billing and payout data'],
  ['PostHog', 'Product analytics', 'Pages visited and buttons used, linked to an anonymous account ID'],
  ['Sentry', 'Error monitoring', 'Error reports and technical data, linked to an account ID'],
];

const RIGHTS = [
  ['Access and portability', 'Know what personal information we hold about you and get a copy', <>Email <Mail subject="Privacy request" /></>],
  ['Correction', 'Fix information that is wrong or incomplete', 'Edit your profile, or email us'],
  ['Deletion', 'Have your personal information deleted', 'Delete your account in settings, or email us'],
  ['Objection and restriction', 'Ask us to stop or limit certain uses of your data', 'Change your settings, or email us'],
  ['Withdraw consent', 'Take back consent you gave, such as for precise location, gender, SMS or marketing email', 'Change your settings or device permissions, reply STOP to texts, or use the unsubscribe link'],
  ['Opt out of sale or sharing', 'Stop the sale of your data or its use for targeted advertising', 'We don\u2019t sell or share your data this way, so there is nothing to opt out of'],
  ['Non-discrimination', 'Use your rights without being treated differently', 'Applies automatically'],
];

/* ---------- Page ---------- */

export default function PrivacyPage() {
  usePageMeta('Privacy Policy', 'TrueHive\u2019s privacy policy: what we collect, how we use and share it, and your rights.');

  return (
    <>
      <section className="section">
        <div className="container" style={{ maxWidth: '760px' }}>
          <span className="label">Privacy Policy</span>
          <h1 className="section-heading" style={{ fontSize: 'clamp(1.8rem, 3vw, 2.4rem)' }}>Privacy Policy</h1>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-light)', marginBottom: '40px' }}>
            Last updated: December 9, 2026
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '40px' }}>

            <Section title="1. Who we are">
              <p>TrueHive is operated by True Hive LLC, a California limited liability company (&ldquo;TrueHive,&rdquo; &ldquo;we,&rdquo; &ldquo;our&rdquo; or &ldquo;us&rdquo;). This Privacy Policy explains what personal information we collect, why we collect it, who we share it with, and the choices and rights you have.</p>
              <p>TrueHive helps people find and join purpose-based groups called Hives, for friendship, professional networking, travel, project collaboration, events and shared interests. We can&rsquo;t match you with the right Hives without some information about you, so we try to collect only what the service needs and to explain it plainly.</p>
              <p>True Hive LLC is the company responsible for your personal information (the &ldquo;data controller&rdquo; under laws such as the GDPR). We do not sell your personal information.</p>
            </Section>

            <Section title="2. Where this policy applies">
              <p>This policy covers the TrueHive website at truehive.app, our apps, emails and any other service we run under the TrueHive name (together, the &ldquo;Service&rdquo;). If a feature ever needs its own privacy notice, we&rsquo;ll show it to you, and that notice will apply to that feature.</p>
              <p>In this policy:</p>
              <List items={[
                <><strong>Personal information</strong> (or personal data) means information that identifies you or could reasonably be linked to you.</>,
                <><strong>Member</strong> means anyone with a TrueHive account, including people on the waitlist.</>,
                <><strong>Hive</strong> means a group on TrueHive. A <strong>Hive owner</strong> creates and runs a Hive; <strong>admins</strong> help manage it.</>,
                <><strong>Paid Hive</strong> means a Hive that charges members, and <strong>TrueHive Plus</strong> means our paid subscription.</>,
                <><strong>Service providers</strong> means companies that process personal information on our behalf to help us run the Service.</>,
              ]} />
            </Section>

            <Section title="3. Data we collect">
              <p>We collect data you give us, data created as you use the Service, and a small amount from other companies you choose to connect.</p>

              <Sub>Data you give us</Sub>
              <LegalTable caption="Data you give us" columns={['Category', 'What it includes']} rows={DATA_YOU_GIVE} />

              <Sub>Data created as you use the Service</Sub>
              <LegalTable caption="Data created as you use the Service" columns={['Category', 'What it includes']} rows={DATA_FROM_USE} />

              <Sub>Data from others</Sub>
              <List items={[
                <><strong>Google</strong>, if you sign in with Google: your name, email address and profile photo.</>,
                <><strong>Other members</strong>, when they invite you, report content involving you, or mention you.</>,
                <><strong>Stripe</strong>, about the status of payments, refunds and disputes.</>,
              ]} />

              <Sub>Cookies</Sub>
              <p>We use one essential cookie to keep you signed in. It is httpOnly, so scripts on the page can&rsquo;t read it. Our analytics provider (PostHog) stores an anonymous identifier in your browser to count visits and see which features are used. We do not use advertising cookies, and we don&rsquo;t show third-party ads.</p>
            </Section>

            <Section title="4. How and why we use your data">
              <p>We use your data to run TrueHive, match you with Hives and people, take payments, and keep members safe. Where the law (such as the GDPR) asks for a legal basis, it is listed beside each purpose.</p>
              <LegalTable caption="How and why we use your data" columns={['Purpose', 'Examples', 'Legal basis']} rows={PURPOSES} />
              <p><strong>Automated matching.</strong> Our matching engine ranks Hives and candidates using your profile and activity. It helps you and Hive owners decide, but it doesn&rsquo;t make the decision: Hive owners choose whom to accept, and you choose what to join. We may later use AI models from service providers to explain matches. If we do, we&rsquo;ll update this policy first, and those providers won&rsquo;t be allowed to train their own models on your data.</p>
              <p><strong>Sensitive information.</strong> We don&rsquo;t ask for sensitive information such as health, religion, sexual orientation or political views. If you choose to put it in your profile or content, it will be handled like the rest of that profile or content. Please share only what you&rsquo;re comfortable with.</p>
            </Section>

            <Section title="5. SMS and text messages">
              <p>We send text messages only if you give us a phone number and separately opt in. Opting in is never a condition of using TrueHive.</p>
              <List items={[
                'Messages are about your account and Hive activity, such as join request updates, plan reminders and security alerts.',
                'How often you get messages depends on your activity. Message and data rates may apply.',
                <>Reply <strong>STOP</strong> to any message, or turn off SMS in your settings, to stop. Reply <strong>HELP</strong> for help.</>,
                'We do not sell or share your phone number or your SMS consent with third parties or affiliates for their marketing.',
              ]} />
            </Section>

            <Section title="6. How we share data">
              <p>We share data with other members as the Service requires, with service providers who help us run TrueHive, and when the law requires it. We do not sell your personal information or share it for cross-context behavioral advertising.</p>

              <Sub>Other members</Sub>
              <List items={[
                'Your profile (name, photos, interests and other profile details) is visible to members of Hives you belong to, your connections, your followers and Hive owners reviewing your join request.',
                'Hive owners and admins see your compatibility scores, and the answers you give, when you ask to join their Hive.',
                'Messages in a Hive chat are visible to its active members. Direct messages are visible to the people in that conversation.',
                'Personal posts are visible to your followers and on your profile.',
                'Your email address, date of birth, gender and payment details are never shown to other members.',
                'If you report someone, or someone reports you, we may tell the reporter what action we took.',
              ]} />

              <Sub>Service providers</Sub>
              <p>Each provider gets only the data it needs for its job and may not use it for its own purposes.</p>
              <LegalTable caption="Service providers" columns={['Provider', 'What it does', 'Data it handles']} rows={PROVIDERS} />

              <Sub>Legal and safety reasons</Sub>
              <p>We may share information if we believe in good faith it&rsquo;s needed to comply with a law, subpoena or court order; to protect anyone&rsquo;s safety; to investigate fraud, abuse or violations of our Terms; or to establish or defend legal claims.</p>

              <Sub>Business transfers</Sub>
              <p>If True Hive LLC is involved in a merger, acquisition, financing, sale of assets or bankruptcy, your information may transfer to the new owner. This policy would continue to apply until you&rsquo;re told otherwise.</p>

              <Sub>With your consent</Sub>
              <p>We&rsquo;ll share information in other ways only if you ask us to or agree to it.</p>
            </Section>

            <Section title="7. Data security">
              <p>We use reasonable technical and organizational measures to protect your information, including:</p>
              <List items={[
                'encryption of data in transit (HTTPS) and hashed passwords;',
                'sign-in cookies that scripts on the page can\u2019t read;',
                'access checks so only members of a Hive can see its private content;',
                'rate limits and monitoring to block abuse and suspicious sign-in attempts;',
                'limited access to production data and services, protected by strong authentication.',
              ]} />
              <p>No system is perfectly secure. If a breach affects your personal information, we&rsquo;ll notify you and the authorities as the law requires. Keep your password private, and tell us right away at <Mail subject="URGENT: account security" /> if you think your account has been compromised.</p>
            </Section>

            <Section title="8. How long we keep your data">
              <p>We keep your data while your account is open, and after that only as long as we need it for the reasons below or the law requires.</p>
              <List items={[
                <><strong>When you delete your account,</strong> your profile stops being visible right away, and we delete or anonymize your personal information, normally within 30 days. Copies in backups are overwritten on their regular cycle.</>,
                <><strong>Content in shared spaces,</strong> such as Hive chat messages and comments, may stay visible to other members after you leave a Hive. If you delete your account, it is removed or shown as coming from a deleted member.</>,
                <><strong>Payment and transaction records</strong> are kept as long as tax and accounting laws require (generally up to 7 years).</>,
                <><strong>Safety records,</strong> such as reports and enforcement actions against an account, may be kept longer to stop banned members from returning and to protect other members.</>,
                <><strong>Legal holds:</strong> if there is an ongoing dispute, investigation or legal request, we keep the related data until it&rsquo;s resolved.</>,
              ]} />
              <p>We may keep data that has been anonymized or aggregated so it can no longer identify you, and use it to improve TrueHive.</p>
            </Section>

            <Section title="9. Your rights and choices">
              <p>You can see, fix, download or delete your data, and you can limit how we use it. Depending on where you live, some rights may not apply to you or may have different names.</p>
              <LegalTable caption="Your rights and how to use them" columns={['Right', 'What it means', 'How to use it']} rows={RIGHTS} />
              <p>To protect you, we may need to confirm your identity before acting on a request. You may also use an authorized agent; we may ask for proof that they&rsquo;re allowed to act for you. We&rsquo;ll respond within 30 days, or sooner where the law requires (45 days for California requests, which may be extended once by another 45 days if we tell you). We may refuse a request where the law allows, for example if it would reveal someone else&rsquo;s personal information.</p>
              <p><strong>California residents.</strong> Under the CCPA, you have the rights listed above. In the last 12 months we have collected the categories of personal information described in Section 3, for the purposes in Section 4, and disclosed them to the recipients in Section 6. We have not sold or shared personal information, and we don&rsquo;t knowingly sell or share the information of anyone under 16.</p>
              <p><strong>Other US states.</strong> If you live in a state with its own privacy law (such as Colorado, Connecticut, Virginia, Texas or Oregon) and we deny your request, you can appeal by emailing <Mail subject="Privacy Request Appeal" /> with the subject &ldquo;Privacy Request Appeal.&rdquo; If you&rsquo;re not satisfied with the outcome, you may contact your state attorney general.</p>
              <p><strong>EEA, UK and Switzerland.</strong> You may also complain to your local data protection authority.</p>
            </Section>

            <Section title="10. International data transfers">
              <p>True Hive LLC is based in the United States, and our service providers store and process data mainly in the United States. If you use TrueHive from another country, your information will be transferred to, and processed in, the US, where privacy laws may differ from yours.</p>
              <p>When we transfer personal data from the EEA, UK or Switzerland, we rely on adequacy decisions where they exist (such as the EU-US Data Privacy Framework, for providers certified under it) or on Standard Contractual Clauses in our agreements with service providers. You can ask us for a copy of these safeguards at <Mail subject="Privacy" />.</p>
              <p>Paid Hives and TrueHive Plus are currently available only with a US billing address. Members anywhere can use free Hives.</p>
            </Section>

            <Section title="11. Children&rsquo;s privacy">
              <p>TrueHive is only for people 18 and older. We ask for your date of birth when you sign up, and we don&rsquo;t knowingly collect personal information from anyone under 18. If we learn that someone under 18 has an account, we&rsquo;ll close it and delete their information. If you believe a member is under 18, please report them in the app or email <Mail subject="Underage member report" />.</p>
            </Section>

            <Section title="12. Changes to this policy">
              <p>We&rsquo;ll update this policy as TrueHive changes, and the &ldquo;Last updated&rdquo; date at the top will show when. If a change is material, we&rsquo;ll tell you at least 30 days before it takes effect, by email and with a notice in the app. If you don&rsquo;t agree with a change, you can delete your account before it takes effect. Continuing to use TrueHive after that date means the updated policy applies to you.</p>
            </Section>

            <Section title="13. How to contact us">
              <p>For questions, requests or complaints about this policy or your data, email <Mail subject="Privacy" /> and put &ldquo;Privacy&rdquo; in the subject line. Put &ldquo;URGENT&rdquo; in the subject if your account may have been compromised. We aim to reply within 2 business days.</p>
              <p>True Hive LLC<br />California, United States<br />Email: <Mail /></p>
            </Section>

          </div>
        </div>
      </section>

      <section className="final-cta">
        <div className="container">
          <h2>Have a question about your data?</h2>
          <p className="section-sub">Email us directly. We read every message.</p>
          <div className="final-cta-btns">
            <a href="mailto:hello@truehive.app?subject=Privacy question" className="btn btn-primary btn-lg">Contact us</a>
            <Link to="/terms" className="btn btn-ghost-light btn-lg">Terms of Service</Link>
          </div>
        </div>
      </section>
    </>
  );
}
