# AlAmal Platform · منصة الأمل

A platform that connects people who lost limbs in the war with the organizations that provide prosthetics and the donors who fund them.

- **Patients** register, upload medical reports and request a prosthetic.
- **Organizations** manage their prosthetic inventory, review and fulfil patient requests, and run fundraising campaigns.
- **Donors** browse active campaigns and donate by card (Stripe).

The UI is in Arabic (RTL). Sign-in is passwordless: an email OTP or a magic link.

---

## Tech stack

| Layer    | Stack |
|----------|-------|
| Frontend | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS 4, shadcn/ui, Stripe Elements |
| Backend  | Node.js 20+, Express 5 (ES modules), Prisma 6, JWT in an HTTP-only cookie, Nodemailer (Gmail SMTP) |
| Data     | PostgreSQL (Supabase or Neon), S3-compatible object storage for files (AWS S3 or Supabase Storage) |
| Payments | Stripe Payment Intents |
| Hosting  | Vercel, as two projects: `frontend/` and `backend/` |

## Repository layout

```
al-amal-platform/
├── backend/
│   ├── api/index.js          # Vercel serverless entry: wraps the Express app
│   ├── prisma/               # schema.prisma + migrations
│   ├── public/index.html     # static landing page for the API domain
│   ├── src/
│   │   ├── app.js            # Express app: CORS, middleware, routes
│   │   ├── index.js          # local server (npm run dev / npm start)
│   │   ├── config/           # db (Prisma), mailer, S3 config
│   │   ├── routes/ → controllers/ → services/
│   │   ├── middlewares/      # JWT auth, validation, error handler
│   │   ├── validation/       # Zod schemas
│   │   └── scripts/seed.js   # sample data
│   ├── vercel.json
│   └── .env.example
└── frontend/
    ├── src/app/
    │   ├── page.tsx                  # home
    │   ├── login/  welcome/          # code or magic link, then choose a role
    │   ├── patient/                  # request form, progress
    │   ├── donor/                    # campaigns, donation dialog, my donations
    │   ├── organization/             # registration, requests, stock, campaigns
    │   └── globals.css               # the colours: the only ones Tailwind knows here
    ├── src/components/ui/            # shadcn/ui, in the colours and sizes of this app
    ├── src/components/               # Button, Field, Dialog, Table… built on it, with the Arabic text
    ├── src/lib/                      # API helpers, session, Arabic labels
    ├── next.config.ts                # redirects from the old /pages/… addresses
    └── .env.example
```

## Data model

`User` (username = email, role `PATIENT | ORGANIZATION | DONOR`, status) has one profile: `Patient`, `Organization` or `Donor`.
`Organization` owns `Prosthetic_Inventory`, `Campaigns` and the patient `Request`s it handles.
`Donor` makes `Donations` to `Campaigns`. `EmailVerifications` holds OTP codes and magic-link tokens.
The full schema is in [backend/prisma/schema.prisma](backend/prisma/schema.prisma).

## API overview

All routes are under `/api`. Browsers call them on the **frontend's** domain, and [frontend/src/middleware.ts](frontend/src/middleware.ts) passes them on to the backend. The login JWT is in the `token` cookie, which is first-party, `HttpOnly` and `SameSite=Lax`.

Everything needs a login except `health`, `otp`, `logout`, `patient/prosthetic` and `stripe/webhook`, which checks Stripe's signature instead. The guards are in [backend/src/middlewares/authorize.js](backend/src/middlewares/authorize.js): role and status come from the database, not the token, and user and organization ids come from the session, not the request. No login returns `401`; someone else's data returns `403` or `404`. An organization that isn't approved gets `403` with the code `ORGANIZATION_NOT_APPROVED` on every route that involves patients, stock or campaigns.

| Prefix | Purpose |
|--------|---------|
| `GET /api/health` | Liveness check, returns `{ "ok": true }` |
| `/api/otp` | `request`, `verify`, `magic-link`: passwordless sign-in |
| `/api/roles` | `assign-role` after first sign-in |
| `/api/logout` | Clears the auth cookie |
| `/api/patient` | Registration, file upload URL, prosthetic list, request details |
| `/api/organizations` | Registration, document upload URLs, lookup by id / user |
| `/api/prosthetics` | Inventory create / update / delete, granted and recent items |
| `/api/requests` | Recent requests, update request status |
| `/api/campaigns` | Campaign CRUD, image upload URL, recent / active campaigns |
| `/api/donor` | Onboarding form, campaign feed, create payment, my donations |
| `POST /api/stripe/webhook` | Called by Stripe. Records a donation once its payment succeeds |

File uploads use pre-signed S3 URLs: the backend signs, and the browser uploads straight to the bucket. Only PDF, JPEG and PNG up to 10 MB are accepted. The backend checks the stored file before it saves the key.

## Approving organizations

A new organization is `PENDING` and sees no patients until you approve it. There is no approval page or API route: you run a script on your own computer, with the production `DATABASE_URL` set in that terminal only.

