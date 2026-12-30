const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { requireAdmin } = require('../auth');
const { azharSummary, quranSummary, QURAN_ITEMS, currentMonth } = require('../scoring');
const { surahName } = require('../quran-data');

const PD_FIELDS = [
  { key: 'tazkiyah',   label: 'Tazkiyah',        max: 50 },
  { key: 'discipline', label: 'Discipline',       max: 20 },
  { key: 'mobile',     label: 'Mobile',           max: 20 },
  { key: 'neatness',   label: 'Neatness',         max: 10 },
];

const CAREER_FIELDS = [
  { key: 'samajam',    label: 'Samajam',          max: 40 },
  { key: 'leadership', label: 'Leadership',       max: 20 },
  { key: 'time_mgmt',  label: 'Time Management',  max: 20 },
  { key: 'reading',    label: 'Reading',          max: 20 },
];

const router = express.Router();
router.use(requireAdmin);

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const DAY_RE   = /^\d{4}-\d{2}-\d{2}$/;

function monthCells(ym) {
  const [y, m] = ym.split('-').map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const firstDow = new Date(y, m - 1, 1).getDay();
  const cells = [];
  for (let i = 0; i < firstDow; i++) cells.push({ blank: true });
  for (let d = 1; d <= daysInMonth; d++)
    cells.push({ day: d, date: `${ym}-${String(d).padStart(2, '0')}` });
  return cells;
}

function shiftMonth(ym, delta) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function ensureSettings(userId) {
  db.prepare('INSERT OR IGNORE INTO student_settings (user_id, show_tuition) VALUES (?, 0)').run(userId);
}

function monthPicker(count) {
  const ms = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i);
    ms.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  return ms;
}

// ---- Al Azhar ----

