/**
 * Boot-time schema guard.
 *
 * Deployed code and applied schema are two different things: Render builds
 * origin/main and starts the server, but schema.sql only runs if something
 * runs it. When they diverge the app boots happily and then 500s real users —
 * which is exactly how signup broke (INSERT into users.date_of_birth against a
 * table that had no such column).
 *
 * This checks, at startup, that the columns the code writes actually exist.
 * It does not refuse to boot: a crash loop turns a broken signup into a total
 * outage for everyone already using the app. Instead it logs unmistakably and
 * flips /api/health to 503, so the deploy is visibly unhealthy while reads
 * keep working.
 */
import { query } from './index.js';
import { reportProblem } from '../lib/reportProblem.js';

// Columns schema.sql adds via ALTER. These are the ones that drift, because a
// missing CREATE TABLE fails loudly on its own.
const REQUIRED = {
  users: ['message_notifications', 'dm_badge_notifications', 'message_reminders', 'is_system', 'member_id', 'date_of_birth', 'terms_accepted_at', 'terms_policy_version',
          'email_verified', 'token_version', 'presence_status',
          'deletion_requested_at', 'deletion_scheduled_for', 'deleted_at',
          'suspended_at', 'suspension_note',
          'email_joins', 'email_digest', 'email_news', 'email_news_opted_in_at',
          'last_active_at', 'last_digest_sent_at', 'access_status', 'exclude_from_stats',
          'plus_trial_used_at'],
  profiles: ['connection_purposes', 'social_preferences', 'venmo_handle', 'cashapp_handle', 'paypal_handle', 'headline',
             'links', 'deep_dive_answers', 'gender'],
  account_sessions: ['token_version', 'reauthenticated_at', 'expires_at'],
  account_security_events: ['kind', 'device'],
  pending_account_emails: ['token_hash', 'expires_at'],
  account_mfa: ['encrypted_secret', 'last_step', 'recovery_hashes'],
  account_mfa_setup: ['verified_step'],
  account_mfa_challenges: ['token_version', 'expires_at'],
  hives: ['alerts_fired_at', 'hive_code', 'banner_url', 'logo_url', 'cadence', 'hive_values', 'chat_background', 'chat_appearance',
          'tagline', 'purpose', 'founder_note',
          'plan_proposers', 'plan_approval', 'vote_min_yes', 'vote_window_hours', 'suggestions_per_day',
          'deleted_at', 'deleted_by', 'purge_after', 'metro_key',
          'project_types', 'project_types_other', 'project_stage', 'project_timeline', 'commitment',
          'work_style', 'funding', 'compensation', 'project_industries', 'pro_industries',
          'career_stages', 'audience_scope', 'collab_updated_at', 'gender_policy'],
  waitlist: ['metro_key'],
  hive_roles: [],
  hive_members: ['welcome_seen_at', 'onboarding_status', 'onboarding_screen', 'collab_role_id'],
  compatibility_scores: ['factors', 'scorer_version'],
  join_requests: ['role_id', 'portfolio_url'],
  hive_posts: ['memory_date', 'memory_plan_id', 'memory_use_plan_photo', 'visibility', 'event_end_at', 'plan_type', 'cancelled_at', 'series_id', 'series_index', 'chat_source_message_id',
               'hidden_at', 'hidden_reason'],
  event_rsvps: ['updated_at'],
  messages: ['message_format', 'channel_id', 'edited_at', 'deleted_at', 'pinned_at', 'pinned_by',
             'plan_post_id', 'poll_id', 'suggestion_id', 'time_poll_id',
             'hidden_at', 'hidden_reason'],
  post_comments: ['parent_comment_id', 'hidden_at', 'hidden_reason'],
  // hive_plan_suggestions and hive_time_polls both predate this specific
  // column (the suggestions table from Prompt 60, the polls table created
  // earlier in this same migration) — new columns on a table that already
  // has live rows are the drift-risk case, not the "table absent" case.
  hive_plan_suggestions: ['source_poll_id', 'source_slot_id', 'series_rule', 'series_count',
                           'source_idea_id', 'source_trip_item_id'],
  hive_time_polls: ['pending_suggestion_id'],
  hive_notification_prefs: ['costs', 'matches', 'opportunities', 'tasks', 'posts'],
  hive_goals: ['is_challenge'],
  hive_goal_participants: ['goal_id', 'user_id', 'personal_progress'],
  hive_channels: ['kind', 'created_for', 'room_section', 'background_preset', 'staff_posts_only', 'attachments_disabled', 'access_mode', 'access_member_ids', 'access_role_ids'],
  notifications: ['group_key', 'group_count', 'updated_at'],
  // New tables (Prompt 69/70) — an empty column list still catches the
  // "table absent" case via the same loop below, so these aren't skipped
  // just because schema.sql creates them with CREATE TABLE rather than ALTER.
  reports: [],
  user_blocks: [],
  hive_message_bookmarks: [],
  hive_message_actions: ['conversation_id', 'dm_source_message_id', 'published_message_id', 'attachment_count', 'mention_picks'],
  hive_thread_message_prefs: ['mode'],
  hive_room_message_prefs: [],
  hive_room_appearance: ['settings', 'image'],
  hive_chat_assets: ['asset_id', 'image', 'version'],
  hive_chat_wallpapers: ['image'],
  hive_live_revocations: [],
  dm_call_invitations: ['cleanup_due_at', 'cleanup_attempts'],
  hive_live_moderation: [],
  hive_live_join_reservations: ['call_id'],
  hive_live_group_sessions: [],
  hive_live_host_actions: [],
  hive_private_images: ['mime_type', 'is_recording', 'dm_conversation_id', 'scheduled_action_id'],
  message_attachments: ['private_image_id'],
  email_outbox: [],
  newsletter_sends: [],
  metros: [],
  billing_environment: ['platform_id','livemode'],
  billing_country_controls: ['account_id','platform_id','control_version','verified_until'],
  billing_accounts: ['status', 'payouts_resolved'],
  hive_monetization: ['state', 'revision', 'approved_revision'],
  billing_subscriptions: ['access_until', 'paid_through', 'access_revoked', 'trial_reminder_sent_at'],
  billing_checkouts: ['consent_policy_version','consent_recorded_at'],
  billing_events: [],
  billing_invoices: [],
  billing_disputes: ['balance_amount_cents','balance_fee_cents','balance_net_cents','balance_transactions','balance_checked_at'],
  billing_refunds: [],
  billing_refund_requests: [],
  billing_tasks: ['claim_token','lease_until','next_attempt_at'],
  billing_webhook_attempts: [],
  billing_event_inbox: ['payload','claim_token','lease_until','next_attempt_at','failed_at','processed_at'],
  billing_connect_refresh_nonces: ['nonce','expires_at'],
  billing_worker_heartbeats: [],
  billing_audit: [],
  metro_places: [],
  // Prompt 86 — connections and direct messages.
  user_connections: [],
  user_connection_sources: [],
  user_connection_removals: [],
  app_flags: [],
  dm_conversations: [],
  dm_members: [],
  dm_messages: ['message_format', 'recording_id', 'reply_to_id'],
  dm_saved_messages: ['user_id', 'message_id'],
  dm_message_reactions: ['user_id', 'message_id', 'emoji'],
  // Prompt 87 — follows.
  user_follows: [],
  site_settings: [],
  site_waitlist: ['referral_code', 'let_in_reason', 'let_in_batch_id', 'youre_in_seen_at',
                  'wants', 'city', 'meet_pref', 'show_on_leaderboard', 'free_month_earned_at',
                  'metro_key', 'state_code', 'outside_us', 'place_label', 'location_set_at'],
  site_referrals: [],
  // Prompt 91 — founder dashboard, 7-day check-in, sign-in history.
  sign_in_events: [],
  user_active_days: [],
  user_checkins: [],
  // Prompt 110 — app onboarding v2. New tables, empty column list still
  // catches "table absent" via the same loop.
  app_onboarding_journeys: ['route', 'step_index', 'primary_purpose', 'identity_primary', 'identity_secondary',
                             'identity_overridden', 'saved_hive_ids', 'hive_draft', 'plan_choice', 'rec_count',
                             'alert_opt_in', 'stories_shown', 'is_preview', 'home_dismissed_at',
                             'essentials_interests', 'story_by_step'],
  app_onboarding_responses: [],
  // Update 4A.2 — persistent per-room unread/read-state.
  hive_room_reads: [],
  // Prompt 125 — group mentions and the mention alert claim record.
  message_group_mentions: ['channel_id', 'kind', 'role_id', 'mention_key', 'label', 'created_by', 'created_at', 'removed_at'],
  message_mention_alerts: ['created_at'],
};

