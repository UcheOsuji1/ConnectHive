-- ─────────────────────────────────────────────────────────────────────────────
-- ConnectHive Database Schema
-- Run via:  npm run db:migrate
-- ─────────────────────────────────────────────────────────────────────────────

-- UUID generation (pgcrypto ships with Neon/standard Postgres)
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ─── Member ID sequence (CHV-YYYY-NNNNN) ─────────────────────────────────────
CREATE SEQUENCE IF NOT EXISTS chv_member_seq;

-- ─── Users ───────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
  user_id        UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  email          TEXT        UNIQUE NOT NULL,
  member_id      TEXT        UNIQUE NOT NULL DEFAULT
                               'CHV-' || TO_CHAR(NOW(), 'YYYY') || '-' ||
                               LPAD(NEXTVAL('chv_member_seq')::TEXT, 5, '0'),
  password_hash  TEXT        NOT NULL,
  account_status TEXT        NOT NULL DEFAULT 'active',
  last_login     TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Idempotent: add member_id to existing live tables and backfill each row
-- (NEXTVAL is volatile, so Postgres evaluates it once per existing row)
ALTER TABLE users ADD COLUMN IF NOT EXISTS member_id TEXT DEFAULT
  'CHV-' || TO_CHAR(NOW(), 'YYYY') || '-' || LPAD(nextval('chv_member_seq')::TEXT, 5, '0');
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_member_id ON users(member_id);

-- Idempotent: consent record and age floor enforcement
ALTER TABLE users ADD COLUMN IF NOT EXISTS date_of_birth        DATE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS terms_accepted_at    TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS terms_policy_version TEXT;

-- Idempotent: account deletion lifecycle ('active' -> 'pending_deletion' ->
-- 'deleted'). account_status is plain TEXT with no CHECK constraint, so these
-- new states need no constraint widening.
ALTER TABLE users ADD COLUMN IF NOT EXISTS deletion_requested_at  TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS deletion_scheduled_for TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at             TIMESTAMPTZ;

