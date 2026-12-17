-- Alder's Hollow 2026-12-17: compacte FTS5-zoekindex voor contextbesparing.
-- Eerst korte samenvattingen ophalen; volledige details pas via ContextRetriever.expand().
-- Idempotent: de index wordt bij de eerste start (of bij versie-/tellingverschil)
-- automatisch gevuld uit memories, character_sheet_lines, beliefs en causal_learnings.

CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_fts USING fts5(
  kind UNINDEXED,
  ref_id UNINDEXED,
  title,
  summary,
  detail,
  tokenize='unicode61 remove_diacritics 2'
);
