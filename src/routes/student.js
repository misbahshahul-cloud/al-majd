const express = require('express');
const db = require('../db');
const { requireLogin } = require('../auth');
const { todayStr, currentMonth, azharSummary, quranSummary, QURAN_ITEMS } = require('../scoring');
const { SURAHS, surahName, surahAyahs } = require('../quran-data');
const quranText = require('../quran-text');

const router = express.Router();
router.use(requireLogin);

// ---------- helpers ----------

// For a parent, resolve to the linked student; for everyone else, use their own id.
function subjectId(user) {
  if (user.role === 'parent') return user.linked_student_id;
  return user.id;
}

// Block parents and admins from student write endpoints.
function studentOnly(req, res, next) {
  if (req.user.role !== 'student') return res.redirect('/');
  next();
}

// ---------- helpers ----------

function tuitionEnabled(userId) {
  const s = db.prepare('SELECT show_tuition FROM student_settings WHERE user_id = ?').get(userId);
  return !!(s && s.show_tuition);
}

function todayAttendance(userId, kind) {
  return db.prepare('SELECT * FROM attendance WHERE user_id = ? AND kind = ? AND date = ?')
    .get(userId, kind, todayStr()) || null;
}

function azharIncomplete(userId) {
  const missing = [];
  if (!todayAttendance(userId, 'class')) missing.push('class');
  if (tuitionEnabled(userId) && !todayAttendance(userId, 'tuition')) missing.push('tuition');
  return missing;
}

function quranEnabledItems(userId) {
  const s = db.prepare('SELECT * FROM student_settings WHERE user_id = ?').get(userId) || {};
  return QURAN_ITEMS.filter((it) => s[it.setting] !== 0);
}

function quranIncomplete(userId) {
  const date = todayStr();
  const logged = new Set(
    db.prepare('SELECT item FROM quran_logs WHERE user_id = ? AND date = ?').all(userId, date).map((r) => r.item)
  );
  return quranEnabledItems(userId).filter((it) => !logged.has(it.key));
}

