# Duit — money tracker

A clean, fast money-tracking website: record money in and money out, sort spending into your own categories, and see totals, savings and charts — in Malaysian Ringgit (RM).

- **Money in / money out** with dates, notes and custom categories
- **Overview** with monthly totals, savings, savings rate and month-over-month changes
- **Charts**: spending by category (donut) and 6-month money-in vs money-out (bars)
- **Transactions** page with filters (month, type, category, search), edit and delete
- **Categories** - create, rename, recolour or delete. Deleting a category keeps its transactions and moves them to **Uncategorized**.
- **Team spaces**: create a shared space, invite people with a code, and see who added each record
- **Public view links**: share a separate read-only code/link so anyone can see a team's records without signing in
- **Cloud sync** across phone and computer with a private account (Supabase)
- **Teams** - Settings -> **Your space**: create a team, copy the invite code, or join with a code. Shared spaces show everyone's records and who added each one.
- **Backups** - Settings -> **Export CSV**, **Backup JSON**, **Restore backup**. Backups apply to the space you're viewing; restoring replaces that space's records (your other spaces are not affected). Keep the file somewhere safe.
- **Demo mode** so you can try everything without signing up
- Responsive layout, light and dark mode

Everything is plain HTML, CSS and JavaScript — no build step.

**Live site:** <https://aqilh5082-sudo.github.io/duit/> (free GitHub Pages hosting, works on any device)

---

## 1. Try it locally first

From this folder:

```powershell
python -m http.server 8080
```

Open <http://localhost:8080> and click **Try the demo**. The demo stores data only in that browser.

> A local web server is needed because the app uses JavaScript modules; opening `index.html` directly won't work.

---

## 2. Connect cloud sync (free, ~5 minutes)

