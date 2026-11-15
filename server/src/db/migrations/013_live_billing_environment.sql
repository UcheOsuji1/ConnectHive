-- One database belongs to one live Stripe platform. Binding is an explicit
-- release operation; startup never adopts historical sandbox billing records.
CREATE TABLE IF NOT EXISTS billing_environment (
 singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK(singleton),
 platform_id TEXT NOT NULL,
 livemode BOOLEAN NOT NULL,
 bound_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS billing_country_controls (
 account_id TEXT PRIMARY KEY,
 platform_id TEXT NOT NULL,
 control_version TEXT NOT NULL,
 evidence_reference TEXT NOT NULL CHECK(length(evidence_reference) BETWEEN 10 AND 500),
 verified_by UUID NOT NULL REFERENCES users(user_id),
 verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 verified_until TIMESTAMPTZ NOT NULL,
 CHECK(verified_until>verified_at)
);
-- Existing inboxes originally allowed only test envelopes. Keep mode validation
-- in PostgreSQL as well as ingress: one bound environment, never mixed payloads.
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='billing_event_inbox'::regclass AND conname='billing_event_inbox_envelope') THEN
  ALTER TABLE billing_event_inbox DROP CONSTRAINT IF EXISTS billing_event_inbox_check;
  ALTER TABLE billing_event_inbox ADD CONSTRAINT billing_event_inbox_envelope
   CHECK((payload->>'id'=event_id AND jsonb_typeof(payload->'livemode')='boolean') IS TRUE);
 END IF;
END $$;
CREATE OR REPLACE FUNCTION billing_inbox_environment_guard() RETURNS TRIGGER AS $$
BEGIN
 IF NEW.payload->>'livemode' IS DISTINCT FROM COALESCE((SELECT livemode::text FROM billing_environment WHERE singleton=TRUE),'false') THEN
  RAISE EXCEPTION 'Billing inbox environment mismatch' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS billing_inbox_environment_guard ON billing_event_inbox;
CREATE TRIGGER billing_inbox_environment_guard BEFORE INSERT OR UPDATE OF payload ON billing_event_inbox
 FOR EACH ROW EXECUTE FUNCTION billing_inbox_environment_guard();

ALTER TABLE billing_checkouts ADD COLUMN IF NOT EXISTS consent_policy_version TEXT;
ALTER TABLE billing_checkouts ADD COLUMN IF NOT EXISTS consent_recorded_at TIMESTAMPTZ;
