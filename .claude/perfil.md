# Perfil del proyecto — SwingMate

> Estrategia de agentes con medición (24/11/2026), plantilla de `malbeldas/prompts` `base/perfil.plantilla.md`. Lo que falte va a "Pendiente de definir" y se plantea antes de trabajar en algo que lo necesite.

## Qué es

- Proyecto: SwingMate, web responsive para que trabajadores FIFO, DIDO y BIBO de Australia compartan alojamiento según su roster.
- Dueños: Maxi (producto y flujos) y Tomás (visual y negocio). Tomás trabaja con Claude con su propia cuenta: este archivo y `.claude/` le aplican, la capa de la Mac de Maxi no.
- Repos y rutas: `malbeldas/swingmate`.

## Plataformas y revisión

- Plataformas: web estática (GitHub Pages) + Supabase (base, RLS, Edge Functions). Una sola plataforma de producto.
- Áreas sensibles (revisión aunque sea una línea): migraciones y RLS (`supabase/migrations`), Edge Functions (`supabase/functions`), login y sesión, datos personales (roster, ubicación, teléfono, chat), moderación, envíos por email o SMS (Resend, Twilio), `deploy-db.yml` y secretos. Igual que el §8 del `CLAUDE.md`.

## Builds y pruebas

- Unit: `npm test` (`node:test`).
- Base y RLS: `supabase db start` y `supabase test db` (pgTAP).
- E2E: `supabase start`, `npm run local:config` y `npm run test:e2e` (Playwright, 375×740 y 1280×800).
- Suite completa: las tres anteriores. Duración: n/d.

## Herramientas

- Con costo o sobre servicios reales (piden OK, `.claude/guardas.json`): `gh workflow run`, `supabase db push`, `supabase db reset --linked`, `supabase functions deploy`, `supabase secrets`, Twilio, Resend.
- Escriben hacia afuera: GitHub (push, PRs, issues), base de UAT.
- Ramas que despliegan: `main` → GitHub Pages. `deploy-db.yml` es manual (`workflow_dispatch`). La guarda bloquea push a `main` y merge por agentes.

## Medición

- Unidad: US$ equivalentes por hora activa (sin estimación en Jira); se informa al lado el porcentaje del plan semanal. Solo se mide la cuenta de Maxi; la de Tomás queda `n/d`.
- Línea de base: pendiente.

## Datos de dominio fijos

- Piloto en Perth el 6/12/2026, sin código atado a Perth.
- v0.1 sin pagos, reservas ni contratos: el producto termina en una conversación entre dos personas verificadas.

## Pendiente de definir

- Fecha de la línea de base en US$ por hora activa.
- Duración de la suite completa.
