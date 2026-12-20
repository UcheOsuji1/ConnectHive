import { startHiveMessageActionsJob } from './jobs/hiveMessageActionsJob.js';
import './env.js'; // Load configuration before database/runtime imports.
import {ensureBillingRuntime,ensureDatabaseNamespace} from './lib/billingRuntime.js';
import {stripe} from './lib/stripe.js';
import { billingAvailability } from './lib/billingAvailability.js';
import * as Sentry from '@sentry/node';
import http from 'http';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';

import authRoutes         from './routes/auth.js';
import hiveRoutes         from './routes/hives.js';
import userRoutes         from './routes/users.js';
import postRoutes         from './routes/posts.js';
import notificationRoutes from './routes/notifications.js';
import eventRoutes        from './routes/events.js';
import messageRoutes      from './routes/messages.js';
import categoryRoutes     from './routes/categories.js';
import toolRoutes         from './routes/tools.js';
import accountRoutes      from './routes/account.js';
import blockRoutes        from './routes/blocks.js';
import dmRoutes           from './routes/dm.js';
import reportRoutes       from './routes/reports.js';
import adminRoutes        from './routes/admin.js';
import emailRoutes        from './routes/email.js';
import metroRoutes        from './routes/metros.js';
import billingRoutes from './routes/billing.js';
import connectCallbacks from './routes/connectCallbacks.js';
import { webhook } from './lib/billingEvents.js';
import { startBillingJob } from './jobs/billingJob.js';
import { testConnection } from './db/index.js';
import { getSiteStatus } from './lib/siteWaitlist.js';
import { checkSchema, getSchemaState, checkHiveChannels, getDataState } from './db/schemaGuard.js';
import { initSocket }     from './realtime/socket.js';
import { requireConsent } from './middleware/consent.js';
import { requireAccess } from './middleware/access.js';
import waitlistRoutes from './routes/waitlist.js';
import hiveInvitesRoutes from './routes/hiveInvites.js';
import invitesRoutes from './routes/invites.js';
import checkinRoutes from './routes/checkin.js';
import appOnboardingRoutes from './routes/appOnboarding.js';
import { startRsvpReminderJob } from './jobs/rsvpReminderJob.js';
import { startPlanSuggestionJob } from './jobs/planSuggestionJob.js';
import { startCostNudgeJob } from './jobs/costNudgeJob.js';
import { startCoffeeChatJob } from './jobs/coffeeChatJob.js';
import { startOpportunityDigestJob } from './jobs/opportunityDigestJob.js';
import { startTaskDueJob } from './jobs/taskDueJob.js';
import { startPurgeJob } from './jobs/purgeJob.js';
import { startCommunityAlertJob } from './jobs/communityAlertJob.js';
import { startEmailOutboxJob } from './jobs/emailOutboxJob.js';
import { startDigestJob } from './jobs/digestJob.js';
import { startHiveLiveRevocationJob } from './lib/hiveLiveRevocation.js';
import { reportProblem } from './lib/reportProblem.js';
import { MAX_MEMBERS_MIN, MAX_MEMBERS_CAP } from './lib/policy.js';
import { publicCatalog } from './lib/toolCatalog.js';
import { PLATFORM_FEE_PERCENT, PLUS_PRICES } from './lib/billingPolicy.js';

// ── Required env check — fail fast before binding a port ─────────────────────
{
  const REQUIRED = ['DATABASE_URL', 'JWT_SECRET', 'CLIENT_URL'];
  const missing  = REQUIRED.filter(k => !process.env[k]);
  if (missing.length) {
    console.error('\n  [startup] ERROR — required environment variables are not set:');
    missing.forEach(k => console.error(`    ✗  ${k}`));
    console.error('\n  Set them in server/.env (copy server/.env.example) and restart.\n');
    process.exit(1);
  }
  // Optional — no site admins means /api/admin/* and /admin/reports 404 for
  // everyone, which is a silent total lockout, not a crash. Warn, don't exit.
  if (!process.env.SITE_ADMIN_EMAILS) {
    console.warn('  [startup] WARNING — SITE_ADMIN_EMAILS is not set: the TrueHive admin report queue is unreachable by anyone.');
  }
}

const app        = express();
const PORT       = process.env.PORT       || 5000;
const CLIENT_URL = (process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '');