You need a free [Supabase](https://supabase.com) account. It provides the login system and the Postgres database.

### a. Create the project

1. Go to <https://supabase.com> → **Start your project** → sign in.
2. **New project** → give it a name (e.g. `duit`) → choose a region close to you (e.g. **Southeast Asia (Singapore)**) → set a database password → **Create**.
3. Wait for the project to finish provisioning.

### b. Create the tables

1. In the project, open **SQL Editor** → **New query**.
2. Paste the entire contents of [`supabase-schema.sql`](supabase-schema.sql).
3. Click **Run**. You should see “Success. No rows returned”.

This creates the `categories` and `transactions` tables, indexes, row-level security (so each signed-in account can only read and write its own team records), plus one small read-only function for public view links. Re-run this same SQL any time you update Duit; it keeps existing teams and records.

### c. Turn on email sign-ups

1. Go to **Authentication → Providers → Email** and make sure **Email** is enabled.
2. For the easiest first run, turn **Confirm email** off (then new accounts can sign in immediately). If you leave it on, users must click the link in their inbox before signing in — the app already handles both cases.
3. Under **Authentication → URL Configuration**, keep the Site URL for later (set it to your deployed address once you deploy).

### d. Paste your keys

1. Go to **Project Settings → API**.
2. Copy **Project URL** and the **anon public** key.
3. Open [`js/config.js`](js/config.js) and fill them in:

```js
window.APP_CONFIG = {
  SUPABASE_URL: "https://your-project-ref.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOi...your-anon-key..."
};
```

The anon key is designed to be used in browsers; it is safe to publish **because** row-level security is enabled. **Never** put the `service_role` key here.

Reload the site, create an account, and your data will sync across every device you sign in on. The first sign-in creates sensible starter categories (Food, Groceries, Transport, Salary, …) that you can rename or delete.

### e. Share a team without sign-in (optional)

1. Sign in, open **Settings → Your space**, and press **Share / Invite**.
2. Copy the **Public view link** and send it to anyone. Opening it shows that team's overview, charts, categories and transactions in read-only mode — no account needed.
3. The link carries a separate **view code**, not the invite code. Viewers cannot add, edit, delete, join the team, or see account emails.
4. If a link spreads too widely, press **New view link**. Old links stop working immediately.
5. people who *should* add records still use the **Invite code** and sign in to join.

> Public links only work in cloud mode (with `js/config.js` filled in). Demo-mode data lives only in that browser.

---

## 3. The live site (already online)

Duit is published for free on **GitHub Pages**:

- Site: <https://aqilh5082-sudo.github.io/duit/>
- Repository: <https://github.com/aqilh5082-sudo/duit> (branch `main`, folder `/`)

Share the site link with anyone. Each person gets a private personal space, and you can also create a shared team space and invite others with a code.

**To publish a change:** edit the files in the repository (or use **Add file → Upload files** to upload the folder again) and commit to `main`. GitHub Pages rebuilds automatically in about a minute; then reload the site.

**Custom domain:** repository **Settings → Pages → Custom domain**.

Other free hosts that work with this project (all paths are relative, no build step):

- **Netlify Drop** — drag the folder onto <https://app.netlify.com/drop>.
- **Cloudflare Pages / Vercel** — import the repo, no build command, output directory is the root.

After deploying:

- Email confirmation is currently **off** in Supabase, so new accounts work immediately with no extra configuration.
- If you ever turn confirmation on, add the site URL to **Supabase → Authentication → URL Configuration → Site URL** and **Redirect URLs**.

---

## 4. Using Duit

- **Add a transaction** - the + button on Overview/Transactions (or "Add" on mobile). Choose Money out or Money in, amount, category, date and an optional note.
- **Browse months** - use the < > arrows on Overview. Totals, the donut and the recent list follow the selected month; the bar chart shows the six months ending there.
- **Filters** - on Transactions: month (or **All time**), type, category, and a search across notes and category names.
- **Categories** - create, rename, recolour or delete. Deleting a category keeps its transactions and moves them to **Uncategorized**.
- **Saved / savings rate** - Saved = money in - money out for the month; the rate is Saved / money in.
- **Teams** - Settings -> **Your space**: create a team, copy the invite code, or join with a code. Shared spaces show everyone's records and who added each one.
- **Public view** - Settings -> **Your space** -> **Share / Invite**: copy the public view link. Anyone opening it sees the team's records without signing in, but cannot change anything. **New view link** revokes the old one.
- **Backups** - Settings -> **Export CSV**, **Backup JSON**, **Restore backup**. Backups apply to the space you're viewing; restoring replaces that space's records (your other spaces are not affected). Keep the file somewhere safe.
- **Dark mode** - toggle in the sidebar (or Settings -> Appearance). The choice is remembered per device.

---

## 5. Project structure

```
index.html            App shell, auth screen and dialogs
assets/styles.css     All styling (light/dark, responsive)
js/config.js          Paste your Supabase URL + anon key here
js/store.js           Data layer: Supabase cloud store + local demo store
js/app.js             UI logic, charts, filters, dialogs, exports
supabase-schema.sql   Database tables, indexes, RLS policies, public view function
```

Chart.js and Supabase's browser library load from public CDNs, so the first visit needs an internet connection.

---

## 6. Troubleshooting

| Problem | Fix |
| --- | --- |
| “Cloud sync isn't connected yet” | Fill in both values in `js/config.js` and hard-refresh the page. |
| “Invalid login credentials” | Check the email/password; if you just signed up, confirm your email first (or turn off Confirm email in Supabase). |
| Sign-up says “Signups not allowed” | Enable Email auth in **Authentication → Providers**. |
| Charts don't appear | Check the browser console; Chart.js is loaded from jsDelivr and needs internet. |
| Data not syncing between devices | Make sure both devices are signed in to the **same** account (check the email in the sidebar). |
| Stuck in demo mode | Sign out from the demo — demo data stays in that browser but doesn't touch your cloud account. |
| “That view code does not match any team” | Re-run the updated `supabase-schema.sql`, then copy a fresh link from **Share / Invite**. The link may also have been revoked with **New view link**. |

---

## Privacy & security

- Records live in your own Supabase project; signed-in users are limited by row-level security.
- A public view link exposes exactly one team's records to anyone who has the link. It uses a separate code and only allows reading — never editing or joining. Revoke a link any time with **New view link**. No email addresses are included in the public view.
- Duit never asks for bank credentials or card numbers — it only records what you type.
- Email/password auth is handled by Supabase (passwords are hashed, never stored by the app).
- If you export backups, treat the files like bank statements.
