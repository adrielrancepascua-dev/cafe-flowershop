# Papers & Petals — Back Office

Flowers-only operations system for **Papers & Petals** (Dagupan, San Carlos, Urdaneta).

**Production URL:** [papers-and-petals.vercel.app](https://papers-and-petals.vercel.app) (rename in Vercel: Project Settings → General → Project Name → `papers-and-petals`)

## Features

- Staff/admin login (Supabase Auth in production)
- Admin **Team** page — create staff accounts (generated email + temp password `1234`)
- First-login onboarding — staff choose branch and set a personal password
- Calendar + list order views with full order form + photo uploads
- Flower type + quantity lines, manual total price, auto balance
- Per-branch inventory with admin stock in/out and staff-accessible inter-branch transfer requests (receiving branch confirms before stock is added)
- Stock deducts when **all orders for a pickup day at that branch** are picked up, delivered, or completed
- Staff expenses + admin supplier costs
- Staff can view expenses for their assigned branch only; admins and co-admins retain all-branch access
- Reports with net income; staff reports gated until pickup day is closed
- Printable day/week/month sales by branch

## Demo vs live

| | Demo (`flower_demo`) | Production |
|--|----------------------|------------|
| Data | Browser localStorage | Supabase (shared) |
| Login | One-tap Admin/Staff | Email + password |
| Photos | Compressed in browser | Supabase Storage |

## Demo login (local / Vercel demo only)

| Role | Email | Password |
|------|-------|----------|
| Admin | admin@papersandpetals.ph | admin1234 |
| Staff | staff1@papersandpetals.ph | staff1234 |

## Run locally

```bash
npm install
npm run dev
```

Set `VITE_APP_MODE=flower_demo` for demo mode.

## Supabase go-live

Run these in the Supabase SQL editor **in order**:

1. `supabase/schema_flowers_v2.sql` — tables, RLS, photo bucket
2. `supabase/add_staff_management.sql` — team profiles, onboarding, branch on staff
3. `supabase/seed_flowers_products_and_stock.sql` — starter products + stock per branch

Then:

3. Create users in **Authentication** → add matching rows in `flower_profiles` (see `docs/HANDOVER.md`)
4. Set env vars on Vercel:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `VITE_FLOWER_STORAGE_MODE=supabase`
   - `VITE_APP_MODE=cafe` (not `flower_demo`)
   - `SUPABASE_SERVICE_ROLE_KEY` (Vercel server env — required for Team page)
   - `VITE_STAFF_EMAIL_DOMAIN=papersandpetals.ph` (optional)

Full checklist: `docs/HANDOVER.md`

After applying the existing Supabase migrations, apply
`supabase/scope_flower_staff_expenses_by_branch.sql` to enforce branch-scoped staff expense access in production.

## Spoilage (admin / co-admin only)

Wilted flowers are logged from **Orders → Spoilage** instead of a ₱1 GCash order. Each entry is a
₱0 order with payment mode *Spoilage*: stock is deducted right away and the flower cost counts in
COGS (the owner's report shows "incl. ₱X spoilage"), but nothing is added to sales, order counts or
the supplier summary. Entries stay out of the orders calendar; remove one from the same screen to put
the stems back into stock. Staff do not see the option, and the database rejects it from staff.

Run `supabase/add_flower_spoilage_payment_mode.sql` once in the Supabase SQL editor before using it.