router.get('/azhar/:id/calendar', (req, res) => {
  const student = db.prepare("SELECT id, username, display_name FROM users WHERE id = ? AND role = 'student'").get(req.params.id);
  if (!student) return res.status(404).send('Student not found');
  const now = new Date();
  const defaultMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const month = MONTH_RE.test(String(req.query.month || '')) ? String(req.query.month) : defaultMonth;
  const settings = db.prepare('SELECT show_tuition FROM student_settings WHERE user_id = ?').get(student.id);
  const showTuition = !!(settings && settings.show_tuition);
  const rows = db.prepare('SELECT date, kind, attended, reason, reason_status FROM attendance WHERE user_id = ? AND date LIKE ?').all(student.id, `${month}-%`);
  const byKey = new Map(rows.map((r) => [`${r.date}|${r.kind}`, r]));
  const today = defaultMonth === month ? `${month}-${String(now.getDate()).padStart(2, '0')}` : null;
  res.render('admin-calendar', {
    student, showTuition, month,
    prevMonth: shiftMonth(month, -1), nextMonth: shiftMonth(month, 1),
    cells: monthCells(month), byKey, today,
    monthLabel: new Date(`${month}-01T12:00:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
  });
});

router.get('/administration', (req, res) => {
  const students = db.prepare("SELECT id, username, display_name FROM users WHERE role = 'student' ORDER BY username").all();
  const parents  = db.prepare("SELECT id, username, display_name, linked_student_id FROM users WHERE role = 'parent' ORDER BY username").all();
  const parentMap = new Map(parents.map((p) => [p.linked_student_id, p]));
  res.render('admin-administration', { rows: students, parentMap });
});

router.get('/azhar/:id/day', (req, res) => {
  const student = db.prepare("SELECT id, username, display_name FROM users WHERE id = ? AND role = 'student'").get(req.params.id);
  if (!student) return res.status(404).send('Student not found');
  const date = DAY_RE.test(String(req.query.date || '')) ? String(req.query.date) : null;
  if (!date) return res.status(400).send('Bad date');
  const settings = db.prepare('SELECT show_tuition FROM student_settings WHERE user_id = ?').get(student.id);
  const showTuition = !!(settings && settings.show_tuition);
  const rec = (kind) => db.prepare('SELECT attended, reason, reason_status FROM attendance WHERE user_id = ? AND kind = ? AND date = ?').get(student.id, kind, date) || null;
  res.render('admin-day', { student, showTuition, date, month: date.slice(0, 7), classRec: rec('class'), tuitionRec: showTuition ? rec('tuition') : null });
});

router.post('/azhar/:id/day', (req, res) => {
  const student = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'student'").get(req.params.id);
  if (!student) return res.status(404).send('Student not found');
  const date = DAY_RE.test(String(req.body.date || '')) ? String(req.body.date) : null;
  if (!date) return res.status(400).send('Bad date');
  const settings = db.prepare('SELECT show_tuition FROM student_settings WHERE user_id = ?').get(student.id);
  const showTuition = !!(settings && settings.show_tuition);
  const STATUSES = ['none', 'pending', 'approved', 'disapproved'];
  const upsert = db.prepare(`INSERT INTO attendance (user_id, kind, date, attended, reason, reason_status, reviewed_by) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (user_id, kind, date) DO UPDATE SET attended = excluded.attended, reason = excluded.reason, reason_status = excluded.reason_status, reviewed_by = excluded.reviewed_by`);
  const remove = db.prepare('DELETE FROM attendance WHERE user_id = ? AND kind = ? AND date = ?');
  function applyKind(kind) {
    const mode = String(req.body[kind + '_mode'] || 'none');
    if (mode === 'none') { remove.run(student.id, kind, date); return; }
    const attended = mode === 'yes' ? 1 : 0;
    const reason = attended ? null : (String(req.body[kind + '_reason'] || '').trim() || null);
    const status = attended ? 'none' : (STATUSES.includes(String(req.body[kind + '_status'])) ? String(req.body[kind + '_status']) : 'pending');
    upsert.run(student.id, kind, date, attended, reason, status, (status === 'none' || status === 'pending') ? null : req.session.user.id);
  }
  applyKind('class');
  if (showTuition) applyKind('tuition');
  res.redirect(`/admin/azhar/${student.id}/calendar?month=${date.slice(0, 7)}`);
});

router.get('/students/:id/settings', (req, res) => {
  const student = db.prepare("SELECT id, username, display_name FROM users WHERE id = ? AND role = 'student'").get(req.params.id);
  if (!student) return res.status(404).send('Student not found');
  ensureSettings(student.id);
  const settings = db.prepare('SELECT * FROM student_settings WHERE user_id = ?').get(student.id);
  res.render('admin-settings', {
    student,
    showTuition: !!settings.show_tuition,
    quran: { qiraah: settings.quran_qiraah !== 0, hifz: settings.quran_hifz !== 0, muraaja: settings.quran_muraaja !== 0 },
  });
});

router.post('/students/:id/settings', (req, res) => {
  const student = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'student'").get(req.params.id);
  if (!student) return res.status(404).send('Student not found');
  ensureSettings(student.id);
  db.prepare('UPDATE student_settings SET show_tuition = ?, quran_qiraah = ?, quran_hifz = ?, quran_muraaja = ? WHERE user_id = ?')
    .run(req.body.show_tuition === 'on' ? 1 : 0, req.body.quran_qiraah === 'on' ? 1 : 0, req.body.quran_hifz === 'on' ? 1 : 0, req.body.quran_muraaja === 'on' ? 1 : 0, student.id);
  res.redirect('/admin/administration');
});

// ---- Quran ----

function quranRow(student, settingsRow, grade, month) {
  const summary = quranSummary(student.id, month);
  return {
    ...student,
    items: QURAN_ITEMS.map((it) => ({ key: it.key, label: it.label, enabled: settingsRow[it.setting] !== 0, pct: summary.parts.find((p) => p.key === it.key).pct })),
    overall: summary.overall, grade,
  };
}

router.get('/quran', (req, res) => {
  const month = MONTH_RE.test(String(req.query.month || '')) ? String(req.query.month) : currentMonth();
  const students = db.prepare("SELECT id, username, display_name FROM users WHERE role = 'student' ORDER BY username").all();
  const settings = db.prepare('SELECT * FROM student_settings').all();
  const settingsMap = new Map(settings.map((s) => [s.user_id, s]));
  const grades = db.prepare('SELECT user_id, grade FROM quran_grades WHERE month = ?').all(month);
  const gradeMap = new Map(grades.map((g) => [g.user_id, g.grade]));
  const rows = students.map((s) => quranRow(s, settingsMap.get(s.id) || {}, gradeMap.has(s.id) ? gradeMap.get(s.id) : '', month));
  res.render('admin-quran', { rows, month, curMonth: currentMonth(), months: monthPicker(6) });
});

router.post('/quran/users/:id/row', (req, res) => {
  const month = MONTH_RE.test(String(req.body.month || '')) ? String(req.body.month) : currentMonth();
  const grade = String(req.body.grade || '').trim() || null;
  db.prepare(`INSERT INTO quran_grades (user_id, month, grade, updated_at) VALUES (?, ?, ?, datetime('now')) ON CONFLICT (user_id, month) DO UPDATE SET grade = excluded.grade, updated_at = excluded.updated_at`).run(req.params.id, month, grade);
  res.redirect(`/admin/quran?month=${month}`);
});

router.get('/quran/:id/calendar', (req, res) => {
  const student = db.prepare("SELECT id, username, display_name FROM users WHERE id = ? AND role = 'student'").get(req.params.id);
  if (!student) return res.status(404).send('Student not found');
  const settings = db.prepare('SELECT * FROM student_settings WHERE user_id = ?').get(student.id) || {};
  const items = QURAN_ITEMS.filter((it) => settings[it.setting] !== 0);
  const now = new Date();
  const defaultMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const month = MONTH_RE.test(String(req.query.month || '')) ? String(req.query.month) : defaultMonth;
  const rows = db.prepare('SELECT item, date, done FROM quran_logs WHERE user_id = ? AND date LIKE ?').all(student.id, `${month}-%`);
  const byKey = new Map(rows.map((r) => [`${r.date}|${r.item}`, r.done === 1]));
  const today = defaultMonth === month ? `${month}-${String(now.getDate()).padStart(2, '0')}` : null;
  const detailRows = db.prepare('SELECT date, mode, surah, verse_start, verse_end FROM quran_hifz_details WHERE user_id = ? AND date LIKE ? ORDER BY id').all(student.id, `${month}-%`);
  const detailsByDate = {};
  detailRows.forEach((d) => {
    // Group by date then by item key (qiraah, hifz, muraaja)
    const itemKey = ['hifz', 'dawra'].includes(d.mode) ? 'hifz' : d.mode;
    const modeLabel = d.mode === 'dawra' ? 'Dawra' : d.mode.charAt(0).toUpperCase() + d.mode.slice(1);
    detailsByDate[d.date] = detailsByDate[d.date] || {};
    detailsByDate[d.date][itemKey] = detailsByDate[d.date][itemKey] || [];
    detailsByDate[d.date][itemKey].push(`${modeLabel}: ${surahName(d.surah)} ${d.verse_start}\u2013${d.verse_end}`);
  });
  res.render('admin-quran-calendar', { student, items, month, prevMonth: shiftMonth(month, -1), nextMonth: shiftMonth(month, 1), cells: monthCells(month), byKey, today, detailsByDate, monthLabel: new Date(`${month}-01T12:00:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) });
});

