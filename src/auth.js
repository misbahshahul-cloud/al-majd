function requireLogin(req, res, next) {
  if (!req.session.user) {
    return res.redirect('/login');
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.session.user || req.session.user.role !== 'admin') {
    return res.status(403).send('Admins only');
  }
  next();
}

// Attach fresh user row so renames/role changes take effect without re-login.
function attachUser(db) {
  return (req, res, next) => {
    if (req.session.user) {
      const row = db.prepare('SELECT id, username, display_name, role, linked_student_id FROM users WHERE id = ?').get(req.session.user.id);
      if (!row) {
        return req.session.destroy(() => res.redirect('/login'));
      }
      req.user = row;
      res.locals.user = row;
    }
    next();
  };
}

module.exports = { requireLogin, requireAdmin, attachUser };
