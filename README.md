# REC / NIT Warangal Alumni — Singapore

Phase 1: a static site (plain HTML/CSS/JS, no build step) backed by Supabase (database, auth, photo storage).

## What's here
- `index.html`, `style.css`, `app.js`, `config.js` — the whole app. No build tools needed.
- Backend: Supabase project `rec-nit-alumni-sg` (id `veljmzixbnlcwfskdffn`, region Singapore).

## How login works
Alumni sign in with email **or** phone + a password/PIN (min 6 characters). Under the hood, phone-only
logins are mapped to a synthetic email (`p<digits>@phone.alumni.local`) so we don't need a paid SMS
service. A Supabase Edge Function (`signup`) creates the account pre-confirmed (no email verification
step required) and tries to automatically match/claim the alumnus's pre-loaded record by email or phone.
If there's no match, a new profile is created with status `pending_new` and held for admin approval
(visible under "Committee tools" → "Pending sign-ups" once you're signed in as admin).

## Data loaded
52 records imported from `Singapore Alumni Directory 8Aug2026.xlsx`. Known data-quality issues carried
over from the source sheet (not fixed automatically):
- Sadiq Ahmed and Saleem Irphan share the same mobile number in the sheet.
- Srinivas S and Surapalli Srinivasa Rao share the same mobile number in the sheet.
- 5 people have no branch/degree/grad year info (blank in the source).
- 27 people have no email on file (phone-only).

Fix these directly by signing in as admin and editing, or by asking the affected members to fix their
own profile once they sign up.

## Admin
`san66cha@gmail.com` (you) is set as the first admin/office-bearer (title "Admin" — rename any time in
the `office_bearers` table). Admins can post announcements/events and approve pending sign-ups.

## Deploying to GitHub Pages
1. Copy these 4 files (`index.html`, `style.css`, `app.js`, `config.js`) into your repo, at the root or
   in a `/docs` folder.
2. Commit and push.
3. In your repo: Settings → Pages → Source → pick the branch/folder you used. Save.
4. Your site will be live at `https://<your-username>.github.io/<repo-name>/` within a couple of minutes.

`config.js` contains only public, safe-to-commit values (the Supabase project URL and its publishable
key) — actual data protection comes from Row Level Security in the database, not from hiding this file.

## Known limitations (Phase 1, by design)
- Photo storage buckets are public (anyone with the exact file URL can view an image directly), even
  though the directory itself requires login to browse. Fine for a private alumni photo album; revisit
  if that's a concern.
- No password-reset flow yet (if someone forgets their PIN, an admin needs to help via the Supabase
  dashboard for now).
- Single view density (cards/list toggle) — the "immersive/interactive" Phase 3 experience comes later.