router.get('/quran/:id/day', (req, res) => {
  const student = db.prepare("SELECT id, username, display_name FROM users WHERE id = ? AND role = 'student'").get(req.params.id);
  if (!student) return res.status(404).send('Student not found');
  const date = DAY_RE.test(String(req.query.date || '')) ? String(req.query.date) : null;
  if (!date) return res.status(400).send('Bad date');
  const settings = db.prepare('SELECT * FROM student_settings WHERE user_id = ?').get(student.id) || {};
  const items = QURAN_ITEMS.filter((it) => settings[it.setting] !== 0);
  const recs = db.prepare('SELECT item, done FROM quran_logs WHERE user_id = ? AND date = ?').all(student.id, date);
  const recMap = new Map(recs.map((r) => [r.item, r.done]));
  const details = db.prepare('SELECT mode, surah, verse_start, verse_end FROM quran_hifz_details WHERE user_id = ? AND date = ? ORDER BY id').all(student.id, date)
    .map((d) => {
      const modeLabel = d.mode === 'dawra' ? 'Dawra' : d.mode.charAt(0).toUpperCase() + d.mode.slice(1);
      const itemKey   = ['hifz', 'dawra'].includes(d.mode) ? 'hifz' : d.mode;
      return { itemKey, line: `${modeLabel} \u2014 ${surahName(d.surah)} ${d.verse_start}\u2013${d.verse_end}` };
    });
  res.render('admin-quran-day', { student, date, month: date.slice(0, 7), items, recMap, details });
});

