# Rayaan ERP — Team Data Hub (Real-Time Multi-User Edition)

Exact duplicate of **RAYAAN-ERP-Team-Data-Hub** upgraded to run seamlessly on Windows, Linux, or cloud hosts with **real-time multi-user sync**, **live online team presence**, and **automatic zero-setup database bootstrapping**.

## Features Included

- **All original modules intact:** Dashboard, Spare Parts, Machines (with BOM & expenses), Orders (with automatic BOM stock deduction & dispatch creation), Customer Payments (multi-item invoices + GST auto-sync), Production Tracker, Dispatch Register, Expenses, HR & Payroll (with salary-increment snapshots), Vendor Ledger (with GST auto-sync), GST Register, To Order, Stock Activity, CRM, Import CSV, and Admin Panel.
- **Role-based access control (RBAC):** Server-side middleware (`requireRole` / `requireAdmin`) plus configurable sidebar permissions in **Admin Panel → Role Permissions** (now including CRM toggle).
- **Real-time multi-user sync (SSE):** Every field edit (`POST`, `PUT`, `PATCH`, `DELETE`) automatically broadcasts over Server-Sent Events (`/api/events`) so all connected users see updates immediately without refreshing.
- **Live team presence:** Header displays a live sync status pill (`Live` / `Syncing...`) and initials avatars showing which teammates are currently online.
- **Instant permission updates:** When Admin toggles role permissions, affected users' menus update in real time.
- **Dual-mode PostgreSQL database:**
  - If `DATABASE_URL` is **not** set: automatically runs a persistent embedded PostgreSQL database (`@electric-sql/pglite`) stored in `./data/pgdata`.
  - If `DATABASE_URL` **is** set: connects directly to your external PostgreSQL server (Supabase, Neon, Aiven, Railway, etc.) with SSL configured cleanly.
  - On first boot, all tables, default team accounts, default role permissions, and sample ERP records are created automatically.

## Default Team Accounts

Change these passwords inside **Admin Panel → User Management** before sharing externally:

| Role | Username | Password | Access |
| --- | --- | --- | --- |
| **Admin** | `admin` | `admin123` | Full access to all modules including HR & Payroll and Admin Panel |
| **Accounts** | `accounts` | `accounts123` | Dashboard, Customer Payments, Expenses, Vendor Ledger, GST Register, To Order, Spare Parts (read), Machines (read), Stock Activity (read) |
| **Production** | `production` | `production123` | Orders, Production Tracker, Dispatch Register, Spare Parts, Machines, To Order, Stock Activity |
| **Sales** | `sales` | `sales123` | CRM, Orders (read), Customer Payments (read), Machines (read) |

## Quick Start

```bash
pnpm install
pnpm run build
pnpm run start
```

Open **http://localhost:8080** in your browser. The server prints both your local URL and LAN Wi-Fi URLs on startup so teammates on the same office network can join right away.

## Development Mode

Run the API and Vite dev server separately (with `/api` proxied automatically):

```bash
# Terminal 1 (API server with hot reload on port 8080)
pnpm run dev:api

# Terminal 2 (React/Vite UI on port 5173)
pnpm run dev:web
```

## Sharing with 3–4 People

1. **Same office Wi-Fi / LAN:** Run `pnpm run start` and share the `http://<your-ip>:8080` URL printed in the terminal.
2. **Remote team (temporary / quick):** Run `cloudflared tunnel --url http://localhost:8080` (or Tailscale) to get a secure HTTPS link for your team without changing code.
3. **24/7 Cloud hosting (recommended for production):**
   - Create a free PostgreSQL database on **Supabase**, **Neon**, or **Aiven**.
   - Deploy this repo to **Render**, **Railway**, or a VPS.
   - Set environment variables from `.env.example`:
     - `NODE_ENV=production`
     - `DATABASE_URL=postgresql://...`
     - `SESSION_SECRET=<long-random-string>`
     - `COOKIE_SECURE=true`
     - `SEED_SAMPLE_DATA=true` (or `false` for a blank database)
   - Build command: `pnpm install && pnpm run build`
   - Start command: `pnpm run start`

> **Tip about Google Drive:** If this folder lives inside Google Drive (`G:\My Drive\RAYAAN_ERP`), consider pausing sync on `node_modules` and `data/pgdata` (or using a cloud `DATABASE_URL` when sharing across machines) to prevent file-locking conflicts during concurrent writes.