```bash
cd backend
npm run org -- list              # every organization and its state
npm run org -- documents 12      # links to its certificates, valid for 5 minutes
npm run org -- approve 12        # asks you to type yes
npm run org -- reject 12         # also withdraws an earlier approval
```

Check the documents and call the organization on a number you found yourself before you approve it. `documents` also needs the storage variables.

---

## Running with Docker

You need Docker only. This starts Postgres, the API, the frontend, a local mail inbox and S3-compatible storage, and applies the database migrations:

```bash
docker compose up --build --watch
```

| What | Address |
|------|---------|
| App | http://localhost:3000 |
| API | http://localhost:5050/api/health |
| Emails (login codes and magic links) | http://localhost:8025 |
| Postgres | `localhost:55432`, user, password and database all `alamal` |

Any email address works at sign-in, because every email goes to the local inbox. With `--watch`, edits under `src/` reload straight away, and changes to dependencies or the Prisma folder rebuild the image.

```bash
docker compose exec backend npm run seed   # sample data; sign in as org2@gmail.com. Run it once
docker compose down                        # stop, keep the data
docker compose down -v                     # stop and delete the data
```

### Fake donations

Test donations, campaign totals and refunds without Stripe keys or a connection. The script sends the API the same signed events that Stripe would:

```bash
docker compose exec backend npm run fake-donation -- list            # campaigns, and the fake donations so far
docker compose exec backend npm run fake-donation -- pay 1 50        # $50 to campaign 1
docker compose exec backend npm run fake-donation -- refund 3 20     # $20 of donation 3; leave out 20 to refund the rest
```

- You need an active campaign from an approved organization. The `seed` command above creates one.
- Donations come from `donor@example.com`, created on first use. Sign in with that address to see them under «تبرعاتي», or add another registered donor's email after the amount.
- Without Docker, run `npm run fake-donation -- …` in `backend/` while the API is running. `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` must be set, but any value works.
- It refuses to run with `NODE_ENV=production` or a database that isn't on this machine.
- It skips the card form and `create-payment`. Test those with Stripe test keys, as below.

### Card payments

The card form needs Stripe test keys:

1. `cp .env.example .env` and fill in the two API keys.
2. Run `docker compose run --rm stripe listen --print-secret` and set the result as `STRIPE_WEBHOOK_SECRET`.
3. Start with `docker compose --profile stripe up --build --watch`.

To change a port, set it in `.env`.

## Running without Docker

**You need** Node.js 20+, a PostgreSQL database, and (for the full flow) a Gmail app password, Stripe test keys and an S3 bucket.

### 1. Backend

```bash
cd backend
cp .env.example .env          # then fill in the values (see the table below)
npm install                   # also runs `prisma generate`
npx prisma migrate deploy     # create the tables
npm run seed                  # optional: sample data
npm run dev                   # http://localhost:5000
```

Check it: `curl http://localhost:5000/api/health`.

### 2. Frontend

```bash
cd frontend
cp .env.example .env.local    # set API_ORIGIN=http://localhost:5000
npm install
npm run dev                   # http://localhost:3000
```

The browser calls the API through the frontend, so no CORS setup is needed.

### Environment variables

**Backend** (`backend/.env`):