router.post('/quran/:id/day', (req, res) => {
  const student = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'student'").get(req.params.id);
  if (!student) return res.status(404).send('Student not found');
  const date = DAY_RE.test(String(req.body.date || '')) ? String(req.body.date) : null;
  if (!date) return res.status(400).send('Bad date');
  const upsert = db.prepare(`INSERT INTO quran_logs (user_id, item, date, done) VALUES (?, ?, ?, ?) ON CONFLICT (user_id, item, date) DO UPDATE SET done = excluded.done`);
  const remove = db.prepare('DELETE FROM quran_logs WHERE user_id = ? AND item = ? AND date = ?');
  QURAN_ITEMS.forEach((it) => {
    const mode = String(req.body[it.key + '_mode'] || 'skip');
    if (mode === 'skip') return;
    if (mode === 'none') { remove.run(student.id, it.key, date); return; }
    upsert.run(student.id, it.key, date, mode === 'done' ? 1 : 0);
  });
  res.redirect(`/admin/quran/${student.id}/calendar?month=${date.slice(0, 7)}`);
});

// ---- Personal Development ----

router.get('/personal', (req, res) => {
  const month = MONTH_RE.test(String(req.query.month || '')) ? String(req.query.month) : currentMonth();
  const students = db.prepare("SELECT id, username, display_name FROM users WHERE role = 'student' ORDER BY username").all();
  const rows = students.map((s) => {
    const pd = db.prepare('SELECT * FROM personal_dev WHERE user_id = ? AND month = ?').get(s.id, month) || {};
    const total = PD_FIELDS.reduce((sum, f) => sum + (pd[f.key] != null ? Number(pd[f.key]) : 0), 0);
    return { ...s, pd, total: PD_FIELDS.every((f) => pd[f.key] != null) ? total : null };
  });
  res.render('admin-personal', { rows, fields: PD_FIELDS, month, curMonth: currentMonth(), months: monthPicker(6) });
});

router.post('/personal/users/:id', (req, res) => {
  const month = MONTH_RE.test(String(req.body.month || '')) ? String(req.body.month) : currentMonth();
  const id = Number(req.params.id);
  const student = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'student'").get(id);
  if (!student) return res.status(404).send('Student not found');
  const vals = {};
  let valid = true;
  PD_FIELDS.forEach((f) => {
    const raw = String(req.body[f.key] ?? '').trim();
    if (raw === '') { vals[f.key] = null; return; }
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 0 || n > f.max) valid = false;
    vals[f.key] = n;
  });
  if (!valid) return res.redirect(`/admin/personal?month=${month}&invalid=1`);
  const grade = String(req.body.grade || '').trim() || null;
  db.prepare(`INSERT INTO personal_dev (user_id, month, tazkiyah, discipline, mobile, neatness, grade, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now')) ON CONFLICT (user_id, month) DO UPDATE SET tazkiyah=excluded.tazkiyah, discipline=excluded.discipline, mobile=excluded.mobile, neatness=excluded.neatness, grade=excluded.grade, updated_at=excluded.updated_at`).run(id, month, vals.tazkiyah, vals.discipline, vals.mobile, vals.neatness, grade);
  res.redirect(`/admin/personal?month=${month}`);
});