// Extra allowed origins beyond CLIENT_URL — e.g. both the apex and www
// hosts of the frontend. Comma-separated, same trailing-slash handling.
const EXTRA_CLIENT_ORIGINS = (process.env.EXTRA_CLIENT_ORIGINS || '')
  .split(',')
  .map(s => s.trim().replace(/\/$/, ''))
  .filter(Boolean);
const ALLOWED_ORIGINS = [CLIENT_URL, ...EXTRA_CLIENT_ORIGINS];

// ── Optional feature flags (warn once, never fatal) ───────────────────────────
{
  const flags = [
    ['RESEND_API_KEY',         'email sending'],
    ['GOOGLE_CLIENT_ID',       'Google sign-in'],
    ['GOOGLE_CLIENT_SECRET',   'Google sign-in'],
    ['GOOGLE_REDIRECT_URI',    'Google sign-in'],
    ['CLOUDINARY_CLOUD_NAME',  'image uploads'],
    ['CLOUDINARY_API_KEY',     'image uploads'],
    ['CLOUDINARY_API_SECRET',  'image uploads'],
    ['ANTHROPIC_API_KEY',      'AI explanations'],
  ];
  const disabled = flags.filter(([k]) => !process.env[k]);
  if (disabled.length) {
    console.warn('\n  [startup] optional features disabled (keys not set):');
    disabled.forEach(([k, feat]) => console.warn(`    –  ${k}  (${feat})`));
    console.warn('');
  }
}

// ── Middleware ────────────────────────────────────────────────────────────────
app.set('trust proxy', 1);  // required for secure cookies behind Render/Heroku/Fly
app.use(cors({
  origin(origin, callback) {
    // No Origin header (curl, server-to-server, same-origin) — allow.
    if (!origin || ALLOWED_ORIGINS.includes(origin)) return callback(null, true);
    callback(new Error('Not allowed by CORS'));
  },
  credentials: true,
}));
// Stripe needs the original bytes. Register before JSON parsing AND consent/auth.
app.post('/api/billing/webhooks/:source(platform|connect)', express.raw({ type: 'application/json', limit: '1mb' }), webhook);
app.use(express.json());
app.use(cookieParser());

