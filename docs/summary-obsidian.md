---
title: tehcman — Personal Website & CMS
aliases:
  - tehcman.pages.dev
  - tehcman v3
  - Personal Website
tags:
  - project/tehcman
  - status/live
  - angular
  - tailwind
  - cloudflare
  - quarkus
  - postgresql
  - docker
  - terraform
  - aws
status: live
created: 2026-12-07
updated: 2026-12-07
url: https://tehcman.pages.dev
repo: https://github.com/tehcmanmax/tehcman
commit: bb2f529
cost_chf_monthly: 0
license: CC BY-NC-SA 4.0
---

# tehcman — Personal Website & CMS

> [!summary] Live Production Overview
> - **Live URL:** https://tehcman.pages.dev (`CHF 0 / mo`, Cloudflare free tier)
> - **GitHub:** https://github.com/tehcmanmax/tehcman (`main` @ `bb2f529`)
> - **Cloudflare D1:** `tehcman` (`WEUR`, `58188de0-b450-49c7-acd5-4d844e491d13`)
> - **Local Path:** `/Users/disabled/15 Projects/1 AI Access/Development/Professional websites/tehcman`
> - **Tests:** `11/11` Cloudflare Worker · `11/11` Quarkus + PostgreSQL 16
> - **Bundle:** `445 kB` raw / `113 kB` gzipped (`−38%` after removing PrimeNG v22)

## Next Actions

> [!todo] First-Time Setup
> - [ ] Sign up at https://tehcman.pages.dev/login with `tehcmanmax@gmail.com` and your one-time `ADMIN_SETUP_CODE` (saved in chat, omitted from this note)
> - [ ] Rotate `ADMIN_SETUP_CODE` via `cd api && npx wrangler secret put ADMIN_SETUP_CODE`
> - [ ] Upload your CV PDF in `/admin` (Overview tab)
> - [ ] *(Optional)* Connect custom domain `tehcman.com` in Cloudflare Pages
> - [ ] *(Optional)* Add a read-only `GITHUB_TOKEN` Worker secret for edge caching

## Architecture

```mermaid
flowchart LR
  U[Browser] --> P[Cloudflare Pages<br/>Angular 22 + Tailwind]
  P --> F[Pages Function<br/>/api/* proxy]
  F --> W[Hono Worker<br/>tehcman-api]
  W --> D[(D1 SQLite<br/>WEUR)]
  W --> DO[Durable Object<br/>Lobby WS]

  U2[Browser] --> N[Nginx<br/>Angular + Proxy]
  N --> Q[Quarkus 3.15<br/>Java 21]
  Q --> PG[(PostgreSQL 16)]
  Q --> WS[WebSockets Next<br/>OpenConnections]
```

| Layer | Cloudflare (Live · Free) | Docker / AWS Twin |
| --- | --- | --- |
| Frontend | [[Angular]] 22 + [[Tailwind CSS]] v4 on Pages | Same bundle via [[Nginx]] |
| API Proxy | `pages/functions/api/[[path]].ts` | `web/nginx.conf` |
| Backend | TypeScript / Hono Worker (`api/`) | Java 21 / [[Quarkus]] 3.15 (`quarkus/`) |
| Database | [[Cloudflare D1]] (SQLite) | [[PostgreSQL]] 16 |
| Live Room | Durable Object (`Lobby`, Hibernation) | WebSockets Next |
| Cron | `23 4 * * *` | `@Scheduled` `0 23 4 * * ?` |
| IaC | Wrangler (`*.jsonc`) | `docker-compose.yml` + [[Terraform]] (`infra/`) |

## Delivered Features

### CMS & Content
- [x] Admin CMS (`/admin`): profile settings, 7 section kinds, bilingual posts, comment moderation, DM inbox, contact inbox, users, live chat moderation, CV PDF upload
- [x] Blog (`/blog`, `/blog/:slug`) with live Markdown preview, tags, reading time, and unique view counter
- [x] All `tehcman.com` sections: About, Experience, Education, Skills, 5-bar Languages, Certificates, Beyond code, Projects, Contact
- [x] Time Machine (`/time-machine`): v1 (2022) – v3 (2026) with 4 cropped WordPress screenshots + lightbox
- [x] Live GitHub repos (server D1 cache + client fallback, 8 repos live)
- [x] RSS 2.0 feed (`/api/rss.xml`)

