#!/usr/bin/env bash
# check:early-access (2026-12-07) — end-to-end proof for the email-only
# early access flow, including the failure cases (CLAUDE.md: prove the
# failure, not just the success).
#
# Needs a running server and a SCRATCH database it is connected to — this
# script renames and deletes rows. Never point it at production.
#   API=localhost:5055 DB=postgresql://postgres@127.0.0.1:5433/scratch \
#     bash src/checks/earlyAccess.check.sh
# The register limiter allows 5/hour and early-access 10/hour per IP, so run
# it once per fresh server start.
set -u
API=${API:?set API, e.g. localhost:5055}
DB=${DB:?set DB to a scratch database URL}
q(){ psql "$DB" -Atc "$1"; }
pass=0; fail=0
ok(){ if [ "$1" = "$2" ]; then echo "PASS $3"; pass=$((pass+1)); else echo "FAIL $3 (got '$1', want '$2')"; fail=$((fail+1)); fi; }
post(){ curl -s -o /tmp/r.json -w '%{http_code}' -H 'Content-Type: application/json' -X POST "$API$1" -d "$2"; }
reg(){ post /api/auth/register "{\"email\":\"$1\",\"password\":\"password123\",\"acceptedTerms\":true,\"dateOfBirth\":\"1995-01-01\"$2}"; }

q "INSERT INTO site_settings(key,value) VALUES('waitlist_enabled','true') ON CONFLICT (key) DO UPDATE SET value='true'" >/dev/null

# Referrer R (direct account) and their code
ok "$(reg r@test.dev '')" 201 "referrer account created"
RCODE=$(q "SELECT code FROM referral_codes rc JOIN users u USING(user_id) WHERE u.email='r@test.dev'")

# 1. valid lead, with referral code and source
ok "$(post /api/early-access "{\"email\":\"  Alice@Test.dev \",\"ref\":\"$RCODE\",\"source\":\"landing\"}")" 200 "lead accepted"
ok "$(q "SELECT email||'|'||coalesce(ref_code,'')||'|'||coalesce(source,'') FROM early_access_leads")" "alice@test.dev|$RCODE|landing" "lead stored lowercased with ref + source"
ASEQ=$(q "SELECT joined_seq FROM early_access_leads WHERE email='alice@test.dev'")

# 2. duplicate (different case) -> same answer, still one row
ok "$(post /api/early-access '{"email":"ALICE@test.dev"}')" 200 "duplicate gets same 200"
ok "$(q "SELECT count(*) FROM early_access_leads")" 1 "duplicate not stored twice"

# 3. invalid email
ok "$(post /api/early-access '{"email":"not-an-email"}')" 400 "invalid email rejected"
ok "$(post /api/early-access '{}')" 400 "missing email rejected"

# 4. honeypot
ok "$(post /api/early-access '{"email":"bot@test.dev","website":"spam.com"}')" 200 "honeypot answered 200"
ok "$(q "SELECT count(*) FROM early_access_leads WHERE email='bot@test.dev'")" 0 "honeypot not stored"

# 5. existing account -> same 200, nothing stored
ok "$(post /api/early-access '{"email":"r@test.dev"}')" 200 "existing account gets same 200"
ok "$(q "SELECT count(*) FROM early_access_leads WHERE email='r@test.dev'")" 0 "existing account not stored as lead"

# 6. B signs up directly AFTER Alice joined by email
ok "$(reg b@test.dev '')" 201 "B account created"
BSEQ=$(q "SELECT joined_seq FROM site_waitlist sw JOIN users u USING(user_id) WHERE u.email='b@test.dev'")

# Alice now creates her account (no ref in the request)
ok "$(reg alice@test.dev '')" 201 "Alice account created"
ASW=$(q "SELECT joined_seq FROM site_waitlist sw JOIN users u USING(user_id) WHERE u.email='alice@test.dev'")
ok "$ASW" "$ASEQ" "Alice keeps her email-signup place (seq $ASEQ)"
ok "$([ "$ASW" -lt "$BSEQ" ] && echo ahead || echo behind)" ahead "Alice is ahead of B who signed up after her"
ok "$(q "SELECT (claimed_user_id = (SELECT user_id FROM users WHERE email='alice@test.dev'))::text FROM early_access_leads WHERE email='alice@test.dev'")" true "lead claimed by Alice's account"
ok "$(q "SELECT r.email FROM site_referrals s JOIN users a ON a.user_id=s.referred_user_id JOIN users r ON r.user_id=s.referrer_user_id WHERE a.email='alice@test.dev'")" r@test.dev "R gets referral credit from the lead's ref"

# 8. FAILURE CASE: table missing at sign-up -> sign-up still succeeds, loudly logged
post /api/early-access '{"email":"carol@test.dev"}' >/dev/null
q "ALTER TABLE early_access_leads RENAME TO early_access_leads_hidden" >/dev/null
ok "$(reg carol@test.dev '')" 201 "sign-up still works with the leads table missing"
ok "$(q "SELECT count(*) FROM users u JOIN site_waitlist sw USING(user_id) WHERE u.email='carol@test.dev'")" 1 "no half-created account: user + waitlist row both exist"
ok "$(grep -c 'could not claim an early-access lead' ${SERVER_LOG:-/tmp/server.log})" 1 "missing table reported loudly in the log"
ok "$(post /api/early-access '{"email":"dave@test.dev"}')" 500 "early-access form 500s while table missing (schema guard covers it)"
q "ALTER TABLE early_access_leads_hidden RENAME TO early_access_leads" >/dev/null

# 9. deleting an account deletes its lead
q "DELETE FROM users WHERE email='alice@test.dev'" >/dev/null
ok "$(q "SELECT count(*) FROM early_access_leads WHERE email='alice@test.dev'")" 0 "account deletion removes the lead"

# 10. rate limit: 10/hour per IP; we've used 7 so far
codes=""; for i in 1 2 3 4; do codes="$codes $(post /api/early-access "{\"email\":\"rl$i@test.dev\"}")"; done
ok "$(echo $codes | awk '{print $NF}')" 429 "11th request in an hour is rate limited ($codes)"

echo; echo "$pass passed, $fail failed"
[ "$fail" -eq 0 ]