// What breaks for a user when a given column is absent. Generic guidance is
// useless at 3am; name the feature.
const IMPACT = {
  'users.date_of_birth':        'SIGNUP — every registration returns 500',
  'users.terms_accepted_at':    'SIGNUP — every registration returns 500',
  'users.terms_policy_version': 'SIGNUP — every registration returns 500',
  'users.email_verified':       'email verification',
  'users.token_version':        'logout-everywhere and password reset',
  'users.deletion_requested_at':  'account deletion — delete request cannot be recorded',
  'users.deletion_scheduled_for': 'account deletion — grace-period cancellation and purge scheduling fail',
  'users.deleted_at':             'account deletion — purge cannot record completion',
  'hives.deleted_at':   'Hive deletion — delete/restore cannot record state',
  'hives.deleted_by':   'Hive deletion — delete/restore cannot record who deleted it',
  'hives.purge_after':  'Hive deletion — purge scheduling fails',
  'hives.hive_code':            'hive invite codes and direct hive links',
  'hives.tagline':              'Hive tagline on Home, Members and About',
  'hives.purpose':              'Hive purpose on About and Settings',
  'hives.founder_note':         'founder note on About and Settings',
  'hive_members.onboarding_screen': 'resuming the 5-screen member onboarding sequence',
  'hive_posts.visibility':      'the hive feed — post queries fail',
  'hive_posts.event_end_at':    'Plans page — plan queries fail',
  'hive_posts.plan_type':       'Plans page — plan queries fail',
  'event_rsvps.updated_at':     'RSVPs — every RSVP change fails',
  'messages.channel_id':        'hive chat channels',
  'messages.pinned_at':         'pinned messages in chat — pin queries fail',
  'messages.pinned_by':         'pinned messages in chat — pin queries fail',
  'messages.plan_post_id':      'plan cards in chat — the message list fails',
  'messages.poll_id':           'polls in chat — the message list fails',
  'messages.suggestion_id':     'suggested-plan cards in chat — the message list fails',
  'messages.time_poll_id':      'Find a time cards in chat — the message list fails',
  'profiles.venmo_handle':      'Split costs — payment-handle links and Account Settings -> Payments fail',
  'profiles.cashapp_handle':    'Split costs — payment-handle links and Account Settings -> Payments fail',
  'profiles.paypal_handle':     'Split costs — payment-handle links and Account Settings -> Payments fail',
  'profiles.headline':          'Professional title/org on cards — Deep Dive and profile collab saves fail',
  'hive_notification_prefs.costs': 'Split costs notification preferences fail to save',
  'hive_notification_prefs.matches': 'Meet someone new / Mentorship notification preferences fail to save',
  'hives.plan_proposers':       'plan rules — who may suggest plans',
  'hives.plan_approval':        'plan rules — owner-approve vs Hive vote',
  'hives.vote_min_yes':         'plan rules — vote threshold',
  'hives.vote_window_hours':    'plan rules — vote deadline',
  'hives.suggestions_per_day':  'plan rules — suggestion spam guard',
  'hive_posts.cancelled_at':    'the plan detail page — cancel/edit and RSVP blocking fail',
  'hive_posts.series_id':       'recurring plans — series queries fail',
  'hive_posts.series_index':    'recurring plans — series queries fail',
  'hive_plan_suggestions.source_poll_id': 'Find a time — scheduling via suggestion fails',
  'hive_plan_suggestions.source_slot_id': 'Find a time — scheduling via suggestion fails',
  'hive_time_polls.pending_suggestion_id': 'Find a time — scheduling via suggestion fails',
  'hive_channels.kind':        'private pair chats — every privacy guard that excludes them fails open (would leak pair-chat content Hive-wide) instead of failing closed',
  'hive_channels.created_for': 'Meet someone new and Mentorship — pair-chat creation fails',
  'hive_notification_prefs.opportunities': 'Opportunities board notification preferences fail to save',
  'hive_notification_prefs.tasks': 'Task board notification preferences fail to save',
  'hive_plan_suggestions.source_idea_id': 'Ideas board — "Make it a plan" via suggestion fails to link back',
  'hive_plan_suggestions.source_trip_item_id': 'Itinerary — "Make this a plan" via suggestion fails to link back',
  'users.suspended_at':       'account suspension — admin suspend/unsuspend fails',
  'users.suspension_note':    'account suspension — admin suspend/unsuspend fails',
  'messages.hidden_at':       'report auto-hide and Hive-admin removal for chat messages fail',
  'messages.hidden_reason':   'report auto-hide and Hive-admin removal for chat messages fail',
  'hive_posts.hidden_at':     'report auto-hide and Hive-admin removal for posts fail',
  'hive_posts.hidden_reason': 'report auto-hide and Hive-admin removal for posts fail',
  'post_comments.hidden_at':     'report auto-hide and Hive-admin removal for comments fail',
  'post_comments.hidden_reason': 'report auto-hide and Hive-admin removal for comments fail',
  'reports (table absent)':    'the entire report/block/moderation system — reporting, auto-hide, and both review queues fail',
  'user_blocks (table absent)': 'blocking — block/unblock and every block-aware check fail',
  'users.email_joins':             'Settings — email preferences fail to save, and join/request emails cannot check the flag',
  'users.email_digest':            'Settings — email preferences fail to save, and the activity digest job fails',
  'users.email_news':              'Settings and signup — the news opt-in cannot be recorded, and the newsletter has no recipient list',
  'users.email_news_opted_in_at':  'Settings and signup — the news opt-in consent timestamp cannot be recorded',
  'users.last_active_at':          'the activity digest — recipients cannot be determined',
  'users.last_digest_sent_at':     'the activity digest — the 12-hour cooldown cannot be enforced',
  'hive_notification_prefs.posts': 'New posts notification preference fails to save',
  'notifications.group_key':       'grouped chat-activity and private-chat notifications fail — every message notification becomes a separate row',
  'notifications.group_count':     'grouped notification counts fail to display',
  'notifications.updated_at':      'grouped notifications fail to sort to the top on a new event',
  'email_outbox (table absent)':   'bundled owner emails ("N people joined", "N people want to join") — nothing is queued, so none are ever sent',
  'newsletter_sends (table absent)': 'the TrueHive newsletter — sending and the admin page\'s send history both fail',
  'hives.metro_key':              'Find Your Hive area filter and location labels — Hives created/edited after this cannot be matched by area',
  'waitlist.metro_key':           'the founder waitlist — queue counts cannot be scoped to an area',
  'metros (table absent)':        'Find Your Hive — area search, current-location matching and the outside-LA screen all fail',
  'metro_places (table absent)':  'Find Your Hive — city/neighborhood autocomplete fails',
  'profiles.links':              'profile links (LinkedIn/Portfolio/GitHub/Website) — Deep Dive and profile collab saves fail',
  'profiles.deep_dive_answers':  'Deep Dive — saving/reading Project and Professional answers fails',
  'hive_roles (table absent)':   'Hive roles — Project Hive "Who do you need?" roles, role-aware join requests, and collab discovery all fail',
  'hives.project_types':         'Project Hive collab basics — GET/PUT collab fails',
  'hives.project_types_other':   'Project Hive collab basics — GET/PUT collab fails',
  'hives.project_stage':         'Project Hive collab basics — GET/PUT collab fails',
  'hives.project_timeline':      'Project Hive collab basics — GET/PUT collab fails',
  'hives.commitment':            'Project Hive collab basics — GET/PUT collab fails',
  'hives.work_style':            'Project Hive collab basics — GET/PUT collab fails',
  'hives.funding':               'Project Hive collab basics — GET/PUT collab fails',
  'hives.compensation':          'Project Hive collab basics — GET/PUT collab fails; compensation is also required to save a Project Hive\'s roles',
  'hives.project_industries':    'Project Hive collab basics — GET/PUT collab fails',
  'hives.pro_industries':        'Professional Hive collab basics — GET/PUT collab fails',
  'hives.career_stages':         'Professional Hive collab basics — GET/PUT collab fails',
  'hives.audience_scope':        'Professional Hive collab basics — GET/PUT collab fails',
  'hives.collab_updated_at':     'Hive collab basics — GET/PUT collab fails to record last-edited time',
  'hive_members.collab_role_id': 'role-aware membership — accepting a request into a specific role, and the capacity/spot math, fail',
  'join_requests.role_id':       'role-aware join requests — requesting/accepting a specific open role fails',
  'join_requests.portfolio_url': 'role-aware join requests — portfolio link on a request fails to save',
  'compatibility_scores.factors':        'Project/Professional collab matching — role/pay/stage/industry/career-stage factors fail to cache, every read recomputes from scratch',
  'compatibility_scores.scorer_version': 'Project/Professional collab matching — cached rows cannot be told apart from pre-collab scores, so stale factors may be served',
  'user_connections (table absent)':         'connections — every Hive join fails (the hive_members trigger writes here), and profile/Messages connection checks 500',
  'user_connection_sources (table absent)':  'connections — every Hive join fails (the hive_members trigger writes here), and "Connected · via {Hive}" fails',
  'user_connection_removals (table absent)': 'connections — every Hive join fails (the hive_members trigger reads here), and Remove connection fails',
  'app_flags (table absent)':                'the one-time connections backfill (migration 016) cannot run or record that it ran',
  'dm_conversations (table absent)':         'Direct Messages — the Messages page, nav badge and every send fail',
  'dm_members (table absent)':               'Direct Messages — the Messages page, nav badge and every send fail',
  'dm_messages (table absent)':              'Direct Messages — the Messages page, nav badge and every send fail',
  'profiles.gender':             'private gender — saving it fails, and every discovery query 500s (gender_fits reads it)',
  'hives.gender_policy':         'Hive membership settings — every discovery query and the hive_members gender guard fail, so joins 500',
  'user_follows (table absent)':             'following people — Follow/Unfollow, follower counts, the Home Network panel and every feed query fail (the feed reads it for personal posts)',
  'users.access_status':                 'the waitlist — every signup and every /api/* request fails closed instead of gating correctly',
  'site_settings (table absent)':        'the waitlist — the on/off toggle and next-group-size setting cannot be read or saved',
  'site_waitlist (table absent)':        'the waitlist — placing in line, invite links and admin let-in all fail',
  'site_waitlist.metro_key':             'early access regions — nobody can save a location, so everyone shows as unknown',
  'site_waitlist.state_code':            'early access regions — California/elsewhere cannot be told apart',
  'site_waitlist.place_label':           'the waitlist page and admin screen — area names fail to display',
  'site_waitlist.location_set_at':       'the required-city step — every waiting user is asked for their city on every visit',
  'site_referrals (table absent)':       'the waitlist — friend credits and reward tiers fail',
  'users.exclude_from_stats':            'the founder dashboard and funnel — marking/unmarking test and seed accounts fails',
  'sign_in_events (table absent)':       'sign-in history — every sign-in write fails silently, and the dashboard\'s Signed in number and People drawer history fail',
  'user_active_days (table absent)':     'the founder dashboard — the Signed in number, Signed-in-this-week tab and Came back measure fail',
  'user_checkins (table absent)':        'the 7-day check-in — showing, answering and dismissing the card all fail, and the Found their people measure fails',
  'users.plus_trial_used_at':            'the Plus free trial — eligibility cannot be determined, so Checkout cannot decide whether to offer a trial',
  'billing_subscriptions.trial_reminder_sent_at': 'the Plus trial day-5 reminder — the worker cannot claim rows, so reminders are never sent (or could be sent twice)',
  'hive_room_reads (table absent)': 'per-room unread counts and read-state — the Rooms sidebar badges, first-unread navigation, and mark read/unread actions all fail',
  'message_group_mentions (table absent)': 'Hive Chat — every message send and edit fails (mentions are recorded as part of sending)',
  'message_mention_alerts (table absent)': 'Hive Chat — every message with a mention fails to send',
  'hive_message_actions.mention_picks': 'scheduled messages — scheduling any message fails',
};