-- ─── Profiles ────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS profiles (
  profile_id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                UUID        UNIQUE NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  full_name              TEXT,
  age                    INT,
  location               TEXT,
  school_company         TEXT,
  bio                    TEXT,
  profile_photo_url      TEXT,
  interests              JSONB       NOT NULL DEFAULT '[]',
  skills                 JSONB       NOT NULL DEFAULT '[]',
  goals                  JSONB       NOT NULL DEFAULT '[]',
  availability           JSONB       NOT NULL DEFAULT '[]',
  personality_type       TEXT,
  connection_preference  TEXT,
  connection_purposes    JSONB       NOT NULL DEFAULT '[]',
  social_preferences     JSONB       NOT NULL DEFAULT '{}',
  group_size_preference  TEXT,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Idempotent column additions for databases created before these columns existed
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS connection_purposes JSONB NOT NULL DEFAULT '[]';
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS social_preferences  JSONB NOT NULL DEFAULT '{}';
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS headline TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS links JSONB NOT NULL DEFAULT '[]';
-- Keyed by Deep Dive category ('project', 'professional'); each value is a
-- normalizeDeepDive() result plus saved_at. Never returned by another user's
-- profile endpoint — see getMemberProfile.
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS deep_dive_answers JSONB NOT NULL DEFAULT '{}';

-- ─── Categories ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS categories (
  category_id    UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  category_name  TEXT        UNIQUE NOT NULL,
  description    TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ─── Hives ───────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS hives (
  hive_id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_user_id        UUID        NOT NULL REFERENCES users(user_id),
  category_id            UUID        REFERENCES categories(category_id),
  hive_name              TEXT        NOT NULL,
  description            TEXT,
  ideal_members          TEXT,
  max_members            INT,
  activation_threshold   INT         NOT NULL DEFAULT 3,
  tags                   JSONB       NOT NULL DEFAULT '[]',
  join_policy            VARCHAR(10) NOT NULL DEFAULT 'open'
                           CHECK (join_policy IN ('open', 'request', 'invite')),
  discoverable           BOOLEAN     NOT NULL DEFAULT TRUE,
  location_type          TEXT        CHECK (location_type IN ('online', 'in-person', 'hybrid')),
  location               TEXT,
  pinned_goal            TEXT,
  ground_rules           TEXT,
  icebreaker             TEXT,
  cadence                TEXT,
  hive_status            TEXT        NOT NULL DEFAULT 'active',
  created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE hives ADD COLUMN IF NOT EXISTS cadence TEXT;
ALTER TABLE hives ADD COLUMN IF NOT EXISTS chat_background TEXT NOT NULL DEFAULT 'classic'
  CHECK (chat_background IN ('classic', 'gold-glow', 'noir'));
ALTER TABLE hives ADD COLUMN IF NOT EXISTS chat_appearance JSONB NOT NULL DEFAULT '{}'::jsonb;
CREATE TABLE IF NOT EXISTS hive_chat_wallpapers (
  hive_id UUID PRIMARY KEY REFERENCES hives(hive_id) ON DELETE CASCADE,
  image BYTEA NOT NULL CHECK (octet_length(image) BETWEEN 1 AND 2097152)
);
ALTER TABLE hives ADD COLUMN IF NOT EXISTS hive_values JSONB NOT NULL DEFAULT '[]';

-- Idempotent: Hive deletion lifecycle ('active'/'archived' -> 'deleted').
-- hive_status is plain TEXT with no CHECK constraint, so this new state
-- needs no constraint widening.
ALTER TABLE hives ADD COLUMN IF NOT EXISTS deleted_at   TIMESTAMPTZ;
ALTER TABLE hives ADD COLUMN IF NOT EXISTS deleted_by   UUID REFERENCES users(user_id);
ALTER TABLE hives ADD COLUMN IF NOT EXISTS purge_after  TIMESTAMPTZ;

-- Project/Professional collab basics (Prompt 78). Vocabulary KEYS only, never
-- display strings — server validates against collabVocabulary.js. No CHECK
-- constraints on the key lists themselves; validateCollab() is the gate.
ALTER TABLE hives ADD COLUMN IF NOT EXISTS project_types        JSONB NOT NULL DEFAULT '[]';
ALTER TABLE hives ADD COLUMN IF NOT EXISTS project_types_other  JSONB NOT NULL DEFAULT '[]';
ALTER TABLE hives ADD COLUMN IF NOT EXISTS project_stage        TEXT;
ALTER TABLE hives ADD COLUMN IF NOT EXISTS project_timeline     TEXT;
ALTER TABLE hives ADD COLUMN IF NOT EXISTS commitment           TEXT;
ALTER TABLE hives ADD COLUMN IF NOT EXISTS work_style           TEXT;
ALTER TABLE hives ADD COLUMN IF NOT EXISTS funding              TEXT;
ALTER TABLE hives ADD COLUMN IF NOT EXISTS compensation         JSONB NOT NULL DEFAULT '[]';
ALTER TABLE hives ADD COLUMN IF NOT EXISTS project_industries   JSONB NOT NULL DEFAULT '[]';
ALTER TABLE hives ADD COLUMN IF NOT EXISTS pro_industries       JSONB NOT NULL DEFAULT '[]';
ALTER TABLE hives ADD COLUMN IF NOT EXISTS career_stages        JSONB NOT NULL DEFAULT '[]';
ALTER TABLE hives ADD COLUMN IF NOT EXISTS audience_scope       TEXT;
ALTER TABLE hives ADD COLUMN IF NOT EXISTS collab_updated_at    TIMESTAMPTZ;

-- ─── Hive code (public identifier: TH- + 6 chars) ──────────────────────────────
-- Never the primary key — sequential UUIDs aren't sequential, but we still don't
-- want the raw hive_id in a URL people paste into group chats. Alphabet drops
-- 0/O and 1/I/L (31 symbols; Crockford-style but stricter — pure Crockford keeps
-- 0 and 1). 6 chars over 31 symbols is ~887M combinations.
CREATE OR REPLACE FUNCTION generate_hive_code() RETURNS TEXT AS $$
DECLARE
  alphabet TEXT := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  code     TEXT := '';
  i        INT;
BEGIN
  FOR i IN 1..6 LOOP
    code := code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
  END LOOP;
  RETURN 'TH-' || code;
END;
$$ LANGUAGE plpgsql;

ALTER TABLE hives ADD COLUMN IF NOT EXISTS hive_code TEXT;

-- Backfill of existing rows moved to migrations/001_backfill_hive_code.sql
-- (writes data — must run exactly once).

ALTER TABLE hives ALTER COLUMN hive_code SET DEFAULT generate_hive_code();
-- SET NOT NULL lives in migrations/001 because it is only valid once the
-- backfill has run; asserting it here would fail on a database that has hives
-- but has not yet been backfilled.
CREATE UNIQUE INDEX IF NOT EXISTS idx_hives_hive_code ON hives(hive_code);

-- ─── Hive Roles (Prompt 78) ───────────────────────────────────────────────────
-- Open roles on a Project Hive. Filled spots are computed (count of active,
-- non-system hive_members with collab_role_id = this role), never stored.
CREATE TABLE IF NOT EXISTS hive_roles (
  role_id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  hive_id          UUID        NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  title            TEXT        NOT NULL,
  slots            INT         NOT NULL CHECK (slots BETWEEN 1 AND 50),
  skills           JSONB       NOT NULL DEFAULT '[]',
  experience_level TEXT,
  status           TEXT        NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  position         INT         NOT NULL DEFAULT 0,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_hive_roles_hive ON hive_roles(hive_id, position);

-- ─── Hive Members ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS hive_members (
  hive_member_id    UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  hive_id           UUID        NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  user_id           UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  role              TEXT        NOT NULL DEFAULT 'member'
                      CHECK (role IN ('owner', 'admin', 'member')),
  membership_status TEXT        NOT NULL DEFAULT 'active',
  joined_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (hive_id, user_id)
);

-- Which hive_roles slot this member fills, if any (Prompt 78). ON DELETE
-- SET NULL: deleting a role never removes the membership, just the slot tie.
ALTER TABLE hive_members ADD COLUMN IF NOT EXISTS collab_role_id UUID REFERENCES hive_roles(role_id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_hive_members_collab_role ON hive_members(collab_role_id);

CREATE TABLE IF NOT EXISTS hive_live_revocations (
  hive_id UUID NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  guard_until TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '11 minutes'),
  attempts INT NOT NULL DEFAULT 0,
  PRIMARY KEY (hive_id, user_id)
);
ALTER TABLE hive_live_revocations ADD COLUMN IF NOT EXISTS check_rooms BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_hive_live_revocations_due ON hive_live_revocations(next_attempt_at);

-- ─── Hive Followers (follow without joining) ─────────────────────────────────
CREATE TABLE IF NOT EXISTS hive_followers (
  follower_id  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  hive_id      UUID        NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  user_id      UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  followed_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (hive_id, user_id)
);

-- ─── Join Requests ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS join_requests (
  request_id       UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  hive_id          UUID        NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  user_id          UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  request_message  TEXT,
  status           TEXT        NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending', 'accepted', 'rejected')),
  requested_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at      TIMESTAMPTZ,
  reviewed_by      UUID        REFERENCES users(user_id),
  UNIQUE (hive_id, user_id)
);

-- Which open role this request is for, if any (Prompt 78).
ALTER TABLE join_requests ADD COLUMN IF NOT EXISTS role_id        UUID REFERENCES hive_roles(role_id) ON DELETE SET NULL;
ALTER TABLE join_requests ADD COLUMN IF NOT EXISTS portfolio_url  TEXT;
CREATE INDEX IF NOT EXISTS idx_join_requests_role ON join_requests(role_id);

-- ─── Messages ────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS messages (
  message_id      UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  hive_id         UUID        NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  sender_user_id  UUID        NOT NULL REFERENCES users(user_id),
  message_text    TEXT        NOT NULL,
  message_status  TEXT        NOT NULL DEFAULT 'sent',
  sent_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ─── Compatibility Scores ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS compatibility_scores (
  compatibility_id   UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            UUID         NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  hive_id            UUID         NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  category_score     NUMERIC(5,2) NOT NULL DEFAULT 0,
  interest_score     NUMERIC(5,2) NOT NULL DEFAULT 0,
  skill_score        NUMERIC(5,2) NOT NULL DEFAULT 0,
  goal_score         NUMERIC(5,2) NOT NULL DEFAULT 0,
  location_score     NUMERIC(5,2) NOT NULL DEFAULT 0,
  availability_score NUMERIC(5,2) NOT NULL DEFAULT 0,
  personality_score  NUMERIC(5,2) NOT NULL DEFAULT 0,
  total_score        NUMERIC(5,2) NOT NULL DEFAULT 0,
  calculated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, hive_id)
);

-- Prompt 81: the full collab (or purpose) factor object, plus the scorer
-- version that produced it. A reader sees scorer_version < 2 (or missing)
-- on a Project/Professional Hive and recomputes instead of trusting the old
-- category_score/interest_score/... columns, which never carried roleFit,
-- industry, careerStage, etc. No backfill — old rows just refresh on next read.
ALTER TABLE compatibility_scores ADD COLUMN IF NOT EXISTS factors JSONB;
ALTER TABLE compatibility_scores ADD COLUMN IF NOT EXISTS scorer_version INT;

-- ─── Waitlist (cold-start / founder queue) ───────────────────────────────────
CREATE TABLE IF NOT EXISTS waitlist (
  waitlist_id  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  category_id  UUID        REFERENCES categories(category_id),
  location     TEXT,
  status       TEXT        NOT NULL DEFAULT 'waiting',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ─── Hive Posts ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS hive_posts (
  post_id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  hive_id         UUID        NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  author_user_id  UUID        NOT NULL REFERENCES users(user_id),
  post_type       TEXT        NOT NULL DEFAULT 'update'
                    CHECK (post_type IN ('update', 'event')),
  headline        TEXT        NOT NULL,
  body            TEXT,
  media_url       TEXT,
  event_at        TIMESTAMPTZ,
  event_location  TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ─── Post Reactions ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS post_reactions (
  reaction_id  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id      UUID        NOT NULL REFERENCES hive_posts(post_id) ON DELETE CASCADE,
  user_id      UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  reaction     TEXT        NOT NULL DEFAULT 'like',
  reacted_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (post_id, user_id)
);

-- ─── Post Comments ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS post_comments (
  comment_id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id            UUID        NOT NULL REFERENCES hive_posts(post_id) ON DELETE CASCADE,
  user_id            UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  parent_comment_id  UUID        REFERENCES post_comments(comment_id) ON DELETE CASCADE,
  body               TEXT        NOT NULL,
  commented_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE post_comments ADD COLUMN IF NOT EXISTS
  parent_comment_id UUID REFERENCES post_comments(comment_id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_comments_parent ON post_comments(parent_comment_id);

-- ─── Pairwise User Compatibility Cache ───────────────────────────────────────
CREATE TABLE IF NOT EXISTS user_compatibility (
  pair_id            UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  user_a             UUID         NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  user_b             UUID         NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  interests_score    NUMERIC(5,2) NOT NULL DEFAULT 0,
  goals_score        NUMERIC(5,2) NOT NULL DEFAULT 0,
  personality_score  NUMERIC(5,2) NOT NULL DEFAULT 0,
  availability_score NUMERIC(5,2) NOT NULL DEFAULT 0,
  age_score          NUMERIC(5,2) NOT NULL DEFAULT 0,
  total_score        NUMERIC(5,2) NOT NULL DEFAULT 0,
  calculated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CHECK (user_a < user_b),
  UNIQUE (user_a, user_b)
);
ALTER TABLE user_compatibility ADD COLUMN IF NOT EXISTS interests_score    NUMERIC(5,2) NOT NULL DEFAULT 0;
ALTER TABLE user_compatibility ADD COLUMN IF NOT EXISTS goals_score        NUMERIC(5,2) NOT NULL DEFAULT 0;
ALTER TABLE user_compatibility ADD COLUMN IF NOT EXISTS personality_score  NUMERIC(5,2) NOT NULL DEFAULT 0;
ALTER TABLE user_compatibility ADD COLUMN IF NOT EXISTS availability_score NUMERIC(5,2) NOT NULL DEFAULT 0;
ALTER TABLE user_compatibility ADD COLUMN IF NOT EXISTS age_score          NUMERIC(5,2) NOT NULL DEFAULT 0;
ALTER TABLE user_compatibility ADD COLUMN IF NOT EXISTS total_score        NUMERIC(5,2) NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_user_compat_a ON user_compatibility(user_a);
CREATE INDEX IF NOT EXISTS idx_user_compat_b ON user_compatibility(user_b);

-- ─── Indexes ──────────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_profiles_user_id          ON profiles(user_id);
CREATE INDEX IF NOT EXISTS idx_hives_creator             ON hives(creator_user_id);
CREATE INDEX IF NOT EXISTS idx_hives_category            ON hives(category_id);
CREATE INDEX IF NOT EXISTS idx_hive_members_hive         ON hive_members(hive_id);
CREATE INDEX IF NOT EXISTS idx_hive_members_user         ON hive_members(user_id);
CREATE INDEX IF NOT EXISTS idx_join_requests_hive        ON join_requests(hive_id);
CREATE INDEX IF NOT EXISTS idx_join_requests_user        ON join_requests(user_id);
CREATE INDEX IF NOT EXISTS idx_messages_hive_sent        ON messages(hive_id, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_compat_user               ON compatibility_scores(user_id);
CREATE INDEX IF NOT EXISTS idx_compat_hive               ON compatibility_scores(hive_id);
CREATE INDEX IF NOT EXISTS idx_waitlist_category         ON waitlist(category_id);
CREATE INDEX IF NOT EXISTS idx_hive_followers_hive       ON hive_followers(hive_id);
CREATE INDEX IF NOT EXISTS idx_hive_followers_user       ON hive_followers(user_id);
CREATE INDEX IF NOT EXISTS idx_posts_hive                ON hive_posts(hive_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_posts_author              ON hive_posts(author_user_id);
CREATE INDEX IF NOT EXISTS idx_reactions_post            ON post_reactions(post_id);
CREATE INDEX IF NOT EXISTS idx_comments_post             ON post_comments(post_id, commented_at);

-- ─── Allow milestone + welcome posts (idempotent — drop old constraint, add new) ─
ALTER TABLE hive_posts DROP CONSTRAINT IF EXISTS hive_posts_post_type_check;
ALTER TABLE hive_posts ADD CONSTRAINT hive_posts_post_type_check
  CHECK (post_type IN ('update', 'event', 'milestone', 'welcome', 'completion', 'memory'));

-- ─── Notifications ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS notifications (
  notification_id  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  type             TEXT        NOT NULL,
  title            TEXT        NOT NULL,
  body             TEXT,
  hive_id          UUID        REFERENCES hives(hive_id) ON DELETE SET NULL,
  actor_user_id    UUID        REFERENCES users(user_id) ON DELETE SET NULL,
  link             TEXT,
  read             BOOLEAN     NOT NULL DEFAULT false,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at DESC);

-- ─── Join ceremony — first-open welcome flag ────────────────────────────────
ALTER TABLE hive_members ADD COLUMN IF NOT EXISTS welcome_seen_at TIMESTAMPTZ NULL;
-- The backfill that used to sit here moved to
-- migrations/002_backfill_welcome_seen.sql. It must NEVER run on every deploy:
-- welcome_seen_at IS NULL is also the state of every member who joined since
-- the last deploy, so repeating it suppresses their welcome takeover silently.
-- 69 rows were damaged and restored this way on 2026-09-25 — see that file.

-- ─── Hive last-seen tracking ─────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS hive_last_seen (
  user_id      UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  hive_id      UUID        NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, hive_id)
);
CREATE INDEX IF NOT EXISTS idx_hive_last_seen_user ON hive_last_seen(user_id);

-- ─── Phase 2: Member Onboarding Engine ───────────────────────────────────────

-- One row per hive; created lazily on first settings access
CREATE TABLE IF NOT EXISTS hive_onboarding_settings (
  hive_id              UUID        PRIMARY KEY REFERENCES hives(hive_id) ON DELETE CASCADE,
  join_experience      TEXT        NOT NULL DEFAULT 'standard'
                         CHECK (join_experience IN ('simple', 'standard', 'guided', 'application')),
  welcome_message      TEXT,
  show_welcome_banner  BOOLEAN     NOT NULL DEFAULT TRUE,
  show_owner_note      BOOLEAN     NOT NULL DEFAULT TRUE,
  require_photo        BOOLEAN     NOT NULL DEFAULT FALSE,
  send_welcome_notif   BOOLEAN     NOT NULL DEFAULT TRUE,
  completion_unlocks   BOOLEAN     NOT NULL DEFAULT FALSE,
  steps_seeded         BOOLEAN     NOT NULL DEFAULT FALSE,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Ordered checklist steps per hive; seeded lazily with 6 defaults on first GET
CREATE TABLE IF NOT EXISTS hive_onboarding_steps (
  step_id      UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  hive_id      UUID        NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  title        TEXT        NOT NULL,
  description  TEXT,
  is_required  BOOLEAN     NOT NULL DEFAULT TRUE,
  step_order   INT         NOT NULL DEFAULT 0,
  step_type    TEXT        NOT NULL DEFAULT 'task'
                 CHECK (step_type IN ('task', 'link', 'read')),
  link_url     TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_onboarding_steps_hive
  ON hive_onboarding_steps(hive_id, step_order);

-- One row per (hive, user, step) when the member marks a step done
CREATE TABLE IF NOT EXISTS member_onboarding_progress (
  progress_id   UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  hive_id       UUID        NOT NULL REFERENCES hives(hive_id)             ON DELETE CASCADE,
  user_id       UUID        NOT NULL REFERENCES users(user_id)              ON DELETE CASCADE,
  step_id       UUID        NOT NULL REFERENCES hive_onboarding_steps(step_id) ON DELETE CASCADE,
  completed_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (hive_id, user_id, step_id)
);
CREATE INDEX IF NOT EXISTS idx_onboarding_progress_member
  ON member_onboarding_progress(hive_id, user_id);

-- Onboarding lifecycle columns on hive_members
-- Default 'completed' so all pre-existing members are treated as done
ALTER TABLE hive_members ADD COLUMN IF NOT EXISTS onboarding_status
  TEXT NOT NULL DEFAULT 'completed';
ALTER TABLE hive_members ADD COLUMN IF NOT EXISTS onboarding_started_at   TIMESTAMPTZ;
ALTER TABLE hive_members ADD COLUMN IF NOT EXISTS onboarding_completed_at TIMESTAMPTZ;

-- Allow completion-celebration posts
ALTER TABLE hive_posts DROP CONSTRAINT IF EXISTS hive_posts_post_type_check;
ALTER TABLE hive_posts ADD CONSTRAINT hive_posts_post_type_check
  CHECK (post_type IN ('update', 'event', 'milestone', 'welcome', 'completion', 'memory'));

-- ─── Onboarding settings v2: expand join_experience + new toggle/rules columns ─
-- Drop old 3-value constraint and replace with 4-value (idempotent)
ALTER TABLE hive_onboarding_settings DROP CONSTRAINT IF EXISTS hive_onboarding_settings_join_experience_check;
ALTER TABLE hive_onboarding_settings ADD CONSTRAINT hive_onboarding_settings_join_experience_check
  CHECK (join_experience IN ('simple', 'standard', 'guided', 'application'));

-- steps_seeded was added to the CREATE TABLE definition but the table pre-existed;
-- this ALTER TABLE ensures the column exists on all live databases
ALTER TABLE hive_onboarding_settings ADD COLUMN IF NOT EXISTS steps_seeded BOOLEAN NOT NULL DEFAULT FALSE;

-- Welcome & Celebration toggles
ALTER TABLE hive_onboarding_settings ADD COLUMN IF NOT EXISTS notify_hive_on_join  BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE hive_onboarding_settings ADD COLUMN IF NOT EXISTS generate_certificate  BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE hive_onboarding_settings ADD COLUMN IF NOT EXISTS auto_welcome_post     BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE hive_onboarding_settings ADD COLUMN IF NOT EXISTS notify_owner_start    BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE hive_onboarding_settings ADD COLUMN IF NOT EXISTS show_activity_badge   BOOLEAN NOT NULL DEFAULT FALSE;

-- Rules & Completion fields
ALTER TABLE hive_onboarding_settings ADD COLUMN IF NOT EXISTS deadline_days         INT;
ALTER TABLE hive_onboarding_settings ADD COLUMN IF NOT EXISTS access_mode           TEXT NOT NULL DEFAULT 'full';
ALTER TABLE hive_onboarding_settings ADD COLUMN IF NOT EXISTS trigger_welcome_msg   BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE hive_onboarding_settings ADD COLUMN IF NOT EXISTS trigger_assign_role   BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE hive_onboarding_settings ADD COLUMN IF NOT EXISTS trigger_default_role  TEXT;
ALTER TABLE hive_onboarding_settings ADD COLUMN IF NOT EXISTS trigger_unlock_access BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE hive_onboarding_settings ADD COLUMN IF NOT EXISTS trigger_welcome_text  TEXT;

-- ── Hive media (idempotent — safe to re-run) ──────────────────────────────
ALTER TABLE hives ADD COLUMN IF NOT EXISTS banner_url TEXT NULL;
ALTER TABLE hives ADD COLUMN IF NOT EXISTS logo_url   TEXT NULL;

-- ─── Event RSVPs (post_type='event' posts) ───────────────────────────────────
CREATE TABLE IF NOT EXISTS event_rsvps (
  rsvp_id     UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id     UUID        NOT NULL REFERENCES hive_posts(post_id) ON DELETE CASCADE,
  user_id     UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  rsvp_status TEXT        NOT NULL DEFAULT 'going' CHECK (rsvp_status IN ('going')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (post_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_event_rsvps_post ON event_rsvps(post_id);

-- ─── Chat schema additions ────────────────────────────────────────────────────
ALTER TABLE messages ADD COLUMN IF NOT EXISTS edited_at             TIMESTAMPTZ;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS deleted_at            TIMESTAMPTZ;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS reply_to_message_id   UUID REFERENCES messages(message_id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS message_reactions (
  reaction_id UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id  UUID        NOT NULL REFERENCES messages(message_id) ON DELETE CASCADE,
  user_id     UUID        NOT NULL REFERENCES users(user_id)       ON DELETE CASCADE,
  emoji       TEXT        NOT NULL,
  reacted_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (message_id, user_id, emoji)
);
CREATE INDEX IF NOT EXISTS idx_message_reactions_message ON message_reactions(message_id);

-- ─── AI explanation cache ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS ai_explanations (
  explanation_id UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  scope          TEXT        NOT NULL CHECK (scope IN ('hive_fit', 'discovery')),
  hive_id        UUID        NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  user_id        UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  content        JSONB       NOT NULL,
  model          TEXT,
  generated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (scope, hive_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_ai_explanations_lookup ON ai_explanations(scope, hive_id, user_id);

-- ─── Message attachments ───────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS message_attachments (
  attachment_id UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id    UUID        NOT NULL REFERENCES messages(message_id) ON DELETE CASCADE,
  url           TEXT        NOT NULL,
  resource_type TEXT        CHECK (resource_type IN ('image','video','raw')),
  file_name     TEXT,
  mime_type     TEXT,
  bytes         BIGINT,
  width         INT,
  height        INT,
  position      INT         NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_message_attachments_msg ON message_attachments(message_id, position);

-- ─── Presence status ───────────────────────────────────────────────────────────
ALTER TABLE users ADD COLUMN IF NOT EXISTS presence_status TEXT NOT NULL DEFAULT 'online';
-- Drop-then-add so re-running the schema does not error on the CHECK constraint
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_presence_status_check;
ALTER TABLE users ADD CONSTRAINT users_presence_status_check
  CHECK (presence_status IN ('online','away','busy','invisible'));

-- ─── Hive channels ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS hive_channels (
  channel_id   UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  hive_id      UUID        NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  name         TEXT        NOT NULL,
  description  TEXT,
  icon         TEXT,
  channel_type TEXT        NOT NULL DEFAULT 'text'
                           CHECK (channel_type IN ('text','announcement','resource','planning','voice','video')),
  is_default   BOOLEAN     NOT NULL DEFAULT FALSE,
  position     INT         NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Exactly one default channel per hive
CREATE UNIQUE INDEX IF NOT EXISTS idx_hive_channels_one_default
  ON hive_channels (hive_id) WHERE is_default;
-- Case-insensitive unique name per hive
CREATE UNIQUE INDEX IF NOT EXISTS idx_hive_channels_name_ci
  ON hive_channels (hive_id, LOWER(name));

-- Default #general seeding moved to migrations/003_seed_default_channels.sql
-- (writes data — must run exactly once).

-- ─── messages.channel_id ──────────────────────────────────────────────────────
-- Nullable by design: messages written by an older build are never orphaned.
ALTER TABLE messages ADD COLUMN IF NOT EXISTS
  channel_id UUID REFERENCES hive_channels(channel_id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_messages_channel ON messages(channel_id);

ALTER TABLE hive_channels ADD COLUMN IF NOT EXISTS room_section TEXT
  CHECK (length(room_section) <= 36);
ALTER TABLE hive_channels ADD COLUMN IF NOT EXISTS background_preset TEXT
  CHECK (background_preset IN ('classic', 'gold-glow', 'noir'));

CREATE TABLE IF NOT EXISTS hive_message_bookmarks (
  user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  message_id UUID NOT NULL REFERENCES messages(message_id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, message_id)
);
CREATE INDEX IF NOT EXISTS idx_hive_message_bookmarks_message ON hive_message_bookmarks(message_id);

ALTER TABLE hive_posts ADD COLUMN IF NOT EXISTS chat_source_message_id UUID
  REFERENCES messages(message_id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_hive_posts_chat_source ON hive_posts(chat_source_message_id)
  WHERE chat_source_message_id IS NOT NULL;

-- Backfill of existing messages moved to
-- migrations/004_backfill_message_channel_id.sql (writes data — runs once).

-- Soft-delete support for channels (idempotent)
ALTER TABLE hive_channels ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;
ALTER TABLE hive_channels ADD COLUMN IF NOT EXISTS staff_posts_only BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE hive_channels ADD COLUMN IF NOT EXISTS attachments_disabled BOOLEAN NOT NULL DEFAULT FALSE;

-- ─── Data repair: demote stale elevated roles on non-active rows ──────────────
-- Moved to migrations/005_repair_stale_member_roles.sql. A repair that runs on
-- every deploy hides the regression it was written to fix.

-- ─── Auth additions ───────────────────────────────────────────────────────────

-- Google-only accounts have no password; allow NULL.
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;

-- Email verification flag (set TRUE after the user clicks the link).
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified   BOOLEAN NOT NULL DEFAULT FALSE;

-- Increment to invalidate all existing JWTs for a user (logout-everywhere, password reset).
ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version    INT     NOT NULL DEFAULT 0;

-- ─── auth_identities — OAuth provider links ───────────────────────────────────
CREATE TABLE IF NOT EXISTS auth_identities (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  provider         TEXT        NOT NULL,           -- 'google'
  provider_user_id TEXT        NOT NULL,
  email            TEXT        NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (provider, provider_user_id)
);
CREATE INDEX IF NOT EXISTS idx_auth_identities_user_id ON auth_identities(user_id);

-- ─── auth_tokens — email verification + password reset ───────────────────────
CREATE TABLE IF NOT EXISTS auth_tokens (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  type       TEXT        NOT NULL,    -- 'email_verification' | 'password_reset'
  token_hash TEXT        NOT NULL,   -- SHA-256 hex of the raw token sent to user
  expires_at TIMESTAMPTZ NOT NULL,
  used_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_auth_tokens_user_id ON auth_tokens(user_id);

-- ─── Post visibility ──────────────────────────────────────────────────────────
-- 'hive'   = members only (default, every pre-existing post stays private)
-- 'public' = members + followers
ALTER TABLE hive_posts ADD COLUMN IF NOT EXISTS visibility TEXT NOT NULL DEFAULT 'hive'
  CHECK (visibility IN ('hive','public'));
CREATE INDEX IF NOT EXISTS idx_hive_posts_visibility ON hive_posts(hive_id, visibility);

-- ─── Plans (Phase 1b) ─────────────────────────────────────────────────────────
-- A "plan" is a hive_posts row with post_type = 'event'. No plans table: these
-- columns extend the existing event post. Both are nullable and deliberately
-- NOT backfilled — a NULL plan_type is read as 'other' by the application.

ALTER TABLE hive_posts ADD COLUMN IF NOT EXISTS event_end_at TIMESTAMPTZ;
ALTER TABLE hive_posts ADD COLUMN IF NOT EXISTS plan_type    TEXT;

-- Drop-then-add so re-running the schema does not error on the CHECK.
ALTER TABLE hive_posts DROP CONSTRAINT IF EXISTS hive_posts_plan_type_check;
ALTER TABLE hive_posts ADD CONSTRAINT hive_posts_plan_type_check
  CHECK (plan_type IS NULL OR plan_type IN
    ('networking','hangout','food_drinks','outdoors','games','meeting','workshop','trip','other'));

ALTER TABLE hive_posts DROP CONSTRAINT IF EXISTS hive_posts_event_end_check;
ALTER TABLE hive_posts ADD CONSTRAINT hive_posts_event_end_check
  CHECK (event_end_at IS NULL OR (event_at IS NOT NULL AND event_end_at > event_at));

-- Widen RSVP states from the original 'going'-only check. Every existing row is
-- already 'going', so this changes no data.
ALTER TABLE event_rsvps DROP CONSTRAINT IF EXISTS event_rsvps_rsvp_status_check;
ALTER TABLE event_rsvps ADD CONSTRAINT event_rsvps_rsvp_status_check
  CHECK (rsvp_status IN ('going','maybe','not_going'));

ALTER TABLE event_rsvps ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- Partial index: the Plans page always filters to event posts within one Hive.
CREATE INDEX IF NOT EXISTS idx_hive_posts_plans
  ON hive_posts(hive_id, event_at) WHERE post_type = 'event';

-- ─── Pinned messages (Prompt 54b) ─────────────────────────────────────────────
ALTER TABLE messages ADD COLUMN IF NOT EXISTS pinned_at TIMESTAMPTZ;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS pinned_by UUID REFERENCES users(user_id);

-- Partial index: the pins list always asks for one room's pinned messages,
-- newest first, and pinned rows are a tiny fraction of the table.
CREATE INDEX IF NOT EXISTS idx_messages_pinned
  ON messages(channel_id, pinned_at DESC) WHERE pinned_at IS NOT NULL;

-- ─── Plan messages and polls in chat (Prompt 54b) ─────────────────────────────
ALTER TABLE messages ADD COLUMN IF NOT EXISTS plan_post_id UUID
  REFERENCES hive_posts(post_id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS hive_polls (
  poll_id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  hive_id         UUID        NOT NULL REFERENCES hives(hive_id)        ON DELETE CASCADE,
  channel_id      UUID        NOT NULL REFERENCES hive_channels(channel_id) ON DELETE CASCADE,
  created_by      UUID        NOT NULL REFERENCES users(user_id),
  question        TEXT        NOT NULL CHECK (char_length(question) BETWEEN 1 AND 200),
  allows_multiple BOOLEAN     NOT NULL DEFAULT FALSE,
  closes_at       TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hive_poll_options (
  option_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  poll_id   UUID NOT NULL REFERENCES hive_polls(poll_id) ON DELETE CASCADE,
  label     TEXT NOT NULL CHECK (char_length(label) BETWEEN 1 AND 80),
  position  INT  NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS hive_poll_votes (
  poll_id   UUID        NOT NULL REFERENCES hive_polls(poll_id)        ON DELETE CASCADE,
  option_id UUID        NOT NULL REFERENCES hive_poll_options(option_id) ON DELETE CASCADE,
  user_id   UUID        NOT NULL REFERENCES users(user_id)             ON DELETE CASCADE,
  voted_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (poll_id, option_id, user_id)
);

ALTER TABLE messages ADD COLUMN IF NOT EXISTS poll_id UUID
  REFERENCES hive_polls(poll_id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_poll_options_poll ON hive_poll_options(poll_id, position);
CREATE INDEX IF NOT EXISTS idx_poll_votes_poll   ON hive_poll_votes(poll_id);

-- ─── @mentions (Prompt 54b) ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS message_mentions (
  message_id UUID NOT NULL REFERENCES messages(message_id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES users(user_id)       ON DELETE CASCADE,
  PRIMARY KEY (message_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_message_mentions_user ON message_mentions(user_id);

-- ─── Hive identity: tagline, purpose, founder note (Prompt 55) ────────────────
ALTER TABLE hives ADD COLUMN IF NOT EXISTS tagline      TEXT NULL;
ALTER TABLE hives ADD COLUMN IF NOT EXISTS purpose      TEXT NULL;
ALTER TABLE hives ADD COLUMN IF NOT EXISTS founder_note TEXT NULL;

ALTER TABLE hives DROP CONSTRAINT IF EXISTS hives_tagline_check;
ALTER TABLE hives ADD CONSTRAINT hives_tagline_check
  CHECK (tagline IS NULL OR char_length(tagline) BETWEEN 1 AND 90);

ALTER TABLE hives DROP CONSTRAINT IF EXISTS hives_purpose_check;
ALTER TABLE hives ADD CONSTRAINT hives_purpose_check
  CHECK (purpose IS NULL OR char_length(purpose) <= 500);

ALTER TABLE hives DROP CONSTRAINT IF EXISTS hives_founder_note_check;
ALTER TABLE hives ADD CONSTRAINT hives_founder_note_check
  CHECK (founder_note IS NULL OR char_length(founder_note) <= 2000);

-- ─── Media & Files library (Prompt 56) ─────────────────────────────────────────
-- Direct uploads made from the Media & Files page itself. Chat attachments and
-- plan covers already have their own tables/columns — this is only for files
-- that don't belong to a message or a plan.
CREATE TABLE IF NOT EXISTS hive_uploads (
  upload_id     UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  hive_id       UUID        NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  uploaded_by   UUID        NOT NULL REFERENCES users(user_id),
  url           TEXT        NOT NULL,
  resource_type TEXT        CHECK (resource_type IN ('image','video','raw')),
  file_name     TEXT,
  mime_type     TEXT,
  bytes         BIGINT,
  width         INT,
  height        INT,
  title         TEXT        CHECK (title IS NULL OR char_length(title) <= 120),
  description   TEXT        CHECK (description IS NULL OR char_length(description) <= 300),
  plan_post_id  UUID        REFERENCES hive_posts(post_id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_hive_uploads_hive
  ON hive_uploads(hive_id, created_at DESC) WHERE deleted_at IS NULL;

-- Links and resources shared from the Media & Files page. Previews are title +
-- domain only — nothing is ever fetched server-side (SSRF-safe by construction).
CREATE TABLE IF NOT EXISTS hive_links (
  link_id       UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  hive_id       UUID        NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  added_by      UUID        NOT NULL REFERENCES users(user_id),
  url           TEXT        NOT NULL CHECK (char_length(url) <= 2000),
  title         TEXT        NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  description   TEXT        CHECK (description IS NULL OR char_length(description) <= 300),
  plan_post_id  UUID        REFERENCES hive_posts(post_id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_hive_links_hive
  ON hive_links(hive_id, created_at DESC) WHERE deleted_at IS NULL;

-- ─── Guided member onboarding sequence (Prompt 57) ─────────────────────────────
-- Per-screen enabled/required flags for the 5-screen sequence. Screen 1 ("You're
-- in") has no entry here — it's always on, per spec. Keyed by screen number as
-- a JSONB object rather than 8 booleans so adding a screen later is a data
-- change, not a migration.
ALTER TABLE hive_onboarding_settings ADD COLUMN IF NOT EXISTS screen_config JSONB NOT NULL DEFAULT
  '{"2":{"enabled":true,"required":false},"3":{"enabled":true,"required":false},"4":{"enabled":true,"required":false},"5":{"enabled":true,"required":false}}';
ALTER TABLE hive_onboarding_settings ADD COLUMN IF NOT EXISTS rules_acceptance_required  BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE hive_onboarding_settings ADD COLUMN IF NOT EXISTS category_questions_enabled BOOLEAN NOT NULL DEFAULT TRUE;
-- Ordered [{id, prompt, type:'text'|'choice', options?}], prefilled per category
-- on first open of the builder (Part 2.3), editable up to 6. Guarded by its own
-- seeded flag, same idiom as steps_seeded, so an owner who deliberately clears
-- every question doesn't get them silently reseeded.
ALTER TABLE hive_onboarding_settings ADD COLUMN IF NOT EXISTS intro_questions JSONB NOT NULL DEFAULT '[]';
ALTER TABLE hive_onboarding_settings ADD COLUMN IF NOT EXISTS intro_questions_seeded BOOLEAN NOT NULL DEFAULT FALSE;

-- Resume position in the 5-screen sequence, so a refresh on screen 3 reopens
-- on screen 3 rather than restarting.
ALTER TABLE hive_members ADD COLUMN IF NOT EXISTS onboarding_screen SMALLINT NOT NULL DEFAULT 1;
ALTER TABLE hive_members DROP CONSTRAINT IF EXISTS hive_members_onboarding_screen_check;
ALTER TABLE hive_members ADD CONSTRAINT hive_members_onboarding_screen_check
  CHECK (onboarding_screen BETWEEN 1 AND 5);

-- Screen 3 ("Make yourself known") writes here — Hive-local only, never the
-- member's global profile.
CREATE TABLE IF NOT EXISTS hive_member_intros (
  intro_id   UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  hive_id    UUID        NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  user_id    UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  intro      TEXT        CHECK (intro IS NULL OR char_length(intro) <= 280),
  interests  JSONB       NOT NULL DEFAULT '[]',
  answers    JSONB       NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (hive_id, user_id)
);

-- ─── Per-Hive notification preferences (Prompt 58) ─────────────────────────────
-- No row = all defaults (mentions/plans/announcements/rsvp_reminders on;
-- new_members/all_messages off). A column left NULL within an existing row
-- falls back to that same per-category default — see shouldNotify().
CREATE TABLE IF NOT EXISTS hive_notification_prefs (
  hive_id        UUID        NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  user_id        UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  mentions       BOOLEAN,
  plans          BOOLEAN,
  rsvp_reminders BOOLEAN,
  new_members    BOOLEAN,
  announcements  BOOLEAN,
  all_messages   BOOLEAN,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (hive_id, user_id)
);
-- Added after the table first existed — ALTER, not the CREATE above, is what
-- actually reaches a database that already has this table (Prompt 62 Part 1).
ALTER TABLE hive_notification_prefs ADD COLUMN IF NOT EXISTS costs BOOLEAN;
ALTER TABLE hive_notification_prefs ADD COLUMN IF NOT EXISTS matches BOOLEAN;
ALTER TABLE hive_notification_prefs ADD COLUMN IF NOT EXISTS opportunities BOOLEAN;
ALTER TABLE hive_notification_prefs ADD COLUMN IF NOT EXISTS tasks BOOLEAN;

-- Idempotency ledger for the 24h-before RSVP reminder job — one row per
-- (plan, recipient) ever sent, so re-running the job (every 15 min, or after
-- a restart) never double-sends.
CREATE TABLE IF NOT EXISTS plan_reminders_sent (
  post_id    UUID        NOT NULL REFERENCES hive_posts(post_id) ON DELETE CASCADE,
  user_id    UUID        NOT NULL REFERENCES users(user_id)      ON DELETE CASCADE,
  sent_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (post_id, user_id)
);

-- ─── Plan rules — owner-only, suggestions, Hive votes (Prompt 60) ──────────────
-- Every existing Hive keeps today's behaviour (owners-only, owner-approved)
-- via these defaults — deliberately NOT backfilled, there is nothing to fix.
ALTER TABLE hives ADD COLUMN IF NOT EXISTS plan_proposers TEXT NOT NULL DEFAULT 'owners';
ALTER TABLE hives DROP CONSTRAINT IF EXISTS hives_plan_proposers_check;
ALTER TABLE hives ADD CONSTRAINT hives_plan_proposers_check
  CHECK (plan_proposers IN ('owners','members'));

ALTER TABLE hives ADD COLUMN IF NOT EXISTS plan_approval TEXT NOT NULL DEFAULT 'owner';
ALTER TABLE hives DROP CONSTRAINT IF EXISTS hives_plan_approval_check;
ALTER TABLE hives ADD CONSTRAINT hives_plan_approval_check
  CHECK (plan_approval IN ('owner','vote'));

ALTER TABLE hives ADD COLUMN IF NOT EXISTS vote_min_yes INT NOT NULL DEFAULT 3;
ALTER TABLE hives DROP CONSTRAINT IF EXISTS hives_vote_min_yes_check;
ALTER TABLE hives ADD CONSTRAINT hives_vote_min_yes_check
  CHECK (vote_min_yes BETWEEN 1 AND 50);

ALTER TABLE hives ADD COLUMN IF NOT EXISTS vote_window_hours INT NOT NULL DEFAULT 48;
ALTER TABLE hives DROP CONSTRAINT IF EXISTS hives_vote_window_hours_check;
ALTER TABLE hives ADD CONSTRAINT hives_vote_window_hours_check
  CHECK (vote_window_hours BETWEEN 6 AND 168);

ALTER TABLE hives ADD COLUMN IF NOT EXISTS suggestions_per_day INT NOT NULL DEFAULT 3;
ALTER TABLE hives DROP CONSTRAINT IF EXISTS hives_suggestions_per_day_check;
ALTER TABLE hives ADD CONSTRAINT hives_suggestions_per_day_check
  CHECK (suggestions_per_day BETWEEN 1 AND 20);

-- A pending suggestion holds the same plan fields createPlan validates and
-- inserts into hive_posts; on approval they're copied across verbatim by
-- insertPlan, inside the same transaction that resolves the suggestion.
CREATE TABLE IF NOT EXISTS hive_plan_suggestions (
  suggestion_id   UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  hive_id         UUID        NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  channel_id      UUID        NOT NULL REFERENCES hive_channels(channel_id) ON DELETE CASCADE,
  suggested_by    UUID        NOT NULL REFERENCES users(user_id),
  title           TEXT        NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  plan_type       TEXT        CHECK (plan_type IS NULL OR plan_type IN
                    ('networking','hangout','food_drinks','outdoors','games','meeting','workshop','trip','other')),
  event_at        TIMESTAMPTZ NOT NULL,
  event_end_at    TIMESTAMPTZ CHECK (event_end_at IS NULL OR event_end_at > event_at),
  event_location  TEXT        CHECK (event_location IS NULL OR char_length(event_location) <= 200),
  description     TEXT        CHECK (description IS NULL OR char_length(description) <= 2000),
  media_url       TEXT,
  visibility      TEXT        NOT NULL DEFAULT 'hive' CHECK (visibility IN ('hive','public')),
  status          TEXT        NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending','approved','declined','expired','withdrawn')),
  closes_at       TIMESTAMPTZ NOT NULL,
  resolved_at     TIMESTAMPTZ,
  -- NULL for a vote outcome (the deadline/threshold resolved it); set to the
  -- overriding owner/admin's user_id when they approved, declined, or the
  -- suggester when they withdrew — so "who closed this" is always answerable.
  resolved_by     UUID        REFERENCES users(user_id),
  plan_post_id    UUID        REFERENCES hive_posts(post_id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_plan_suggestions_status  ON hive_plan_suggestions(hive_id, status, closes_at);
CREATE INDEX IF NOT EXISTS idx_plan_suggestions_by_user ON hive_plan_suggestions(suggested_by, created_at);

CREATE TABLE IF NOT EXISTS hive_plan_suggestion_votes (
  suggestion_id UUID        NOT NULL REFERENCES hive_plan_suggestions(suggestion_id) ON DELETE CASCADE,
  user_id       UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  vote          TEXT        NOT NULL CHECK (vote IN ('yes','no')),
  voted_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (suggestion_id, user_id)
);

-- The suggestion's chat card — same pattern as messages.plan_post_id / poll_id.
ALTER TABLE messages ADD COLUMN IF NOT EXISTS suggestion_id UUID
  REFERENCES hive_plan_suggestions(suggestion_id) ON DELETE SET NULL;

-- ─── Hive Tools framework (Prompt 61) ──────────────────────────────────────────
-- No row for (hive, tool) = the tool follows its category's defaultOn list in
-- toolCatalog.js. A row only exists once an owner/admin has explicitly flipped
-- a tool away from that default. New tables only — no backfill is possible or
-- needed, every row here is new by definition.
CREATE TABLE IF NOT EXISTS hive_tools (
  hive_id     UUID        NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  tool_key    TEXT        NOT NULL,
  enabled     BOOLEAN     NOT NULL,
  settings    JSONB       NOT NULL DEFAULT '{}',
  updated_by  UUID        REFERENCES users(user_id),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (hive_id, tool_key)
);

-- ─── Plan detail page (Prompt 61 Part 2) ───────────────────────────────────────
ALTER TABLE hive_posts ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ NULL;

-- ─── Find a time (Prompt 61 Part 3, tool_key = 'find_time') ────────────────────
CREATE TABLE IF NOT EXISTS hive_time_polls (
  poll_id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  hive_id         UUID        NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  created_by      UUID        NOT NULL REFERENCES users(user_id),
  title           TEXT        NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  duration_minutes INT        NOT NULL CHECK (duration_minutes BETWEEN 15 AND 1440),
  location        TEXT        NULL CHECK (location IS NULL OR char_length(location) <= 200),
  closes_at       TIMESTAMPTZ NULL,
  status          TEXT        NOT NULL DEFAULT 'open'
                    CHECK (status IN ('open','closed','scheduled')),
  plan_post_id    UUID        NULL REFERENCES hive_posts(post_id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_time_polls_hive ON hive_time_polls(hive_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS hive_time_poll_slots (
  slot_id   UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  poll_id   UUID        NOT NULL REFERENCES hive_time_polls(poll_id) ON DELETE CASCADE,
  starts_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_time_poll_slots_poll ON hive_time_poll_slots(poll_id);

CREATE TABLE IF NOT EXISTS hive_time_poll_answers (
  slot_id  UUID NOT NULL REFERENCES hive_time_poll_slots(slot_id) ON DELETE CASCADE,
  user_id  UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  answer   TEXT NOT NULL CHECK (answer IN ('works','if_needed','cant')),
  PRIMARY KEY (slot_id, user_id)
);

-- Scheduling a poll in a Hive where the scheduler can only suggest (not
-- create directly) submits a suggestion instead of a plan (Prompt 60 rules
-- apply). These two columns thread the poll back through approval: on
-- approve, the chosen slot's Works/If-needed answers become the new plan's
-- RSVPs; on decline/expire/withdraw, the poll reopens. While a suggestion is
-- pending the poll sits in 'closed' (no new enum value needed).
ALTER TABLE hive_time_polls ADD COLUMN IF NOT EXISTS pending_suggestion_id UUID NULL
  REFERENCES hive_plan_suggestions(suggestion_id) ON DELETE SET NULL;
ALTER TABLE hive_plan_suggestions ADD COLUMN IF NOT EXISTS source_poll_id UUID NULL
  REFERENCES hive_time_polls(poll_id) ON DELETE SET NULL;
ALTER TABLE hive_plan_suggestions ADD COLUMN IF NOT EXISTS source_slot_id UUID NULL
  REFERENCES hive_time_poll_slots(slot_id) ON DELETE SET NULL;

-- A member suggesting a recurring plan suggests the whole series as one
-- suggestion; approval creates every occurrence (Prompt 61 Part 4).
ALTER TABLE hive_plan_suggestions ADD COLUMN IF NOT EXISTS series_rule  TEXT NULL
  CHECK (series_rule IS NULL OR series_rule IN ('weekly','biweekly','monthly_weekday'));
ALTER TABLE hive_plan_suggestions ADD COLUMN IF NOT EXISTS series_count INT  NULL
  CHECK (series_count IS NULL OR series_count BETWEEN 2 AND 26);

-- ─── Recurring plans (Prompt 61 Part 4) ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS hive_plan_series (
  series_id  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  hive_id    UUID        NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  created_by UUID        NOT NULL REFERENCES users(user_id),
  rule       TEXT        NOT NULL CHECK (rule IN ('weekly','biweekly','monthly_weekday')),
  count      INT         NOT NULL CHECK (count BETWEEN 2 AND 26),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE hive_posts ADD COLUMN IF NOT EXISTS series_id    UUID NULL
  REFERENCES hive_plan_series(series_id) ON DELETE SET NULL;
ALTER TABLE hive_posts ADD COLUMN IF NOT EXISTS series_index INT  NULL;
CREATE INDEX IF NOT EXISTS idx_hive_posts_series ON hive_posts(series_id, series_index)
  WHERE series_id IS NOT NULL;

-- ─── Check-in (Prompt 61 Part 5, tool_key = 'checkins') ────────────────────────
CREATE TABLE IF NOT EXISTS plan_checkins (
  post_id        UUID        NOT NULL REFERENCES hive_posts(post_id) ON DELETE CASCADE,
  user_id        UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  method         TEXT        NOT NULL CHECK (method IN ('self','host')),
  checked_in_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  checked_in_by  UUID        NOT NULL REFERENCES users(user_id),
  PRIMARY KEY (post_id, user_id)
);

-- ─── Prompt 62, Part 0.1 — Find a time's chat card ──────────────────────────
-- Same pattern as messages.plan_post_id / poll_id / suggestion_id.
ALTER TABLE messages ADD COLUMN IF NOT EXISTS time_poll_id UUID
  REFERENCES hive_time_polls(poll_id) ON DELETE SET NULL;

-- ─── Prompt 62, Part 1 — Split costs ────────────────────────────────────────
-- Payment handles — optional, set by each member under Account Settings ->
-- Payments. Shown only inside Split costs, to people who share a Hive with
-- the member (enforced by that controller's queries, never a general profile
-- read — getMemberProfile whitelists its response and does not include
-- these). TrueHive never moves money; these are just deep-link targets.
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS venmo_handle   TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS cashapp_handle TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS paypal_handle  TEXT;
ALTER TABLE profiles DROP CONSTRAINT IF EXISTS profiles_venmo_handle_check;
ALTER TABLE profiles ADD CONSTRAINT profiles_venmo_handle_check
  CHECK (venmo_handle IS NULL OR venmo_handle ~ '^[A-Za-z0-9_.-]{1,30}$');
ALTER TABLE profiles DROP CONSTRAINT IF EXISTS profiles_cashapp_handle_check;
ALTER TABLE profiles ADD CONSTRAINT profiles_cashapp_handle_check
  CHECK (cashapp_handle IS NULL OR cashapp_handle ~ '^[A-Za-z0-9_.-]{1,30}$');
ALTER TABLE profiles DROP CONSTRAINT IF EXISTS profiles_paypal_handle_check;
ALTER TABLE profiles ADD CONSTRAINT profiles_paypal_handle_check
  CHECK (paypal_handle IS NULL OR paypal_handle ~ '^[A-Za-z0-9_.-]{1,30}$');

-- All money is stored as integer cents — never a float, never a currency
-- conversion. One currency per group; the code shows the code, never converts.
CREATE TABLE IF NOT EXISTS hive_cost_groups (
  group_id      UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  hive_id       UUID        NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  created_by    UUID        NOT NULL REFERENCES users(user_id),
  title         TEXT        NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
  plan_post_id  UUID        REFERENCES hive_posts(post_id) ON DELETE SET NULL,
  currency      CHAR(3)     NOT NULL DEFAULT 'USD',
  archived_at   TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_cost_groups_hive ON hive_cost_groups(hive_id);
CREATE INDEX IF NOT EXISTS idx_cost_groups_plan ON hive_cost_groups(plan_post_id);

CREATE TABLE IF NOT EXISTS hive_expenses (
  expense_id    UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id      UUID        NOT NULL REFERENCES hive_cost_groups(group_id) ON DELETE CASCADE,
  paid_by       UUID        NOT NULL REFERENCES users(user_id),
  amount_cents  INT         NOT NULL CHECK (amount_cents > 0 AND amount_cents <= 10000000),
  description   TEXT        NOT NULL CHECK (char_length(description) BETWEEN 1 AND 120),
  spent_on      DATE,
  split_mode    TEXT        NOT NULL CHECK (split_mode IN ('equal','custom')),
  created_by    UUID        NOT NULL REFERENCES users(user_id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_expenses_group ON hive_expenses(group_id);

-- Share amounts always sum exactly to amount_cents — enforced in the
-- controller (equal splits spread the leftover cent-by-cent, deterministic
-- by user id; custom splits are rejected with 400 if they don't sum), not
-- here, since a CHECK can't see sibling rows.
CREATE TABLE IF NOT EXISTS hive_expense_shares (
  expense_id   UUID NOT NULL REFERENCES hive_expenses(expense_id) ON DELETE CASCADE,
  user_id      UUID NOT NULL REFERENCES users(user_id),
  share_cents  INT  NOT NULL CHECK (share_cents >= 0),
  PRIMARY KEY (expense_id, user_id)
);

CREATE TABLE IF NOT EXISTS hive_settlements (
  settlement_id UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id      UUID        NOT NULL REFERENCES hive_cost_groups(group_id) ON DELETE CASCADE,
  from_user     UUID        NOT NULL REFERENCES users(user_id),
  to_user       UUID        NOT NULL REFERENCES users(user_id),
  amount_cents  INT         NOT NULL CHECK (amount_cents > 0),
  method        TEXT        NOT NULL CHECK (method IN ('venmo','cashapp','paypal','cash','other')),
  note          TEXT,
  recorded_by   UUID        NOT NULL REFERENCES users(user_id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_settlements_group ON hive_settlements(group_id);

-- "Edited by Marcus - 2h ago" — one row per edit or soft-delete.
CREATE TABLE IF NOT EXISTS hive_expense_events (
  event_id   UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_id UUID        NOT NULL REFERENCES hive_expenses(expense_id) ON DELETE CASCADE,
  actor      UUID        NOT NULL REFERENCES users(user_id),
  action     TEXT        NOT NULL CHECK (action IN ('created','edited','deleted')),
  before     JSONB,
  after      JSONB,
  at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_expense_events_expense ON hive_expense_events(expense_id);

-- Idempotency ledger for the weekly "you owe money" nudge — at most one per
-- (user, group, ISO week), same PRIMARY-KEY-as-the-guard pattern as
-- plan_reminders_sent, safe under concurrent/overlapping job runs.
CREATE TABLE IF NOT EXISTS cost_nudges_sent (
  user_id  UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  group_id UUID NOT NULL REFERENCES hive_cost_groups(group_id) ON DELETE CASCADE,
  week_of  DATE NOT NULL,
  sent_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, group_id, week_of)
);

-- ─── Prompt 62, Part 2 — Sign-up lists ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS hive_signup_lists (
  list_id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  hive_id          UUID        NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  created_by       UUID        NOT NULL REFERENCES users(user_id),
  title            TEXT        NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
  plan_post_id     UUID        REFERENCES hive_posts(post_id) ON DELETE SET NULL,
  members_can_add  BOOLEAN     NOT NULL DEFAULT TRUE,
  closes_at        TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_signup_lists_hive ON hive_signup_lists(hive_id);
CREATE INDEX IF NOT EXISTS idx_signup_lists_plan ON hive_signup_lists(plan_post_id);

CREATE TABLE IF NOT EXISTS hive_signup_items (
  item_id     UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  list_id     UUID        NOT NULL REFERENCES hive_signup_lists(list_id) ON DELETE CASCADE,
  label       TEXT        NOT NULL CHECK (char_length(label) BETWEEN 1 AND 80),
  slots       INT         NOT NULL DEFAULT 1 CHECK (slots BETWEEN 1 AND 50),
  note        TEXT,
  position    INT         NOT NULL DEFAULT 0,
  created_by  UUID        NOT NULL REFERENCES users(user_id)
);
CREATE INDEX IF NOT EXISTS idx_signup_items_list ON hive_signup_items(list_id);

-- quantity claimed can't exceed an item's remaining slots — enforced in the
-- controller with a row lock in a transaction (a conditional INSERT against
-- a locked SELECT SUM), so two concurrent claims on the last slot can't both
-- succeed. Not a CHECK: it needs to see sibling rows' quantities.
CREATE TABLE IF NOT EXISTS hive_signup_claims (
  item_id     UUID        NOT NULL REFERENCES hive_signup_items(item_id) ON DELETE CASCADE,
  user_id     UUID        NOT NULL REFERENCES users(user_id),
  quantity    INT         NOT NULL DEFAULT 1 CHECK (quantity >= 1),
  note        TEXT,
  claimed_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (item_id, user_id)
);

-- ─── Prompt 63, Part 1 — Hive docs (tool_key = 'docs') ──────────────────────
-- body is rendered client-side via marked + DOMPurify — never trusted as raw
-- HTML server-side. Revisions are capped at 25/doc, pruned in the same
-- transaction as each save (see docsController.js saveRevision).
CREATE TABLE IF NOT EXISTS hive_docs (
  doc_id      UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  hive_id     UUID        NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  title       TEXT        NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  body        TEXT        NOT NULL DEFAULT '' CHECK (char_length(body) <= 50000),
  icon        TEXT,
  pinned      BOOLEAN     NOT NULL DEFAULT FALSE,
  created_by  UUID        NOT NULL REFERENCES users(user_id),
  updated_by  UUID        NOT NULL REFERENCES users(user_id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- (3) = millisecond precision. The client's optimistic-concurrency check
  -- round-trips this value through a JS Date, which only carries milliseconds
  -- — microsecond precision here would make every honest save 409 against
  -- itself (the Postgres value and the JS-truncated echo would never match).
  updated_at  TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  deleted_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_hive_docs_hive ON hive_docs(hive_id) WHERE deleted_at IS NULL;
-- Structural, re-runnable: narrows a table that may already exist with the
-- old (default, microsecond) precision to millisecond precision.
ALTER TABLE hive_docs ALTER COLUMN updated_at TYPE TIMESTAMPTZ(3);

CREATE TABLE IF NOT EXISTS hive_doc_revisions (
  revision_id UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_id      UUID        NOT NULL REFERENCES hive_docs(doc_id) ON DELETE CASCADE,
  title       TEXT        NOT NULL,
  body        TEXT        NOT NULL,
  edited_by   UUID        NOT NULL REFERENCES users(user_id),
  edited_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_doc_revisions_doc ON hive_doc_revisions(doc_id, edited_at DESC);

-- ─── Prompt 63, Part 2 — Goals (tool_key = 'goals') ─────────────────────────
-- Progress is computed live from real tables per-metric (see
-- goalsController.js METRIC_DEFS) — manual_value is only read for metric =
-- 'manual'. pinned_goal on hives is deliberately left alone: these tables
-- are additive, never auto-migrated from it.
CREATE TABLE IF NOT EXISTS hive_goals (
  goal_id       UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  hive_id       UUID        NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  title         TEXT        NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  description   TEXT,
  metric        TEXT        NOT NULL CHECK (metric IN
                  ('plans_held','attendance','members','new_members','messages','photos','milestones_done','manual')),
  target        INT         NOT NULL CHECK (target BETWEEN 1 AND 100000),
  period_start  DATE        NOT NULL,
  period_end    DATE        NOT NULL CHECK (period_end >= period_start),
  manual_value  INT         CHECK (manual_value IS NULL OR manual_value >= 0),
  featured      BOOLEAN     NOT NULL DEFAULT FALSE,
  created_by    UUID        NOT NULL REFERENCES users(user_id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at  TIMESTAMPTZ,
  archived_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_hive_goals_hive ON hive_goals(hive_id);
-- At most one featured, non-archived goal per Hive.
CREATE UNIQUE INDEX IF NOT EXISTS uq_hive_goals_one_featured
  ON hive_goals(hive_id) WHERE featured = TRUE AND archived_at IS NULL;

-- ─── Prompt 64, Part 1 — Private pair chats (shared by coffee_chats + mentorship) ─
-- A pair channel is a hive_channels row like any other (so messages, reactions,
-- mentions, polls etc. all work unchanged) with kind='pair'. Every query that
-- lists/reads/counts/searches channels or messages must exclude kind='pair'
-- unless the viewer is in hive_channel_members — see lib/hiveChannels.js's
-- requireChannelAccess, the one gate every endpoint below routes through.
ALTER TABLE hive_channels ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'room' CHECK (kind IN ('room','pair'));
ALTER TABLE hive_channels ADD COLUMN IF NOT EXISTS created_for TEXT CHECK (created_for IS NULL OR created_for IN ('coffee_chat','mentorship'));

-- Rows exist ONLY for pair channels — a room channel has none here, and that
-- absence is fine: room access is governed by hive_members, not this table.
CREATE TABLE IF NOT EXISTS hive_channel_members (
  channel_id UUID NOT NULL REFERENCES hive_channels(channel_id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  PRIMARY KEY (channel_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_channel_members_user ON hive_channel_members(user_id);

-- ─── Prompt 64, Part 2 — Meet someone new (tool_key = 'coffee_chats') ───────
CREATE TABLE IF NOT EXISTS hive_coffee_settings (
  hive_id            UUID        PRIMARY KEY REFERENCES hives(hive_id) ON DELETE CASCADE,
  cadence            TEXT        NOT NULL DEFAULT 'biweekly' CHECK (cadence IN ('weekly','biweekly','monthly')),
  pairing_day        INT         NOT NULL DEFAULT 1 CHECK (pairing_day BETWEEN 0 AND 6), -- 0=Sun .. 6=Sat
  allow_groups_of_3  BOOLEAN     NOT NULL DEFAULT TRUE,
  updated_by         UUID        REFERENCES users(user_id),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hive_coffee_optins (
  hive_id       UUID        NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  user_id       UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  opted_in_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  paused_until  DATE,
  PRIMARY KEY (hive_id, user_id)
);

-- One row claims a Hive's pairing slot for a given cycle date — the
-- UNIQUE(hive_id, scheduled_for) + ON CONFLICT DO NOTHING in the job is the
-- actual "two runs make one round" guard, same shape as plan_reminders_sent.
CREATE TABLE IF NOT EXISTS hive_coffee_rounds (
  round_id       UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  hive_id        UUID        NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  scheduled_for  DATE        NOT NULL,
  run_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (hive_id, scheduled_for)
);
CREATE INDEX IF NOT EXISTS idx_coffee_rounds_hive ON hive_coffee_rounds(hive_id, scheduled_for DESC);

-- user_ids length 1 = sat out this round (fairness marker for next round);
-- 2 = a pair; 3 = a trio (odd leftover folded into the best-scoring pair).
CREATE TABLE IF NOT EXISTS hive_coffee_pairs (
  pair_id     UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  round_id    UUID        NOT NULL REFERENCES hive_coffee_rounds(round_id) ON DELETE CASCADE,
  user_ids    UUID[]      NOT NULL,
  channel_id  UUID        REFERENCES hive_channels(channel_id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  met         BOOLEAN
);
CREATE INDEX IF NOT EXISTS idx_coffee_pairs_round ON hive_coffee_pairs(round_id);

-- ─── Prompt 64, Part 3 — Mentorship (tool_key = 'mentorship') ───────────────
-- "Open spots" is computed live (capacity minus accepted requests), never a
-- separately-stored counter that could drift from the requests it counts.
CREATE TABLE IF NOT EXISTS hive_mentor_profiles (
  hive_id     UUID        NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  user_id     UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  role        TEXT        NOT NULL CHECK (role IN ('mentor','mentee','both')),
  topics      TEXT[]      NOT NULL CHECK (array_length(topics, 1) BETWEEN 1 AND 8),
  about       TEXT        NOT NULL DEFAULT '' CHECK (char_length(about) <= 280),
  capacity    INT         NOT NULL DEFAULT 2 CHECK (capacity BETWEEN 0 AND 5),
  accepting   BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (hive_id, user_id)
);

CREATE TABLE IF NOT EXISTS hive_mentor_requests (
  request_id  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  hive_id     UUID        NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  mentee_id   UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  mentor_id   UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  message     TEXT        NOT NULL CHECK (char_length(message) BETWEEN 1 AND 500),
  status      TEXT        NOT NULL DEFAULT 'pending'
                            CHECK (status IN ('pending','accepted','declined','withdrawn','ended')),
  channel_id  UUID        REFERENCES hive_channels(channel_id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_mentor_requests_mentee ON hive_mentor_requests(hive_id, mentee_id);
CREATE INDEX IF NOT EXISTS idx_mentor_requests_mentor ON hive_mentor_requests(hive_id, mentor_id);

-- ─── Prompt 65, Part 1 — Opportunities board (tool_key = 'opportunities') ───
CREATE TABLE IF NOT EXISTS hive_opportunities (
  opp_id       UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  hive_id      UUID        NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  posted_by    UUID        NOT NULL REFERENCES users(user_id),
  kind         TEXT        NOT NULL CHECK (kind IN ('job','internship','gig','intro','event','other')),
  title        TEXT        NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  organization TEXT        CHECK (organization IS NULL OR char_length(organization) BETWEEN 1 AND 80),
  url          TEXT,
  location     TEXT,
  remote       BOOLEAN     NOT NULL DEFAULT FALSE,
  description  TEXT        NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  deadline     DATE,
  tags         TEXT[]      NOT NULL DEFAULT '{}' CHECK (array_length(tags, 1) IS NULL OR array_length(tags, 1) <= 6),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  closed_at    TIMESTAMPTZ,
  deleted_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_hive_opportunities_hive ON hive_opportunities(hive_id) WHERE deleted_at IS NULL;

-- Private to each member — never shown to anyone else, including the poster.
CREATE TABLE IF NOT EXISTS hive_opportunity_saves (
  opp_id   UUID        NOT NULL REFERENCES hive_opportunities(opp_id) ON DELETE CASCADE,
  user_id  UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  saved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (opp_id, user_id)
);

-- Visible only to the poster and to owners/admins.
CREATE TABLE IF NOT EXISTS hive_opportunity_interest (
  opp_id  UUID        NOT NULL REFERENCES hive_opportunities(opp_id) ON DELETE CASCADE,
  user_id UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  note    TEXT        NOT NULL DEFAULT '' CHECK (char_length(note) <= 280),
  at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (opp_id, user_id)
);

CREATE TABLE IF NOT EXISTS hive_opportunity_reports (
  opp_id  UUID        NOT NULL REFERENCES hive_opportunities(opp_id) ON DELETE CASCADE,
  user_id UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  reason  TEXT        NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 500),
  at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (opp_id, user_id)
);

-- Idempotent-ledger guards for the two batched/dedupe-sensitive notification
-- types (same shape as plan_reminders_sent / cost_nudges_sent) — a job tick
-- that fires twice must still send each exactly once.
CREATE TABLE IF NOT EXISTS hive_opportunity_digests_sent (
  hive_id     UUID NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  user_id     UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  digest_date DATE NOT NULL,
  sent_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (hive_id, user_id, digest_date)
);
CREATE TABLE IF NOT EXISTS hive_opportunity_deadline_notified (
  opp_id  UUID NOT NULL REFERENCES hive_opportunities(opp_id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (opp_id, user_id)
);

-- ─── Prompt 65, Part 2 — Task board and milestones (tool_key = 'tasks') ─────
CREATE TABLE IF NOT EXISTS hive_milestones (
  milestone_id UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  hive_id      UUID        NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  title        TEXT        NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  due_on       DATE,
  created_by   UUID        NOT NULL REFERENCES users(user_id),
  completed_at TIMESTAMPTZ,
  position     NUMERIC     NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_hive_milestones_hive ON hive_milestones(hive_id);

-- position is NUMERIC (fractional indexing) — a reorder writes only the
-- moved row's position (new value = midpoint of its two new neighbors),
-- so no other row is ever touched by a reorder.
CREATE TABLE IF NOT EXISTS hive_tasks (
  task_id      UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  hive_id      UUID        NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  title        TEXT        NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  description  TEXT        NOT NULL DEFAULT '' CHECK (char_length(description) <= 4000),
  status       TEXT        NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','doing','done')),
  position     NUMERIC     NOT NULL DEFAULT 0,
  milestone_id UUID        REFERENCES hive_milestones(milestone_id) ON DELETE SET NULL,
  due_on       DATE,
  created_by   UUID        NOT NULL REFERENCES users(user_id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  deleted_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_hive_tasks_hive ON hive_tasks(hive_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_hive_tasks_milestone ON hive_tasks(milestone_id) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS hive_task_assignees (
  task_id UUID NOT NULL REFERENCES hive_tasks(task_id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, user_id)
);

-- Doc links are only offered client-side when the Docs tool (Prompt 63) is
-- on; ref just stores the target id/URL, kind says how to resolve it.
CREATE TABLE IF NOT EXISTS hive_task_links (
  link_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID NOT NULL REFERENCES hive_tasks(task_id) ON DELETE CASCADE,
  kind    TEXT NOT NULL CHECK (kind IN ('file','doc','url','plan')),
  ref     TEXT NOT NULL,
  label   TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_hive_task_links_task ON hive_task_links(task_id);

CREATE TABLE IF NOT EXISTS hive_task_comments (
  comment_id UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id    UUID        NOT NULL REFERENCES hive_tasks(task_id) ON DELETE CASCADE,
  user_id    UUID        NOT NULL REFERENCES users(user_id),
  body       TEXT        NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_hive_task_comments_task ON hive_task_comments(task_id);

-- Idempotent-ledger guard for the "due tomorrow" reminder.
CREATE TABLE IF NOT EXISTS hive_task_due_notified (
  task_id UUID NOT NULL REFERENCES hive_tasks(task_id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (task_id, user_id)
);

-- ══════════════════════════ Prompt 66: Itinerary, Rides, Ideas ═════════════

-- ── Itinerary (tool_key = 'itinerary') ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS hive_trips (
  trip_id       UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  hive_id       UUID        NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  title         TEXT        NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  destination   TEXT        NOT NULL CHECK (char_length(destination) BETWEEN 1 AND 120),
  starts_on     DATE        NOT NULL,
  ends_on       DATE        NOT NULL CHECK (ends_on >= starts_on AND ends_on - starts_on <= 60),
  cost_group_id UUID        REFERENCES hive_cost_groups(group_id) ON DELETE SET NULL,
  created_by    UUID        NOT NULL REFERENCES users(user_id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  archived_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_hive_trips_hive ON hive_trips(hive_id);

-- An item's day must fall within [starts_on, ends_on] — enforced in the
-- controller (a CHECK can't see the parent trip's own columns). position is
-- fractional, same reorder-without-renumbering guarantee as hive_tasks.
CREATE TABLE IF NOT EXISTS hive_trip_items (
  item_id      UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id      UUID        NOT NULL REFERENCES hive_trips(trip_id) ON DELETE CASCADE,
  day          DATE        NOT NULL,
  time         TIME,
  title        TEXT        NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  location     TEXT,
  url          TEXT,
  notes        TEXT        NOT NULL DEFAULT '' CHECK (char_length(notes) <= 1000),
  plan_post_id UUID        REFERENCES hive_posts(post_id) ON DELETE SET NULL,
  position     NUMERIC     NOT NULL DEFAULT 0,
  created_by   UUID        NOT NULL REFERENCES users(user_id),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_hive_trip_items_trip ON hive_trip_items(trip_id);

-- ── Ride board (tool_key = 'rides') — per plan ──────────────────────────────
-- channel_id is not in the prompt's literal column list but is required to
-- find "this offer's private ride chat" once one is confirmed — the same
-- role hive_mentor_requests.channel_id and hive_coffee_pairs.channel_id play
-- for Prompt 64's pair chats.
CREATE TABLE IF NOT EXISTS plan_ride_offers (
  offer_id     UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id      UUID        NOT NULL REFERENCES hive_posts(post_id) ON DELETE CASCADE,
  driver_id    UUID        NOT NULL REFERENCES users(user_id),
  seats        INT         NOT NULL CHECK (seats BETWEEN 1 AND 8),
  leaving_from TEXT        NOT NULL CHECK (char_length(leaving_from) BETWEEN 1 AND 80),
  departs_at   TIMESTAMPTZ,
  note         TEXT        NOT NULL DEFAULT '' CHECK (char_length(note) <= 280),
  channel_id   UUID        REFERENCES hive_channels(channel_id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  cancelled_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_plan_ride_offers_post ON plan_ride_offers(post_id);

CREATE TABLE IF NOT EXISTS plan_ride_requests (
  request_id   UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id      UUID        NOT NULL REFERENCES hive_posts(post_id) ON DELETE CASCADE,
  rider_id     UUID        NOT NULL REFERENCES users(user_id),
  from_area    TEXT        NOT NULL CHECK (char_length(from_area) BETWEEN 1 AND 80),
  note         TEXT        NOT NULL DEFAULT '' CHECK (char_length(note) <= 280),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  cancelled_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_plan_ride_requests_post ON plan_ride_requests(post_id);

-- Confirmed seats on one offer can never exceed its own `seats` — enforced
-- transactionally (SELECT ... FOR UPDATE on the offer row) in the
-- controller, not here, since a CHECK can't see sibling rows.
CREATE TABLE IF NOT EXISTS plan_ride_seats (
  offer_id     UUID        NOT NULL REFERENCES plan_ride_offers(offer_id) ON DELETE CASCADE,
  rider_id     UUID        NOT NULL REFERENCES users(user_id),
  status       TEXT        NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','confirmed','declined')),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (offer_id, rider_id)
);

-- A ride's confirmed group gets a private chat — same hive_channels(kind=
-- 'pair') mechanism Prompt 64 built, just with N members instead of 2/3 and
-- a new created_for value. Every existing 'pair' channel already has the
-- same loop-based member insert, so nothing about that path changes.
ALTER TABLE hive_channels DROP CONSTRAINT IF EXISTS hive_channels_created_for_check;
ALTER TABLE hive_channels ADD CONSTRAINT hive_channels_created_for_check
  CHECK (created_for IS NULL OR created_for IN ('coffee_chat','mentorship','ride'));

-- ── Ideas board (tool_key = 'ideas') ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS hive_ideas (
  idea_id      UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  hive_id      UUID        NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  title        TEXT        NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  kind         TEXT        NOT NULL CHECK (kind IN ('place','activity','trip','other')),
  url          TEXT,
  location     TEXT,
  note         TEXT        NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  plan_type    TEXT,
  created_by   UUID        NOT NULL REFERENCES users(user_id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  done_at      TIMESTAMPTZ,
  plan_post_id UUID        REFERENCES hive_posts(post_id) ON DELETE SET NULL,
  archived_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_hive_ideas_hive ON hive_ideas(hive_id);

CREATE TABLE IF NOT EXISTS hive_idea_votes (
  idea_id  UUID        NOT NULL REFERENCES hive_ideas(idea_id) ON DELETE CASCADE,
  user_id  UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  voted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (idea_id, user_id)
);

-- "Make this/it a plan" (Itinerary items and Ideas) links back to its source
-- the same way Find a Time's source_poll_id/source_slot_id already does —
-- finishResolution (planSuggestionsController.js) updates the source row the
-- instant a suggestion is approved, exactly mirroring that existing branch.
ALTER TABLE hive_plan_suggestions ADD COLUMN IF NOT EXISTS source_idea_id UUID REFERENCES hive_ideas(idea_id) ON DELETE SET NULL;
ALTER TABLE hive_plan_suggestions ADD COLUMN IF NOT EXISTS source_trip_item_id UUID REFERENCES hive_trip_items(item_id) ON DELETE SET NULL;

-- ─── Report, block and moderation (Prompt 69) ──────────────────────────────────

-- One row per (reporter, thing). Reporters are anonymous to everyone except
-- TrueHive — hidden-content and Hive-owner review endpoints must never
-- select reporter_id/reporter name into a payload; only /api/admin/* may.
CREATE TABLE IF NOT EXISTS reports (
  report_id        UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id       UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  target_type       TEXT        NOT NULL CHECK (target_type IN ('message','post','comment','user','hive')),
  target_id         UUID        NOT NULL,
  hive_id           UUID        REFERENCES hives(hive_id) ON DELETE CASCADE,
  is_private        BOOLEAN     NOT NULL DEFAULT FALSE,
  reason            TEXT        NOT NULL CHECK (reason IN ('harassment','safety','spam','sexual','hate','fake_or_minor','other')),
  details           TEXT        CHECK (details IS NULL OR char_length(details) <= 500),
  target_user_id    UUID        REFERENCES users(user_id) ON DELETE SET NULL,
  -- Posts and comments are hard-deleted when a Hive admin removes them for a
  -- non-report reason elsewhere in the app, so this is the only evidence of
  -- a reported item's content that survives a 'remove' resolution here.
  content_snapshot  TEXT        CHECK (content_snapshot IS NULL OR char_length(content_snapshot) <= 2000),
  status            TEXT        NOT NULL DEFAULT 'open' CHECK (status IN ('open','actioned','dismissed')),
  resolved_by       UUID        REFERENCES users(user_id),
  resolved_at       TIMESTAMPTZ,
  resolution        TEXT        CHECK (resolution IS NULL OR resolution IN ('removed','removed_and_suspended','kept','member_removed')),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (reporter_id, target_type, target_id)
);
CREATE INDEX IF NOT EXISTS idx_reports_status_created ON reports(status, created_at);
CREATE INDEX IF NOT EXISTS idx_reports_hive_status    ON reports(hive_id, status);
CREATE INDEX IF NOT EXISTS idx_reports_target         ON reports(target_type, target_id);

-- Blocking is directional in storage (blocker -> blocked) but enforced both
-- ways everywhere it matters — lib/blocks.js's isBlockedEitherWay/
-- blockedIdsFor are the single source of truth for that, not ad-hoc queries.
CREATE TABLE IF NOT EXISTS user_blocks (
  blocker_id UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  blocked_id UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
CREATE INDEX IF NOT EXISTS idx_user_blocks_blocked ON user_blocks(blocked_id);

-- Auto-hide (2 distinct reporters) and admin-removal both use the same two
-- columns, distinguished by hidden_reason — 'auto' can be reversed by a
-- Hive admin's "Keep it"; 'removed' is a human decision and stays hidden.
ALTER TABLE messages      ADD COLUMN IF NOT EXISTS hidden_at     TIMESTAMPTZ;
ALTER TABLE messages      ADD COLUMN IF NOT EXISTS hidden_reason TEXT CHECK (hidden_reason IS NULL OR hidden_reason IN ('auto','removed'));
ALTER TABLE hive_posts    ADD COLUMN IF NOT EXISTS hidden_at     TIMESTAMPTZ;
ALTER TABLE hive_posts    ADD COLUMN IF NOT EXISTS hidden_reason TEXT CHECK (hidden_reason IS NULL OR hidden_reason IN ('auto','removed'));
ALTER TABLE post_comments ADD COLUMN IF NOT EXISTS hidden_at     TIMESTAMPTZ;
ALTER TABLE post_comments ADD COLUMN IF NOT EXISTS hidden_reason TEXT CHECK (hidden_reason IS NULL OR hidden_reason IN ('auto','removed'));

-- Suspension. account_status is plain TEXT with no CHECK constraint (same
-- finding as Prompt 68 Part B for 'pending_deletion'/'deleted'), so
-- 'suspended' needs no constraint widening here either.
ALTER TABLE users ADD COLUMN IF NOT EXISTS suspended_at     TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS suspension_note  TEXT;

-- ─── Notifications, Hive emails, digest and newsletter (Prompt 70) ─────────────

-- Grouped notifications: a group_key'd row is upserted (count bumped, title/
-- body/actor/link replaced with the latest, updated_at touched) instead of
-- inserting a new row each time — one running "4 new messages in #general"
-- row, not four. The partial unique index is what makes the upsert's
-- ON CONFLICT possible: at most one UNREAD row per (user, group_key); once
-- that row is read, the next event starts a fresh group from zero.
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS group_key    TEXT;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS group_count  INT NOT NULL DEFAULT 1;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW();
CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_unread_group
  ON notifications(user_id, group_key) WHERE read = false AND group_key IS NOT NULL;

-- New posts join the existing per-Hive notification categories.
ALTER TABLE hive_notification_prefs ADD COLUMN IF NOT EXISTS posts BOOLEAN;

-- Email preferences live on users, not per-Hive — a join/digest/news email
-- is about the person's whole TrueHive presence, not one Hive.
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_joins             BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_digest            BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_news              BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_news_opted_in_at  TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_active_at          TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_digest_sent_at     TIMESTAMPTZ;

-- Bundled owner emails ("3 people joined", "3 people want to join") — a row
-- per event, sent_at IS NULL means still pending. emailOutboxJob.js groups
-- by (recipient_id, hive_id, kind) and only sends a group once nothing of
-- that kind went to that recipient for that Hive in the last 60 minutes.
CREATE TABLE IF NOT EXISTS email_outbox (
  outbox_id        UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_id     UUID        REFERENCES users(user_id) ON DELETE CASCADE,
  hive_id          UUID        REFERENCES hives(hive_id) ON DELETE CASCADE,
  kind             TEXT        CHECK (kind IN ('member_joined','join_request')),
  subject_user_id  UUID        REFERENCES users(user_id) ON DELETE CASCADE,
  request_id       UUID,
  created_at       TIMESTAMPTZ DEFAULT NOW(),
  sent_at          TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_email_outbox_pending ON email_outbox(sent_at, recipient_id, hive_id, kind);

-- One row per newsletter send, for the admin page's "last 5 sends" list and
-- as the audit trail for who a given blast actually reached.
CREATE TABLE IF NOT EXISTS newsletter_sends (
  send_id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  subject          TEXT        NOT NULL,
  body             TEXT        NOT NULL,
  sent_by          UUID        REFERENCES users(user_id),
  recipient_count  INT         NOT NULL DEFAULT 0,
  sent_at          TIMESTAMPTZ DEFAULT NOW()
);

-- ─── Starter Hives (Prompt 75) ──────────────────────────────────────────────
-- is_seed marks the 30 at-launch Hives owned by the house account below —
-- instant-join (hivesController.js requestToJoin) and the purge script's
-- KEEP list both key off it. is_system marks a `users` row that is not a
-- real person (the house account, the lazy chat-system user in
-- lib/systemUser.js) so it can be excluded from every member count, vote
-- majority and pairwise-fit calculation — see excludeSystemClause() there.
ALTER TABLE hives ADD COLUMN IF NOT EXISTS is_seed   BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_system BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS idx_hives_is_seed ON hives(is_seed) WHERE is_seed;

-- ─── Metro areas (Prompt 71) ─────────────────────────────────────────────────
-- A metro is a named search area (a Census CBSA, loosely) with a centre point
-- for "use my current location". A place is one city or neighborhood inside
-- a metro, keyed by its normalized name so autocomplete and resolveMetro()
-- agree on the same string every time.
CREATE TABLE IF NOT EXISTS metros (
  metro_key    TEXT              PRIMARY KEY,
  name         TEXT              NOT NULL,
  state_codes  TEXT[]            NOT NULL DEFAULT '{}',
  lat          DOUBLE PRECISION,
  lng          DOUBLE PRECISION,
  rank         INT
);

CREATE TABLE IF NOT EXISTS metro_places (
  place_key     TEXT  PRIMARY KEY,
  display_name  TEXT  NOT NULL,
  state_code    TEXT,
  metro_key     TEXT  REFERENCES metros(metro_key),
  kind          TEXT  CHECK (kind IN ('city','neighborhood'))
);
-- text_pattern_ops supports a fast LIKE 'prefix%' scan for autocomplete.
CREATE INDEX IF NOT EXISTS idx_metro_places_prefix ON metro_places (place_key text_pattern_ops);
CREATE INDEX IF NOT EXISTS idx_metro_places_metro  ON metro_places (metro_key);

ALTER TABLE hives    ADD COLUMN IF NOT EXISTS metro_key TEXT REFERENCES metros(metro_key);
ALTER TABLE waitlist ADD COLUMN IF NOT EXISTS metro_key TEXT REFERENCES metros(metro_key);

-- Mirrored exactly by normalizePlace() in server/src/lib/metros.js — the two
-- must always agree, or a place inserted by one and looked up by the other
-- silently misses. lower+trim, strip a trailing ", USA", "st."->"saint" and
-- "ft."->"fort" (before punctuation is stripped, or the "." is already gone),
-- drop remaining punctuation, then collapse whitespace.
CREATE OR REPLACE FUNCTION normalize_place(input TEXT)
RETURNS TEXT AS $$
DECLARE
  s TEXT;
BEGIN
  IF input IS NULL THEN RETURN NULL; END IF;
  s := lower(trim(input));
  s := regexp_replace(s, ',?\s*usa\s*$', '');
  s := trim(s);
  s := regexp_replace(s, '\mst\.', 'saint', 'g');
  s := regexp_replace(s, '\mft\.', 'fort', 'g');
  s := regexp_replace(s, '[^a-z0-9\s]', '', 'g');
  s := regexp_replace(s, '\s+', ' ', 'g');
  RETURN trim(s);
END;
$$ LANGUAGE plpgsql IMMUTABLE;

-- ─── Distance radius filter (Prompt 79) ───────────────────────────────────────
-- Real lat/lng, separate from the coarse metro_key system above — metro_key
-- answers "same metro or not"; these answer "how many miles." NULL coords
-- (ungeocoded location text, or none saved yet) mean "distance unknown," not
-- "zero" — every distance query below treats the two differently on purpose.
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS latitude           DOUBLE PRECISION;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS longitude          DOUBLE PRECISION;
-- NULL = "any distance" (the user explicitly widened all the way out);
-- DEFAULT 50 only applies to a row that doesn't exist yet (a brand-new profile).
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS max_distance_miles INTEGER DEFAULT 50;

ALTER TABLE hives ADD COLUMN IF NOT EXISTS latitude  DOUBLE PRECISION;
ALTER TABLE hives ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION;
CREATE INDEX IF NOT EXISTS idx_hives_lat_lng ON hives(latitude, longitude);

-- One row per normalized (trimmed, lowercased) location string ever geocoded,
-- including misses (latitude/longitude left NULL) — a location that fails to
-- geocode once must not hit Nominatim again on every subsequent save.
CREATE TABLE IF NOT EXISTS geocode_cache (
  query        TEXT        PRIMARY KEY,
  latitude     DOUBLE PRECISION,
  longitude    DOUBLE PRECISION,
  display_name TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Per-user bookmarks; reads still pass through the current Hive visibility gate.
CREATE TABLE IF NOT EXISTS saved_home_posts (
  user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  post_id UUID NOT NULL REFERENCES hive_posts(post_id) ON DELETE CASCADE,
  saved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, post_id)
);

-- ─── Connections and Direct Messages (Prompt 86) ─────────────────────────────
-- A connection is automatic: two people are connected once they are both
-- active members of the same Hive at the same time. Canonical ordering
-- (user_a < user_b), same as user_compatibility, so a pair has one row.
-- lib/connections.js is the single source of truth for these tables;
-- nothing else should query them directly.
CREATE TABLE IF NOT EXISTS user_connections (
  user_a     UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  user_b     UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_a, user_b),
  CHECK (user_a < user_b)
);
-- The primary key already serves lookups by user_a.
CREATE INDEX IF NOT EXISTS idx_user_connections_b ON user_connections(user_b);

-- Which Hive(s) a connection came from. hive_id goes NULL when a Hive is
-- hard-deleted; the connection survives that, and a NULL row still counts as
-- a source when an owner removes someone (see hive_members_connect below).
CREATE TABLE IF NOT EXISTS user_connection_sources (
  source_id  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_a     UUID        NOT NULL,
  user_b     UUID        NOT NULL,
  hive_id    UUID        REFERENCES hives(hive_id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (user_a, user_b) REFERENCES user_connections(user_a, user_b) ON DELETE CASCADE,
  UNIQUE (user_a, user_b, hive_id)
);
CREATE INDEX IF NOT EXISTS idx_user_connection_sources_hive ON user_connection_sources(hive_id);
CREATE INDEX IF NOT EXISTS idx_user_connection_sources_b    ON user_connection_sources(user_b);

-- "Remove connection" is permanent for auto-connect: a pair with a row here,
-- in either direction, is never re-connected by a later shared Hive.
CREATE TABLE IF NOT EXISTS user_connection_removals (
  remover_id UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  other_id   UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (remover_id, other_id)
);
CREATE INDEX IF NOT EXISTS idx_user_connection_removals_other ON user_connection_removals(other_id);

-- AFTER trigger, so it only ever sees a membership row the BEFORE billing
-- guard (billing.sql, billing_membership_limit) has already let through: a
-- join the guard rejects raises before this runs, and nothing is connected.
-- Set-based: one INSERT … SELECT per statement, not a loop per member.
-- Skips system accounts (the house account that owns starter Hives), blocked
-- pairs and removed pairs, in either direction.
CREATE OR REPLACE FUNCTION hive_members_connect() RETURNS TRIGGER AS $$
BEGIN
  IF NEW.membership_status = 'active'
     AND (TG_OP = 'INSERT' OR OLD.membership_status IS DISTINCT FROM 'active') THEN
    IF EXISTS (SELECT 1 FROM users WHERE user_id = NEW.user_id AND is_system) THEN
      RETURN NULL;
    END IF;

    INSERT INTO user_connections (user_a, user_b)
    SELECT LEAST(NEW.user_id, hm.user_id), GREATEST(NEW.user_id, hm.user_id)
      FROM hive_members hm
      JOIN users u ON u.user_id = hm.user_id AND NOT u.is_system
     WHERE hm.hive_id = NEW.hive_id
       AND hm.membership_status = 'active'
       AND hm.user_id <> NEW.user_id
       AND NOT EXISTS (SELECT 1 FROM user_blocks b
                        WHERE (b.blocker_id = NEW.user_id AND b.blocked_id = hm.user_id)
                           OR (b.blocker_id = hm.user_id AND b.blocked_id = NEW.user_id))
       AND NOT EXISTS (SELECT 1 FROM user_connection_removals r
                        WHERE (r.remover_id = NEW.user_id AND r.other_id = hm.user_id)
                           OR (r.remover_id = hm.user_id AND r.other_id = NEW.user_id))
    ON CONFLICT DO NOTHING;

    -- Same peer set, joined to the connections that now exist: a pair the
    -- filters above skipped has no connection row, so it gets no source.
    INSERT INTO user_connection_sources (user_a, user_b, hive_id)
    SELECT c.user_a, c.user_b, NEW.hive_id
      FROM hive_members hm
      JOIN user_connections c
        ON c.user_a = LEAST(NEW.user_id, hm.user_id)
       AND c.user_b = GREATEST(NEW.user_id, hm.user_id)
     WHERE hm.hive_id = NEW.hive_id
       AND hm.membership_status = 'active'
       AND hm.user_id <> NEW.user_id
    ON CONFLICT DO NOTHING;

  ELSIF TG_OP = 'UPDATE'
        AND OLD.membership_status = 'active'
        AND NEW.membership_status = 'removed' THEN
    -- Removed by an owner/admin: drop only what this Hive gave them. A
    -- connection that also came from another Hive (or from a since-deleted
    -- one, hive_id NULL) keeps its other source rows and survives.
    DELETE FROM user_connection_sources s
     WHERE s.hive_id = NEW.hive_id
       AND (s.user_a = NEW.user_id OR s.user_b = NEW.user_id);

    DELETE FROM user_connections c
     WHERE (c.user_a = NEW.user_id OR c.user_b = NEW.user_id)
       AND NOT EXISTS (SELECT 1 FROM user_connection_sources s
                        WHERE s.user_a = c.user_a AND s.user_b = c.user_b);
  END IF;
  -- 'left' and every other status: connections stay as they are.
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS hive_members_connect ON hive_members;
CREATE TRIGGER hive_members_connect
  AFTER INSERT OR UPDATE OF membership_status ON hive_members
  FOR EACH ROW EXECUTE FUNCTION hive_members_connect();

-- One-time flags for data work that must never repeat. The connections
-- backfill itself lives in migrations/016_backfill_connections.sql (data
-- writes don't belong in this re-runnable file, see CLAUDE.md); the flag is
-- a second guard on top of schema_migrations.
CREATE TABLE IF NOT EXISTS app_flags (
  key    TEXT        PRIMARY KEY,
  set_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Direct messages. One conversation per pair (canonical order). status
-- 'request' = started by someone who could not message directly; the
-- recipient's first reply flips it to 'active'.
CREATE TABLE IF NOT EXISTS dm_conversations (
  conversation_id UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_a          UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  user_b          UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  status          TEXT        NOT NULL DEFAULT 'active' CHECK (status IN ('active','request')),
  requested_by    UUID        REFERENCES users(user_id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_a, user_b),
  CHECK (user_a < user_b)
);
CREATE INDEX IF NOT EXISTS idx_dm_conversations_b ON dm_conversations(user_b);

-- Per-person state. hidden_at: Ignore on a request, or "Delete conversation"
-- on your own side; a new message clears it for the recipient.
CREATE TABLE IF NOT EXISTS dm_members (
  conversation_id UUID        NOT NULL REFERENCES dm_conversations(conversation_id) ON DELETE CASCADE,
  user_id         UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  last_read_at    TIMESTAMPTZ,
  hidden_at       TIMESTAMPTZ,
  muted           BOOLEAN     NOT NULL DEFAULT FALSE,
  PRIMARY KEY (conversation_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_dm_members_user ON dm_members(user_id);

CREATE TABLE IF NOT EXISTS dm_messages (
  message_id      UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID        NOT NULL REFERENCES dm_conversations(conversation_id) ON DELETE CASCADE,
  sender_id       UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  body            TEXT        CHECK (body IS NULL OR char_length(body) <= 4000),
  image_url       TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  edited_at       TIMESTAMPTZ,
  deleted_at      TIMESTAMPTZ,
  CHECK (body IS NOT NULL OR image_url IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_dm_messages_conv_created ON dm_messages(conversation_id, created_at DESC);

-- reports.target_type gains 'dm_message'. The original CHECK is inline in
-- CREATE TABLE reports, so Postgres named it (reports_target_type_check by
-- default). It's found by definition in pg_constraint rather than assumed by
-- name, so a differently named constraint can't make this fail or leave a
-- stale duplicate behind. Re-running finds only the widened one: no-op.
DO $$
DECLARE c RECORD;
BEGIN
  FOR c IN
    SELECT con.conname
      FROM pg_constraint con
     WHERE con.conrelid = 'reports'::regclass
       AND con.contype = 'c'
       AND pg_get_constraintdef(con.oid) LIKE '%target_type%'
       AND pg_get_constraintdef(con.oid) NOT LIKE '%dm_message%'
  LOOP
    EXECUTE format('ALTER TABLE reports DROP CONSTRAINT %I', c.conname);
  END LOOP;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'reports'::regclass AND conname = 'reports_target_type_check'
  ) THEN
    ALTER TABLE reports ADD CONSTRAINT reports_target_type_check
      CHECK (target_type IN ('message','post','comment','user','hive','dm_message'));
  END IF;
END $$;

-- ─── Follows and personal posts (Prompt 87) ──────────────────────────────────
-- Follow is one-way and open: no approval, and separate from connections
-- (connecting never follows). Following someone puts their personal posts in
-- your Home feed. lib/follows.js is the single source of truth for reading
-- this table. A block deletes both directions (lib/connections.js
-- blockAndDisconnect), and purge clears it through ON DELETE CASCADE.
CREATE TABLE IF NOT EXISTS user_follows (
  follower_id UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  followed_id UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (follower_id, followed_id),
  CHECK (follower_id <> followed_id)
);
CREATE INDEX IF NOT EXISTS idx_user_follows_followed ON user_follows(followed_id);

-- Personal posts are hive_posts rows with no Hive, so reactions, comments,
-- saves, reports and moderation keep working unchanged. A no-op once the
-- column is already nullable.
ALTER TABLE hive_posts ALTER COLUMN hive_id DROP NOT NULL;

-- visibility gains 'personal'. The original CHECK was declared inline on
-- ADD COLUMN, so Postgres named it (hive_posts_visibility_check by default).
-- Found by definition in pg_constraint rather than assumed by name; the
-- NOT LIKE '%personal%' keeps it from matching the widened one (or the
-- shape check below) on a re-run, which then does nothing.
DO $$
DECLARE c RECORD;
BEGIN
  FOR c IN
    SELECT con.conname
      FROM pg_constraint con
     WHERE con.conrelid = 'hive_posts'::regclass
       AND con.contype = 'c'
       AND pg_get_constraintdef(con.oid) LIKE '%visibility%'
       AND pg_get_constraintdef(con.oid) NOT LIKE '%personal%'
  LOOP
    EXECUTE format('ALTER TABLE hive_posts DROP CONSTRAINT %I', c.conname);
  END LOOP;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'hive_posts'::regclass AND conname = 'hive_posts_visibility_check'
  ) THEN
    ALTER TABLE hive_posts ADD CONSTRAINT hive_posts_visibility_check
      CHECK (visibility IN ('hive','public','personal'));
  END IF;
END $$;

-- A post has a Hive exactly when it isn't personal: no Hive post can be
-- 'personal', and no Hive-less row can claim 'hive'/'public'.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'hive_posts'::regclass AND conname = 'hive_posts_personal_shape'
  ) THEN
    ALTER TABLE hive_posts ADD CONSTRAINT hive_posts_personal_shape
      CHECK ((hive_id IS NULL) = (visibility = 'personal'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_hive_posts_personal
  ON hive_posts(author_user_id, created_at DESC) WHERE hive_id IS NULL;

-- ─── Hive gender policy and private member gender (Prompt 88) ─────────────────
-- A member's gender is self-declared and private: it is returned only by the
-- member's own GET /api/users/profile and saved only through their own
-- PUT /api/users/profile/gender. NULL (unset) and 'prefer_not' fit only
-- 'open' Hives. Every existing profile starts NULL.
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS gender TEXT;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conrelid = 'profiles'::regclass AND conname = 'profiles_gender_check') THEN
    ALTER TABLE profiles ADD CONSTRAINT profiles_gender_check
      CHECK (gender IS NULL OR gender IN ('woman','man','nonbinary','prefer_not'));
  END IF;
END $$;

-- Cover photo + personal quote (Prompt 103). Both start NULL — no backfill:
-- the TrueHive tagline a profile showed before this was never the user's own.
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS cover_photo_url TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS profile_quote   TEXT;

-- Who may join a Hive. Every existing Hive (and every seed) is 'open'.
ALTER TABLE hives ADD COLUMN IF NOT EXISTS gender_policy TEXT NOT NULL DEFAULT 'open';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conrelid = 'hives'::regclass AND conname = 'hives_gender_policy_check') THEN
    ALTER TABLE hives ADD CONSTRAINT hives_gender_policy_check
      CHECK (gender_policy IN ('open','women','men','women_nonbinary'));
  END IF;
END $$;

-- The one definition of "who fits" for SQL. lib/genderPolicy.js fits() must
-- match it exactly; `npm run check:gender` compares the two for every
-- combination. COALESCE because `NULL IN (...)` is NULL, not FALSE.
CREATE OR REPLACE FUNCTION gender_fits(policy TEXT, gender TEXT) RETURNS BOOLEAN
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE COALESCE(policy, 'open')
    WHEN 'open'            THEN TRUE
    WHEN 'women'           THEN COALESCE(gender = 'woman', FALSE)
    WHEN 'men'             THEN COALESCE(gender = 'man', FALSE)
    WHEN 'women_nonbinary' THEN COALESCE(gender IN ('woman','nonbinary'), FALSE)
    ELSE FALSE
  END
$$;

-- Backstop for every join path (request accept, instant joins, billing
-- inserts, anything added later): a row that is *becoming* active must fit
-- the Hive's policy. Owners are exempt here; createHive and the ownership
-- handoff in leaveHive check the owner explicitly. Re-activating someone who
-- is already active is a no-op, and changing your own gender later never
-- removes you, because nothing re-checks an existing active row.
-- Fires after billing_membership_limit (same BEFORE timing, triggers run in
-- name order) and before the AFTER hive_members_connect trigger, so a
-- rejected join is never connected to anyone.
CREATE OR REPLACE FUNCTION hive_members_gender_guard() RETURNS TRIGGER AS $$
DECLARE
  pol TEXT;
  g   TEXT;
BEGIN
  IF NEW.membership_status IS DISTINCT FROM 'active' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.membership_status = 'active' THEN RETURN NEW; END IF;
  IF NEW.role = 'owner' THEN RETURN NEW; END IF;
  SELECT gender_policy INTO pol FROM hives WHERE hive_id = NEW.hive_id;
  IF pol IS NULL OR pol = 'open' THEN RETURN NEW; END IF;
  SELECT gender INTO g FROM profiles WHERE user_id = NEW.user_id;
  IF NOT gender_fits(pol, g) THEN
    RAISE EXCEPTION 'gender_policy' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS hive_members_gender_guard ON hive_members;
CREATE TRIGGER hive_members_gender_guard
  BEFORE INSERT OR UPDATE OF membership_status ON hive_members
  FOR EACH ROW EXECUTE FUNCTION hive_members_gender_guard();

-- ─── Site waitlist (cold-start admission queue, Prompt 89) ───────────────────
-- Unrelated to the `waitlist` table above (that's the category/location queue
-- used for Hive matching) — this one gates account access to the whole app.
-- Ships with waitlist_enabled = false; a site admin turns it on.

ALTER TABLE users ADD COLUMN IF NOT EXISTS access_status TEXT NOT NULL DEFAULT 'active';
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_access_status_check;
ALTER TABLE users ADD CONSTRAINT users_access_status_check
  CHECK (access_status IN ('active', 'waiting'));

CREATE TABLE IF NOT EXISTS site_settings (
  key        TEXT        PRIMARY KEY,
  value      JSONB       NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO site_settings (key, value) VALUES ('waitlist_enabled', 'false') ON CONFLICT DO NOTHING;
INSERT INTO site_settings (key, value) VALUES ('next_group_size', 'null')  ON CONFLICT DO NOTHING;
-- Prompt 95: which metros are open for real. Starts covering LA + Orange
-- County (the 'los-angeles' metro's own metro_places already span both).
-- ON CONFLICT DO NOTHING — never resets an admin's later edit on a re-run.
INSERT INTO site_settings (key, value) VALUES ('open_metros', '["los-angeles"]'::jsonb) ON CONFLICT DO NOTHING;

CREATE SEQUENCE IF NOT EXISTS site_waitlist_seq;

CREATE TABLE IF NOT EXISTS site_waitlist (
  user_id              UUID        PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
  joined_seq           BIGINT      NOT NULL DEFAULT nextval('site_waitlist_seq'),
  referral_code        TEXT        NOT NULL UNIQUE,
  referred_by          UUID        REFERENCES users(user_id) ON DELETE SET NULL,
  status               TEXT        NOT NULL DEFAULT 'waiting'
                          CHECK (status IN ('waiting', 'let_in')),
  let_in_at            TIMESTAMPTZ,
  let_in_reason        TEXT        CHECK (let_in_reason IS NULL OR
                          let_in_reason IN ('group', 'manual', 'referrals_10')),
  let_in_batch_id      UUID,
  youre_in_seen_at     TIMESTAMPTZ,
  wants                JSONB       NOT NULL DEFAULT '[]',
  city                 TEXT,
  meet_pref            TEXT        CHECK (meet_pref IS NULL OR
                          meet_pref IN ('online', 'in_person', 'both')),
  show_on_leaderboard  BOOLEAN     NOT NULL DEFAULT TRUE,
  free_month_earned_at TIMESTAMPTZ,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_site_waitlist_status_seq  ON site_waitlist(status, joined_seq);
CREATE INDEX IF NOT EXISTS idx_site_waitlist_referred_by ON site_waitlist(referred_by);

-- Prompt 95: early access launch area, by metro. The region (open/california/
-- elsewhere/unknown) is never stored — always computed from these three plus
-- the open_metros setting, in lib/siteWaitlist.js's regionOf()/SQL CASE. The
-- legacy `city` free-text column stays in place (place_label is also written
-- into it so anything still reading city keeps working).
ALTER TABLE site_waitlist ADD COLUMN IF NOT EXISTS metro_key TEXT REFERENCES metros(metro_key);
ALTER TABLE site_waitlist ADD COLUMN IF NOT EXISTS state_code TEXT;
ALTER TABLE site_waitlist ADD COLUMN IF NOT EXISTS outside_us BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE site_waitlist ADD COLUMN IF NOT EXISTS place_label TEXT;
ALTER TABLE site_waitlist ADD COLUMN IF NOT EXISTS location_set_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_site_waitlist_status_metro ON site_waitlist(status, metro_key);

-- credits are never cached on site_waitlist — always COUNT(*) over credited_at
-- IS NOT NULL rows here. That's what makes account purge (both FKs CASCADE)
-- correctly shrink a user's credit count or erase their own credited-friend
-- row with zero extra purge-job code — see purgeJob.js's dynamic FK scan.
CREATE TABLE IF NOT EXISTS site_referrals (
  referred_user_id UUID        PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
  referrer_user_id UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  credited_at      TIMESTAMPTZ,
  CHECK (referred_user_id <> referrer_user_id)
);
CREATE INDEX IF NOT EXISTS idx_site_referrals_referrer ON site_referrals(referrer_user_id, credited_at);

-- ── Prompt 90 — Hive invite links, personal invite links for everyone ──────
-- site_waitlist.let_in_reason also admits 'hive_invite' now.
ALTER TABLE site_waitlist DROP CONSTRAINT IF EXISTS site_waitlist_let_in_reason_check;
ALTER TABLE site_waitlist ADD CONSTRAINT site_waitlist_let_in_reason_check
  CHECK (let_in_reason IS NULL OR let_in_reason IN ('group', 'manual', 'referrals_10', 'hive_invite'));

-- The source of truth for code lookups, leaderboard opt-in and the free
-- month, for waiting AND active users alike. site_waitlist keeps its own
-- referral_code column (NOT NULL UNIQUE) filled with the same value, but
-- nothing reads it anymore — see siteWaitlist.js.
CREATE TABLE IF NOT EXISTS referral_codes (
  user_id              UUID        PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
  code                 TEXT        NOT NULL UNIQUE,
  show_on_leaderboard  BOOLEAN     NOT NULL DEFAULT TRUE,
  free_month_earned_at TIMESTAMPTZ,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Backfill from site_waitlist. ON CONFLICT (user_id) DO NOTHING makes this
-- safe forever, not just safe to re-run once: every row inserted here is
-- keyed by a user_id that can never match again once it exists, and every
-- user created after this ships gets both rows together via createEntry —
-- so the set of rows this INSERT can ever affect is fixed at the moment
-- this schema.sql first runs, and empty on every run after that.
INSERT INTO referral_codes (user_id, code, show_on_leaderboard, free_month_earned_at)
SELECT user_id, referral_code, show_on_leaderboard, free_month_earned_at FROM site_waitlist
ON CONFLICT (user_id) DO NOTHING;

-- One reusable invite link per Hive. Owners/admins only (enforced in
-- hiveInvites.js / the routes, not here).
CREATE TABLE IF NOT EXISTS hive_invite_links (
  hive_id     UUID        PRIMARY KEY REFERENCES hives(hive_id) ON DELETE CASCADE,
  code        TEXT        NOT NULL UNIQUE,
  skip_cap    INT         NOT NULL DEFAULT 25 CHECK (skip_cap BETWEEN 0 AND 500),
  skip_used   INT         NOT NULL DEFAULT 0 CHECK (skip_used >= 0),
  created_by  UUID        REFERENCES users(user_id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reset_at    TIMESTAMPTZ
);

-- One row per (hive, user) who ever arrived through that Hive's invite
-- link — written on arrival (sign-up, or a waiting user spending a spot),
-- joined_at set when they actually join. "{n} joined with this link" counts
-- joined_at IS NOT NULL rows; it survives a link reset because skip_used
-- and this table are never reset, only the code changes.
CREATE TABLE IF NOT EXISTS hive_invite_joins (
  hive_id      UUID        REFERENCES hives(hive_id) ON DELETE CASCADE,
  user_id      UUID        REFERENCES users(user_id) ON DELETE CASCADE,
  skipped_line BOOLEAN     NOT NULL DEFAULT FALSE,
  joined_at    TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (hive_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_hive_invite_joins_hive ON hive_invite_joins(hive_id, joined_at);

-- One remembered Hive invite per user — the latest one wins (upsert
-- replaces, never appends). Cleared once they join.
CREATE TABLE IF NOT EXISTS pending_hive_invites (
  user_id    UUID        PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
  hive_id    UUID        NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── Prompt 91 — Founder dashboard, 7-day check-in, test/seed accounts ──────

-- Marks an account as test/seed data: never shown in any real stat or list,
-- never deleted, never changed anywhere else. See lib/statsExclude.js.
ALTER TABLE users ADD COLUMN IF NOT EXISTS exclude_from_stats BOOLEAN NOT NULL DEFAULT FALSE;

-- The house account seedHives.js flags is_system = TRUE (posts as "TrueHive
-- Team", owns every starter Hive) is always test/seed data, by definition —
-- is_system is itself a one-way flag no code ever clears, so re-asserting
-- exclude_from_stats = TRUE for exactly those rows on every run converges to
-- the same state every time: nothing this touches can ever need to be FALSE.
UPDATE users SET exclude_from_stats = TRUE WHERE is_system = TRUE AND exclude_from_stats = FALSE;

-- A row per successful sign-in (never backfilled — see site_settings.checkin_since
-- below for the same "nothing before this ships" rule). method distinguishes
-- password login, Google sign-in (existing OR brand-new account) and the
-- automatic sign-in right after email verification.
CREATE TABLE IF NOT EXISTS sign_in_events (
  id         BIGSERIAL   PRIMARY KEY,
  user_id    UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  method     TEXT        NOT NULL CHECK (method IN ('password', 'google', 'verify')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sign_in_events_user_created ON sign_in_events(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sign_in_events_created      ON sign_in_events(created_at);

-- One row per user per Los Angeles calendar day on which they used the app
-- while signed in — written from lib/activity.js's touchActiveDay, the same
-- throttled spot as touchLastActive. "Signed in" on the dashboard counts
-- distinct users with a row in the range; this is the honest measure because
-- a session cookie can outlive a visit by weeks.
CREATE TABLE IF NOT EXISTS user_active_days (
  user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  day     DATE NOT NULL,
  PRIMARY KEY (user_id, day)
);
CREATE INDEX IF NOT EXISTS idx_user_active_days_day ON user_active_days(day);

-- The 7-day check-in's single answer per user. reasons is only meaningful
-- when answer IN ('somewhat','not_yet'); it stays '[]' after a plain "Yes".
CREATE TABLE IF NOT EXISTS user_checkins (
  user_id    UUID        PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
  answer     TEXT        CHECK (answer IS NULL OR answer IN ('yes', 'somewhat', 'not_yet')),
  reasons    JSONB       NOT NULL DEFAULT '[]',
  note       TEXT        CHECK (note IS NULL OR char_length(note) <= 500),
  dismissed  BOOLEAN     NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- The moment the 7-day check-in shipped — existing users (anyone whose
-- got-in time is before this) never see it, no matter how long ago they got
-- in. Written once, ON CONFLICT DO NOTHING, so a second run of this file
-- never moves it forward.
INSERT INTO site_settings (key, value) VALUES ('checkin_since', to_jsonb(NOW())) ON CONFLICT DO NOTHING;

-- Prompt 110 — app onboarding v2 (distinct from hive_onboarding_* / a Hive's
-- own onboarding for new members). One journey row per user; responses are
-- their own table because some answers (life chapter, later pain points)
-- are private and must never be echoed on a profile or sent to analytics.
CREATE TABLE IF NOT EXISTS app_onboarding_journeys (
  user_id         UUID PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
  journey_id      UUID NOT NULL DEFAULT gen_random_uuid(),
  version         TEXT NOT NULL DEFAULT 'v1',
  status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed')),
  current_screen  TEXT NOT NULL DEFAULT 'welcome',
  purposes        JSONB NOT NULL DEFAULT '[]',
  started_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at    TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS app_onboarding_responses (
  user_id      UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  question_id  TEXT NOT NULL,
  answer       JSONB,          -- NULL = explicitly skipped
  skipped      BOOLEAN NOT NULL DEFAULT FALSE,
  version      TEXT NOT NULL DEFAULT 'v1',
  answered_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, question_id)
);

-- Prompt 111 — the rest of the journey (route/step, identity, saved Hives,
-- a draft, plan choice, preview mode). Added via ALTER so a database that
-- already applied Prompt 110's schema picks these up idempotently.
ALTER TABLE app_onboarding_journeys ADD COLUMN IF NOT EXISTS route                JSONB NOT NULL DEFAULT '[]';
ALTER TABLE app_onboarding_journeys ADD COLUMN IF NOT EXISTS step_index           INT   NOT NULL DEFAULT 0;
ALTER TABLE app_onboarding_journeys ADD COLUMN IF NOT EXISTS primary_purpose      TEXT;
ALTER TABLE app_onboarding_journeys ADD COLUMN IF NOT EXISTS identity_primary     TEXT;
ALTER TABLE app_onboarding_journeys ADD COLUMN IF NOT EXISTS identity_secondary   TEXT;
ALTER TABLE app_onboarding_journeys ADD COLUMN IF NOT EXISTS identity_overridden  BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE app_onboarding_journeys ADD COLUMN IF NOT EXISTS saved_hive_ids       JSONB NOT NULL DEFAULT '[]';
ALTER TABLE app_onboarding_journeys ADD COLUMN IF NOT EXISTS hive_draft           JSONB;
ALTER TABLE app_onboarding_journeys ADD COLUMN IF NOT EXISTS plan_choice          TEXT;
ALTER TABLE app_onboarding_journeys DROP CONSTRAINT IF EXISTS app_onboarding_journeys_plan_choice_check;
ALTER TABLE app_onboarding_journeys ADD CONSTRAINT app_onboarding_journeys_plan_choice_check
  CHECK (plan_choice IS NULL OR plan_choice IN ('free','plus_checkout'));
ALTER TABLE app_onboarding_journeys ADD COLUMN IF NOT EXISTS rec_count            INT;
ALTER TABLE app_onboarding_journeys ADD COLUMN IF NOT EXISTS alert_opt_in         BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE app_onboarding_journeys ADD COLUMN IF NOT EXISTS stories_shown        JSONB NOT NULL DEFAULT '[]';
ALTER TABLE app_onboarding_journeys ADD COLUMN IF NOT EXISTS is_preview           BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE app_onboarding_journeys ADD COLUMN IF NOT EXISTS home_dismissed_at    TIMESTAMPTZ;
-- Prompt 114: screen-07 interests picked in this journey (never prefilled from the profile).
ALTER TABLE app_onboarding_journeys ADD COLUMN IF NOT EXISTS essentials_interests JSONB;
-- Prompt 116: the story chosen for each story step, keyed by step index, so a
-- step shows the same story on Back, resume and a second pass.
ALTER TABLE app_onboarding_journeys ADD COLUMN IF NOT EXISTS story_by_step        JSONB NOT NULL DEFAULT '{}';

-- Off by default everywhere except for testers, until Uche flips it from the
-- founder dashboard (Prompt 111 §10.2). ON CONFLICT DO NOTHING so a second
-- run of this file never resets a switch he's already changed.
INSERT INTO site_settings (key, value) VALUES ('app_onboarding_v2', '"testers"') ON CONFLICT DO NOTHING;

-- Prompt 112 §6 — set the first time community alerts run for a Hive (at
-- creation, on becoming discoverable, or by the 10-minute sweep that catches
-- paid Hives publishing inside billing code). NULL = alerts not yet run.
ALTER TABLE hives ADD COLUMN IF NOT EXISTS alerts_fired_at TIMESTAMPTZ;

-- Prompt 111 §6.5 — "tell me when a matching Hive opens near me". One alert
-- per (user, category, metro); notified once, then left in place (not
-- deleted) so it never re-fires for the same opening.
CREATE TABLE IF NOT EXISTS community_alerts (
  alert_id     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  category_key TEXT NOT NULL,
  metro_key    TEXT REFERENCES metros(metro_key),
  online_ok    BOOLEAN NOT NULL DEFAULT TRUE,
  interests    JSONB NOT NULL DEFAULT '[]',
  source       TEXT NOT NULL DEFAULT 'onboarding',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  notified_at  TIMESTAMPTZ,
  UNIQUE (user_id, category_key, metro_key)
);

-- Account security. Session handles are only usable inside a signed cookie.
CREATE TABLE IF NOT EXISTS account_sessions (
  session_id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  token_version INT NOT NULL,
  device TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_active TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reauthenticated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS account_sessions_user_idx ON account_sessions(user_id, expires_at);
CREATE INDEX IF NOT EXISTS account_sessions_expiry_idx ON account_sessions(expires_at);

CREATE TABLE IF NOT EXISTS account_security_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  device TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS account_security_events_user_idx ON account_security_events(user_id, id DESC);

CREATE TABLE IF NOT EXISTS pending_account_emails (
  user_id UUID PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS account_mfa (
  user_id UUID PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
  encrypted_secret TEXT NOT NULL,
  last_step BIGINT NOT NULL,
  recovery_hashes TEXT[] NOT NULL,
  failed_attempts INT NOT NULL DEFAULT 0,
  blocked_until TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS account_mfa_setup (
  user_id UUID PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
  session_id UUID NOT NULL REFERENCES account_sessions(session_id) ON DELETE CASCADE,
  encrypted_secret TEXT NOT NULL,
  verified_step BIGINT,
  recovery_hashes TEXT[],
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS account_mfa_challenges (
  token_hash TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  token_version INT NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('password', 'google')),
  destination TEXT NOT NULL CHECK (destination IN ('default', 'delete', 'email', 'mfa', 'home')),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS account_mfa_challenges_user_idx ON account_mfa_challenges(user_id);

ALTER TABLE hive_channels ADD COLUMN IF NOT EXISTS access_mode TEXT NOT NULL DEFAULT 'all'
  CHECK (access_mode IN ('all','members','roles','staff'));
ALTER TABLE hive_channels ADD COLUMN IF NOT EXISTS access_member_ids UUID[] NOT NULL DEFAULT '{}';
ALTER TABLE hive_channels ADD COLUMN IF NOT EXISTS access_role_ids UUID[] NOT NULL DEFAULT '{}';

CREATE OR REPLACE FUNCTION hive_room_can_access(room_id UUID, viewer_id UUID)
RETURNS BOOLEAN LANGUAGE plpgsql STABLE AS $room_policy$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM hive_channels c
    JOIN hives h ON h.hive_id = c.hive_id AND h.hive_status <> 'deleted'
    JOIN hive_members hm ON hm.hive_id = c.hive_id AND hm.user_id = viewer_id
    WHERE c.channel_id = room_id AND hm.membership_status = 'active'
      AND (hm.role = 'owner'
        OR NOT EXISTS (SELECT 1 FROM hive_monetization x WHERE x.hive_id = c.hive_id)
        OR EXISTS (SELECT 1 FROM billing_subscriptions b WHERE b.hive_id = c.hive_id AND b.user_id = viewer_id
          AND b.access_until > NOW() AND NOT b.access_revoked))
      AND CASE WHEN c.kind = 'pair' THEN EXISTS (
        SELECT 1 FROM hive_channel_members p WHERE p.channel_id = c.channel_id AND p.user_id = viewer_id
      ) WHEN c.kind = 'room' THEN CASE c.access_mode
        WHEN 'all' THEN TRUE
        WHEN 'staff' THEN hm.role IN ('owner', 'admin')
        WHEN 'members' THEN hm.role IN ('owner', 'admin') OR viewer_id = ANY(c.access_member_ids)
        WHEN 'roles' THEN hm.role IN ('owner', 'admin') OR EXISTS (
          SELECT 1 FROM hive_roles hr WHERE hr.role_id = hm.collab_role_id
            AND hr.hive_id = c.hive_id AND hr.role_id = ANY(c.access_role_ids)
        )
        ELSE FALSE END
      ELSE FALSE END
  );
END;
$room_policy$;

-- Serialize writes with visibility changes so previously public content
-- cannot race an empty-room conversion.
CREATE OR REPLACE FUNCTION guard_restricted_room_message()
RETURNS trigger LANGUAGE plpgsql AS $room_write$
DECLARE
  target_mode TEXT;
BEGIN
  IF NEW.channel_id IS NULL THEN RETURN NEW; END IF;
  SELECT access_mode INTO target_mode FROM hive_channels
    WHERE channel_id = NEW.channel_id AND hive_id = NEW.hive_id FOR SHARE;
  IF target_mode <> 'all' AND NOT hive_room_can_access(NEW.channel_id, NEW.sender_user_id) THEN
    RAISE EXCEPTION 'Room access is required' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$room_write$;
DROP TRIGGER IF EXISTS guard_restricted_room_message ON messages;
CREATE TRIGGER guard_restricted_room_message
  BEFORE INSERT ON messages FOR EACH ROW EXECUTE FUNCTION guard_restricted_room_message();

CREATE OR REPLACE FUNCTION guard_restricted_room_attachment()
RETURNS trigger LANGUAGE plpgsql AS $room_attachment$
BEGIN
  IF EXISTS (
    SELECT 1 FROM messages m JOIN hive_channels c ON c.channel_id = m.channel_id
      WHERE m.message_id = NEW.message_id AND c.kind = 'room' AND c.access_mode <> 'all'
  ) THEN
    RAISE EXCEPTION 'Restricted rooms require private attachment storage' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$room_attachment$;
DROP TRIGGER IF EXISTS guard_restricted_room_attachment ON message_attachments;
CREATE TRIGGER guard_restricted_room_attachment
  BEFORE INSERT OR UPDATE ON message_attachments FOR EACH ROW EXECUTE FUNCTION guard_restricted_room_attachment();

CREATE TABLE IF NOT EXISTS dm_call_invitations (
  call_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES dm_conversations(conversation_id) ON DELETE CASCADE,
  hive_id UUID NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  caller_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  recipient_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  media_kind TEXT NOT NULL CHECK (media_kind IN ('voice', 'video')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined','canceled','missed','ended')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '35 seconds'),
  accepted_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  CHECK (caller_id <> recipient_id)
);
CREATE INDEX IF NOT EXISTS idx_dm_calls_recipient ON dm_call_invitations(recipient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_dm_calls_caller ON dm_call_invitations(caller_id, created_at DESC);

ALTER TABLE dm_call_invitations ADD COLUMN IF NOT EXISTS group_channel_id UUID
  REFERENCES hive_channels(channel_id) ON DELETE CASCADE;

ALTER TABLE dm_call_invitations
  ADD COLUMN IF NOT EXISTS cleanup_due_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cleanup_attempts INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_dm_call_cleanup_due ON dm_call_invitations(cleanup_due_at)
  WHERE cleanup_due_at IS NOT NULL;

CREATE OR REPLACE FUNCTION enqueue_ended_direct_call_cleanup()
RETURNS trigger LANGUAGE plpgsql AS $cleanup$
BEGIN
  IF OLD.status = 'accepted' AND NEW.status = 'ended' AND NEW.group_channel_id IS NULL THEN
    NEW.cleanup_due_at := NOW();
    NEW.cleanup_attempts := 0;
  END IF;
  RETURN NEW;
END;
$cleanup$;

DROP TRIGGER IF EXISTS enqueue_ended_direct_call_cleanup ON dm_call_invitations;
CREATE TRIGGER enqueue_ended_direct_call_cleanup
  BEFORE UPDATE OF status ON dm_call_invitations FOR EACH ROW
  EXECUTE FUNCTION enqueue_ended_direct_call_cleanup();

CREATE TABLE IF NOT EXISTS hive_live_moderation (
  action_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id UUID NOT NULL REFERENCES hive_channels(channel_id) ON DELETE CASCADE,
  actor_id UUID NOT NULL REFERENCES users(user_id),
  target_id UUID NOT NULL REFERENCES users(user_id),
  action TEXT NOT NULL CHECK (action IN ('mute', 'restrict-microphone', 'restrict-camera', 'restrict-screen', 'remove')),
  target_sid TEXT,
  reason TEXT CHECK (length(reason) <= 240),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  attempts INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_hive_live_moderation_target ON hive_live_moderation(channel_id, target_id);
CREATE INDEX IF NOT EXISTS idx_hive_live_moderation_due ON hive_live_moderation(next_attempt_at)
  WHERE completed_at IS NULL;

CREATE TABLE IF NOT EXISTS hive_live_join_reservations (
  user_id UUID PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES hive_channels(channel_id) ON DELETE CASCADE,
  reservation_id UUID NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS hive_private_images (
  image_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id UUID NOT NULL REFERENCES hive_channels(channel_id) ON DELETE CASCADE,
  uploader_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  image BYTEA NOT NULL CHECK (octet_length(image) BETWEEN 1 AND 2097152),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_hive_private_images_uploader ON hive_private_images(uploader_id, channel_id, created_at);

ALTER TABLE message_attachments ADD COLUMN IF NOT EXISTS private_image_id UUID
  REFERENCES hive_private_images(image_id) ON DELETE CASCADE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_attachment_private_image ON message_attachments(private_image_id)
  WHERE private_image_id IS NOT NULL;

ALTER TABLE hive_private_images ADD COLUMN IF NOT EXISTS is_recording BOOLEAN NOT NULL DEFAULT FALSE;

CREATE OR REPLACE FUNCTION guard_restricted_room_attachment()
RETURNS trigger LANGUAGE plpgsql AS $room_attachment$
DECLARE
  room_mode TEXT;
  room_kind TEXT;
BEGIN
  SELECT c.access_mode, c.kind INTO room_mode, room_kind
    FROM messages m JOIN hive_channels c ON c.channel_id = m.channel_id
    WHERE m.message_id = NEW.message_id FOR SHARE OF c;
  IF NEW.private_image_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM hive_private_images i JOIN messages m
        ON m.channel_id = i.channel_id AND m.sender_user_id = i.uploader_id
      WHERE i.image_id = NEW.private_image_id AND m.message_id = NEW.message_id AND m.deleted_at IS NULL
        AND ((i.scheduled_action_id IS NULL AND i.created_at > NOW() - INTERVAL '30 minutes')
          OR EXISTS (SELECT 1 FROM hive_message_actions job
            WHERE job.action_id = i.scheduled_action_id AND job.published_message_id = m.message_id AND job.state = 'pending'))
        AND (i.is_recording OR (room_kind = 'room' AND room_mode <> 'all'))
    ) THEN
      RAISE EXCEPTION 'Private image does not belong to this message' USING ERRCODE = '42501';
    END IF;
  ELSIF room_kind = 'room' AND room_mode <> 'all' THEN
    RAISE EXCEPTION 'Restricted rooms require private attachment storage' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$room_attachment$;

CREATE OR REPLACE FUNCTION delete_message_private_images()
RETURNS trigger LANGUAGE plpgsql AS $delete_private_images$
BEGIN
  IF TG_OP = 'DELETE' OR (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL) THEN
    DELETE FROM hive_private_images WHERE image_id IN (
      SELECT private_image_id FROM message_attachments WHERE message_id = OLD.message_id
    );
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$delete_private_images$;

DROP TRIGGER IF EXISTS delete_message_private_images ON messages;
CREATE TRIGGER delete_message_private_images
  BEFORE UPDATE OF deleted_at OR DELETE ON messages FOR EACH ROW
  EXECUTE FUNCTION delete_message_private_images();
ALTER TABLE hive_private_images ADD COLUMN IF NOT EXISTS mime_type TEXT NOT NULL DEFAULT 'image/webp';

ALTER TABLE hive_live_moderation DROP CONSTRAINT IF EXISTS hive_live_moderation_action_check;
ALTER TABLE hive_live_moderation ADD CONSTRAINT hive_live_moderation_action_check CHECK (action IN (
  'mute', 'restrict-microphone', 'restrict-camera', 'restrict-screen', 'remove',
  'restore-microphone', 'restore-camera', 'restore-screen'
));

ALTER TABLE hive_live_join_reservations ALTER COLUMN channel_id DROP NOT NULL;
ALTER TABLE hive_live_join_reservations ADD COLUMN IF NOT EXISTS call_id UUID REFERENCES dm_call_invitations(call_id) ON DELETE CASCADE;

CREATE TABLE IF NOT EXISTS hive_live_group_sessions (
  session_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id UUID NOT NULL REFERENCES hive_channels(channel_id) ON DELETE CASCADE,
  host_id UUID NOT NULL REFERENCES users(user_id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ,
  cleanup_due_at TIMESTAMPTZ,
  cleanup_attempts INTEGER NOT NULL DEFAULT 0,
  host_absent_since TIMESTAMPTZ,
  next_host_check_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '30 seconds'
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_hive_live_active_group ON hive_live_group_sessions(channel_id) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_hive_live_group_cleanup ON hive_live_group_sessions(cleanup_due_at) WHERE cleanup_due_at IS NOT NULL;
ALTER TABLE dm_call_invitations ADD COLUMN IF NOT EXISTS group_session_id UUID REFERENCES hive_live_group_sessions(session_id);
ALTER TABLE hive_live_moderation ADD COLUMN IF NOT EXISTS group_session_id UUID REFERENCES hive_live_group_sessions(session_id);
CREATE TABLE IF NOT EXISTS hive_live_host_actions (
  event_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES hive_live_group_sessions(session_id) ON DELETE CASCADE,
  actor_id UUID REFERENCES users(user_id),
  target_id UUID REFERENCES users(user_id),
  action TEXT NOT NULL CHECK (action IN ('transfer', 'end', 'host-left')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE messages ADD COLUMN IF NOT EXISTS message_format TEXT NOT NULL DEFAULT 'plain' CHECK (message_format IN ('plain','markdown'));
ALTER TABLE dm_messages ADD COLUMN IF NOT EXISTS message_format TEXT NOT NULL DEFAULT 'plain' CHECK (message_format IN ('plain','markdown'));

CREATE TABLE IF NOT EXISTS hive_message_actions (
  action_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  hive_id UUID NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES hive_channels(channel_id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('schedule', 'reminder')),
  due_at TIMESTAMPTZ NOT NULL,
  retry_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','completed','failed','canceled')),
  source_message_id UUID REFERENCES messages(message_id) ON DELETE SET NULL,
  message_text TEXT CHECK (length(message_text) <= 2000),
  message_format TEXT NOT NULL DEFAULT 'plain' CHECK (message_format IN ('plain','markdown')),
  last_error TEXT,
  attempts INT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_hive_message_actions_due ON hive_message_actions (due_at) WHERE state = 'pending';
CREATE INDEX IF NOT EXISTS idx_hive_message_actions_person ON hive_message_actions (user_id, channel_id, due_at);

CREATE TABLE IF NOT EXISTS hive_room_message_prefs (
  channel_id UUID NOT NULL REFERENCES hive_channels(channel_id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  mode TEXT NOT NULL DEFAULT 'inherit' CHECK (mode IN ('inherit','all','mentions','muted')),
  replies BOOLEAN NOT NULL DEFAULT FALSE,
  reminders BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (channel_id, user_id)
);

-- Standalone conversations share the protected attachment store and durable action queue.
ALTER TABLE hive_private_images ALTER COLUMN channel_id DROP NOT NULL;
ALTER TABLE hive_private_images ADD COLUMN IF NOT EXISTS dm_conversation_id UUID REFERENCES dm_conversations(conversation_id) ON DELETE CASCADE;
ALTER TABLE hive_private_images DROP CONSTRAINT IF EXISTS private_file_destination;
ALTER TABLE hive_private_images ADD CONSTRAINT private_file_destination CHECK (num_nonnulls(channel_id, dm_conversation_id) = 1);
ALTER TABLE dm_messages ADD COLUMN IF NOT EXISTS recording_id UUID REFERENCES hive_private_images(image_id) ON DELETE CASCADE;
ALTER TABLE dm_messages DROP CONSTRAINT IF EXISTS dm_messages_check;
ALTER TABLE dm_messages ADD CONSTRAINT dm_messages_check CHECK (body IS NOT NULL OR image_url IS NOT NULL OR recording_id IS NOT NULL OR deleted_at IS NOT NULL);

ALTER TABLE hive_message_actions ALTER COLUMN channel_id DROP NOT NULL;
ALTER TABLE hive_message_actions ALTER COLUMN hive_id DROP NOT NULL;
ALTER TABLE hive_message_actions ADD COLUMN IF NOT EXISTS conversation_id UUID REFERENCES dm_conversations(conversation_id) ON DELETE CASCADE;
ALTER TABLE hive_message_actions ADD COLUMN IF NOT EXISTS dm_source_message_id UUID REFERENCES dm_messages(message_id) ON DELETE SET NULL;
ALTER TABLE hive_message_actions DROP CONSTRAINT IF EXISTS message_action_destination;
ALTER TABLE hive_message_actions ADD CONSTRAINT message_action_destination CHECK (
  (conversation_id IS NULL AND hive_id IS NOT NULL AND channel_id IS NOT NULL AND dm_source_message_id IS NULL)
  OR (conversation_id IS NOT NULL AND hive_id IS NULL AND channel_id IS NULL AND source_message_id IS NULL)
);
CREATE INDEX IF NOT EXISTS idx_message_actions_dm ON hive_message_actions (user_id, conversation_id, due_at) WHERE conversation_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS hive_thread_message_prefs (
  message_id UUID NOT NULL REFERENCES messages(message_id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  mode TEXT NOT NULL CHECK (mode IN ('followed', 'muted')),
  PRIMARY KEY (message_id, user_id)
);

ALTER TABLE hive_message_actions ADD COLUMN IF NOT EXISTS published_message_id UUID REFERENCES messages(message_id) ON DELETE SET NULL;
ALTER TABLE hive_private_images ADD COLUMN IF NOT EXISTS scheduled_action_id UUID REFERENCES hive_message_actions(action_id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_private_file_scheduled ON hive_private_images(scheduled_action_id) WHERE scheduled_action_id IS NOT NULL;

ALTER TABLE hive_message_actions ADD COLUMN IF NOT EXISTS attachment_count SMALLINT NOT NULL DEFAULT 0
  CHECK (attachment_count BETWEEN 0 AND 6);

ALTER TABLE users ADD COLUMN IF NOT EXISTS message_notifications TEXT NOT NULL DEFAULT 'all'
  CHECK (message_notifications IN ('all', 'mentions', 'muted'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS dm_badge_notifications BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS message_reminders BOOLEAN NOT NULL DEFAULT TRUE;

CREATE INDEX IF NOT EXISTS idx_private_file_unscheduled_expiry ON hive_private_images(created_at)
  WHERE channel_id IS NOT NULL AND scheduled_action_id IS NULL;

CREATE OR REPLACE FUNCTION delete_unlinked_dm_recording()
RETURNS trigger LANGUAGE plpgsql AS $delete_dm_recording$
BEGIN
  IF OLD.recording_id IS NOT NULL AND NEW.recording_id IS NULL THEN
    DELETE FROM hive_private_images
     WHERE image_id = OLD.recording_id AND dm_conversation_id = OLD.conversation_id;
  END IF;
  RETURN NEW;
END;
$delete_dm_recording$;

DROP TRIGGER IF EXISTS delete_unlinked_dm_recording ON dm_messages;
CREATE TRIGGER delete_unlinked_dm_recording AFTER UPDATE OF recording_id ON dm_messages
  FOR EACH ROW EXECUTE FUNCTION delete_unlinked_dm_recording();

CREATE TABLE IF NOT EXISTS hive_chat_assets (
  asset_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  hive_id UUID NOT NULL REFERENCES hives(hive_id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('emoji','sticker')),
  name TEXT NOT NULL CHECK (name ~ '^[a-z0-9][a-z0-9_-]{1,31}$'),
  description TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 160),
  image BYTEA CHECK (octet_length(image) BETWEEN 1 AND 262144),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  version UUID NOT NULL DEFAULT gen_random_uuid(),
  UNIQUE (hive_id, kind, name)
);

CREATE TABLE IF NOT EXISTS hive_room_appearance (
  channel_id UUID PRIMARY KEY REFERENCES hive_channels(channel_id) ON DELETE CASCADE,
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  image BYTEA CHECK (octet_length(image) BETWEEN 1 AND 2097152)
);

ALTER TABLE hive_posts ADD COLUMN IF NOT EXISTS memory_date DATE;
ALTER TABLE hive_posts ADD COLUMN IF NOT EXISTS memory_plan_id UUID REFERENCES hive_posts(post_id) ON DELETE SET NULL;
ALTER TABLE hive_posts DROP CONSTRAINT IF EXISTS hive_posts_post_type_check;
ALTER TABLE hive_posts ADD CONSTRAINT hive_posts_post_type_check
  CHECK (post_type IN ('update','event','milestone','welcome','completion','memory'));
ALTER TABLE hive_goals ADD COLUMN IF NOT EXISTS is_challenge BOOLEAN NOT NULL DEFAULT FALSE;
CREATE TABLE IF NOT EXISTS hive_goal_participants (
  goal_id UUID NOT NULL REFERENCES hive_goals(goal_id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  PRIMARY KEY (goal_id, user_id)
);

ALTER TABLE hive_posts ADD COLUMN IF NOT EXISTS memory_use_plan_photo BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE dm_messages ADD COLUMN IF NOT EXISTS reply_to_id UUID REFERENCES dm_messages(message_id) ON DELETE SET NULL;
CREATE TABLE IF NOT EXISTS dm_saved_messages (
  user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  message_id UUID NOT NULL REFERENCES dm_messages(message_id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, message_id)
);
CREATE TABLE IF NOT EXISTS dm_message_reactions (
  user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  message_id UUID NOT NULL REFERENCES dm_messages(message_id) ON DELETE CASCADE,
  emoji TEXT NOT NULL CHECK (char_length(emoji) BETWEEN 1 AND 16),
  PRIMARY KEY (message_id, user_id, emoji)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_dm_message_recording ON dm_messages(recording_id) WHERE recording_id IS NOT NULL;

ALTER TABLE hive_goal_participants ADD COLUMN IF NOT EXISTS personal_progress INT NOT NULL DEFAULT 0 CHECK (personal_progress >= 0);

-- Update 4A.2 — persistent per-user, per-room read state.
--
-- message_id is a random UUID (gen_random_uuid()), not time-ordered, so a
-- single column can't serve as a deterministic recency boundary on its own —
-- pagination elsewhere in this file already breaks ties with
-- ORDER BY sent_at DESC, message_id DESC; this table stores both halves of
-- that same tuple so unread comparisons use the identical deterministic order.
--
-- unread_anchor_* is a second, independent boundary: the point an explicit
-- "mark as unread" / "mark unread from here" action set, which the
-- auto-advancing last_read_* boundary must not silently run past (see
-- hiveRoomReads.js for the guard). Kept separate from last_read_* rather than
-- overloading one column, so a manual unread mark and a genuine later read
-- can both be reasoned about without one clobbering the other's history.
CREATE TABLE IF NOT EXISTS hive_room_reads (
  user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES hive_channels(channel_id) ON DELETE CASCADE,
  last_read_sent_at TIMESTAMPTZ,
  last_read_message_id UUID,
  unread_anchor_sent_at TIMESTAMPTZ,
  unread_anchor_message_id UUID,
  manually_marked_unread BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, channel_id)
);
CREATE INDEX IF NOT EXISTS idx_hive_room_reads_channel ON hive_room_reads(channel_id);

-- The effective read boundary for a (channel, user) pair that has never
-- written an explicit hive_room_reads row — e.g. a brand-new room channel,
-- or a membership granted after the Update 4A.2 backfill ran. Falls back to
-- "when access began", not "the dawn of the room": for a room-kind channel
-- that's GREATEST(channel creation, the member's own hive_members.joined_at)
-- — joining an old restricted room later must not retroactively unread its
-- entire history. A pair channel has no per-member join timestamp at all
-- (hive_channel_members is a bare junction table), so its own creation time
-- is the only signal available, which is also always correct there since a
-- pair channel is created for its exact members from the start.
CREATE OR REPLACE FUNCTION hive_room_read_boundary(p_channel_id UUID, p_user_id UUID,
  OUT sent_at TIMESTAMPTZ, OUT message_id UUID) AS $$
DECLARE
  v_kind TEXT;
  v_channel_created TIMESTAMPTZ;
  v_hive_id UUID;
  v_joined_at TIMESTAMPTZ;
BEGIN
  SELECT r.last_read_sent_at, r.last_read_message_id INTO sent_at, message_id
    FROM hive_room_reads r WHERE r.channel_id = p_channel_id AND r.user_id = p_user_id;
  IF FOUND THEN
    RETURN;
  END IF;

  SELECT c.kind, c.created_at, c.hive_id INTO v_kind, v_channel_created, v_hive_id
    FROM hive_channels c WHERE c.channel_id = p_channel_id;

  IF v_kind = 'room' THEN
    SELECT m.joined_at INTO v_joined_at FROM hive_members m
      WHERE m.hive_id = v_hive_id AND m.user_id = p_user_id;
    sent_at := GREATEST(v_channel_created, COALESCE(v_joined_at, v_channel_created));
  ELSE
    sent_at := v_channel_created;
  END IF;
  message_id := '00000000-0000-0000-0000-000000000000'::uuid;
END;
$$ LANGUAGE plpgsql STABLE;

-- messages had no composite index covering the (channel, time) scan that
-- per-room unread counts and first-unread lookups both need — only the
-- Hive-wide idx_messages_hive_sent and the bare idx_messages_channel existed.
CREATE INDEX IF NOT EXISTS idx_messages_channel_sent ON messages(channel_id, sent_at, message_id)
  WHERE channel_id IS NOT NULL;

-- ─── Prompt 125: group mentions, mention alert claims, #room links ───────────
-- message_group_mentions: one row per message and mention (kind, or kind plus
-- role). Rows are never deleted when an edit removes the mention — removed_at
-- is set instead — so a use that was counted against the rate limits stays
-- counted. label keeps a deleted role's old mention readable.
CREATE TABLE IF NOT EXISTS message_group_mentions (
  message_id  UUID        NOT NULL REFERENCES messages(message_id) ON DELETE CASCADE,
  channel_id  UUID        NOT NULL REFERENCES hive_channels(channel_id) ON DELETE CASCADE,
  kind        TEXT        NOT NULL CHECK (kind IN ('everyone', 'here', 'admins', 'role')),
  role_id     UUID        REFERENCES hive_roles(role_id) ON DELETE SET NULL,
  mention_key TEXT        NOT NULL,
  label       TEXT        NOT NULL CHECK (length(label) BETWEEN 1 AND 80),
  created_by  UUID        REFERENCES users(user_id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  removed_at  TIMESTAMPTZ,
  PRIMARY KEY (message_id, mention_key),
  CHECK ((kind = 'role') = (mention_key LIKE 'role:%'))
);
CREATE INDEX IF NOT EXISTS idx_message_group_mentions_limits
  ON message_group_mentions (channel_id, created_at, created_by);

-- The permanent "already told this person about this message" record. Claimed
-- with INSERT ... ON CONFLICT DO NOTHING RETURNING before any mention alert;
-- never deleted when a message is edited.
CREATE TABLE IF NOT EXISTS message_mention_alerts (
  message_id UUID        NOT NULL REFERENCES messages(message_id) ON DELETE CASCADE,
  user_id    UUID        NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (message_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_message_mention_alerts_user ON message_mention_alerts (user_id);

-- The mentions chosen for a scheduled message: { "people": [uuid], "groups":
-- [{ "kind", "roleId" }] } — ids and kinds only. Recipients, permission and
-- limits are worked out when it sends.
ALTER TABLE hive_message_actions ADD COLUMN IF NOT EXISTS mention_picks JSONB;

-- #room links are stored as :hive-room-<uuid>: tokens, longer than the
-- "#Room" people type. The 2,000-character limit applies to the typed text, so
-- the stored scheduled text needs room for up to 20 tokens.
ALTER TABLE hive_message_actions DROP CONSTRAINT IF EXISTS hive_message_actions_message_text_check;
ALTER TABLE hive_message_actions DROP CONSTRAINT IF EXISTS hive_message_actions_text_length;
ALTER TABLE hive_message_actions ADD CONSTRAINT hive_message_actions_text_length CHECK (length(message_text) <= 3000);
