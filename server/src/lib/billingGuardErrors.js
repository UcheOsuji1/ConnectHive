// PostgreSQL billing guards are expected admission conflicts, not server faults.
import { getPlanUsage } from './planUsage.js';

const MESSAGES = {
  P7301: "You've reached your active Hive limit (Free: 1; Plus: 3).",
  P7302: 'A verified paid subscription is required to join this Hive.',
  P7303: "You've reached your Free plan limit of five free Hives.",
  P7304: 'This Hive has reached its capacity, or its limit is below existing memberships and reservations.',
};
// Only the plan-limit codes get a machine code + usage — P7302/P7304 are
// about a specific Hive's paid membership/capacity, not the caller's plan.
const CODES = { P7301: 'plan_limit_hives', P7303: 'plan_limit_joins' };

// Returns { status, body } for res.status(status).json(body), or null if
// `error` isn't one of the billing guard's error codes. `userId` is the
// account whose plan usage should be reported — for P7301/P7303 that's
// always the caller, since those codes only ever fire for the account
// performing the write.
export async function billingGuardError(error, userId) {
  const message = MESSAGES[error.code];
  if (!message) return null;
  const status = error.code === 'P7302' ? 402 : 409;
  const code = CODES[error.code];
  const body = { error: message };
  if (code) {
    body.code = code;
    body.limits = await getPlanUsage(userId);
  }
  return { status, body };
}
