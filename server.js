const fs = require('fs');
const path = require('path');
const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');

const root = path.join(__dirname);
const dataDir = path.join(root, 'data');
fs.mkdirSync(dataDir, { recursive: true });

const db = require('./src/db');
const { attachUser } = require('./src/auth');

// Seed a default admin account (change this password after first login).
const adminCount = db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'admin'").get().c;
if (adminCount === 0) {
  db.prepare('INSERT INTO users (username, password_hash, display_name, role) VALUES (?, ?, ?, ?)').run(
    'admin',
    bcrypt.hashSync('admin123', 10),
    'Admin',
    'admin'
  );
  console.log('Seeded default admin: username "admin", password "admin123"');
}

const app = express();
app.set('view engine', 'ejs');
app.set('views', path.join(root, 'views'));

app.use(express.urlencoded({ extended: false }));
app.use(session({
  secret: 'almajd-dev-secret-change-me',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax' },
}));

app.use(express.static(path.join(root, 'public')));
app.use(attachUser(db));

app.use('/', require('./src/routes/auth'));
app.use('/admin', require('./src/routes/admin'));
app.use('/', require('./src/routes/student'));

app.use((req, res) => res.status(404).send('Not found'));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Al Majd portal running at http://localhost:${PORT}`));
