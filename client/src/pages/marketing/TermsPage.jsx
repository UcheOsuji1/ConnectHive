import { Link } from 'react-router-dom';
import usePageMeta from '../../hooks/usePageMeta';

const EMAIL = 'hello@truehive.app';

function Mail() {
  return <a href={`mailto:${EMAIL}`} style={{ color: 'var(--gold-dark)' }}>{EMAIL}</a>;
}

export default function TermsPage() {
  usePageMeta('Terms of Service', 'TrueHive\u2019s terms of service: the rules for using TrueHive, Hives, TrueHive Plus and paid Hives.');

  return (
    <>
      <section className="section">
        <div className="container" style={{ maxWidth: '760px' }}>
          <span className="label">Terms of Service</span>
          <h1 className="section-heading" style={{ fontSize: 'clamp(1.8rem, 3vw, 2.4rem)' }}>Terms of Service</h1>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-light)', marginBottom: '40px' }}>
            Last updated: December 9, 2026
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '40px' }}>

            <div className="legal-section">
              <h2 style={{ fontSize: '1.3rem', marginBottom: '12px' }}>1. Agreement to these Terms</h2>
              <p>TrueHive is operated by True Hive LLC, a California limited liability company ("TrueHive," "we," "our" or "us"). These Terms of Service (the "Terms") apply to the TrueHive website at truehive.app, our apps and any other service we offer under the TrueHive name (the "Service"). By creating an account or using the Service, you agree to these Terms and to our <Link to="/privacy" style={{ color: 'var(--gold-dark)' }}>Privacy Policy</Link>. If you don't agree, don't use TrueHive.</p>
              <p><strong>Important:</strong> Section 17 says most disputes between you and TrueHive are settled by binding individual arbitration, not in court, and that you give up the right to a jury trial and to join a class action. You can opt out of arbitration within 30 days, as Section 17 explains.</p>
            </div>

            <div className="legal-section">
              <h2 style={{ fontSize: '1.3rem', marginBottom: '12px' }}>2. Who can use TrueHive</h2>
              <p>You may use TrueHive only if all of these are true:</p>
              <ul className="legal-list">
                <li>you are at least 18 years old;</li>
                <li>you can form a binding contract with True Hive LLC;</li>
                <li>you are not barred from using the Service under US law or the law where you live, and you are not on a US government list of prohibited or restricted parties;</li>
                <li>you have not been convicted of a violent or sexual crime, and you are not required to register as a sex offender;</li>
                <li>we have not previously removed you from TrueHive, unless we've given you written permission to return.</li>
              </ul>
              <p>If any of these stops being true, you must stop using TrueHive, and we may close your account.</p>
            </div>

            <div className="legal-section">
              <h2 style={{ fontSize: '1.3rem', marginBottom: '12px' }}>3. Your account</h2>
              <ul className="legal-list">
                <li><strong>Accurate information.</strong> Give us true information about yourself, including your name, age and location, and keep it up to date.</li>
                <li><strong>One person, one account.</strong> Don't create more than one account, share your account, or use someone else's.</li>
                <li><strong>Security.</strong> Keep your password private. You're responsible for activity on your account. Tell us right away at <Mail /> if you think someone else has used it.</li>
                <li><strong>Early access and the waitlist.</strong> During early access, new accounts may join a waitlist before they're let in. Your place in line can change, for example when you invite friends or join through a Hive invite. A place on the waitlist doesn't guarantee access by any date.</li>
                <li><strong>Verification.</strong> To create a Hive, you must verify your email and confirm your identity. We may ask for verification at other times to protect members.</li>
                <li><strong>Messages from us.</strong> We'll send account emails, such as verification, security and billing notices. You can't opt out of these while your account is open, but you can turn off optional notifications in your settings.</li>
              </ul>
            </div>

            <div className="legal-section">
              <h2 style={{ fontSize: '1.3rem', marginBottom: '12px' }}>4. Hives and Hive owners</h2>
              <p>Hive owners create and run their Hives, and they are responsible for them. TrueHive provides the tools; we are not a party to agreements or disputes between members, or between members and owners.</p>
              <p>If you create or run a Hive, you agree to:</p>
              <ul className="legal-list">
                <li>describe the Hive honestly, including its purpose, location, costs and what members will get;</li>
                <li>moderate it fairly and follow these Terms when you accept, reject or remove members;</li>
                <li>set a gender policy only to create a safe or focused space (for example, a women-only Hive), never to harass or exclude people unlawfully;</li>
                <li>in a Project Hive, state clearly what you offer collaborators, including pay, and honor it;</li>
                <li>follow the law, including any rules for events, travel, money you collect and anything you sell.</li>
              </ul>
              <p>We may remove a Hive, or change its visibility, if it breaks these Terms.</p>
            </div>

            <div className="legal-section">
              <h2 style={{ fontSize: '1.3rem', marginBottom: '12px' }}>5. Community rules</h2>
              <p>TrueHive is for real people building real connections. You agree not to:</p>
              <ol className="legal-list legal-list--ordered">
                <li>lie about who you are, your age, your work or your affiliation with anyone, or impersonate another person or business;</li>
                <li>harass, bully, stalk, threaten, intimidate, defame or abuse anyone, on or off TrueHive;</li>
                <li>post or share Prohibited Content (listed below);</li>
                <li>ask other members for money, gifts or loans, run scams, pyramid schemes or fraud, or use TrueHive to launder money;</li>
                <li>collect other members' personal information without permission, or share anyone's private information;</li>
                <li>send spam or unwanted ads, or use Hives, DMs or invites mainly to promote a business without the members' and owner's agreement;</li>
                <li>scrape, crawl or copy the Service or its content with bots or other automated tools, or use it to train AI models, without our written permission;</li>
                <li>hack, probe or overload our systems, get around security or access controls, upload viruses or malicious code, or reverse engineer the Service;</li>
                <li>use another member's account, or create a new account after we've suspended or banned you;</li>
                <li>file reports you know are false, or misuse our reporting or appeal tools;</li>
                <li>use TrueHive for anything illegal, or encourage anyone else to break these rules.</li>
              </ol>
              <p><strong>Prohibited Content</strong> is anything that:</p>
              <ul className="legal-list">
                <li>is sexually explicit, pornographic, or includes nudity;</li>
                <li>sexualizes or endangers minors in any way;</li>
                <li>is violent, threatening, hateful or discriminatory, or promotes racism, sexism or bigotry;</li>
                <li>promotes self-harm, eating disorders, dangerous challenges, terrorism or violent extremism;</li>
                <li>is illegal or helps someone do something illegal, including selling drugs, weapons or stolen goods;</li>
                <li>is false or misleading in a way that could harm someone, or defames anyone;</li>
                <li>infringes someone's copyright, trademark, privacy or publicity rights, or uses someone's image without their consent;</li>
                <li>contains spyware, viruses or other malicious code.</li>
              </ul>
            </div>

            <div className="legal-section">
              <h2 style={{ fontSize: '1.3rem', marginBottom: '12px' }}>6. Content</h2>
              <ul className="legal-list">
                <li><strong>Your content stays yours.</strong> You own the posts, messages, photos, files and other content you share ("Your Content"). You give TrueHive a worldwide, non-exclusive, royalty-free license to host, store, copy, display, adapt (for example, resize a photo) and share Your Content only to operate, improve and promote the Service, such as showing your profile to Hive owners or including a public Hive post in a notification. This license ends when you delete the content or your account, except for copies other members already have, shared content in Hives (see Section 11), and backups kept for a limited time.</li>
                <li><strong>You're responsible for Your Content.</strong> You confirm you have the rights to share it, and that it doesn't break these Terms or the law.</li>
                <li><strong>Other members' content</strong> belongs to them. Don't copy or reuse it outside TrueHive without their permission.</li>
                <li><strong>Our content.</strong> The TrueHive name, logo, design, software and the content we create belong to True Hive LLC. We give you a personal, limited, non-transferable license to use the Service as these Terms allow. Don't use our name or logo without written permission.</li>
                <li><strong>Matching and AI features.</strong> TrueHive suggests Hives and people using compatibility scores. Suggestions are guides, not promises, and they may be wrong. Any future AI-written explanations may contain mistakes, so use your own judgment.</li>
                <li><strong>Feedback.</strong> If you send us ideas or suggestions, we may use them without owing you anything.</li>
              </ul>
            </div>

            <div className="legal-section">
              <h2 style={{ fontSize: '1.3rem', marginBottom: '12px' }}>7. Reporting and enforcement</h2>
              <p>Report members, Hives or content that break these Terms through the in-app Report option or at <Mail />. We review reports, and we may remove content, limit features, or suspend or ban accounts, with or without notice, if we believe someone broke these Terms, put others at risk or broke the law. Serious violations, such as content that sexualizes minors or threats of violence, lead to an immediate ban, and we may report them to law enforcement. We don't have to monitor all content, and we may not be able to tell you about actions we take on another member's account. If you think we removed your content or account by mistake, email us and we'll review it.</p>
            </div>

            <div className="legal-section">
              <h2 style={{ fontSize: '1.3rem', marginBottom: '12px' }}>8. Safety and meeting in person</h2>
              <p>TrueHive helps people meet, often in person, for events, trips, projects and group activities. Please be careful.</p>
              <ul className="legal-list">
                <li><strong>No background checks.</strong> We verify email addresses and confirm the identity of Hive creators, but we do <strong>not</strong> run criminal background checks on members. We can't guarantee that anyone is who they say they are or will behave well.</li>
                <li><strong>You're responsible for your interactions.</strong> Meet in public places, tell a friend where you're going, arrange your own transport, and leave if you feel unsafe. Never send money to someone you met on TrueHive.</li>
                <li><strong>Off-platform activity.</strong> Events, trips, rides, shared costs and projects that members organize are arranged between those members. TrueHive isn't responsible for them, for anything bought or sold, or for injury, loss or damage that results, except as the law requires.</li>
                <li><strong>Emergencies.</strong> If you're in danger, call 911 or your local emergency number first, then report the member to us.</li>
              </ul>
            </div>

            <div className="legal-section">
              <h2 style={{ fontSize: '1.3rem', marginBottom: '12px' }}>9. TrueHive Plus and paid Hives</h2>
              <p>TrueHive is free to join. Two things cost money, and they are separate subscriptions: you don't need Plus to join a paid Hive.</p>
              <div className="legal-table-wrap" role="region" aria-label="TrueHive Plus compared" tabIndex={0}>
                <table className="legal-table legal-table--wide">
                  <thead><tr><th scope="col"><span className="sr-only">Detail</span></th><th scope="col">TrueHive Plus</th><th scope="col">Paid Hive membership</th></tr></thead>
                  <tbody>
                    <tr><th scope="row">What it is</th><td>Our subscription with extra features</td><td>Membership in a Hive whose owner charges members</td></tr>
                    <tr><th scope="row">Price</th><td>$7.99 a month or $69.99 a year, plus any tax</td><td>Set by the Hive owner and shown before you pay</td></tr>
                    <tr><th scope="row">Renews</th><td>Automatically, monthly or yearly</td><td>Automatically, every month</td></tr>
                    <tr><th scope="row">Free trial</th><td>7 days, one per account</td><td>None, unless the owner offers one</td></tr>
                    <tr><th scope="row">How to cancel</th><td>Settings &gt; Billing &amp; Subscriptions</td><td>Settings &gt; Billing &amp; Subscriptions</td></tr>
                    <tr><th scope="row">Refund requests</th><td>TrueHive (<Mail />)</td><td>The Hive owner first, then TrueHive if needed</td></tr>
                  </tbody>
                </table>
              </div>
              <ul className="legal-list">
                <li><strong>Payments.</strong> Stripe processes all payments. When you subscribe, you authorize us (and Stripe) to charge your payment method the price shown, plus any tax, at the start of each billing period until you cancel. Paid features are currently available only with a US billing address.</li>
                <li><strong>Automatic renewal.</strong> Subscriptions renew at the end of each period at the price you agreed to. We'll tell you before any price change takes effect, and you can cancel before you pay the new price.</li>
                <li><strong>Free trial.</strong> If you start a Plus trial, we collect a card but charge nothing during the 7 days. Cancel before the trial ends and you won't be charged. If you don't cancel, the first charge happens when the trial ends.</li>
                <li><strong>Cancelling.</strong> Cancel any time in Settings &gt; Billing &amp; Subscriptions. Cancelling stops future renewals; you keep access until the end of the period you already paid for.</li>
                <li><strong>Failed payments.</strong> If a renewal fails, you keep access for a 3-day grace period while Stripe retries. After that, paid access ends until the payment succeeds.</li>
                <li><strong>Refunds.</strong> Except where the law requires otherwise, payments are non-refundable and we don't give credits for partly used periods. If you think you were charged by mistake, email <Mail /> within 30 days and we'll look into it.</li>
                <li><strong>Chargebacks.</strong> Please contact us before disputing a charge with your bank. We may suspend paid features while a dispute is open.</li>
              </ul>
            </div>

            <div className="legal-section">
              <h2 style={{ fontSize: '1.3rem', marginBottom: '12px' }}>10. Running a paid Hive</h2>
              <p>If you charge members to join your Hive:</p>
              <ul className="legal-list">
                <li>you must connect a Stripe account and accept Stripe's terms; Stripe pays you directly;</li>
                <li>TrueHive keeps a 10% platform fee on your paid Hive subscription revenue. Stripe's processing fees are separate. Refunds, disputes, chargebacks and payout adjustments can reduce what you receive, and estimated earnings are not guaranteed;</li>
                <li>you are responsible for delivering what you promise members, answering their questions and handling their refund requests fairly and as the law requires;</li>
                <li>you are responsible for your own taxes on what you earn;</li>
                <li>if you close a paid Hive, new sign-ups stop and future renewals are cancelled, but members keep access until the end of the period they paid for. You must settle outstanding subscriptions, refunds, disputes and payouts before you delete your account.</li>
              </ul>
            </div>

            <div className="legal-section">
              <h2 style={{ fontSize: '1.3rem', marginBottom: '12px' }}>11. Ending your account</h2>
              <ul className="legal-list">
                <li><strong>You can leave any time.</strong> Delete your account in Account Settings. First cancel any renewals and settle any paid Hive obligations. Your access ends right away, but we hold the account for 30 days before deleting it for good; signing back in during that time cancels the deletion.</li>
                <li><strong>What stays.</strong> Messages and comments you posted in Hives may stay visible to other members, shown as coming from a deleted member. We keep some records, such as payment records, as our <Link to="/privacy" style={{ color: 'var(--gold-dark)' }}>Privacy Policy</Link> explains.</li>
                <li><strong>We can end or suspend accounts.</strong> We may suspend or close your account, or remove your access to a Hive, if you break these Terms, create risk or legal exposure for TrueHive or its members, or if we're required to by law. Where it's safe and practical, we'll tell you why. If we close your account for breaking these Terms, you won't get a refund for unused paid time.</li>
                <li><strong>What survives.</strong> Sections 6 (the license for content already shared), 8, 10 (for amounts still owed), and 12 to 21 keep applying after your account ends.</li>
              </ul>
            </div>

            <div className="legal-section">
              <h2 style={{ fontSize: '1.3rem', marginBottom: '12px' }}>12. Copyright complaints</h2>
              <p>We respect intellectual property and respond to notices under the Digital Millennium Copyright Act (DMCA). If you believe content on TrueHive infringes your copyright, email <Mail /> with the subject "DMCA Notice" and include:</p>
              <ul className="legal-list">
                <li>your physical or electronic signature;</li>
                <li>the copyrighted work you say is infringed;</li>
                <li>where the infringing material is on TrueHive (a link is best);</li>
                <li>your name, address, phone number and email;</li>
                <li>a statement that you believe in good faith the use isn't authorized by the owner, its agent or the law;</li>
                <li>a statement, under penalty of perjury, that your notice is accurate and that you are the owner or authorized to act for the owner.</li>
              </ul>
              <p>We'll remove material that infringes, and we close the accounts of repeat infringers. If your content was removed and you believe it was a mistake, you can send a counter-notice to the same address.</p>
            </div>

            <div className="legal-section">
              <h2 style={{ fontSize: '1.3rem', marginBottom: '12px' }}>13. Third-party services</h2>
              <p>TrueHive links to, and relies on, services run by other companies, such as Stripe for payments and Google for sign-in. Members may also share links to other sites. Your use of those services is governed by their own terms and privacy policies, and we aren't responsible for them.</p>
            </div>

            <div className="legal-section">
              <h2 style={{ fontSize: '1.3rem', marginBottom: '12px' }}>14. Disclaimers</h2>
              <p>TRUEHIVE IS PROVIDED "AS IS" AND "AS AVAILABLE." TO THE FULLEST EXTENT THE LAW ALLOWS, WE DISCLAIM ALL WARRANTIES, WHETHER EXPRESS OR IMPLIED, INCLUDING WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, TITLE AND NON-INFRINGEMENT. We don't promise that the Service will be uninterrupted, secure or error-free, that matches or suggestions will be accurate, or that any Hive, member or event will meet your expectations. We aren't responsible for the conduct of any member, on or off TrueHive. Some states don't allow these disclaimers, so some of them may not apply to you.</p>
            </div>

            <div className="legal-section">
              <h2 style={{ fontSize: '1.3rem', marginBottom: '12px' }}>15. Limitation of liability</h2>
              <p>TO THE FULLEST EXTENT THE LAW ALLOWS, TRUE HIVE LLC AND ITS OWNERS, EMPLOYEES, CONTRACTORS AND SERVICE PROVIDERS WILL NOT BE LIABLE FOR ANY INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL OR PUNITIVE DAMAGES, OR FOR LOST PROFITS, DATA OR GOODWILL, ARISING FROM YOUR USE OF (OR INABILITY TO USE) THE SERVICE, OR FROM THE CONDUCT OR CONTENT OF ANY MEMBER OR THIRD PARTY, EVEN IF WE WERE TOLD THEY WERE POSSIBLE.</p>
              <p>OUR TOTAL LIABILITY FOR ALL CLAIMS RELATED TO THE SERVICE IS LIMITED TO THE GREATER OF (A) THE AMOUNT YOU PAID TRUEHIVE IN THE 12 MONTHS BEFORE THE CLAIM AROSE, OR (B) $100.</p>
              <p>These limits don't apply to liability that can't be limited by law, such as for fraud, gross negligence or willful misconduct, or to your rights as a consumer that can't be waived.</p>
            </div>

            <div className="legal-section">
              <h2 style={{ fontSize: '1.3rem', marginBottom: '12px' }}>16. Indemnity</h2>
              <p>To the extent the law allows, you agree to defend and compensate True Hive LLC, and its owners, employees and contractors, for claims, losses and costs (including reasonable legal fees) brought by third parties that arise from Your Content, your use of the Service, a Hive you run, or your breach of these Terms or the law.</p>
            </div>

            <div className="legal-section">
              <h2 style={{ fontSize: '1.3rem', marginBottom: '12px' }}>17. Dispute resolution</h2>
              <p><strong>Talk to us first.</strong> Before starting a formal claim, email <Mail /> with the subject "Dispute," your name, the email on your account, what happened and what you want. We'll both try in good faith to resolve it within 60 days.</p>
              <p><strong>Arbitration.</strong> If we can't resolve it, you and True Hive LLC agree that any dispute arising from these Terms or the Service will be settled by binding individual arbitration, administered by the American Arbitration Association (AAA) under its Consumer Arbitration Rules. The arbitration takes place in the county where you live, or by video or in writing if we both agree. We'll pay the AAA filing, administration and arbitrator fees above what you would pay to file in court, unless the arbitrator finds your claim frivolous.</p>
              <p><strong>Exceptions.</strong> Either of us may bring an individual claim in small claims court if it qualifies, and either of us may go to court to stop infringement of intellectual property. A request for public injunctive relief is decided in court after the individual arbitration ends.</p>
              <p><strong>No class actions.</strong> You and TrueHive may bring claims only individually, not as a plaintiff or class member in a class, collective or representative action, and you both give up the right to a jury trial. If this class-action waiver is found unenforceable for a claim, that claim must go to court rather than arbitration.</p>
              <p><strong>Opting out.</strong> You can opt out of arbitration by emailing <Mail /> with the subject "Arbitration Opt-Out," your name and your account email, within 30 days of first accepting these Terms. Opting out doesn't affect anything else in these Terms.</p>
            </div>

            <div className="legal-section">
              <h2 style={{ fontSize: '1.3rem', marginBottom: '12px' }}>18. Governing law</h2>
              <p>California law governs these Terms, without regard to its conflict-of-law rules, and the Federal Arbitration Act governs Section 17. Any claim not subject to arbitration will be heard in the state or federal courts in Los Angeles County, California, and you and TrueHive agree to their jurisdiction. If you live outside the US, you keep any protections your local law gives you that can't be waived by contract.</p>
              <p><strong>California residents:</strong> under California Civil Code §1789.3, you may contact the Complaint Assistance Unit of the Division of Consumer Services of the California Department of Consumer Affairs in writing at 1625 North Market Blvd., Suite N112, Sacramento, CA 95834, or by phone at (800) 952-5210.</p>
            </div>

            <div className="legal-section">
              <h2 style={{ fontSize: '1.3rem', marginBottom: '12px' }}>19. Changes to the Service and these Terms</h2>
              <p>TrueHive is in early access and will change. We may add, change or remove features, and we may update these Terms. If a change is material, we'll tell you by email or in the app at least 30 days before it takes effect, unless it's needed sooner for legal or safety reasons. Changes don't apply to disputes that arose before they took effect. If you keep using TrueHive after a change takes effect, the new Terms apply; if you don't agree, stop using TrueHive and delete your account.</p>
            </div>

            <div className="legal-section">
              <h2 style={{ fontSize: '1.3rem', marginBottom: '12px' }}>20. General terms</h2>
              <ul className="legal-list">
                <li><strong>Entire agreement.</strong> These Terms, the Privacy Policy and any terms shown when you buy something are the whole agreement between you and TrueHive about the Service.</li>
                <li><strong>Severability.</strong> If part of these Terms can't be enforced, the rest still applies.</li>
                <li><strong>No waiver.</strong> If we don't enforce a right right away, we haven't given it up.</li>
                <li><strong>Assignment.</strong> You can't transfer your rights under these Terms. We may transfer ours, for example in a merger or sale of the business.</li>
                <li><strong>Notices.</strong> We'll send notices to the email on your account or post them in the Service. Send notices to us at <Mail />.</li>
                <li><strong>Events outside our control.</strong> We're not responsible for delays or failures caused by events we can't reasonably control, such as outages at our providers, natural disasters or changes in law.</li>
                <li><strong>No third-party beneficiaries.</strong> These Terms create no rights for anyone other than you and True Hive LLC.</li>
              </ul>
            </div>

            <div className="legal-section">
              <h2 style={{ fontSize: '1.3rem', marginBottom: '12px' }}>21. Contact</h2>
              <p>Questions about these Terms? Email <Mail />. We're a small team, and a real person will reply.</p>
              <p>True Hive LLC<br />California, United States<br />Email: <Mail /></p>
            </div>


          </div>
        </div>
      </section>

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