// ---- Career Activities ----

router.get('/career', (req, res) => {
  const month = MONTH_RE.test(String(req.query.month || '')) ? String(req.query.month) : currentMonth();
  const students = db.prepare("SELECT id, username, display_name FROM users WHERE role = 'student' ORDER BY username").all();
  const rows = students.map((s) => {
    const ca = db.prepare('SELECT * FROM career WHERE user_id = ? AND month = ?').get(s.id, month) || {};
    const total = CAREER_FIELDS.reduce((sum, f) => sum + (ca[f.key] != null ? Number(ca[f.key]) : 0), 0);
    return { ...s, ca, total: CAREER_FIELDS.every((f) => ca[f.key] != null) ? total : null };
  });
  res.render('admin-career', { rows, fields: CAREER_FIELDS, month, curMonth: currentMonth(), months: monthPicker(6) });
});

router.post('/career/users/:id', (req, res) => {
  const month = MONTH_RE.test(String(req.body.month || '')) ? String(req.body.month) : currentMonth();
  const id = Number(req.params.id);
  const student = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'student'").get(id);
  if (!student) return res.status(404).send('Student not found');
  const vals = {};
  let valid = true;
  CAREER_FIELDS.forEach((f) => {
    const raw = String(req.body[f.key] ?? '').trim();
    if (raw === '') { vals[f.key] = null; return; }
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 0 || n > f.max) valid = false;
    vals[f.key] = n;
  });
  if (!valid) return res.redirect(`/admin/career?month=${month}&invalid=1`);
  const grade = String(req.body.grade || '').trim() || null;
  db.prepare(`INSERT INTO career (user_id, month, samajam, leadership, time_mgmt, reading, grade, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now')) ON CONFLICT (user_id, month) DO UPDATE SET samajam=excluded.samajam, leadership=excluded.leadership, time_mgmt=excluded.time_mgmt, reading=excluded.reading, grade=excluded.grade, updated_at=excluded.updated_at`).run(id, month, vals.samajam, vals.leadership, vals.time_mgmt, vals.reading, grade);
  res.redirect(`/admin/career?month=${month}`);
});

// ---- Al Azhar main table ----

router.get('/', (req, res) => {
  const month = MONTH_RE.test(String(req.query.month || '')) ? String(req.query.month) : currentMonth();
  const students = db.prepare("SELECT id, username, display_name FROM users WHERE role = 'student' ORDER BY username").all();
  const pending = db.prepare(`SELECT a.id, a.kind, a.date, a.reason, u.username, u.display_name FROM attendance a JOIN users u ON u.id = a.user_id WHERE a.attended = 0 AND a.reason_status = 'pending' ORDER BY a.date DESC`).all();
  const settings = db.prepare('SELECT user_id, show_tuition FROM student_settings').all();
  const settingsMap = new Map(settings.map((s) => [s.user_id, s.show_tuition]));
  const study = db.prepare('SELECT user_id, azhar_study FROM study_marks WHERE month = ?').all(month);
  const studyMap = new Map(study.map((s) => [s.user_id, s.azhar_study]));
  const grades = db.prepare('SELECT user_id, grade FROM azhar_grades WHERE month = ?').all(month);
  const gradeMap = new Map(grades.map((g) => [g.user_id, g.grade]));
  const rows = students.map((s) => ({
    ...s,
    showTuition: !!settingsMap.get(s.id),
    study: studyMap.has(s.id) ? studyMap.get(s.id) : '',
    grade: gradeMap.has(s.id) ? gradeMap.get(s.id) : '',
    summary: azharSummary(s.id, month),
  }));
  res.render('admin', { rows, pending, month, curMonth: currentMonth(), months: monthPicker(6) });
});

