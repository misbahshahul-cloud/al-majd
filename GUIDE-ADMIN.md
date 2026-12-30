# Al Majd Portal — Admin Guide

The admin account has full access to every section. Use it to manage students, record marks, review attendance, and monitor progress.

---

## Signing in

1. Open http://localhost:3000
2. Enter your username and password. The default admin credentials are `admin` / `admin123` — change your password immediately after first login (see **My account** below).
3. After signing in you land on the portal, which shows six cards: Al Azhar University, Quran Class, Personal Development, Career Activities, Majd Dawa Classes, and Administration.

---

## My account

Click **My account** in the top bar at any time.

- **Change display name** — type a new name and click Save name.
- **Change password** — enter your current password, then the new password twice, and click Change password. The new password must be at least 4 characters.

---

## Administration

Click the **Administration** card or the Administration link in the top bar.

### Creating a student account

1. Fill in the username, display name, and password fields at the top of the page.
2. Click **Create**. The student can now sign in.

### Resetting a student's display name

In the Students table, edit the display name field on the student's row and click **Save**.

### Resetting a student's password

In the Students table, type a new password in the password field on the student's row and click **Reset**.

### Editing a student's settings

Click **Edit** on the student's row. The settings page controls:
- **Al Azhar University** — whether tuition attendance applies to this student.
- **Quran Class** — which of Qira'ah, Hifz & Dawra, and Muraaja this student logs.

Click **Save settings** when done.

### Writing a remark about a student

Click **Remarks** on the student's row. Type your remark in the text area and click **Save remark**. Remarks are timestamped and listed newest first. Only admins can read or delete them — students and parents never see remarks.

### Parent accounts

Each student can have one linked parent account.

- **Create a parent** — fill in username, display name, and password in the Parent account column on the student's row, then click **Create parent**. All three fields are required.
- **Reset a parent's password** — type a new password in the Reset pw field on that parent's row and click Reset pw.
- **Remove a parent** — click **Remove** and confirm. This permanently deletes the parent account.

---

## Al Azhar University

Click the **Al Azhar University** card to open the student marks table.

### Month selector

The pill row at the top of the page switches between months. All marks, grades, and attendance percentages shown are for the selected month only. Past months remain stored and are viewable by switching back.

### Reviewing absence reasons

Absence reasons submitted by students appear in the **Absence reasons awaiting review** section. Click **Approve** to excuse the absence (it no longer counts against the student) or **Disapprove** to count it as an unexcused absence.

### Setting study marks and grades

In the Students table, enter each student's study mark (0–20) and overall grade in their row's input fields, then click **Save** at the end of the row.

### Attendance calendar

Click **Calendar** on any student's row to open their monthly attendance calendar.

- Each day cell shows coloured dots: green for attended class, red for missed, amber for an excused (approved) absence. If tuition is enabled for the student, blue dots show tuition attendance.
- Hover over any day to see the full details including absence reasons and their review status.
- Click any day to open the day editor, where you can set or correct class and tuition attendance, write or edit the reason, and set the review status directly.

---

## Quran Class

Click the **Quran Class** card.

### Month selector

Same as Al Azhar — use the pill row to switch months.

### Setting grades

Enter a grade in the Grade column of the student's row and click **Save**.

### Quran attendance calendar

Click **Calendar** on any student's row.

- Coloured dots show which tasks were done each day: green for Qira'ah, blue for Hifz & Dawra, purple for Muraaja, red for a missed task.
- Hover over a day to see the full details including the verse ranges the student logged.
- Click a day to open the day editor, where you can mark each task as Done, Not done, or No record. The verse ranges the student logged are displayed read-only above each task.

---

## Personal Development

Click the **Personal Development** card.

Use the month selector to choose the period. For each student, enter marks in the four fields:
- **Tazkiyah** — out of 50
- **Discipline** — out of 20
- **Mobile** — out of 20
- **Neatness** — out of 10

The **Total** column updates automatically once all four fields are filled. Enter a grade and click **Save**.

---

## Career Activities

Click the **Career Activities** card.

Same layout as Personal Development. Enter marks for:
- **Samajam** — out of 40
- **Leadership** — out of 20
- **Time Management** — out of 20
- **Reading** — out of 20

Total is out of 100. Enter a grade and click **Save**.

---

## Majd Dawa Classes

Click the **Majd Dawa Classes** card.

### Creating tests

1. Choose a subject from the dropdown: Saraf, Fiqh, Thazkiya, or Lugah Arabia.
2. Enter a test title and the maximum mark.
3. Click **Create test**. The test appears in the All tests table and in every student's detail page.

### Deleting a test

Click **Delete** on the test row and confirm. This removes the test and all student results for it.

### Entering student results

Click **Detail** on a student's row to open their Majd Dawa detail page.

For each subject, a table shows all tests with an input field for the student's mark. Enter the mark and click **Save** next to it.

The **auto average** (mean percentage across all marked tests in that subject) is calculated automatically and shown below the table.

### Overriding a subject percentage

If you need to manually set a student's percentage for a subject (overriding the calculated average):

1. Enter the percentage in the **Override %** field on the student's detail page.
2. A confirmation dialog will show you the auto-calculated value and ask you to confirm before saving.
3. Click **Save**. An amber "M" badge appears on the main table next to that percentage to indicate it was manually set.
4. To restore the auto-calculated value, clear the Override % field and save again.

Enter a grade for each subject and click **Save**.

### Setting the overall grade

The overall average is the mean of all subject averages. Enter the overall grade at the bottom of the student's detail page or in the main table's Overall grade column, then click **Save**.

---

## Logging out

Click **Sign out** in the top bar.
