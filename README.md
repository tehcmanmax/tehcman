# tehcman

Personal website and CMS for Max.

**Live (CHF 0/mo):** https://tehcman.pages.dev

## Features

- **CMS (`/admin`)** — edit profile settings, CV sections (`experience`, `education`, `project`, `skill`, `language`, `cert`), private admin-only Markdown **personal notes** (`/admin#notes` & `/notes` with read/edit/split preview, pinning, search, tags, `.md` import/export), bilingual Markdown blog posts with live preview, comment moderation, direct-message inbox, contact form inbox, users, live chat moderation, and PDF CV upload.
- **Accounts & auth** — PBKDF2-SHA256 passwords, `HttpOnly`/`SameSite=Lax` session cookies, CSRF `Origin` checks, rate limits, GDPR/nDSG data export and account deletion.
- **Photo gallery (“Away from the keyboard”)** — personal travel and activity photos on `/` (`#life`): a swipeable, scroll-snapping strip with a full-screen viewer (swipe, arrow keys, Esc). Managed in `/admin#content` → *Photos*: multi-file upload, resized to WebP in the browser with EXIF/GPS stripped, bilingual place and caption, sort order. Stored in the database (`photo` items + `files`), served from `/api/photos/:id` with immutable caching.
- **Comments** — threaded guestbook on `/` and per-post comments on `/blog/:slug`. Signed-in users publish immediately; guest comments queue for review.
- **Direct messages** — private thread between each signed-in user (`/account`) and admin (`/admin#inbox`), plus a guest contact form.
- **Live room (`/api/live`)** — real-time cursors on the same page and public chat via WebSockets (Cloudflare Durable Object with Hibernation API; in-memory WebSockets Next in Quarkus).
- **Interactive terminal intro** — types `System.out.println(greetings);`, cycles greetings across 6 languages, and runs commands (`help`, `whoami`, `about`, `experience`, `projects`, `blog`, `contact`, `cv`, `theme`, `lang`, `music`, `live`, `github`, `clear`, `exit`). Reopen with `` ` `` or `>_`.
- **UI & extras** — dark/light theme with circular ripple reveal (View Transitions API + CSS fallback), custom dot/ring cursor and spotlight glow, animated `MD` SVG monogram, English & German (`EN`/`DE`), procedural Web Audio lo-fi background music, scroll progress bar and scroll cue, Aura-style toast notifications, ad-blocker detection toast, Buy Me a Coffee button, full-content RSS 2.0 feed for readers and importers (`/rss.xml`, also `/feed.xml` and `/feed`; German: `/rss.xml?lang=de`; rendered HTML in `content:encoded`, tags as `category`), and [Back in time](/time-machine) archive (v1–v3).
- **Live GitHub repos** — fetched from the GitHub API and cached in the database for 1 hour.

## Architecture

| Layer | Free Cloud (live) | Self-hosted / AWS |
| --- | --- | --- |
| Frontend | Angular 22 + Tailwind CSS v4 on **Cloudflare Pages** | Same bundle via **Nginx** |
| API proxy | Pages Function service binding (`pages/functions/api/[[path]].ts`) | Nginx `/api/` + WebSocket upgrade |
| Backend | TypeScript / Hono on **Cloudflare Workers** (`api/`) | Java 21 / **Quarkus 3** (`quarkus/`) |
| Database | **Cloudflare D1** (SQLite, WEUR) | **PostgreSQL 16** |
| Live room | **Durable Object** (SQLite + WebSocket Hibernation) | Quarkus WebSockets Next |
| Infrastructure | Wrangler (`api/wrangler.jsonc`, `pages/wrangler.jsonc`) | `docker-compose.yml`, Terraform (`infra/`) |

Both backends share the exact same REST + WebSocket contract, PBKDF2 hash format, seed data, and 12-test contract suite (`api/test/api.test.mjs`).

## Local development

### Cloudflare stack
```bash
# Terminal 1 — Worker API + D1 + Durable Object on :8790
cd api && npm ci && npm run dev

# Terminal 2 — Angular dev server on :4200 (proxies /api -> :8790)
cd web && npm ci && npm start
```

### Docker Compose (Angular + Quarkus + PostgreSQL)
```bash
docker compose up --build
# Open http://localhost:8080
```

### Contract tests (works against either backend)
```bash
cd api
BASE=http://localhost:8790 npm test   # Cloudflare Worker
BASE=http://localhost:8080 npm test   # Quarkus + Postgres
```

## Deployment

### Cloudflare (free tier)
```bash
cd api && npx wrangler deploy
cd ../web && npm run build
cd ../pages && ../api/node_modules/.bin/wrangler pages deploy ../web/dist/web/browser --project-name tehcman --branch main
```

First-time admin setup: set `ADMIN_EMAILS` and `ADMIN_SETUP_CODE` with `wrangler secret put` in `api/`, then register with that email on `/login` and enter the setup code.

### AWS (optional, Terraform)
Configure valid AWS credentials, push the `./web` and `./quarkus` images to the created ECR repos, and run:
```bash
cd infra
terraform init
terraform apply -var="db_password=..." -var="admin_email=..." -var="admin_setup_code=..."
```

## License

Content: [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) 2021-PRESENT © Max.