router.post('/users', (req, res) => {
  const { username, displayName, password } = req.body || {};
  const uname = String(username || '').trim();
  const pass = String(password || '');
  if (!uname || pass.length < 4) return res.redirect('/admin?create=invalid');
  const hash = bcrypt.hashSync(pass, 10);
  try {
    const info = db.prepare('INSERT INTO users (username, password_hash, display_name, role) VALUES (?, ?, ?, ?)').run(uname, hash, String(displayName || uname).trim(), 'student');
    ensureSettings(info.lastInsertRowid);
    res.redirect('/admin?created=1');
  } catch (e) {
    res.redirect('/admin?create=duplicate');
  }
});

// Create a parent account linked to a student.
router.post('/students/:id/parent', (req, res) => {
  const student = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'student'").get(req.params.id);
  if (!student) return res.status(404).send('Student not found');
  const uname = String(req.body.username || '').trim();
  const pass  = String(req.body.password || '');
  if (!uname || pass.length < 4) return res.redirect('/admin/administration?parent=invalid');
  const hash = bcrypt.hashSync(pass, 10);
  const displayName = String(req.body.displayName || uname).trim();
  try {
    db.prepare('INSERT INTO users (username, password_hash, display_name, role, linked_student_id) VALUES (?, ?, ?, ?, ?)').run(uname, hash, displayName, 'parent', student.id);
  } catch (e) {
    return res.redirect('/admin/administration?parent=duplicate');
  }
  res.redirect('/admin/administration');
});

// Reset a parent account's password.
router.post('/parents/:id/password', (req, res) => {
  const pass = String(req.body.password || '');
  if (pass.length < 4) return res.redirect('/admin/administration?reset=invalid');
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ? AND role = ?').run(bcrypt.hashSync(pass, 10), req.params.id, 'parent');
  res.redirect('/admin/administration');
});

// Unlink / remove a parent account.
router.post('/parents/:id/delete', (req, res) => {
  db.prepare("DELETE FROM users WHERE id = ? AND role = 'parent'").run(req.params.id);
  res.redirect('/admin/administration');
});

router.post('/users/:id/password', (req, res) => {
  const pass = String(req.body.password || '');
  if (pass.length < 4) return res.redirect('/admin?reset=invalid');
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ? AND role = ?').run(bcrypt.hashSync(pass, 10), req.params.id, 'student');
  res.redirect('/admin?reset=1');
});

router.post('/users/:id/name', (req, res) => {
  const name = String(req.body.displayName || '').trim();
  if (!name) return res.redirect('/admin/administration');
  db.prepare("UPDATE users SET display_name = ? WHERE id = ? AND role IN ('student','parent')").run(name, req.params.id);
  res.redirect('/admin/administration');
});

router.post('/attendance/:id/review', (req, res) => {
  const decision = req.body.decision === 'approve' ? 'approved' : 'disapproved';
  db.prepare('UPDATE attendance SET reason_status = ?, reviewed_by = ? WHERE id = ?').run(decision, req.session.user.id, req.params.id);
  res.redirect('/admin');
});

router.post('/users/:id/row', (req, res) => {
  const month = MONTH_RE.test(String(req.body.month || '')) ? String(req.body.month) : currentMonth();
  const raw  = String(req.body.study || '').trim();
  const mark = raw === '' ? null : Number(raw);
  if (mark !== null && (!Number.isInteger(mark) || mark < 0 || mark > 20)) return res.redirect('/admin?study=invalid');
  const grade = String(req.body.grade || '').trim() || null;
  db.prepare(`INSERT INTO study_marks (user_id, month, azhar_study, updated_at) VALUES (?, ?, ?, datetime('now')) ON CONFLICT (user_id, month) DO UPDATE SET azhar_study=excluded.azhar_study, updated_at=excluded.updated_at`).run(req.params.id, month, mark);
  db.prepare(`INSERT INTO azhar_grades (user_id, month, grade, updated_at) VALUES (?, ?, ?, datetime('now')) ON CONFLICT (user_id, month) DO UPDATE SET grade=excluded.grade, updated_at=excluded.updated_at`).run(req.params.id, month, grade);
  res.redirect(`/admin?month=${month}`);
});

