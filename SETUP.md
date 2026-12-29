# Turbo Games - setup notes

## Folders
- public/            website (served by Cloudflare)
- src/index.js       Cloudflare Worker: serves /g/<game>/... from Supabase with correct content-type
- wrangler.jsonc     Cloudflare config (assets = public, Worker only for /g/*)
- supabase/setup.sql      database part 1 (games, admin rules, storage)  - already run
- supabase/setup_v2.sql   database part 2 (accounts, likes, saves, views, requests, earnings) - run once
- supabase/setup_v3.sql   database part 3 (users upload their game ZIP on the site, private bucket) - run once
- tools/dev_server.py     local test server:  python tools/dev_server.py  ->  http://localhost:8000
- tools/ascii_eyes.py     regenerates the eyes background
- game-files/        ready-to-upload copy of Super Drift Worlds (backup)

## Supabase checklist
1. SQL Editor: run supabase/setup_v2.sql, then supabase/setup_v3.sql (after setup.sql).
2. Authentication > Sign In / Providers > Email: "Allow new users to sign up" = ON, "Confirm email" = ON.
3. Authentication > URL Configuration: Site URL = your live site link. Redirect URLs: add your live link with /** at the end, and http://localhost:8000/**
4. Authentication > Emails > SMTP Settings: enable custom SMTP (Gmail: host smtp.gmail.com, port 465, user = your gmail, password = a Google App Password). Without this, confirmation/reset emails are NOT delivered to normal users.

## Settings you edit
- public/config.js : CONTACT_EMAIL

## Admin
Login with the admin account from the normal Login button (or open /#admin). The account menu then shows "Admin panel".
