# Elevate+ Admin Portal

Admin portal for Elevate+, the online tutor discovery and booking marketplace
for Myanmar. Live at https://elevate-plus.vercel.app.

## What it is

A React single-page app with Vercel serverless functions. It signs in with the
Elevate+ founder account (Supabase Auth) and reads live data from the Elevate+
Supabase project (nuspqgchteggiwhjszir, Singapore) through Row Level Security.

Tabs:

- **Health**: live status of the five Elevate+ production routes, run on the
  server, plus Supabase reachability and readable row counts per table.
- **KPIs**: total users by role, published tutors, bookings by status,
  subscription revenue in MMK, MRR estimate (labeled as an estimate, with its
  formula), verification queue, unread contact messages. Every KPI shows its
  source table and read time.
- **Income**: subscription payments and lesson bookings with type and month
  filters, search, sorting, and CSV export. Bookings are never counted as
  platform income.
- **Outcome**: refunded and cancelled bookings, expired subscriptions, and
  manual expense rows, with totals, monthly grouping, and net (income minus
  outcome) with the formula shown.
- **Controls**: verification queue decisions, payment verify and reject, user
  suspend and reactivate, plan price edits, announcements, contact messages,
  reports, and review moderation. Every write asks for confirmation first and
  is recorded in the change log and the Supabase audit log.

## Password gate

The portal opens with a password gate. The password is checked server-side
by `api/gate.ts` against the `ADMIN_PORTAL_PASSWORD` environment variable
(timing-safe comparison). On success the server sets an httpOnly signed cookie
valid for 12 hours. The health endpoint (`api/health.ts`) also requires that
cookie. The gate password is never written in code, never committed, and never
stored in the browser.

After the gate, the founder still signs in with the Elevate+ Supabase account
to see any admin data. The gate alone opens nothing.

## Environment variables

Set these in the Vercel dashboard (Project Settings, Environment Variables,
Production scope):

| Variable | Value |
| --- | --- |
| `VITE_SUPABASE_URL` | Supabase project URL, `https://nuspqgchteggiwhjszir.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | Supabase anon public key (public by design; RLS still applies) |
| `ADMIN_PORTAL_PASSWORD` | The admin portal password. Set this yourself, never commit it. |

### Setting ADMIN_PORTAL_PASSWORD

1. Open the Vercel dashboard, project `elevate-admin-portal`.
2. Go to Settings, Environment Variables.
3. Add key `ADMIN_PORTAL_PASSWORD`, value your chosen password.
4. Scope: Production. Save, then redeploy the project (Deployments, latest
   deployment, Redeploy) so the new value reaches the server functions.
5. Open the portal URL. The gate form appears. Enter the password once.

If the variable is not set, the portal shows a clear "password is not set
yet" message and stays closed.

## Honest limits

- The in-portal change log is stored on the admin's device only
  (localStorage). The site's own Supabase audit log still records every admin
  action server-side.
- Manual expense rows are stored on the admin's device only until migration
  `006_admin_expenses.sql` is applied to the live Elevate+ database.
- The static app shell is public, as with any single-page app. No admin data
  loads before the gate passes and the founder signs in; the health endpoint
  also refuses requests without the gate cookie.
- The KBZPay receiving account is still missing from the Elevate+ code, so no
  payment form can show where to send money. This portal cannot fix that.

## Local development

```bash
npm install
cp .env.example .env.local   # fill in the real values, never commit this file
ADMIN_PORTAL_PASSWORD=your-test-password npm run dev
```

Build and typecheck with `npm run build`. Deploy with `vercel --prod` or by
connecting this repo to Vercel (see below).

## GitHub and Vercel

- GitHub repo: https://github.com/VincentHenry21/elevate-admin-portal
- Vercel project: `elevate-admin-portal` (team NXT Deployment), connected to
  the GitHub repo so pushes to `main` deploy automatically.
- The Elevate+ site itself lives in a separate project, `elevate-plus`, and is
  not touched by this repo.
