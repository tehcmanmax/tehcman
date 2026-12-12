# tehcman — Personal Website & CMS

> 💡 **Live at [tehcman.pages.dev](https://tehcman.pages.dev) · CHF 0 / month**
> Repository: [github.com/tehcmanmax/tehcman](https://github.com/tehcmanmax/tehcman) (`main` · commit `bd34cb2`)
> Updated: December 7, 2026 · License: `CC BY-NC-SA 4.0 2021–PRESENT © Max`

---

## Snapshot

| Metric | Value |
| --- | --- |
| Live URL | https://tehcman.pages.dev |
| Admin CMS | https://tehcman.pages.dev/admin |
| GitHub Repo | https://github.com/tehcmanmax/tehcman |
| Monthly Cost | **CHF 0** (Cloudflare Free Tier) |
| Database (Cloud) | Cloudflare D1 (`tehcman`, region `WEUR`, ID `58188de0-b450-49c7-acd5-4d844e491d13`) |
| Realtime Room | Cloudflare Durable Object (`Lobby`, WebSocket Hibernation) |
| Worker Secrets | `ADMIN_EMAILS` only (`ADMIN_SETUP_CODE` deleted after admin signup) |
| Local / AWS Twin | Quarkus 3.15.3 (Java 21) + PostgreSQL 16 + Nginx + Terraform (`eu-central-2`) |
| API Contract Tests | **11/11** Cloudflare Worker · **11/11** Quarkus + PostgreSQL |
| Initial Bundle Size | **450 kB** raw / **114 kB** gzipped (down from 722 kB / 163 kB) |

---

## Status & Remaining Tasks

- [x] Website & CMS deployed free on Cloudflare (`tehcman.pages.dev`)
- [x] Admin account created (`tehcmanmax@gmail.com`)
- [x] One-time `ADMIN_SETUP_CODE` secret deleted from Cloudflare Worker
- [x] Full name replaced with **Max** across code, metadata, `og.png`, CV filename (`Max-CV.pdf`), RSS, and rewritten Git history
- [x] Broken `404` placeholder Buy Me a Coffee link removed
- [x] CMS-driven crypto tip jar modal added (`BTC`, `ETH/EVM`, `SOL`)
- [ ] Add public **crypto receiving address(es)** in `/admin` → **Site content** *(use fresh dedicated tip addresses; never enter private keys)*
- [ ] *(Optional)* Create a card/bank tip page ([Buy Me a Coffee](https://buymeacoffee.com), [Ko-fi](https://ko-fi.com) with Stripe, or [GitHub Sponsors](https://github.com/sponsors)) and paste the URL into **Buy-me-a-coffee URL**
- [ ] *(Optional)* Upload CV PDF in `/admin` → **Overview**
- [ ] *(Optional)* Make `tehcmanmax/tehcman` private on GitHub (and remove the `Code` link on the `tehcman.pages.dev` project card)
- [ ] *(Optional)* Connect custom domain `tehcman.com` in Cloudflare Pages
- [ ] *(Optional)* Review older `/time-machine` screenshots (`v1-hero.jpg`, `v1-about.jpg`), LinkedIn URL, and `MD` logo initials for privacy

---

## Delivered Features

### CMS & Content
- [x] Admin CMS (`/admin`): profile settings, 7 section types (`experience`, `education`, `project`, `skill`, `language`, `cert`, `beyond`), bilingual posts, comment moderation, DM inbox, contact inbox, users, live chat moderation, and PDF CV upload
- [x] Bilingual Markdown blog (`/blog`, `/blog/:slug`) with live preview, reading time, tags, and unique view counter
- [x] Original `tehcman.com` sections: About, Experience, Education, Skills, 5-bar Languages, Certificates, Beyond code, Projects, Contact
- [x] Back in time archive (`/time-machine`): v1 (2022) – v3 (2026) with 4 screenshots and lightbox
- [x] Live GitHub repositories feed (6 h server cache + browser-side fallback)
- [x] Valid RSS 2.0 feed (`/api/rss.xml`)

### Accounts, Comments & Messaging
- [x] User accounts (`PBKDF2-SHA256`, `HttpOnly` `SameSite=Lax` cookie `sid`)
- [x] Threaded comments (1 reply level) for home guestbook and blog posts
- [x] Signed-in users publish comments immediately; guest comments queue for review (+ honeypot)
- [x] Private direct messages (`/account` ↔ `/admin#inbox`)
- [x] Guest contact form → `/admin#contacts`
- [x] GDPR / nDSG JSON data export (`/api/account/export`) and self-service account deletion

### Interactive UX & Extras
- [x] Live room (`/api/live`): real-time peer cursors on the same page + public rate-limited chat
- [x] Dark / light theme toggle with circular ripple reveal (View Transitions API + CSS fallback)
- [x] Interactive terminal intro (`System.out.println(greetings);`, 6 languages, CLI commands, reopen with `` ` `` or `>_`)
- [x] Custom cursor (dot + spring ring) + soft radial spotlight glow + on/off toggle
- [x] Animated `MD` SVG monogram (stroke self-draw, blinking caret, hover redraw)
- [x] English & German (`EN` / `DE`) with browser auto-detection and localized CMS fields
- [x] Scroll progress bar + frosted `SCROLL` pill
- [x] Chill lo-fi background music generated via Web Audio API (no external audio files)
- [x] Aura-style toast notifications (auto-dismiss, pause on hover, zero license watermark)
- [x] Ad-blocker detection with friendly toast
- [x] Donations: crypto tip jar modal (`BTC`, `ETH/EVM`, `SOL` one-click copy) + optional Buy Me a Coffee URL
- [x] Strict CSP (`script-src 'self'`), CSRF `Origin` checks, rate limits
- [x] Concise copy & `CC BY-NC-SA 4.0 2021–PRESENT © Max` footer license

---

## Architecture

| Layer | Free Cloud (Live) | Self-Hosted / AWS Twin |
| --- | --- | --- |
| Frontend | Angular 22 + Tailwind CSS v4 on **Cloudflare Pages** | Same bundle served by **Nginx** |
| Same-Origin Proxy | `pages/functions/api/[[path]].ts` (service binding) | `web/nginx.conf` (`/api/` + WS upgrade) |
| Backend API | TypeScript / Hono on **Cloudflare Workers** (`api/`) | Java 21 / **Quarkus 3.15** (`quarkus/`) |
| Database | **Cloudflare D1** (SQLite, auto-migrated) | **PostgreSQL 16** (JDBC, auto-migrated) |
| Realtime Lobby | **Durable Object** (`Lobby`, Hibernation API) | **Quarkus WebSockets Next** (`OpenConnections`) |
| Housekeeping | Worker cron (`23 4 * * *`) | Quarkus `@Scheduled` (`0 23 4 * * ?`) |
| Infrastructure | Wrangler (`api/wrangler.jsonc`, `pages/wrangler.jsonc`) | `docker-compose.yml` + Terraform (`infra/`) |

---

## Key Decisions & Notes

> ⚠️ **PrimeNG v22 License Badge**
> `primeng@22.1.6` requires a PrimeUI license key (even for its free Community License) and displayed a red *"Invalid PrimeUI License"* badge over the live-chat pill. Replaced with a zero-dependency Aura-style toast component (`web/src/app/ui/toast.ts`), cutting initial bundle size from `722 kB` to `450 kB`.

> ℹ️ **GitHub API Rate Limits**
> Cloudflare's shared egress IPs hit GitHub's unauthenticated rate limit. Added optional `GITHUB_TOKEN` Worker secret support, 6 h D1 caching, and a browser-side fallback to `https://api.github.com`.

> ℹ️ **Docker Hub Pull**
> Local `docker compose up --build` stalled fetching uncached base images from Docker Hub; Quarkus passed all `11/11` contract tests directly against locally cached `postgres:16-alpine`, alongside `docker compose config` and `nginx -t`.

> 🔒 **Privacy & Security**
> - `ADMIN_SETUP_CODE` has been deleted after claiming your admin account; login now uses only your email and password.
> - No secrets or full legal names are stored in this document or on `main`.
> - Git history on `main` was rewritten to purge earlier full-name text (making the repo private also hides any GitHub-cached old objects).

---

## Commands Reference

<details>
<summary>Local development (Cloudflare stack)</summary>

```bash
# Terminal 1 — Worker API + D1 + Durable Object on :8790
cd api && npm run dev

# Terminal 2 — Angular dev server on :4200 (proxies /api -> :8790)
cd web && npm start
```

</details>

<details>
<summary>Deploy updates to Cloudflare</summary>

```bash
cd api && npx wrangler deploy
cd ../web && npm run build
cd ../pages && ../api/node_modules/.bin/wrangler pages deploy ../web/dist/web/browser --project-name tehcman --branch main
```

</details>

<details>
<summary>Docker Compose (Angular + Quarkus + PostgreSQL)</summary>

```bash
docker compose up --build
# Open http://localhost:8080
```

</details>

<details>
<summary>Run API contract tests</summary>

```bash
cd api
BASE=http://localhost:8790 npm test   # Cloudflare Worker
BASE=http://localhost:8080 npm test   # Quarkus + Postgres
```

</details>

<details>
<summary>Optional: make GitHub repo private</summary>

```bash
gh repo edit tehcmanmax/tehcman --visibility private --accept-visibility-change-consequences
```

</details>

<details>
<summary>Optional: AWS deployment (Terraform)</summary>

```bash
cd infra
terraform init
terraform apply -var="db_password=..." -var="admin_email=..." -var="admin_setup_code=..."
```

</details>

<details>
<summary>Routes &amp; folder layout</summary>

**Pages:** `/`, `/blog`, `/blog/:slug`, `/login`, `/account`, `/admin`, `/time-machine`, `/privacy`

- `web/` — Angular 22 + Tailwind v4 frontend, Nginx config, Dockerfile
- `api/` — Cloudflare Worker (Hono), D1 schema/seed, Durable Object lobby, tests
- `pages/` — Cloudflare Pages config + `/api/*` service-binding proxy
- `quarkus/` — Java 21 / Quarkus 3.15 + PostgreSQL twin + Dockerfile
- `infra/` — AWS Terraform (`ECR`, `ECS Fargate`, `RDS PostgreSQL`, `ALB`, `Secrets Manager`)
- `docs/` — Exportable HTML, Notion, and Obsidian summaries

</details>
