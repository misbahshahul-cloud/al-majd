const db = require('./db');

function todayStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function currentMonth() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}`;
}

// Attendance % scoped to a given month (YYYY-MM).
function attendancePct(userId, kind, month) {
  const rows = db.prepare(
    "SELECT attended, reason_status FROM attendance WHERE user_id = ? AND kind = ? AND date LIKE ?"
  ).all(userId, kind, `${month}-%`);

  const attended     = rows.filter((r) => r.attended === 1).length;
  const approved     = rows.filter((r) => r.attended === 0 && r.reason_status === 'approved').length;
  const disapproved  = rows.filter((r) => r.attended === 0 && r.reason_status === 'disapproved').length;
  const numerator    = attended + approved;
  const denominator  = numerator + disapproved;
  if (denominator === 0) return null;
  return (numerator / denominator) * 100;
}

// Al Azhar summary scoped to `month` (defaults to current month).
function azharSummary(userId, month) {
  const m = month || currentMonth();

  const classPct   = attendancePct(userId, 'class',   m);
  const tuitionPct = attendancePct(userId, 'tuition', m);

  const studyRow  = db.prepare('SELECT azhar_study FROM study_marks WHERE user_id = ? AND month = ?').get(userId, m);
  const studyMark = studyRow ? studyRow.azhar_study : null;
  const studyPct  = studyMark == null ? null : (studyMark / 20) * 100;

  const overall = (classPct !== null && studyPct !== null)
    ? 0.8 * classPct + 0.2 * studyPct
    : null;

  const gradeRow = db.prepare('SELECT grade FROM azhar_grades WHERE user_id = ? AND month = ?').get(userId, m);

  return { classPct, tuitionPct, studyMark, studyPct, overall, grade: gradeRow ? gradeRow.grade : null, month: m };
}

const QURAN_ITEMS = [
  { key: 'qiraah',  label: "Qira\u2019ah",   weight: 0.2, setting: 'quran_qiraah' },
  { key: 'hifz',    label: 'Hifz & Dawra',   weight: 0.4, setting: 'quran_hifz'   },
  { key: 'muraaja', label: 'Muraaja',         weight: 0.4, setting: 'quran_muraaja'},
];

// Completion % for one Quran item scoped to month.
function itemPct(userId, item, month) {
  const rows = db.prepare(
    'SELECT done FROM quran_logs WHERE user_id = ? AND item = ? AND date LIKE ?'
  ).all(userId, item, `${month}-%`);
  if (rows.length === 0) return null;
  return (rows.filter((r) => r.done === 1).length / rows.length) * 100;
}

// Quran summary scoped to `month` (defaults to current month).
function quranSummary(userId, month) {
  const m        = month || currentMonth();
  const settings = db.prepare('SELECT * FROM student_settings WHERE user_id = ?').get(userId) || {};

  const parts = QURAN_ITEMS.map((it) => ({
    ...it,
    enabled: settings[it.setting] !== 0,
    pct: itemPct(userId, it.key, m),
  }));

  const active    = parts.filter((p) => p.enabled && p.pct !== null);
  const weightSum = active.reduce((a, p) => a + p.weight, 0);
  const overall   = active.length && weightSum > 0
    ? active.reduce((a, p) => a + p.weight * p.pct, 0) / weightSum
    : null;

  const gradeRow = db.prepare('SELECT grade FROM quran_grades WHERE user_id = ? AND month = ?').get(userId, m);
  return { parts, overall, grade: gradeRow ? gradeRow.grade : null, month: m };
}

module.exports = { todayStr, currentMonth, azharSummary, quranSummary, QURAN_ITEMS };
