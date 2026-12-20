-- Eindmeting Alder nachtronde 20 december 2026 (alleen lezen; sqlite3 -readonly op de live DB).
-- Vergelijk met db-baseline-0203.txt (24 uur tot 02:03 UTC).

.headers on
.mode column

SELECT '=== acties per bron, laatste 24 uur ===' AS sectie;
SELECT decision_source AS source, COUNT(*) AS n
FROM action_log
WHERE created_at >= datetime('now', '-24 hours')
GROUP BY decision_source ORDER BY n DESC;

SELECT '=== acties per uur, laatste 8 uur ===' AS sectie;
SELECT substr(created_at, 1, 13) AS uur, decision_source, COUNT(*) AS n
FROM action_log
WHERE created_at >= datetime('now', '-8 hours')
GROUP BY uur, decision_source ORDER BY uur, n DESC;

SELECT '=== llm_calls per uitkomst, laatste 12 uur ===' AS sectie;
SELECT outcome, COUNT(*) AS n
FROM llm_calls
WHERE created_at >= datetime('now', '-12 hours')
GROUP BY outcome ORDER BY n DESC;

SELECT '=== llm_calls per uitkomst, vanaf 03:00 UTC ===' AS sectie;
SELECT outcome, COUNT(*) AS n
FROM llm_calls
WHERE created_at >= '2026-12-20 03:00:00'
GROUP BY outcome ORDER BY n DESC;

SELECT '=== fallback-acties, laatste 12 uur ===' AS sectie;
SELECT action_type, COUNT(*) AS n
FROM action_log
WHERE decision_source = 'fallback' AND created_at >= datetime('now', '-12 hours')
GROUP BY action_type ORDER BY n DESC LIMIT 20;

SELECT '=== artefacten per soort, laatste 12 uur ===' AS sectie;
SELECT kind, COUNT(*) AS n, MIN(created_at) AS eerste, MAX(created_at) AS laatste
FROM artifacts
WHERE created_at >= datetime('now', '-12 hours')
GROUP BY kind ORDER BY n DESC;

SELECT '=== nieuwste tekeningen ===' AS sectie;
SELECT id, title, created_at FROM artifacts WHERE kind = 'drawing' ORDER BY id DESC LIMIT 6;

SELECT '=== nieuwste muziekstukken ===' AS sectie;
SELECT id, title, created_at FROM artifacts WHERE kind = 'music_patch' ORDER BY id DESC LIMIT 6;

SELECT '=== bibliotheek: gebruiksteller ===' AS sectie;
SELECT COUNT(*) AS entries, SUM(CASE WHEN reads > 0 THEN 1 ELSE 0 END) AS gelezen,
       SUM(reads) AS reads_totaal, SUM(CASE WHEN facts_json NOT IN ('', '[]', 'null') THEN 1 ELSE 0 END) AS met_feiten
FROM interest_library;

SELECT '=== gelezen onderwerpen ===' AS sectie;
SELECT id, topic, reads, last_read_at FROM interest_library
WHERE reads > 0 ORDER BY reads DESC, last_read_at DESC LIMIT 20;

SELECT '=== interesses met momentum ===' AS sectie;
SELECT topic, stage, momentum, last_touched_day
FROM interests
WHERE momentum > 0
ORDER BY momentum DESC LIMIT 30;

SELECT '=== interesses per status ===' AS sectie;
SELECT stage, COUNT(*) AS n FROM interests GROUP BY stage;

SELECT '=== kennis-FTS ===' AS sectie;
SELECT * FROM knowledge_fts_version;
SELECT COUNT(*) AS fts_rijen FROM knowledge_fts;
SELECT COUNT(*) AS met_feiten FROM knowledge_fts WHERE body LIKE '%Facts:%';

SELECT '=== hobby-skills ===' AS sectie;
SELECT topic, xp, skill_tier FROM hobby_skills ORDER BY xp DESC LIMIT 25;

SELECT '=== acties met nieuwe params, laatste 12 uur ===' AS sectie;
SELECT created_at, decision_source, action_type, target_location, substr(payload_json, 1, 220) AS payload
FROM action_log
WHERE created_at >= datetime('now', '-12 hours')
  AND (action_type IN ('study_interest', 'lookup', 'draw_in_atelier', 'play_piano', 'play_kalimba', 'play_flute', 'play_fiddle', 'play_lyre', 'play_drum', 'compose_small_song', 'record_melody')
       OR payload_json LIKE '%stamp%' OR payload_json LIKE '%motif%' OR payload_json LIKE '%"with"%' OR payload_json LIKE '%bpm%')
ORDER BY id DESC LIMIT 40;
