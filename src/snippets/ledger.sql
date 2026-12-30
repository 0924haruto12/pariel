-- 判断の記録。見送った判断も1行として残す
CREATE TABLE decisions (
  id          TEXT PRIMARY KEY,
  taken_at    TEXT NOT NULL
    CHECK (taken_at GLOB '20[0-9][0-9]-[01][0-9]-[0-3][0-9]T[0-2][0-9]:[0-5][0-9]:[0-5][0-9]Z'),
  closes_at   TEXT NOT NULL
    CHECK (closes_at GLOB '20[0-9][0-9]-[01][0-9]-[0-3][0-9]T[0-2][0-9]:[0-5][0-9]:[0-5][0-9]Z'),
  rule_sha256 TEXT NOT NULL CHECK (length(rule_sha256) = 64),
  page_sha256 TEXT NOT NULL CHECK (length(page_sha256) = 64),
  horse       INTEGER NOT NULL,
  p           REAL NOT NULL CHECK (p > 0 AND p < 1),
  odds        REAL NOT NULL CHECK (odds >= 1),
  action      TEXT NOT NULL CHECK (action IN ('pick', 'pass')),
  CHECK (taken_at < closes_at)
) STRICT, WITHOUT ROWID;

CREATE TRIGGER decisions_no_update BEFORE UPDATE ON decisions
BEGIN SELECT RAISE(ABORT, '追記専用：更新はできません'); END;

CREATE TRIGGER decisions_no_delete BEFORE DELETE ON decisions
BEGIN SELECT RAISE(ABORT, '追記専用：削除はできません'); END;

-- INSERT OR REPLACE は、既定の設定では削除のトリガーを動かさない
CREATE TRIGGER decisions_no_replace BEFORE INSERT ON decisions
WHEN EXISTS (SELECT 1 FROM decisions WHERE id = NEW.id)
BEGIN SELECT RAISE(ABORT, '追記専用：同じIDの行があります'); END;

-- 結果。訂正は revision を増やした行を足す
CREATE TABLE results (
  decision_id TEXT NOT NULL REFERENCES decisions (id),
  revision    INTEGER NOT NULL CHECK (revision >= 1),
  recorded_at TEXT NOT NULL,
  paid        INTEGER NOT NULL CHECK (paid >= 0),
  source      TEXT NOT NULL,
  PRIMARY KEY (decision_id, revision)
) STRICT, WITHOUT ROWID;

CREATE TRIGGER results_no_update BEFORE UPDATE ON results
BEGIN SELECT RAISE(ABORT, '追記専用：更新はできません'); END;

CREATE TRIGGER results_no_delete BEFORE DELETE ON results
BEGIN SELECT RAISE(ABORT, '追記専用：削除はできません'); END;

CREATE TRIGGER results_no_replace BEFORE INSERT ON results
WHEN EXISTS (SELECT 1 FROM results WHERE decision_id = NEW.decision_id AND revision = NEW.revision)
BEGIN SELECT RAISE(ABORT, '追記専用：同じ版の行があります'); END;

-- いちばん新しい版だけを見る
CREATE VIEW current_results AS
SELECT decision_id, revision, recorded_at, paid, source
FROM results AS r
WHERE revision = (SELECT MAX(revision) FROM results WHERE decision_id = r.decision_id);
