const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');

const router = express.Router();

router.get('/login', (req, res) => {
  res.render('login', { error: null });
});

// Self-service account settings — available to every logged-in role.
const { requireLogin } = require('../auth');

router.get('/account', requireLogin, (req, res) => {
  res.render('account', { req });
});

router.post('/account/name', requireLogin, (req, res) => {
  const name = String(req.body.displayName || '').trim();
  if (!name) return res.redirect('/account?err=name');
  db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(name, req.user.id);
  // Refresh session display name so navbar updates immediately.
  req.session.user = { ...req.session.user };
  res.redirect('/account?saved=1');
});

router.post('/account/password', requireLogin, (req, res) => {
  const current = String(req.body.current || '');
  const newpw   = String(req.body.newpw   || '');
  const confirm = String(req.body.confirm  || '');
  if (newpw.length < 4 || newpw !== confirm) return res.redirect('/account?err=pw');
  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
  if (!row || !bcrypt.compareSync(current, row.password_hash)) return res.redirect('/account?err=cur');
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(newpw, 10), req.user.id);
  res.redirect('/account?saved=1');
});

// Lightweight credential probe used by the login page to decide whether
// to play the splash animation. It does not create a session.
router.post('/login/check', (req, res) => {
  const { username, password } = req.body || {};
  const row = username
    ? db.prepare('SELECT password_hash FROM users WHERE username = ?').get(String(username).trim())
    : null;
  const ok = !!(row && password && bcrypt.compareSync(String(password), row.password_hash));
  res.json({ ok });
});

router.post('/login', (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.status(400).render('login', { error: 'Username and password are required.' });
  }
  const row = db.prepare('SELECT * FROM users WHERE username = ?').get(String(username).trim());
  if (!row || !bcrypt.compareSync(String(password), row.password_hash)) {
    return res.status(401).render('login', { error: 'Invalid username or password.' });
  }
  req.session.user = { id: row.id, username: row.username, role: row.role };
  res.redirect('/');
});

router.post('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/login'));
});

module.exports = router;
