# Walaa (ولاء) — Digital Loyalty & Automated Retention Platform

Multi-industry digital loyalty card and automated return-reminder platform built for local businesses in Egypt.

## Stack
- **Frontend & Server:** Next.js 15 (App Router), TypeScript, Tailwind CSS v4
- **Database & Auth:** Supabase PostgreSQL (RLS + hardened `SECURITY DEFINER` RPCs)
- **QR Rendering:** Local SVG generation (`qrcode`) with 128-bit opaque card tokens
- **Tests:** Vitest (`npm test`)

## Quick Start

```bash
cp .env.example .env.local
npm install
npm run dev
```

Open `http://localhost:3000` to inspect the **Visual Design Studio** (Direction A: Obsidian Craft vs. Direction B: Sandstone Atelier, English LTR & Arabic RTL, across Barbershop, Café, and Car Wash presets).

## Dedicated Supabase Project Setup (Milestone 2)
1. Create a new Supabase project named **Walaa**.
2. Copy `.env.example` to `.env.local` and fill in `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and server-only `SUPABASE_SERVICE_ROLE_KEY`.
3. Run `supabase/migrations/0001_initial_schema.sql` in the Supabase SQL Editor (or via Supabase CLI).

## Quality Checks

```bash
npm run typecheck
npm test
npm run build
```
