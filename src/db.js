const path = require('path');
const Database = require('better-sqlite3');

const db = new Database(path.join(__dirname, '..', 'data', 'almajd.db'));

db.pragma('journal_mode = WAL');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'student',
  linked_student_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS student_settings (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  show_tuition INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS attendance (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('class','tuition')),
  date TEXT NOT NULL,
  attended INTEGER NOT NULL DEFAULT 1,
  reason TEXT,
  reason_status TEXT NOT NULL DEFAULT 'none' CHECK (reason_status IN ('none','pending','approved','disapproved')),
  reviewed_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, kind, date)
);

CREATE TABLE IF NOT EXISTS study_marks (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  month TEXT NOT NULL DEFAULT '',
  azhar_study INTEGER CHECK (azhar_study BETWEEN 0 AND 20),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS azhar_grades (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  month TEXT NOT NULL DEFAULT '',
  grade TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS quran_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item TEXT NOT NULL CHECK (item IN ('qiraah','hifz','muraaja')),
  date TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 1,
  UNIQUE (user_id, item, date)
);

CREATE TABLE IF NOT EXISTS quran_grades (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  month TEXT NOT NULL DEFAULT '',
  grade TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS quran_hifz_details (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('hifz','dawra','qiraah','muraaja')),
  surah INTEGER NOT NULL CHECK (surah BETWEEN 1 AND 114),
  verse_start INTEGER NOT NULL,
  verse_end INTEGER NOT NULL,
  UNIQUE (user_id, date, mode, surah, verse_start, verse_end)
);

CREATE TABLE IF NOT EXISTS personal_dev (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  month TEXT NOT NULL DEFAULT '',
  tazkiyah INTEGER CHECK (tazkiyah BETWEEN 0 AND 50),
  discipline INTEGER CHECK (discipline BETWEEN 0 AND 20),
  mobile INTEGER CHECK (mobile BETWEEN 0 AND 20),
  neatness INTEGER CHECK (neatness BETWEEN 0 AND 10),
  grade TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS career (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  month TEXT NOT NULL DEFAULT '',
  samajam INTEGER CHECK (samajam BETWEEN 0 AND 40),
  leadership INTEGER CHECK (leadership BETWEEN 0 AND 20),
  time_mgmt INTEGER CHECK (time_mgmt BETWEEN 0 AND 20),
  reading INTEGER CHECK (reading BETWEEN 0 AND 20),
  grade TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Majd Dawa: tests are shared across all students, results per student.
-- Tests are not month-scoped — they persist and accumulate.
CREATE TABLE IF NOT EXISTS majd_tests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  subject TEXT NOT NULL CHECK (subject IN ('saraf','fiqh','thazkiya','lugah')),
  title TEXT NOT NULL,
  max_mark INTEGER NOT NULL CHECK (max_mark > 0),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS majd_results (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  test_id INTEGER NOT NULL REFERENCES majd_tests(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mark INTEGER,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (test_id, user_id)
);

-- Per-student, per-subject manual override and grade for Majd Dawa.
CREATE TABLE IF NOT EXISTS majd_subject_meta (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject TEXT NOT NULL CHECK (subject IN ('saraf','fiqh','thazkiya','lugah')),
  pct_override REAL,          -- NULL means use the auto-calculated average
  grade TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, subject)
);

-- Overall Majd Dawa grade per student.
CREATE TABLE IF NOT EXISTS majd_overall (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  grade TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Student remarks in Administration (timestamped, append-only from teacher).
CREATE TABLE IF NOT EXISTS student_remarks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  remark TEXT NOT NULL,
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

// ---- Non-destructive migrations ----

const curMonth = (() => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}`;
})();

// Add month column to old single-pk tables if they predate this migration.
for (const table of ['study_marks', 'azhar_grades', 'quran_grades', 'personal_dev', 'career']) {
  try {
    db.prepare(`ALTER TABLE ${table} ADD COLUMN month TEXT NOT NULL DEFAULT '${curMonth}'`).run();
    db.prepare(`UPDATE ${table} SET month = '${curMonth}' WHERE month = '' OR month IS NULL`).run();
  } catch (e) {
    if (!/duplicate column/i.test(String(e.message))) throw e;
  }
  // Ensure (user_id, month) unique index exists.
  db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS ${table}_user_month ON ${table}(user_id, month)`).run();
}

// Add linked_student_id to users if missing (parent accounts).
try {
  db.prepare('ALTER TABLE users ADD COLUMN linked_student_id INTEGER REFERENCES users(id) ON DELETE SET NULL').run();
} catch (e) {
  if (!/duplicate column/i.test(String(e.message))) throw e;
}

// Add Quran item toggles to student_settings if missing.
for (const col of ['quran_qiraah', 'quran_hifz', 'quran_muraaja']) {
  try {
    db.prepare(`ALTER TABLE student_settings ADD COLUMN ${col} INTEGER NOT NULL DEFAULT 1`).run();
  } catch (e) {
    if (!/duplicate column/i.test(String(e.message))) throw e;
  }
}

module.exports = db;