// ---- Student remarks (Administration) ----

router.get('/students/:id/remarks', (req, res) => {
  const student = db.prepare("SELECT id, username, display_name FROM users WHERE id = ? AND role = 'student'").get(req.params.id);
  if (!student) return res.status(404).send('Student not found');
  const remarks = db.prepare(`
    SELECT r.id, r.remark, r.created_at, u.display_name AS by_name
    FROM student_remarks r JOIN users u ON u.id = r.created_by
    WHERE r.user_id = ? ORDER BY r.created_at DESC
  `).all(student.id);
  res.render('admin-remarks', { student, remarks });
});

router.post('/students/:id/remarks', (req, res) => {
  const student = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'student'").get(req.params.id);
  if (!student) return res.status(404).send('Student not found');
  const remark = String(req.body.remark || '').trim();
  if (!remark) return res.redirect(`/admin/students/${req.params.id}/remarks?empty=1`);
  db.prepare("INSERT INTO student_remarks (user_id, remark, created_by) VALUES (?, ?, ?)").run(student.id, remark, req.session.user.id);
  res.redirect(`/admin/students/${req.params.id}/remarks`);
});

router.post('/students/:id/remarks/:rid/delete', (req, res) => {
  db.prepare('DELETE FROM student_remarks WHERE id = ? AND user_id = ?').run(req.params.rid, req.params.id);
  res.redirect(`/admin/students/${req.params.id}/remarks`);
});

// ---- Majd Dawa Classes ----

const MAJD_SUBJECTS = [
  { key: 'saraf',    label: 'Saraf'        },
  { key: 'fiqh',     label: 'Fiqh'         },
  { key: 'thazkiya', label: 'Thazkiya'     },
  { key: 'lugah',    label: 'Lugah Arabia' },
];

function majdSubjectData(userId) {
  const tests   = db.prepare('SELECT * FROM majd_tests ORDER BY subject, created_at').all();
  const results = db.prepare('SELECT * FROM majd_results WHERE user_id = ?').all(userId);
  const rmap    = new Map(results.map((r) => [r.test_id, r.mark]));
  const mrows   = db.prepare('SELECT * FROM majd_subject_meta WHERE user_id = ?').all(userId);
  const mmap    = new Map(mrows.map((r) => [r.subject, r]));
  return MAJD_SUBJECTS.map((s) => {
    const sts    = tests.filter((t) => t.subject === s.key);
    const scored = sts.filter((t) => rmap.get(t.id) != null);
    const auto   = scored.length
      ? scored.reduce((a, t) => a + (rmap.get(t.id) / t.max_mark) * 100, 0) / scored.length
      : null;
    const meta   = mmap.get(s.key) || {};
    return { ...s, tests: sts, rmap, auto, pct: meta.pct_override != null ? meta.pct_override : auto, grade: meta.grade || null, overridden: meta.pct_override != null };
  });
}

// Main Majd Dawa admin page — test management + per-student marks table.
router.get('/majd', (req, res) => {
  const students = db.prepare("SELECT id, username, display_name FROM users WHERE role = 'student' ORDER BY username").all();
  const tests    = db.prepare('SELECT * FROM majd_tests ORDER BY subject, created_at').all();
  const rows     = students.map((s) => {
    const subs = majdSubjectData(s.id);
    const active = subs.filter((sub) => sub.pct !== null);
    const overall = active.length ? active.reduce((a, sub) => a + sub.pct, 0) / active.length : null;
    const og = db.prepare('SELECT grade FROM majd_overall WHERE user_id = ?').get(s.id);
    return { ...s, subs, overall, overallGrade: og ? og.grade : null };
  });
  res.render('admin-majd', { rows, tests, subjects: MAJD_SUBJECTS });
});

