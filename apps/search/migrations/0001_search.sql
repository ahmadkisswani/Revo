-- The search service's own database (ADR 0017).

-- One row per searchable thing. `text` is already normalized (lower case, one spelling for
-- Arabic letters), so the word index and the query use the same form.
CREATE TABLE docs (
  rowid       INTEGER PRIMARY KEY,
  kind        TEXT NOT NULL CHECK (kind IN ('post', 'person', 'listing')),
  id          TEXT NOT NULL,
  text        TEXT NOT NULL,
  -- Likes or followers: popular things rank a little higher.
  boost       REAL NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  -- 1 once its meaning vector is in Vectorize; 0 waits for the next free daily share.
  embedded    INTEGER NOT NULL DEFAULT 0,
  UNIQUE (kind, id)
);
CREATE INDEX idx_docs_waiting ON docs (embedded) WHERE embedded = 0;

-- The word index: each word points straight at the rows that contain it, so a search never
-- reads every row. Prefix indexes make "as you type" searches fast.
CREATE VIRTUAL TABLE docs_fts USING fts5(
  text,
  content = 'docs',
  content_rowid = 'rowid',
  tokenize = 'unicode61 remove_diacritics 2',
  prefix = '2 3'
);
CREATE TRIGGER docs_ai AFTER INSERT ON docs BEGIN
  INSERT INTO docs_fts (rowid, text) VALUES (new.rowid, new.text);
END;
CREATE TRIGGER docs_ad AFTER DELETE ON docs BEGIN
  INSERT INTO docs_fts (docs_fts, rowid, text) VALUES ('delete', old.rowid, old.text);
END;
CREATE TRIGGER docs_au AFTER UPDATE OF text ON docs BEGIN
  INSERT INTO docs_fts (docs_fts, rowid, text) VALUES ('delete', old.rowid, old.text);
  INSERT INTO docs_fts (rowid, text) VALUES (new.rowid, new.text);
END;

-- Embeddings made each day (UTC), to stay inside Workers AI's free daily share.
CREATE TABLE ai_usage (
  day     TEXT PRIMARY KEY,
  embeds  INTEGER NOT NULL
);

-- First fill of the index from existing posts, people and listings: where each kind got to.
CREATE TABLE backfill (
  kind    TEXT PRIMARY KEY,
  cursor  TEXT,
  done    INTEGER NOT NULL DEFAULT 0
);
