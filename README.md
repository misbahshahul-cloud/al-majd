# Al Majd Portal

Student portal with admin and student sign-in. Currently implemented: the
**Al Azhar University** section. The other four sections (Quran Class, Personal
Development, Career Activities, Majd Dawa Classes) appear on the dashboard as
"coming soon".

## Run

```bash
npm install
npm start
```

Then open http://localhost:3000

Default admin (change after first login): username `admin`, password `admin123`.

## How it works

- **Sign-in** — one login page; admins land on `/admin`, students on `/`.
- **Admin page** — create student accounts, reset passwords, approve/disapprove
  absence reasons, set each student's study mark (0–20), set the overall Al
  Azhar grade, and show/hide tuition attendance per student.
- **Al Azhar section (student)** — log daily class attendance (attended, or
  absent with a required reason pending admin review; the entry locks once
  reviewed). If the admin enabled tuition for that student, tuition attendance
  works the same way but is informational only. The page shows the study mark
  and the overall mark: **80% class attendance + 20% study** (tuition excluded).
- **Attendance percentage** — attended days over countable days. Approved
  absences are excused (neutral), disapproved absences count against the
  student, pending reasons wait for the admin's decision.

## Data

SQLite database at `data/almajd.db` (created automatically). Delete the `data/`
directory to reset everything and re-seed the default admin.