let state = { checked: false, ok: true, missing: [] };
let dataState = { checked: false, ok: true, channellessHives: [] };

export function getSchemaState() {
  return state;
}

export function getDataState() {
  return dataState;
}

/**
 * Data-integrity backstop.
 *
 * getDefaultChannelId logs loudly when it has to repair a channel-less Hive,
 * but that only fires when somebody opens that Hive's chat. "Luu and Chuu" sat
 * channel-less from 24 September precisely because nobody ever did. This
 * catches the Hive nobody has opened yet.
 */
export async function checkHiveChannels() {
  const { rows } = await query(
    `SELECT h.hive_id, h.hive_name
       FROM hives h
      WHERE NOT EXISTS (
        SELECT 1 FROM hive_channels c
         WHERE c.hive_id = h.hive_id AND c.is_default)
      ORDER BY h.created_at
      LIMIT 50`,
  );

  dataState = { checked: true, ok: rows.length === 0, channellessHives: rows };

  if (rows.length) {
    const line = '!'.repeat(72);
    console.error(`\n${line}`);
    reportProblem(`DATA FAULT — ${rows.length} Hive(s) have no default channel`, {
      hiveIds: rows.map(r => r.hive_id),
    });
    console.error(line);
    for (const r of rows) console.error(`    ${r.hive_id}  ${r.hive_name}`);
    console.error('\n  createHive creates #general in-transaction, so these predate that');
    console.error('  fix or were made another way. Chat will self-repair on first open');
    console.error('  (and log), but until then these Hives are in a state the code');
    console.error('  does not expect. /api/health reports 503 while this is non-zero.');
    console.error(`${line}\n`);
  } else {
    console.log('  [startup] data check passed — every Hive has a default channel.');
  }

  return dataState;
}

