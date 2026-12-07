import { normalizeEmail, addLead, markConfirmationSent } from '../lib/earlyAccess.js';
import { sendEarlyAccessEmail } from '../lib/email.js';

// POST /api/early-access  { email, ref?, source?, website? }
//
// Public, no login. Every valid request gets the same 200 answer whether the
// email is new, already on the list, or already has an account, so this
// can't be used to find out who has signed up. Only a brand-new lead gets
// the confirmation email.
//
// `website` is a honeypot: a hidden field real visitors never fill. A bot
// that fills it gets the normal success answer and nothing is stored.
export async function joinEarlyAccess(req, res) {
  try {
    const { email: rawEmail, ref, source, website } = req.body ?? {};

    const email = normalizeEmail(rawEmail);
    if (!email) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (typeof website === 'string' && website.trim() !== '') {
      return res.json({ ok: true, email });
    }

    const result = await addLead({ email, refCode: ref, source });

    if (result.status === 'created') {
      sendEarlyAccessEmail(email)
        .then(() => markConfirmationSent(result.lead.lead_id))
        .catch(e => console.error('[early-access] confirmation email failed:', e.message));
    }

    return res.json({ ok: true, email });
  } catch (err) {
    console.error('[early-access/joinEarlyAccess]', err);
    return res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
}
