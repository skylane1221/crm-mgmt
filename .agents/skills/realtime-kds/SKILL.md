---
name: realtime-kds
description: >-
  Supabase Realtime KDS channel synchronization, dark theme tokens, urgency timers, and item prep state rules.
  Use when modifying KDS screens, Realtime subscriptions, BroadcastChannel demo sync, or KDS SQL publications.
---

# Skill: FOODOS Realtime Kitchen Display System (KDS)

## Purpose
Deliver reliable, low-latency, high-contrast kitchen ticket queuing across multiple stations and terminals.

## When to Use
Use when modifying `src/features/kds/KdsPage.tsx`, `src/services/realtime/kdsRealtimeService.ts`, KDS dark theme tokens in `src/styles/theme.css`, or Supabase Realtime publications.

## Source Locations
- KDS UI & Sync: `src/features/kds/KdsPage.tsx`, `src/services/realtime/kdsRealtimeService.ts`
- Schema & Publication: `supabase/migrations/20261209001000_realtime_kds_publication.sql`
- Theme Tokens: `[data-theme='kds']` in `src/styles/theme.css`
- Architecture Doc: `docs/architecture/realtime-architecture.md`

## Rules & Conventions
- Preserve the darker `[data-theme='kds']` treatment optimized for distance legibility.
- Filter Realtime channels strictly by authorized `(business_id, branch_id)`.
- Anchor elapsed SLA timers to server UTC `orders.created_at`, never local client creation time.
- Handle channel reconnects by refetching active `New`, `Preparing`, and `Ready` tickets, deduplicating by `order.id`, and cleaning up subscriptions on unmount.

## Common Mistakes to Avoid
- Treating a browser `setInterval` as a substitute for backend synchronization.
- Leaking kitchen tickets across branches or leaving orphaned Realtime channels open.