// Create a new test.
router.post('/majd/tests', (req, res) => {
  const subject = String(req.body.subject || '');
  if (!MAJD_SUBJECTS.some((s) => s.key === subject)) return res.status(400).send('Bad subject');
  const title = String(req.body.title || '').trim();
  const max   = Number(req.body.max_mark);
  if (!title || !Number.isInteger(max) || max < 1) return res.redirect('/admin/majd?err=1');
  db.prepare('INSERT INTO majd_tests (subject, title, max_mark) VALUES (?, ?, ?)').run(subject, title, max);
  res.redirect('/admin/majd');
});

// Delete a test (cascades to results).
router.post('/majd/tests/:id/delete', (req, res) => {
  db.prepare('DELETE FROM majd_tests WHERE id = ?').run(req.params.id);
  res.redirect('/admin/majd');
});

// Save a student's result for one test.
router.post('/majd/results/:testId/users/:userId', (req, res) => {
  const testId  = Number(req.params.testId);
  const userId  = Number(req.params.userId);
  const test    = db.prepare('SELECT * FROM majd_tests WHERE id = ?').get(testId);
  if (!test) return res.status(404).send('Test not found');
  const raw  = String(req.body.mark ?? '').trim();
  const mark = raw === '' ? null : Number(raw);
  if (mark !== null && (!Number.isFinite(mark) || mark < 0 || mark > test.max_mark))
    return res.redirect('/admin/majd?markerr=1');
  db.prepare(`
    INSERT INTO majd_results (test_id, user_id, mark, updated_at) VALUES (?, ?, ?, datetime('now'))
    ON CONFLICT (test_id, user_id) DO UPDATE SET mark = excluded.mark, updated_at = excluded.updated_at
  `).run(testId, userId, mark);
  res.redirect('/admin/majd');
});

// Manually override or clear a student's subject percentage.
router.post('/majd/meta/:userId/:subject', (req, res) => {
  const subject = String(req.params.subject || '');
  if (!MAJD_SUBJECTS.some((s) => s.key === subject)) return res.status(400).send('Bad subject');
  const userId  = Number(req.params.userId);
  const raw     = String(req.body.pct_override ?? '').trim();
  const pct     = raw === '' ? null : Number(raw);
  if (pct !== null && (!Number.isFinite(pct) || pct < 0 || pct > 100))
    return res.redirect('/admin/majd?pcterr=1');
  const grade = String(req.body.grade || '').trim() || null;
  db.prepare(`
    INSERT INTO majd_subject_meta (user_id, subject, pct_override, grade, updated_at) VALUES (?, ?, ?, ?, datetime('now'))
    ON CONFLICT (user_id, subject) DO UPDATE SET pct_override = excluded.pct_override, grade = excluded.grade, updated_at = excluded.updated_at
  `).run(userId, subject, pct, grade);
  res.redirect('/admin/majd');
});

// Set the overall Majd Dawa grade for a student.
router.post('/majd/overall/:userId', (req, res) => {
  const grade = String(req.body.grade || '').trim() || null;
  db.prepare(`
    INSERT INTO majd_overall (user_id, grade, updated_at) VALUES (?, ?, datetime('now'))
    ON CONFLICT (user_id) DO UPDATE SET grade = excluded.grade, updated_at = excluded.updated_at
  `).run(req.params.userId, grade);
  res.redirect('/admin/majd');
});

// Student detail page — per-subject test results and marks for one student.
router.get('/majd/students/:id', (req, res) => {
  const student = db.prepare("SELECT id, username, display_name FROM users WHERE id = ? AND role = 'student'").get(req.params.id);
  if (!student) return res.status(404).send('Student not found');
  const subs = majdSubjectData(student.id);
  const active = subs.filter((s) => s.pct !== null);
  const overall = active.length ? active.reduce((a, s) => a + s.pct, 0) / active.length : null;
  const og = db.prepare('SELECT grade FROM majd_overall WHERE user_id = ?').get(student.id);
  res.render('admin-majd-student', { student, subs, overall, overallGrade: og ? og.grade : null, subjects: MAJD_SUBJECTS });
});

module.exports = router;
