# Chilav Book

Personal expense tracker rebuilt with **Next.js, TypeScript, Tailwind CSS, Supabase Auth, and Postgres**.

## Features

- Google sign-in through Supabase Auth
- Add, edit, delete, search, filter, sort, and paginate expenses
- Dashboard with monthly totals, daily average, top category, spending trend, and category donut
- Analytics with six-month comparison, category breakdown, and 90-day heatmap
- Monthly budget alerts and currency selection (₹, $, €, £)
- Payment methods and recurring-expense markers
- Split expenses (🤝 Splits): equal or custom-amount splits with named participants, per-person
  who-owes-whom balances, and settlements. Ticking “Split this expense” while
  adding an expense records only your share as spending and creates the split
  for the full total. Participant names are saved automatically (or added
  manually) as one-tap chips in both split forms, stored per user in settings
- CSV export and import
- Installable PWA shell
- Browser-only demo mode for previewing without an account

## Existing data

The rebuild intentionally keeps the original `expenses` and `settings` tables and the original API paths:

- `GET/POST/DELETE /api/expenses`
- `PUT/DELETE /api/expenses/:id`
- `POST /api/expenses/bulk`
- `GET/PUT /api/settings`
- `GET /api/config`
- `GET /api/health`
- `GET/POST /api/splits` (GET returns splits, settlements, and balances)
- `DELETE /api/splits/:id`
- `POST /api/settlements`
- `DELETE /api/settlements/:id`

Splits use two new tables, `splits` and `settlements`, created automatically
by the API if missing (see `supabase/schema.sql`).

Every protected route verifies the Supabase access token on the server and scopes database queries to that user id.

## Environment variables

Copy `.env.example` to `.env.local` for local development:

```bash
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
DATABASE_URL=
```

For compatibility with the previous Vercel project, the app also accepts:

```bash
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
SUPABASE_URL=
SUPABASE_ANON_KEY=
```

`DATABASE_URL` is server-only. Never expose it with a `NEXT_PUBLIC_` prefix.

## Local development

```bash
npm install
npm run dev
```

Open <http://localhost:3000>. If Supabase is not configured, use **Try demo**; demo data is stored only in that browser.

## Checks

```bash
npm test
npm run typecheck
npm run build
```

## Database

The API creates the tables/index if they do not exist. The equivalent SQL is in [`supabase/schema.sql`](supabase/schema.sql).

## Deploying to Vercel

1. Push the branch and open a pull request.
2. Confirm the Vercel project has `DATABASE_URL` plus one supported Supabase URL/key pair for Preview and Production.
3. Add the preview and production origins to Supabase Auth redirect URLs if they are not already allowed.
4. Merge after checking the preview deployment and Google sign-in.

No database migration is required for the existing Chilav Book tables; the
`splits`/`settlements` tables are created on first use.
