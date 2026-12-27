# Turbo Games — setup (Supabase + Cloudflare Pages, no card needed)

Folder structure
```
public/        website (Cloudflare Pages output folder)
functions/g/   Cloudflare Pages Function: serves uploaded games at /g/<slug>/...
supabase/setup.sql   database + storage + security rules (run once)
tools/ascii_eyes.py  eyes background generator
worker/        OLD R2 worker, no longer used (kept as backup)
```

## 1) Supabase (one time)
1. Authentication > Users: create the ONE admin user (email + password). Turn OFF "Allow new users to sign up".
2. Open `supabase/setup.sql`, replace `YOUR_ADMIN_EMAIL` with that admin email.
3. Supabase > SQL Editor > New query > paste the whole file > Run. (Creates tables, bucket `games`, admin-only rules.)
4. `public/app.js` already contains the Project URL + publishable key.

## 2) Add the first game
Admin > Add game > title "Super Drift Worlds", category Racing > choose `game-files/Super_Drift_Worlds_upload.zip` > Upload ZIP game.

## 3) Test locally
```
python tools/dev_server.py
```
Open http://localhost:8000 (admin: http://localhost:8000/#admin). `dev_server.py` also serves uploaded games like Cloudflare does.

## 4) Set your contact email
In `public/app.js` change `CONTACT_EMAIL` (top of the file). It is used by the "Submit Game" button and the Contact link.

## 5) Deploy on Cloudflare Pages (free, no card)
1. Put this folder on GitHub (repo root = the folder that contains `public/` and `functions/`).
2. Cloudflare dashboard > Workers & Pages > Create > Pages > Connect to Git > pick the repo.
3. Framework preset: None. Build command: empty. Build output directory: `public`. Save and Deploy.
4. Supabase > Authentication > URL Configuration: set Site URL to your `https://<name>.pages.dev` address.
5. Open `https://<name>.pages.dev/#admin`, sign in, upload Super Drift Worlds from `game-files/`.

## Admin
- Visitors never see an Admin button; only `/#admin` opens the login box (same email + password as in Supabase).
- Admin can: upload ZIP, add HTTPS URL, thumbnails, edit, preview, publish/unpublish, delete, ads on/off.

## Limits (checked Dec 2026)
Supabase free: 1 GB storage, 50 MB per file, projects can pause when inactive.
Cloudflare Pages free: unlimited static requests, but uploaded-game files go through a Function: 100,000 requests/day shared with Workers.
Only upload games you trust: they run on your site's domain.
