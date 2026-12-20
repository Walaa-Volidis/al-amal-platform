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
| Frontend | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS 4, react-hook-form + Zod, Stripe Elements |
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
    │   ├── page.tsx                  # landing page
    │   ├── pages/auth/               # login (OTP), magic link, choose role
    │   ├── pages/forms/              # patient / organization / donor onboarding
    │   ├── pages/dashboards/         # patient, donor, organization dashboards
    │   ├── components/  hooks/  validation/
    ├── src/lib/api.ts                # API_BASE + fetch helpers
    └── .env.example
```

## Data model

`User` (username = email, role `PATIENT | ORGANIZATION | DONOR`, status) has one profile: `Patient`, `Organization` or `Donor`.
`Organization` owns `Prosthetic_Inventory`, `Campaigns` and the patient `Request`s it handles.
`Donor` makes `Donations` to `Campaigns`. `EmailVerifications` holds OTP codes and magic-link tokens.
The full schema is in [backend/prisma/schema.prisma](backend/prisma/schema.prisma).

## API overview

All routes are under `/api`. Authenticated routes read the JWT from the `token` cookie.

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
| `/api/donor` | Onboarding form, campaign feed, create payment, confirm donation, my donations |

File uploads use pre-signed S3 URLs: the backend signs, and the browser uploads straight to the bucket.

---

## Running locally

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
cp .env.example .env.local    # set NEXT_PUBLIC_API_URL=http://localhost:5000
npm install
npm run dev                   # http://localhost:3000
```

The backend always allows `http://localhost:*` origins, so no CORS setup is needed locally.

### Environment variables

**Backend** (`backend/.env`):

| Variable | Required | Notes |
|----------|----------|-------|
| `DATABASE_URL` | yes | Pooled Postgres URL (e.g. Supabase port 6543 with `?pgbouncer=true`) |
| `DIRECT_URL` | yes | Direct Postgres URL (port 5432), used by migrations |
| `JWT_SECRET` | yes | Long random string |
| `CORS_ORIGINS` | prod | Comma-separated allowed origins, e.g. `https://al-amal-frontend.vercel.app` |
| `FRONTEND_BASE_URL` | yes | Used to build magic-link URLs in emails |
| `EMAIL_USER`, `EMAIL_PASS` | yes | Gmail address + 16-character app password |
| `STRIPE_SECRET_KEY` | payments | `sk_test_…` / `sk_live_…`. Without it, only payment routes fail |
| `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `S3_BUCKET_NAME` | uploads | Storage credentials |
| `S3_ENDPOINT` | no | Set only for S3-compatible storage such as Supabase; leave empty for AWS |
| `NODE_ENV` | prod | Set to `production`, so cookies are `Secure; SameSite=None` (needed across domains) |
| `PORT` | no | Local port, default `5000` |

**Frontend** (`frontend/.env.local`):

| Variable | Notes |
|----------|-------|
| `NEXT_PUBLIC_API_URL` | Backend base URL, no trailing slash |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | `pk_test_…` / `pk_live_…` |

`NEXT_PUBLIC_*` values are baked in at build time. Redeploy the frontend after you change them.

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

### Frontend project

1. **Add New → Project** → import the same repo again.
2. **Root Directory:** `frontend`. **Framework Preset:** Next.js (detected automatically).
3. **Environment Variables:** `NEXT_PUBLIC_API_URL=https://<backend-domain>` and `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`.
4. Deploy.

### Wire the two together

- Backend `CORS_ORIGINS` and `FRONTEND_BASE_URL` = frontend URL. Redeploy the backend after you change them.
- Frontend `NEXT_PUBLIC_API_URL` = backend URL. Redeploy the frontend after you change it.
- The auth cookie is cross-site (`SameSite=None; Secure`), so both sites must be served over HTTPS. Vercel does this by default.

### Deployment protection

Preview deployments (`*-<hash>-<team>.vercel.app`) sit behind Vercel Authentication by default. Use the production domains (e.g. `al-amal-platform.vercel.app`) for public testing, or turn protection off under **Settings → Deployment Protection**.

### Troubleshooting

| Symptom | Likely cause |
|---------|--------------|
| `500 FUNCTION_INVOCATION_FAILED` on every `/api` route | The function crashed at startup. Open **Logs** on the backend project. Check for missing environment variables and that `prisma generate` ran |
| `Origin … not allowed by CORS` | The frontend URL is missing from `CORS_ORIGINS` |
| Signed in, but the next request says `token missing` | `NODE_ENV` is not `production` on the backend (cookie isn't `SameSite=None; Secure`), or the frontend is calling over HTTP |
| Magic link points to localhost | `FRONTEND_BASE_URL` is not set on the backend |
| `relation "…" does not exist` | Migrations were never applied to the production database |

---

## Scripts

| Where | Command | What it does |
|-------|---------|--------------|
| backend | `npm run dev` | Express with nodemon on `PORT` (5000) |
| backend | `npm start` | Express without reload |
| backend | `npm run seed` | Insert sample data |
| backend | `npx prisma studio` | Browse the database |
| frontend | `npm run dev` | Next.js dev server on 3000 |
| frontend | `npm run build` | Production build (type-check + lint) |
| frontend | `npm run lint` | ESLint |