// ── Health check ──────────────────────────────────────────────────────────────
// 503 when the database is behind the deployed code, so a deploy that would
// 500 on signup is visibly unhealthy instead of quietly serving errors.
app.get('/api/health', async (_req, res) => {
  if(process.env.BILLING_ENABLED==='live'){try{await ensureDatabaseNamespace();}catch{return res.status(503).json({status:'billing_not_ready'});}}
  const schema = getSchemaState();
  if (schema.checked && !schema.ok) {
    return res.status(503).json({
      status: 'degraded',
      reason: 'database schema is behind the deployed code',
      missing: schema.missing,
      fix: 'npm run db:migrate --prefix server',
      timestamp: new Date().toISOString(),
    });
  }
  const data = getDataState();
  if (data.checked && !data.ok) {
    return res.status(503).json({
      status: 'degraded',
      reason: 'Hives exist with no default channel',
      channellessHives: data.channellessHives,
      timestamp: new Date().toISOString(),
    });
  }
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// ── Public config (feature flags the client needs before login) ───────────────
app.get('/api/config', (_req, res) => {
  res.json({
    googleSignIn: !!process.env.GOOGLE_CLIENT_ID,
    billing: billingAvailability(),
    maxMembersMin: MAX_MEMBERS_MIN,
    maxMembersCap: MAX_MEMBERS_CAP,
    plusPrices: PLUS_PRICES,
    // Same shape as /api/billing/plan's trial field, for the signed-out
    // Subscriptions page. A signed-out visitor has no account to check
    // eligibility against, so this is the marketing default, not a promise —
    // the real per-account check happens server-side at Checkout and in
    // /api/billing/plan once signed in.
    trial: { available: true, days: 7 },
  });
});

// ── Public product-info (the /product page, read before login) ───────────────
app.get('/api/public/product-info', (_req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json({
    tools: publicCatalog()
      .filter(t => t.available)
      .map(({ key, name, description, defaultOn }) => ({ key, name, description, defaultOn })),
    platformFeePercent: PLATFORM_FEE_PERCENT,
  });
});

// ── Public site status (Prompt 95 — the early-access bar/tag, read before
// login). No auth, outside requireAccess, same reasoning as product-info.
app.get('/api/site-status', async (_req, res) => {
  try {
    res.set('Cache-Control', 'public, max-age=60');
    res.json(await getSiteStatus());
  } catch (err) {
    console.error('[site-status]', err);
    res.status(500).json({ error: 'Failed to load site status.' });
  }
});

// ── API routes ────────────────────────────────────────────────────────────────
app.use('/api/auth',          authRoutes);
// No login needed — same reasoning as /api/auth, so it sits ahead of
// requireConsent too, not behind it.
app.use('/api/email',         emailRoutes);
// Stripe callbacks use scoped expiring state, independently of browser login/consent.
app.use('/api/billing/connect/callback', connectCallbacks);
// Prompt 105 — place names/metro centres are public data, same reasoning as
// /api/email: ahead of requireConsent and requireAccess so every kind of
// user (signed out, waiting, let in, admin) gets suggestions.
app.use('/api/metros',        metroRoutes);
app.use('/api',               requireConsent);
// Waitlist gate — right after requireConsent, same no-cookie/bad-token
// pass-through pattern. Exempts /api/waitlist/* and /api/account/* itself.
app.use('/api',               requireAccess);
app.use('/api/waitlist',      waitlistRoutes);
app.use('/api/app-onboarding', appOnboardingRoutes);
app.use('/api/hive-invites',  hiveInvitesRoutes);
app.use('/api/invites',       invitesRoutes);
app.use('/api/hives',         hiveRoutes);
app.use('/api/users',         userRoutes);
app.use('/api/posts',         postRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/events',        eventRoutes);
app.use('/api/messages',      messageRoutes);
app.use('/api/categories',    categoryRoutes);
app.use('/api/tools',         toolRoutes);
app.use('/api/account',       accountRoutes);
app.use('/api/blocks',        blockRoutes);
app.use('/api/reports',       reportRoutes);
app.use('/api/admin',         adminRoutes);
app.use('/api/billing',       billingRoutes);
app.use('/api/dm',            dmRoutes);
app.use('/api/checkin',       checkinRoutes);

// ── 404 ───────────────────────────────────────────────────────────────────────
app.use((_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Sentry's handler reports only 5xx (defaultShouldHandleError checks
// err.status/statusCode >= 500) — a 401/403/404/429 never reaches Sentry,
// since those are expected user outcomes, not crashes. It must sit before
// the existing handler below and call next(err), which it does on its own.
Sentry.setupExpressErrorHandler(app);

// ── Global error handler ──────────────────────────────────────────────────────
// A deliberate 4xx's message is written for the person using the app (e.g.
// "Hive name and category are required.") and is safe to send as-is. Anything
// else — an uncaught exception, a Postgres error, a missing-column error —
// was never written to be read by a client, and some of those (a column or
// constraint name, a cast error quoting the raw input) are real information
// disclosure. Those get a flat generic message; the original is still logged
// here (and reported to Sentry just above, for 5xx) and, in dev only, echoed
// back as `detail` so local debugging doesn't get worse.
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  console.error('[Error]', err);
  const status = err.status || 500;
  if (status >= 400 && status < 500) {
    return res.status(status).json({ error: err.message || 'Request failed.' });
  }
  const body = { error: 'Something went wrong. Please try again.' };
  if (process.env.NODE_ENV !== 'production') body.detail = err.message;
  res.status(status).json(body);
});

// ── Start ─────────────────────────────────────────────────────────────────────
const server = http.createServer(app);
initSocket(server, ALLOWED_ORIGINS);

server.listen(PORT, async () => {
  console.log(`\n  TrueHive API  →  http://localhost:${PORT}`);
  console.log(`  Health check     →  http://localhost:${PORT}/api/health\n`);
  await testConnection();
  try {
    await checkSchema();
    await checkHiveChannels();
  } catch (err) {
    // A guard that throws must not take the process down.
    reportProblem('  [startup] startup checks could not run:', err.message);
  }
  startRsvpReminderJob();
  startPlanSuggestionJob();
  startCostNudgeJob();
  startCoffeeChatJob();
  startOpportunityDigestJob();
  startTaskDueJob();
  startHiveMessageActionsJob();
  startPurgeJob();
  startCommunityAlertJob();
  startEmailOutboxJob();
  startDigestJob();
  startHiveLiveRevocationJob();
  if(process.env.BILLING_ENABLED==='live'){try{await ensureBillingRuntime(stripe(),undefined,{force:true});}catch(error){reportProblem('[billing/startup] live billing not ready',{code:error.code||'billing_configuration_invalid'});}}
  startBillingJob();
});
