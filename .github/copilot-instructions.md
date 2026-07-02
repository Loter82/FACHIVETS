# UniBoost — Copilot Instructions

## Project

Ukrainian CRM over Unipro POS. Monorepo (pnpm workspaces):

- `apps/web` — Vite + React 18 + TypeScript + Tailwind 3.4 + daisyUI 4 + Tremor 3 (charts on Recharts 2). Geist Variable / Geist Mono Variable fonts.
- `apps/api` — NestJS + Prisma + Postgres.
- `packages/shared-types` — DTOs shared between web and api.

Deploys: Vercel (web), Railway (api).

## Design skills

Design-related skills live under `.github/skills/`. Consult the relevant `SKILL.md` before doing creative visual work:

- Landing / marketing / immersive UI → [`.github/skills/premium-frontend-ui/SKILL.md`](skills/premium-frontend-ui/SKILL.md)
- Distinctive visual design decisions, especially avoiding templated AI defaults (cream+serif+terracotta, near-black+neon, broadsheet-hairlines) → [`.github/skills/frontend-design/SKILL.md`](skills/frontend-design/SKILL.md)
- Reviewing an already-running UI to spot and fix design issues via the browser → [`.github/skills/web-design-reviewer/SKILL.md`](skills/web-design-reviewer/SKILL.md)
- UI/UX design in Penpot via MCP → [`.github/skills/penpot-uiux-design/SKILL.md`](skills/penpot-uiux-design/SKILL.md)
- Scaffolding a React Container/Presentation component → [`.github/skills/react-container-presentation-component/SKILL.md`](skills/react-container-presentation-component/SKILL.md)

For dashboards and internal tools: apply the `frontend-design` guidance first. Do not let Tremor primitives dictate the entire look — use Tremor for data-viz workhorses (`AreaChart`, `BarList`, `DonutChart`) and build custom chrome around them.

## Feature-page conventions

Follow the Container / Presentation split for every feature page:

- `features/<feature>/pages/<X>Page.tsx` — thin container. Owns queries, state, callbacks. Renders one Presentation.
- `features/<feature>/components/<X>View.tsx` — pure Presentation. Receives data + callbacks via props. No `useQuery`, no store reads, no data fetching.

Small local sub-components (rows, cards, sections that are only used by one View) stay inline in the View file.

## Web conventions

- Tailwind config in [`apps/web/tailwind.config.js`](../apps/web/tailwind.config.js) sets Tremor color tokens (`tremor-brand`, `tremor-content`, …) and the safelist for Tremor's dynamic color classes. Do not remove these when editing the config.
- Fonts: `Geist Variable` for sans, `Geist Mono Variable` for mono. Both imported once in [`apps/web/src/main.tsx`](../apps/web/src/main.tsx).
- Formatting: use `fmt` helpers from `@/shared/lib/format` for money, numbers, dates, and deltas — never inline `Intl.NumberFormat`.
- UI copy is Ukrainian. Active voice. Action names stay consistent through the flow ("Зберегти" produces "Збережено"). Empty states are invitations to act, not apologies.

## API conventions

- NestJS modules under `apps/api/src/modules/<feature>/`. Follow existing structure (`controller`, `service`, `dto/`, `module`).
- Prisma schema in [`apps/api/prisma/schema.prisma`](../apps/api/prisma/schema.prisma). Migrations under `apps/api/prisma/migrations/`.
- All DTOs shared with the web app go into `packages/shared-types/src/`.

## Verification

Before claiming a task is done:

- `pnpm --filter @unipro-crm/web typecheck` (or `pnpm exec tsc --noEmit -p tsconfig.json` inside `apps/web`).
- For non-trivial UI changes: build (`pnpm --filter @unipro-crm/web build`) and, when the environment allows, preview the change in the browser and take a screenshot (`web-design-reviewer` skill).