function offsetDate(delta) {
  const d = new Date();
  d.setDate(d.getDate() + delta);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function last7() {
  return Array.from({ length: 7 }, (_, i) => offsetDate(-i));
}

// ---------- dashboard ----------

router.get('/', (req, res) => {
  const isAdmin  = req.user.role === 'admin';
  const isParent = req.user.role === 'parent';
  let sections;
  if (isAdmin) {
    sections = [
      { name: 'Al Azhar University',    href: '/admin' },
      { name: 'Quran Class',            href: '/admin/quran' },
      { name: 'Personal Development',   href: '/admin/personal' },
      { name: 'Career Activities',      href: '/admin/career' },
      { name: 'Majd Dawa Classes',      href: '/admin/majd' },
      { name: 'Administration',         href: '/admin/administration' },
    ];
  } else {
    const uid = isParent ? req.user.linked_student_id : req.user.id;
    if (isParent && !uid) {
      return res.send('Your parent account is not linked to any student. Please contact the teacher.');
    }
    sections = [
      { name: 'Al Azhar University',  href: '/sections/azhar',   alert: !isParent && azharIncomplete(uid).length > 0 },
      { name: 'Quran Class',          href: '/sections/quran',   alert: !isParent && quranIncomplete(uid).length > 0 },
      { name: 'Personal Development', href: '/sections/personal' },
      { name: 'Career Activities',    href: '/sections/career' },
      { name: 'Majd Dawa Classes',    href: '/sections/majd' },
    ];
  }
  res.render('dashboard', { sections, isAdmin, isParent: req.user.role === 'parent' });
});

// ---------- Al Azhar ----------

function renderAzhar(req, res, opts) {
  const o = opts || {};
  const userId = subjectId(req.user);
  const isReadOnly = req.user.role === 'parent';
  const today  = todayStr();
  const showTuition = tuitionEnabled(userId);
  const cutoff3 = offsetDate(-3);
  const days7   = last7();

  const allClass   = db.prepare("SELECT * FROM attendance WHERE user_id = ? AND kind = 'class'   ORDER BY date DESC LIMIT 90").all(userId);
  const allTuition = showTuition
    ? db.prepare("SELECT * FROM attendance WHERE user_id = ? AND kind = 'tuition' ORDER BY date DESC LIMIT 90").all(userId)
    : [];

  const classByDate   = Object.fromEntries(allClass.map((r) => [r.date, r]));
  const tuitionByDate = Object.fromEntries(allTuition.map((r) => [r.date, r]));
  const reviewed      = (r) => r && (r.reason_status === 'approved' || r.reason_status === 'disapproved');

  const dayCards = days7.map((date) => {
    const classRec   = classByDate[date]  || null;
    const tuitionRec = showTuition ? (tuitionByDate[date] || null) : null;
    const editable   = date >= cutoff3;
    return {
      date,
      isToday:      date === today,
      classRec,
      tuitionRec,
      editable,
      classLocked:   !editable || reviewed(classRec),
      tuitionLocked: !editable || reviewed(tuitionRec),
    };
  });

  const histSet       = new Set(days7);
  const classHistory   = allClass.filter((r) => !histSet.has(r.date));
  const tuitionHistory = allTuition.filter((r) => !histSet.has(r.date));

  const month = currentMonth();
  res.render('azhar', {
    today, cutoff3, showTuition, month,
    dayCards, classHistory, tuitionHistory,
    summary:    azharSummary(userId, month),
    saved:      o.saved      || false,
    lockedMsg:  o.lockedMsg  || null,
    reasonNeed: o.reasonNeed || false,
    form:       o.form       || null,
    isReadOnly,
  });
}

router.get('/sections/azhar', (req, res) => {
  if (req.user.role === 'admin') return res.redirect('/admin');
  renderAzhar(req, res, { saved: req.query.saved === '1' });
});

router.post('/sections/azhar/attendance', studentOnly, (req, res) => {
  if (req.user.role === 'admin') return res.redirect('/admin');
  const userId = req.user.id;
  const { kind, attended, reason } = req.body || {};
  const date = String(req.body.date || todayStr());

  if (kind !== 'class' && kind !== 'tuition') return res.status(400).send('Bad request');
  if (kind === 'tuition' && !tuitionEnabled(userId)) return res.status(403).send('Tuition not enabled.');

  const cutoff3 = offsetDate(-3);
  const cutoff7 = offsetDate(-6);
  const existing = db.prepare('SELECT * FROM attendance WHERE user_id = ? AND kind = ? AND date = ?').get(userId, kind, date);

  if (existing && (existing.reason_status === 'approved' || existing.reason_status === 'disapproved'))
    return renderAzhar(req, res, { lockedMsg: `The ${date} entry was reviewed by the admin and cannot be changed.` });
  if (existing && date < cutoff3)
    return renderAzhar(req, res, { lockedMsg: 'Entries older than 3 days can only be edited by the teacher.' });
  if (!existing && date < cutoff7)
    return renderAzhar(req, res, { lockedMsg: 'You can only backfill attendance within the last 7 days.' });

  const isAttended    = attended === 'yes';
  const trimmedReason = (reason || '').trim();
  if (!isAttended && !trimmedReason)
    return renderAzhar(req, res, { reasonNeed: true, form: { kind, date, attended: 'no', reason: String(reason || '') } });

  const reasonStatus = isAttended ? 'none' : 'pending';
  db.prepare(`
    INSERT INTO attendance (user_id, kind, date, attended, reason, reason_status)
    VALUES (@user_id, @kind, @date, @attended, @reason, @reason_status)
    ON CONFLICT (user_id, kind, date) DO UPDATE SET
      attended = excluded.attended, reason = excluded.reason,
      reason_status = excluded.reason_status, reviewed_by = NULL
  `).run({ user_id: userId, kind, date, attended: isAttended ? 1 : 0,
           reason: isAttended ? null : trimmedReason, reason_status: reasonStatus });

  res.redirect('/sections/azhar?saved=1');
});

// ---------- Quran ----------

function saveDetails(userId, date, item, entries, done) {
  const modes = item === 'hifz' ? ['hifz', 'dawra'] : [item];
  const del   = db.prepare('DELETE FROM quran_hifz_details WHERE user_id = ? AND date = ? AND mode = ?');
  modes.forEach((m) => del.run(userId, date, m));
  if (done !== 1 || !Array.isArray(entries)) return;
  const ins = db.prepare('INSERT OR IGNORE INTO quran_hifz_details (user_id, date, mode, surah, verse_start, verse_end) VALUES (?,?,?,?,?,?)');
  entries.slice(0, 40).forEach((e) => {
    const mode  = e && e.mode ? String(e.mode) : item;
    const surah = Number(e && e.surah);
    const vs    = Number(e && e.verse_start);
    const ve    = Number(e && e.verse_end);
    if (!Number.isInteger(surah) || surah < 1 || surah > 114) return;
    const max   = surahAyahs(surah);
    const clamp = (v) => Math.min(Math.max(Number.isInteger(v) ? v : 1, 1), max);
    const s     = clamp(vs);
    const en    = clamp(ve);
    if (en < s) return;
    ins.run(userId, date, mode, surah, s, en);
  });
}

function renderQuran(req, res, opts) {
  const o      = opts || {};
  const userId = subjectId(req.user);
  const isReadOnly = req.user.role === 'parent';
  const today  = todayStr();
  const enabled     = quranEnabledItems(userId);
  const enabledKeys = new Set(enabled.map((i) => i.key));
  const days7   = last7();
  const cutoff3 = offsetDate(-3);

  const logs = db.prepare('SELECT item, date, done FROM quran_logs WHERE user_id = ? ORDER BY date DESC LIMIT 300').all(userId);
  const byDate = {};
  logs.forEach((l) => { byDate[l.date] = byDate[l.date] || {}; byDate[l.date][l.item] = l.done; });

  const detailRows = db.prepare(
    'SELECT date, mode, surah, verse_start, verse_end FROM quran_hifz_details WHERE user_id = ? ORDER BY date DESC, id'
  ).all(userId);
  const detailsByDate = {};
  detailRows.forEach((d) => {
    const itemKey = ['hifz', 'dawra'].includes(d.mode) ? 'hifz' : d.mode;
    detailsByDate[d.date] = detailsByDate[d.date] || {};
    detailsByDate[d.date][itemKey] = detailsByDate[d.date][itemKey] || [];
    detailsByDate[d.date][itemKey].push({ mode: d.mode, surah: d.surah, verse_start: d.verse_start, verse_end: d.verse_end });
  });

  const dayCards = days7.map((date) => ({
    date,
    isToday:  date === today,
    logged:   byDate[date]       || null,
    details:  detailsByDate[date] || {},
    editable: date >= cutoff3,
  }));

  const dates = [...new Set(logs.map((l) => l.date))].sort().reverse().slice(0, 60);

  const month = currentMonth();
  res.render('quran', {
    today, enabled, enabledKeys, dayCards, dates, byDate,
    detailsByDate, cutoff3, surahName, month,
    summary: quranSummary(userId, month),
    saved:   o.saved  || false,
    error:   o.error  || null,
    isReadOnly,
  });
}

router.get('/sections/quran', (req, res) => {
  if (req.user.role === 'admin') return res.redirect('/admin/quran');
  renderQuran(req, res, { saved: req.query.saved === '1' });
});

router.post('/sections/quran/log', studentOnly, (req, res) => {
  if (req.user.role === 'admin') return res.redirect('/admin/quran');
  const userId = req.user.id;
  const item   = String(req.body.item || '');
  const date   = String(req.body.date || todayStr());
  const cutoff3 = offsetDate(-3);

  if (!QURAN_ITEMS.some((i) => i.key === item))             return res.status(400).send('Bad request');
  if (!quranEnabledItems(userId).some((i) => i.key === item)) return res.status(403).send('Not enabled.');

  const existing = db.prepare('SELECT id FROM quran_logs WHERE user_id = ? AND item = ? AND date = ?').get(userId, item, date);
  if (existing && date < cutoff3)       return res.status(403).send('Entry locked — only the teacher can edit it.');
  if (!existing && date < offsetDate(-6)) return res.status(403).send('You can only backfill within the last 7 days.');

  const done = req.body.done === 'yes' ? 1 : 0;
  let entries = [];
  try { entries = JSON.parse(String(req.body.details || '[]')); } catch (e) { entries = []; }

  if (done === 1 && (!Array.isArray(entries) || entries.length === 0)) {
    const label = item === 'hifz' ? 'Hifz & Dawra' : item === 'qiraah' ? "Qira'ah" : 'Muraaja';
    return renderQuran(req, res, { error: `Open the Virtual Quran and mark at least one verse range before saving ${label} as done.` });
  }

  db.prepare('INSERT INTO quran_logs (user_id, item, date, done) VALUES (?,?,?,?) ON CONFLICT (user_id, item, date) DO UPDATE SET done = excluded.done')
    .run(userId, item, date, done);
  saveDetails(userId, date, item, entries, done);
  res.redirect('/sections/quran?saved=1');
});

// ---------- Personal Development ----------

router.get('/sections/personal', (req, res) => {
  if (req.user.role === 'admin') return res.redirect('/admin/personal');
  const month = currentMonth();
  const uid = subjectId(req.user);
  const pd = db.prepare('SELECT * FROM personal_dev WHERE user_id = ? AND month = ?').get(uid, month) || {};
  const fields = [
    { key: 'tazkiyah',   label: 'Tazkiyah',   max: 50 },
    { key: 'discipline', label: 'Discipline',  max: 20 },
    { key: 'mobile',     label: 'Mobile',      max: 20 },
    { key: 'neatness',   label: 'Neatness',    max: 10 },
  ];
  const total = fields.every((f) => pd[f.key] != null)
    ? fields.reduce((s, f) => s + Number(pd[f.key]), 0) : null;
  res.render('personal', { pd, fields, total, month });
});

// ---------- Career Activities ----------

router.get('/sections/career', (req, res) => {
  if (req.user.role === 'admin') return res.redirect('/admin/career');
  const month = currentMonth();
  const uid = subjectId(req.user);
  const ca = db.prepare('SELECT * FROM career WHERE user_id = ? AND month = ?').get(uid, month) || {};
  const fields = [
    { key: 'samajam',    label: 'Samajam',         max: 40 },
    { key: 'leadership', label: 'Leadership',       max: 20 },
    { key: 'time_mgmt',  label: 'Time Management',  max: 20 },
    { key: 'reading',    label: 'Reading',          max: 20 },
  ];
  const total = fields.every((f) => ca[f.key] != null)
    ? fields.reduce((s, f) => s + Number(ca[f.key]), 0) : null;
  res.render('career', { ca, fields, total, month });
});

// ---------- Majd Dawa ----------

const MAJD_SUBJECTS = [
  { key: 'saraf',    label: 'Saraf'          },
  { key: 'fiqh',     label: 'Fiqh'           },
  { key: 'thazkiya', label: 'Thazkiya'       },
  { key: 'lugah',    label: 'Lugah Arabia'   },
];

router.get('/sections/majd', (req, res) => {
  if (req.user.role === 'admin') return res.redirect('/admin/majd');
  const userId = subjectId(req.user);

  const tests = db.prepare('SELECT * FROM majd_tests ORDER BY subject, created_at').all();
  const results = db.prepare('SELECT * FROM majd_results WHERE user_id = ?').all(userId);
  const resultMap = new Map(results.map((r) => [r.test_id, r.mark]));
  const metaRows = db.prepare('SELECT * FROM majd_subject_meta WHERE user_id = ?').all(userId);
  const metaMap = new Map(metaRows.map((r) => [r.subject, r]));
  const overallRow = db.prepare('SELECT grade FROM majd_overall WHERE user_id = ?').get(userId);

  const subjects = MAJD_SUBJECTS.map((s) => {
    const sts = tests.filter((t) => t.subject === s.key);
    const scored = sts.filter((t) => resultMap.get(t.id) != null);
    const autoPct = scored.length
      ? (scored.reduce((a, t) => a + (resultMap.get(t.id) / t.max_mark) * 100, 0) / scored.length)
      : null;
    const meta = metaMap.get(s.key) || {};
    const pct = meta.pct_override != null ? meta.pct_override : autoPct;
    return { ...s, tests: sts, resultMap, autoPct, pct, grade: meta.grade || null };
  });

  const activeSubs = subjects.filter((s) => s.pct !== null);
  const overall = activeSubs.length
    ? activeSubs.reduce((a, s) => a + s.pct, 0) / activeSubs.length
    : null;

  res.render('majd', { subjects, overall, overallGrade: overallRow ? overallRow.grade : null, resultMap });
});

// ---------- Virtual mushaf ----------

router.get('/sections/quran/pages', (req, res) => {
  res.json({ pages: quranText.pageMeta(), totalPages: quranText.totalPages });
});

router.get('/sections/quran/page/:i', (req, res) => {
  const page = quranText.pageDetail(Number(req.params.i));
  if (!page) return res.status(404).json({ error: 'No such page' });
  res.json(page);
});

module.exports = router;
