CREATE TABLE scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  initials TEXT NOT NULL CHECK (initials GLOB '[A-Z][A-Z][A-Z]'),
  score INTEGER NOT NULL CHECK (score > 0),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX scores_rank ON scores (score DESC, id ASC);
