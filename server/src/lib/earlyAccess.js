/**
 * Email-only early access (2026-12-07).
 *
 * A visitor joins early access with just an email: no password, no date of
 * birth, no account. That row lives in early_access_leads. When the same
 * email later creates an account (email/password or Google), claimLead()
 * links the two inside the sign-up transaction and hands back the lead's
 * joined_seq, so the new site_waitlist row keeps the visitor's original
 * place in line instead of starting at the back.
 *
 * joined_seq comes from site_waitlist_seq, the same sequence site_waitlist
 * itself uses, so lead numbers and account numbers interleave correctly.
 */
import { query } from '../db/index.js';
import { reportProblem } from './reportProblem.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL = 254;
const SOURCE_RE = /^[a-z0-9_-]{1,40}$/;
const REF_RE = /^[A-Za-z0-9]{8}$/;

export function normalizeEmail(raw) {
  if (typeof raw !== 'string') return null;
  const email = raw.trim().toLowerCase();
  if (!email || email.length > MAX_EMAIL || !EMAIL_RE.test(email)) return null;
  return email;
}

/**
 * Adds a lead. Never reveals whether the email was already on the list or
 * already has an account: the caller answers every valid request the same
 * way, so this endpoint can't be used to check who has signed up.
 *
 * Returns { status: 'created' | 'already_lead' | 'has_account', lead? }.
 */
export async function addLead({ email, refCode, source }) {
  const { rows: [account] } = await query(
    'SELECT 1 FROM users WHERE lower(btrim(email)) = $1', [email],
  );
  if (account) return { status: 'has_account' };

  const ref = typeof refCode === 'string' && REF_RE.test(refCode) ? refCode : null;
  const src = typeof source === 'string' && SOURCE_RE.test(source) ? source : null;

  const { rows: [lead] } = await query(
    `INSERT INTO early_access_leads (email, ref_code, source)
     VALUES ($1, $2, $3)
     ON CONFLICT (email) DO NOTHING
     RETURNING lead_id, email, joined_seq, created_at`,
    [email, ref, src],
  );
  if (lead) return { status: 'created', lead };
  return { status: 'already_lead' };
}

export async function markConfirmationSent(leadId) {
  await query(
    'UPDATE early_access_leads SET confirmation_sent_at = NOW() WHERE lead_id = $1',
    [leadId],
  );
}

/**
 * Links an unclaimed lead with this email to the brand-new user. `client` is
 * the pg client already inside the sign-up transaction.
 *
 * Runs under a SAVEPOINT. If the claim itself fails (most likely: the
 * early_access_leads table hasn't been migrated on this database yet), the
 * sign-up must still succeed, so we roll back to the savepoint and carry on
 * as if there were no lead, but we say so loudly: that state should be
 * unreachable once the migration has run, and a silent fallback here would
 * quietly cost every early signer their place in line.
 *
 * Returns { joinedSeq, refCode } or null.
 */
export async function claimLead(client, userId, rawEmail) {
  const email = normalizeEmail(rawEmail);
  if (!email) return null;

  await client.query('SAVEPOINT claim_early_access_lead');
  try {
    const { rows: [lead] } = await client.query(
      `UPDATE early_access_leads
          SET claimed_user_id = $1, claimed_at = NOW()
        WHERE email = $2 AND claimed_user_id IS NULL
        RETURNING joined_seq, ref_code`,
      [userId, email],
    );
    await client.query('RELEASE SAVEPOINT claim_early_access_lead');
    return lead ? { joinedSeq: lead.joined_seq, refCode: lead.ref_code } : null;
  } catch (err) {
    await client.query('ROLLBACK TO SAVEPOINT claim_early_access_lead');
    reportProblem(
      '[earlyAccess/claimLead] could not claim an early-access lead during sign-up. '
      + 'Sign-up continued WITHOUT the lead, so this person lost their original place in line. '
      + 'This should be unreachable: check that early_access_leads exists (npm run db:migrate).',
      { userId, error: err.message, code: err.code },
    );
    return null;
  }
}

/** Counts for the admin waitlist page. */
export async function leadCounts() {
  const { rows: [r] } = await query(
    `SELECT COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE claimed_user_id IS NULL)::int AS unclaimed,
            COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '7 days')::int AS last7
       FROM early_access_leads`,
  );
  return r;
}
