# Tests van de Wegi-spelserver

- `sim.mjs` – speelt honderden handen (Wega met 4 en 2 spelers, met bots, Klassiek) zonder database: geen lekken van handen, coins kloppen. `node tests/wegi/sim.mjs`
- `e2e.mjs` – de echte verzoeken tegen een lokale Postgres met de migraties van fase 1 en 2 (en `supabase-mock.sql` voor de Supabase-rollen): accounts, lobby, Wega met 2 spelers, wat spelers wel en niet kunnen lezen, coins en grootboek, verlaten, stoppen, slapende tafels, blokkeren.
- `conc.mjs` – vijf servers tegelijk: geen dubbele zetten.

Postgres-verbinding staat in `db-pg.mjs` (socket /tmp/pgd, poort 5499, database t). Nodig: `npm i pg`.
- `fase3-harness.mjs` – fase 3: de gebouwde site (`dist/`) met de 3D-tafel tegen een lokale nabootsing van Supabase: de echte spelserver-code, lezen met de echte RLS-regels (als `authenticated`), testtokens. Start: `npx vite build && WEGI_DB=f3 node tests/wegi/fase3-harness.mjs 8830`. De database `f3` maak je met `supabase-mock.sql` plus de migraties van fase 1 en 2. Realtime is er niet: de site valt dan terug op om de 2,5 s lezen.

## De 3D-tafel op de site
`public/wegi/spel/index.html` wordt gemaakt uit het prototype met `python3 tools/wegi-3d-site.py <prototype>/index.html public/wegi/spel/index.html`.
Dat haalt het brein van de bots eruit (die spelen op de server) en de tafel werkt alleen als tafel van de site (`?net=1`).
De tafel krijgt alleen je eigen stenen; van anderen alleen hoeveel ze er hebben. Legt iemand een steen, dan wordt een van zijn dichte stenen die steen (niemand ziet het verschil); aan het eind van de hand komen de open handen van de server.