// `schema` is overridable so the guard can be exercised against a scratch
// schema in tests without touching production tables.
export async function checkSchema({ schema } = {}) {
  if (schema == null) {
    const { rows } = await query(
      'SELECT current_schema() AS schema'
    );
    schema = rows[0]?.schema;
    if (!schema) {
      throw new Error('Unable to determine active database schema');
    }
  }
  const tables = Object.keys(REQUIRED);
  const { rows } = await query(
    `SELECT table_name, column_name
       FROM information_schema.columns
      WHERE table_schema = $2 AND table_name = ANY($1)`,
    [tables, schema],
  );

  const have = new Map();
  for (const r of rows) {
    if (!have.has(r.table_name)) have.set(r.table_name, new Set());
    have.get(r.table_name).add(r.column_name);
  }

  const missing = [];
  for (const [table, cols] of Object.entries(REQUIRED)) {
    const present = have.get(table);
    if (!present) { missing.push(`${table} (table absent)`); continue; }
    for (const c of cols) if (!present.has(c)) missing.push(`${table}.${c}`);
  }

  state = { checked: true, ok: missing.length === 0, missing };

  if (missing.length) {
    const line = '='.repeat(72);
    console.error(`\n${line}`);
    reportProblem('SCHEMA OUT OF DATE — THE DATABASE IS BEHIND THE DEPLOYED CODE', { missing });
    console.error(line);
    console.error(`  ${missing.length} column(s) the code writes do not exist:\n`);
    for (const m of missing) {
      const impact = IMPACT[m];
      console.error(`    MISSING  ${m}${impact ? `\n             breaks: ${impact}` : ''}`);
    }
    console.error('\n  Fix:  npm run db:migrate --prefix server');
    console.error('  /api/health will report 503 until this is resolved.');
    console.error(`${line}\n`);
  } else {
    console.log('  [startup] schema check passed — all required columns present.');
  }

  return state;
}
