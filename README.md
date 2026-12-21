# RoomTab

Offline-first apartment expense sharing PWA (iPhone & Android) built on **Cloudflare Workers + D1**, with **MMK** as the default currency and a **Myanmar Payday Countdown & weekday public holidays** sub-feature.

## Features
- **Apartment Share (Main):** Record shared expenses (`MMK` default, plus `THB`, `SGD`, `USD`), split equally / custom / by shares, subset selection, instant net balances, and minimum-transfer **Who Pays Whom** simplification with full or partial payment recording.
- **Offline-First Sync:** Works 100% offline via IndexedDB + operation outbox; automatically uploads pending changes and refreshes from Cloudflare D1 when back online.
- **Payday & Myanmar Holidays (Sub-feature):** `Asia/Yangon` countdown with default **Shift Backward** rule, configurable payday day (`1–31` or last day of month), automatic Google Calendar Myanmar ICS sync cached in D1, and a Mon–Fri weekday holiday list.

## Local Development

```bash
npm install
npm run db:migrate:local
npm run build
npm run dev:worker
```

Open `http://localhost:8787`. For live Vite HMR with `/api` proxied to the Worker, run `npm run dev:worker` in one terminal and `npm run dev` in another.

## GitHub Actions Auto-Deploy to Cloudflare

Pushes to `main` automatically run typecheck, unit tests, PWA build, remote D1 migrations, and Cloudflare Workers deployment via `.github/workflows/deploy.yml`.

Add these two **Repository Secrets** on GitHub (**Settings → Secrets and variables → Actions**):

| Secret | Value |
| :--- | :--- |
| `CLOUDFLARE_ACCOUNT_ID` | Your Cloudflare Account ID |
| `CLOUDFLARE_API_TOKEN` | Cloudflare API Token with **Workers Scripts: Edit**, **D1: Edit**, and **Account Settings: Read** |

*(Never commit API tokens to source control.)*