| Variable | Required | Notes |
|----------|----------|-------|
| `DATABASE_URL` | yes | Pooled Postgres URL (e.g. Supabase port 6543 with `?pgbouncer=true`) |
| `DIRECT_URL` | yes | Direct Postgres URL (port 5432), used by migrations |
| `JWT_SECRET` | yes | Long random string |
| `CORS_ORIGINS` | prod | Comma-separated allowed origins, e.g. `https://your-frontend.example.com` |
| `FRONTEND_BASE_URL` | yes | Used to build magic-link URLs in emails |
| `PROXY_SECRET` | prod | Long random string, the same in both projects. Without it, all visitors share one rate limit |
| `EMAIL_USER`, `EMAIL_PASS` | yes | Gmail address + 16-character app password |
| `SMTP_HOST`, `SMTP_PORT` | no | Default to Gmail, `smtp.gmail.com:587` |
| `STRIPE_SECRET_KEY` | payments | `sk_test_…` / `sk_live_…`. Without it, only payment routes fail |
| `STRIPE_WEBHOOK_SECRET` | payments | `whsec_…`. Without it, donors are charged but no donation is recorded |
| `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `S3_BUCKET_NAME` | uploads | Storage credentials |
| `S3_ENDPOINT` | no | Set only for S3-compatible storage such as Supabase; leave empty for AWS |
| `NODE_ENV` | prod | Set to `production`, so cookies are `Secure` and localhost is not allowed by CORS |
| `PORT` | no | Local port, default `5000` |

**Frontend** (`frontend/.env.local`):

| Variable | Notes |
|----------|-------|
| `API_ORIGIN` | Backend base URL, no trailing slash. Used by the Next.js server only |
| `PROXY_SECRET` | The same value as in the backend |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | `pk_test_…` / `pk_live_…` |

These values are fixed at build time. Redeploy the frontend after you change them.

### Donations

Donations are recorded only by the Stripe webhook, never by the browser. Refunds made in Stripe lower the campaign total the same way. To test this without Stripe, see [Fake donations](#fake-donations). To receive real test events locally, run the [Stripe CLI](https://docs.stripe.com/stripe-cli) and put the `whsec_…` secret it prints in `STRIPE_WEBHOOK_SECRET`:

```bash
stripe listen --events payment_intent.succeeded,charge.refunded --forward-to localhost:5000/api/stripe/webhook
```

### Tests

The backend tests need a disposable Postgres database, because they write to it:

```bash
cd backend
docker run -d --rm --name alamal-test -e POSTGRES_PASSWORD=pw -p 5433:5432 postgres:16-alpine
export TEST_DATABASE_URL=postgresql://postgres:pw@localhost:5433/postgres
DATABASE_URL=$TEST_DATABASE_URL DIRECT_URL=$TEST_DATABASE_URL npx prisma migrate deploy
npm test
```

---

## Deploying to Vercel

The repo is a monorepo, so it is deployed as **two Vercel projects** connected to the same GitHub repo. Each project uses a different **Root Directory**.

### Backend project

1. Vercel → **Add New → Project** → import `al-amal-platform`.
2. **Root Directory:** `backend`. **Framework Preset:** Other.
   Leave the build settings alone: [backend/vercel.json](backend/vercel.json) runs `prisma generate`, serves `public/` and routes `/api/*` to the serverless function in `api/index.js`.
3. **Environment Variables:** add every backend variable from the table above, including `NODE_ENV=production`, and set `CORS_ORIGINS` / `FRONTEND_BASE_URL` to the frontend's URL.
4. Deploy, then check: `https://<backend-domain>/api/health` should return `{"ok":true}`.
5. Apply migrations to the production database from your machine (Vercel does not run them):
   ```bash
   cd backend
   DATABASE_URL="<prod pooled url>" DIRECT_URL="<prod direct url>" npx prisma migrate deploy
   ```

6. In the Stripe dashboard, add a webhook endpoint for `https://<backend-domain>/api/stripe/webhook` with the `payment_intent.succeeded` and `charge.refunded` events. Use the backend's own domain here, not the frontend's. Set its signing secret as `STRIPE_WEBHOOK_SECRET` and redeploy.

### Frontend project

1. **Add New → Project** → import the same repo again.
2. **Root Directory:** `frontend`. **Framework Preset:** Next.js (detected automatically).
3. **Environment Variables:** `API_ORIGIN=https://<backend-domain>`, `PROXY_SECRET` and `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`.
4. Deploy.

### Wire the two together

- Backend `CORS_ORIGINS` and `FRONTEND_BASE_URL` = frontend URL. Redeploy the backend after you change them.
- Frontend `API_ORIGIN` = backend URL, and the same `PROXY_SECRET` in both projects. Redeploy the frontend after you change it.
- The auth cookie is `Secure`, so the frontend must be served over HTTPS. Vercel does this by default.

### Deployment protection

Preview deployments (`*-<hash>-<team>.vercel.app`) sit behind Vercel Authentication by default. Use the production domains (e.g. `al-amal-platform.vercel.app`) for public testing, or turn protection off under **Settings → Deployment Protection**.

### Troubleshooting

| Symptom | Likely cause |
|---------|--------------|
| `500 FUNCTION_INVOCATION_FAILED` on every `/api` route | The function crashed at startup. Open **Logs** on the backend project. Check for missing environment variables and that `prisma generate` ran |
| `Origin … not allowed by CORS` | The frontend URL is missing from `CORS_ORIGINS` |
| Signed in, but the next request says `token missing` | The frontend is served over HTTP, or something calls the backend's domain directly instead of `/api` on the frontend |
| Many visitors get `429` at the same time | `PROXY_SECRET` is missing, or not the same in both projects |
| An organization sees "طلبكم قيد المراجعة" | It isn't approved yet. See [Approving organizations](#approving-organizations) |
| Magic link points to localhost | `FRONTEND_BASE_URL` is not set on the backend |
| Payments succeed but no donation appears | The Stripe webhook is missing or its secret is wrong. Check failed deliveries in the Stripe dashboard. Resend them once it is fixed: repeats are not counted twice |
| `relation "…" does not exist` | Migrations were never applied to the production database |

---

## Scripts

| Where | Command | What it does |
|-------|---------|--------------|
| backend | `npm run dev` | Express with nodemon on `PORT` (5000) |
| backend | `npm start` | Express without reload |
| backend | `npm test` | API tests, needs `TEST_DATABASE_URL` |
| backend | `npm run seed` | Insert sample data |
| backend | `npm run org -- list` | List, approve and reject organizations |
| backend | `npm run fake-donation -- list` | Fake donations and refunds, for local testing only |
| backend | `npx prisma studio` | Browse the database |
| frontend | `npm run dev` | Next.js dev server on 3000 |
| frontend | `npm run build` | Production build (type-check + lint) |
| frontend | `npm run lint` | ESLint |
