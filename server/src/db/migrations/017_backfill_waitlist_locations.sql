-- One-time: derive site_waitlist.metro_key/state_code from the legacy free-text
-- city column, for every existing row that hasn't set a location yet. Same
-- rules as 008_backfill_hive_metros.sql (and lib/metros.js's resolveMetro()):
-- "City, ST" or a bare city name; a bare name that matches more than one
-- state is left NULL rather than guessed. Unlike the Hive backfill, this also
-- derives state_code on its own — California/elsewhere only need a state,
-- not necessarily a recognized metro (e.g. Fresno, CA with no LA/OC metro).
--
-- location_set_at is deliberately left NULL here: a matched row is only a
-- PREFILL for that person's next /waitlist visit, not a confirmed answer —
-- they still see and confirm the required-city step once.
WITH states AS (
  SELECT unnest(ARRAY['AL','AK','AZ','AR','CA','CO','CT','DE','FL','GA','HI','ID','IL','IN','IA',
    'KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND',
    'OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY','DC']) AS code
),
parsed AS (
  SELECT
    sw.user_id,
    sw.city,
    CASE WHEN sw.city ~ '^(.*?),?\s+([A-Za-z]{2})$'
         THEN trim(regexp_replace(sw.city, '^(.*?),?\s+([A-Za-z]{2})$', '\1'))
         ELSE trim(sw.city)
    END AS city_part,
    CASE WHEN sw.city ~ '^(.*?),?\s+([A-Za-z]{2})$'
         THEN upper(regexp_replace(sw.city, '^(.*?),?\s+([A-Za-z]{2})$', '\2'))
         ELSE NULL
    END AS state_part
  FROM site_waitlist sw
  WHERE sw.metro_key IS NULL AND sw.city IS NOT NULL AND trim(sw.city) <> ''
),
resolved AS (
  SELECT
    p.user_id,
    p.city,
    CASE
      WHEN p.state_part IS NOT NULL THEN (
        SELECT mp.metro_key FROM metro_places mp
         WHERE mp.place_key = normalize_place(p.city_part) || '|' || lower(p.state_part)
         LIMIT 1
      )
      ELSE (
        SELECT CASE WHEN COUNT(DISTINCT mp.state_code) = 1 AND COUNT(DISTINCT mp.metro_key) = 1
                    THEN MIN(mp.metro_key) END
          FROM metro_places mp
         WHERE mp.place_key LIKE normalize_place(p.city_part) || '|%'
      )
    END AS resolved_metro_key,
    CASE
      WHEN p.state_part IS NOT NULL AND p.state_part IN (SELECT code FROM states) THEN p.state_part
      WHEN p.state_part IS NULL THEN (
        SELECT CASE WHEN COUNT(DISTINCT mp.state_code) = 1 THEN MIN(mp.state_code) END
          FROM metro_places mp
         WHERE mp.place_key LIKE normalize_place(p.city_part) || '|%'
      )
      ELSE NULL
    END AS resolved_state_code
  FROM parsed p
)
UPDATE site_waitlist sw
   SET metro_key = r.resolved_metro_key,
       state_code = r.resolved_state_code,
       place_label = r.city,
       updated_at = sw.updated_at
  FROM resolved r
 WHERE sw.user_id = r.user_id
   AND (r.resolved_metro_key IS NOT NULL OR r.resolved_state_code IS NOT NULL);
