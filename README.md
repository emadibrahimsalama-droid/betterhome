# Hasr Shamel — برنامج الحصر الشامل

Construction quantity takeoff (حصر كميات) for six bands, as a real web app:
React + TypeScript on the front, Supabase (Postgres + auth + row level
security) behind it. Arabic, RTL, works on a phone and on a laptop.

The six bands, in order: **حفر · إحلال · حديد · خرسانة · كهرباء وسباكة · تشطيبات**.

## What it does

- **Per line:** count, length, width, height (or depth) with the quantity and
  the price computed from them.
- **Per band settings:** rebar ton price, lap and wastage percentages; concrete
  and fill mix priced by percentages of sand, aggregate and cement; swelling on
  digging and compaction on fill applied to both price and labour; labour rates
  per tonne, per m³, per m² or per point; a per-line price override.
- **Brackets (أقواس):** every band holds as many brackets as the job needs, so a
  floor, a stage or a client can be kept apart.
- **One report:** per-section and grand totals, notes, and an Excel (.xlsx) and
  PDF export built in the browser with no server round trip.
- **Accounts:** email + password sign-in. Each user only ever sees their own
  projects, enforced in the database, not in the UI.
- **Saved in the cloud:** every change is written to Postgres behind a short
  debounce, with a local copy kept for an instant start and for offline typing.

## Two editions, one codebase

`VITE_APP_EDITION=personal` (default) is his own copy; `VITE_APP_EDITION=gift`
switches the logo, the dedication line and the title to the gift copy. Nothing
else differs.

## Stack

| Layer | Choice | Why |
| --- | --- | --- |
| UI | React 18 + TypeScript, Vite | the existing app, unchanged in behaviour |
| Data | Supabase Postgres | real persistence, no server to run |
| Auth | Supabase Auth (email + password) | replaces the fixed local password |
| Access | Postgres row level security | the browser holds only the anon key |
| Hosting | GitHub Pages (static build) | no extra account, no runtime to maintain |

## Repository layout

```
src/
  App.tsx              the takeoff screen (bands, brackets, lines, report)
  lib/calc.ts          all the arithmetic: quantities, prices, totals
  lib/report.ts        PDF and .xlsx builders, written by hand, offline
  lib/store.ts         local snapshot helpers
  data/supabase.ts     the client (anon key only)
  data/doc.ts          app document <-> database rows
  data/projects.ts     the only module that talks to the API
  data/useTakeoffProject.ts   load, debounce, save, report failures
  auth/                session provider and the lock screen
  ui/FileKit.tsx       the page shell the app is built on
  styles/              the shipped stylesheet, unchanged
supabase/migrations/   0001 schema, 0002 RLS, 0003 read/write functions
```

## Running it locally

```bash
npm install
cp .env.example .env      # fill in the two Supabase values
npm run dev
```

`npm run build` type-checks and produces `dist/`.

## Setting up the database

1. Create a project at [supabase.com](https://supabase.com).
2. Run the three files in `supabase/migrations/` in order, in the SQL editor.
3. Copy **Project URL** and the **anon public** key into `.env`.

The anon key is meant to be public: it identifies the project, not the user.
What a signed-in user may read or write is decided by the RLS policies in
`0002_rls.sql`. The **service_role** key is never used by this app and must
never be committed or shipped to a browser.

## Security model

- Every table has RLS on, with owner-only policies; the child tables are
  reachable only through a project the caller owns.
- `anon` has no table privileges and no execute rights on the read/write
  functions; `authenticated` does.
- Writes go through two `security invoker` functions, so RLS applies inside
  them too, and a save is one transaction instead of a dozen statements.
- Secrets live in environment variables, `.env` is git-ignored, and only the
  anon key reaches the client bundle.

## Live

https://emadibrahimsalama-droid.github.io/hasr-shamel/

Sign in with the account made for Emad (email `emadibrahimsalama@gmail.com`); the
password is in his vault under "Hasr app". A new visitor can also create their
own account from the same screen, and every account sees only its own projects.

Supabase auth settings: Site URL is the Pages URL above, and the redirect
allow-list holds the Pages URL and `http://localhost:5173/**` for local work.
Without that, confirmation and password-reset links land on localhost.

## Deployment

`.github/workflows/deploy.yml` builds on every push to `main` and publishes
`dist/` to GitHub Pages. Set these repository variables
(Settings → Secrets and variables → Actions → Variables):

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

Then enable Pages with source **GitHub Actions**.

## Verifying a change

The build was checked against the previous shipped build with the same takeoff
loaded into both: identical screen text, identical grand total, no console
errors. When you change the arithmetic, compare a known takeoff's totals before
and after rather than trusting the screen.

## Companies, members and the owner

One company, one owner, any number of members.

- Every account that signs up joins the company automatically as a member (an
  auth trigger adds the membership). **Next hardening step: an invite code, so
  only people the owner invited can join.**
- A member sees and edits only their own projects. That rule did not change.
- The owner additionally sees every project in the company, can open any of them
  read-only with its report, and can export it. The owner's extra path is a
  select-only policy on `projects`, `project_sections`, `brackets` and `lines`;
  writes stay owner-of-the-row only.
- The owner screen (لوحة المالك) lists members and their projects, and runs the
  member lifecycle: create an account with an email and a password the owner
  sets, replace that password, disable/enable the account (a ban, so sign-in
  fails), and delete the account with a choice about its projects — keep them in
  the company (they move to the owner) or delete them with the account.

Those lifecycle calls need privileges the browser must not hold, so they are
security-definer functions in `0006_org_admin.sql` that check the caller owns the
company (`admin_create_member`, `admin_set_member_password`,
`admin_set_member_disabled`, `admin_delete_member`). No service-role key exists
in the app, in a file, or in the browser.

### Passwords

- A member's password is set by the owner (or replaced later from the owner
  screen); nobody stores anyone's password in the app.
- "نسيت كلمة السر" on the lock screen sends a Supabase reset email whose link
  lands on the app. The app then asks for a new password and saves it.
- A signed-in user has a "كلمة السر" screen to change it directly.
- Email delivery depends on the project's SMTP settings. Until a real SMTP
  provider is configured, Supabase's built-in sender is rate limited (2/hour)
  and not reliable for real delivery.

### The daily digest

`org_overview()` and `org_digest(p_since)` (both owner-only) return the company,
its members and its projects, with `total` and `lines` per project. From a
service-role context, the same data is one query:

```sql
select p.created_at, p.name, u.email as member_email, p.total,
       (select count(*) from public.lines l where l.project_id = p.id) as lines
from public.projects p
join auth.users u on u.id = p.owner_id
where p.org_id = (select id from public.organisations order by created_at limit 1)
  and p.created_at >= now() - interval '1 day'
order by p.created_at desc;
```

`total` is written on each save, so a project saved before this release reports 0
until its next save; `lines` is counted live.