### Auth & Community
- [x] Accounts: `PBKDF2-SHA256` (100k iter), `HttpOnly` `SameSite=Lax` cookie `sid`
- [x] Threaded comments (guestbook on `/` + per-post on `/blog/:slug`): members publish immediately, guests queue for moderation, honeypot spam trap
- [x] Private direct messages (`/account` ↔ `/admin#inbox`)
- [x] Contact form → `/admin#contacts`
- [x] GDPR / nDSG JSON export & self-service account deletion

### Interactive UX & Security
- [x] Live room (`/api/live`): same-page visitor cursors + public rate-limited chat
- [x] Dark / light theme with circular ripple reveal (View Transitions API + CSS fallback)
- [x] Interactive terminal intro (`System.out.println(greetings);`, 6 languages, CLI commands, `` ` `` shortcut)
- [x] Custom cursor (dot + spring ring + spotlight glow) with toggle
- [x] Animated `MD` SVG monogram (self-draw + hover redraw)
- [x] English & German (`EN` / `DE`) auto-detect + switcher
- [x] Scroll progress bar + frosted `SCROLL` pill
- [x] Web Audio procedural lo-fi background music (72 BPM, no external files)
- [x] Aura-style toast notifications (auto-dismiss + pause on hover)
- [x] Ad-block detection toast + Buy Me a Coffee button
- [x] Strict CSP (`script-src 'self'`), CSRF `Origin` checks, IP/account rate limits
- [x] Concise, filler-free copy + `CC BY-NC-SA 4.0` footer license

## Decisions & Caveats

> [!warning] PrimeNG v22 License Watermark
> `primeng@22.1.6` requires a PrimeUI license key (even for its free Community License) and rendered a red *"Invalid PrimeUI License"* badge over the live-chat pill. Replaced with a zero-dependency Aura-style toast component (`web/src/app/ui/toast.ts`) — drops initial bundle from `722 kB` to `445 kB` raw (`163 kB` → `113 kB` transfer).

> [!tip] GitHub API Fallback
> Shared Cloudflare Workers egress IPs hit GitHub's unauthenticated rate limit. `api/src/index.ts` now supports an optional `GITHUB_TOKEN` secret with 6 h caching, and `web/src/app/pages/home.ts` falls back cleanly to fetching `api.github.com` in the browser when the server cache is empty.

> [!note] Docker Hub Pull & AWS
> `docker compose up --build` hung fetching uncached base images from Docker Hub; Quarkus was verified directly against cached `postgres:16-alpine` (`11/11` passed), along with `docker compose config` and `nginx -t`. Terraform (`infra/`) targets `eu-central-2` (Zürich) once AWS credentials are added.

## Commands

> [!info]- Local Dev, Deploy & Tests
> ```bash
> # Local Cloudflare dev
> cd api && npm run dev      # :8790
> cd web && npm start        # :4200
>
> # Docker Compose (Quarkus + Postgres + Nginx)
> docker compose up --build  # :8080
>
> # Contract tests (either backend)
> cd api && BASE=http://localhost:8790 npm test
> cd api && BASE=http://localhost:8080 npm test
>
> # Deploy Cloudflare
> cd api && npx wrangler deploy
> cd ../web && npm run build
> cd ../pages && ../api/node_modules/.bin/wrangler pages deploy ../web/dist/web/browser --project-name tehcman --branch main
>
> # AWS Terraform
> cd infra && terraform init
> terraform apply -var="db_password=..." -var="admin_email=..." -var="admin_setup_code=..."
> ```

> [!info]- Folder & Route Map
> - `web/` — Angular 22 + Tailwind v4 frontend, `nginx.conf`, `Dockerfile`
> - `api/` — Cloudflare Worker (Hono), D1 schema/seed, Durable Object `Lobby`, `test/api.test.mjs`
> - `pages/` — Pages config + `/api/*` service-binding proxy
> - `quarkus/` — Java 21 / Quarkus 3.15 + PostgreSQL twin + `Dockerfile`
> - `infra/` — AWS Terraform (`main.tf`, `variables.tf`, `outputs.tf`)
> - `docs/` — `summary.html`, `summary-notion.md`, `summary-obsidian.md`
>
> **Routes:** `/` · `/blog` · `/blog/:slug` · `/login` · `/account` · `/admin` · `/time-machine` · `/privacy`

## Related
- [[MatchRent]] — sister project on the same free Cloudflare stack
- `CC BY-NC-SA 4.0 2021–PRESENT © Max`
