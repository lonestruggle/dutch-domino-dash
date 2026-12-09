# Tests van de Wegi-spelserver

- `sim.mjs` – speelt honderden handen (Wega met 4 en 2 spelers, met bots, Klassiek) zonder database: geen lekken van handen, coins kloppen. `node tests/wegi/sim.mjs`
- `e2e.mjs` – de echte verzoeken tegen een lokale Postgres met de migraties van fase 1 en 2 (en `supabase-mock.sql` voor de Supabase-rollen): accounts, lobby, Wega met 2 spelers, wat spelers wel en niet kunnen lezen, coins en grootboek, verlaten, stoppen, slapende tafels, blokkeren.
- `conc.mjs` – vijf servers tegelijk: geen dubbele zetten.

Postgres-verbinding staat in `db-pg.mjs` (socket /tmp/pgd, poort 5499, database t). Nodig: `npm i pg`.
