-- Wegi Domino v2 – fase 1: database
-- Nieuwe start: aparte tabellen (wd_*). De oude tabellen blijven staan en worden niet aangeraakt.
-- Regel: spelers LEZEN alleen wat ze mogen zien; SCHRIJVEN doet alleen de spelserver (Edge Functions met de service-sleutel).
-- Er zijn dus bewust GEEN insert/update/delete-policies voor gewone spelers.

BEGIN;

-- ---------- hulpfunctie: beheerder of moderator ----------
CREATE OR REPLACE FUNCTION public.wd_is_staff(_uid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_role(_uid, 'admin') OR public.has_role(_uid, 'moderator')
$$;

-- ---------- spelers (nieuw account, los van de oude profielen) ----------
CREATE TABLE IF NOT EXISTS public.wd_players (
  user_id     uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  name        text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 18),
  coins       integer NOT NULL DEFAULT 0 CHECK (coins >= 0),
  games       integer NOT NULL DEFAULT 0,
  wins        integer NOT NULL DEFAULT 0,
  changas     integer NOT NULL DEFAULT 0,
  points      integer NOT NULL DEFAULT 0,
  status      text NOT NULL DEFAULT 'actief' CHECK (status IN ('actief', 'geband')),
  bonus_day   date,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
-- naam is uniek, hoofdletters tellen niet
CREATE UNIQUE INDEX IF NOT EXISTS wd_players_name_lower ON public.wd_players (lower(btrim(name)));

-- ---------- instellingen ----------
-- openbaar deel (iedereen mag lezen)
CREATE TABLE IF NOT EXISTS public.wd_settings (
  id                int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  registration_open boolean NOT NULL DEFAULT true,
  online_allowed    boolean NOT NULL DEFAULT true,
  bots_allowed      boolean NOT NULL DEFAULT true,
  wega_enabled      boolean NOT NULL DEFAULT true,
  start_coins       integer NOT NULL DEFAULT 500 CHECK (start_coins >= 0),
  daily_bonus       integer NOT NULL DEFAULT 100 CHECK (daily_bonus >= 0),
  wega_stakes       integer[] NOT NULL DEFAULT '{10,25,50,100}',
  wega_claim_secs   integer[] NOT NULL DEFAULT '{3,5,8}',
  updated_at        timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.wd_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- geheim deel (alleen beheer en de server): de uitnodigingscode
CREATE TABLE IF NOT EXISTS public.wd_settings_secret (
  id          int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  invite_code text NOT NULL DEFAULT 'WEGI-START'
);
INSERT INTO public.wd_settings_secret (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- ---------- tafels (lobby) ----------
CREATE TABLE IF NOT EXISTS public.wd_tables (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 30),
  host        uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  mode        text NOT NULL DEFAULT 'klassiek' CHECK (mode IN ('klassiek', 'wega')),
  target      integer NOT NULL DEFAULT 100,           -- klassiek: spelen tot
  stake       integer NOT NULL DEFAULT 0,             -- wega: potprijs
  pass_fee    integer NOT NULL DEFAULT 0,             -- wega: pasgeld (max. de helft van de potprijs)
  claim_sec   integer NOT NULL DEFAULT 5,             -- wega: seconden om te claimen
  ready_all   boolean NOT NULL DEFAULT true,          -- wega: iedereen tikt op Klaar
  bot_level   text NOT NULL DEFAULT 'normaal',
  seats       jsonb NOT NULL DEFAULT '[null,null,null,null]'::jsonb,  -- per stoel: null | {"kind":"human","uid":…} | {"kind":"bot","name":…}
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'playing', 'done', 'closed')),
  reason      text,                                    -- waarom gesloten: beheer, inactief, gestopt, te weinig
  created_at  timestamptz NOT NULL DEFAULT now(),
  active_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (pass_fee * 2 <= stake OR mode <> 'wega')
);
CREATE INDEX IF NOT EXISTS wd_tables_status ON public.wd_tables (status, created_at DESC);

-- ---------- spel: openbare stand (zonder handen en zonder pot-geheimen) ----------
CREATE TABLE IF NOT EXISTS public.wd_games (
  table_id    uuid PRIMARY KEY REFERENCES public.wd_tables(id) ON DELETE CASCADE,
  gid         text NOT NULL,                    -- nieuw per partij
  hand_no     integer NOT NULL DEFAULT 1,
  rev         integer NOT NULL DEFAULT 0,       -- gaat 1 omhoog bij elke wijziging
  state       jsonb NOT NULL,                   -- alles wat iedereen mag zien: rij op tafel, beurt, aantallen stenen, pot, tellers, uitslag
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------- spel: handen (elke speler ziet ALLEEN de eigen hand) ----------
CREATE TABLE IF NOT EXISTS public.wd_hands (
  table_id    uuid NOT NULL REFERENCES public.wd_tables(id) ON DELETE CASCADE,
  seat        smallint NOT NULL CHECK (seat BETWEEN 0 AND 3),
  user_id     uuid REFERENCES auth.users(id) ON DELETE CASCADE,   -- null = bot
  hand_no     integer NOT NULL,
  tiles       jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (table_id, seat)
);
CREATE INDEX IF NOT EXISTS wd_hands_user ON public.wd_hands (user_id);

-- zit deze speler aan deze tafel? (los van de RLS, anders zou de regel zichzelf aanroepen)
CREATE OR REPLACE FUNCTION public.wd_plays_at(_table uuid, _uid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.wd_hands WHERE table_id = _table AND user_id = _uid)
$$;

-- ---------- spel: geheimen van de server (stapel, schudvolgorde, bot-staat) ----------
CREATE TABLE IF NOT EXISTS public.wd_game_secret (
  table_id    uuid PRIMARY KEY REFERENCES public.wd_tables(id) ON DELETE CASCADE,
  secret      jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------- coins: elke wijziging staat in het grootboek ----------
CREATE TABLE IF NOT EXISTS public.wd_coin_ledger (
  id          bigserial PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  amount      integer NOT NULL,                 -- + gekregen, - betaald
  balance     integer NOT NULL,                 -- saldo na deze boeking
  reason      text NOT NULL,                    -- startsaldo, dagbonus, pot gewonnen, pasgeld, boete, beheer …
  table_id    uuid REFERENCES public.wd_tables(id) ON DELETE SET NULL,
  hand_no     integer,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wd_coin_ledger_user ON public.wd_coin_ledger (user_id, created_at DESC);

-- ---------- beheerlog ----------
CREATE TABLE IF NOT EXISTS public.wd_admin_log (
  id          bigserial PRIMARY KEY,
  actor       uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  action      text NOT NULL,
  target      text,
  details     jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------- coins boeken: de enige manier om coins te veranderen (alleen voor de server) ----------
CREATE OR REPLACE FUNCTION public.wd_book_coins(_uid uuid, _amount integer, _reason text, _table uuid DEFAULT NULL, _hand integer DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE nb integer;
BEGIN
  UPDATE public.wd_players SET coins = GREATEST(0, coins + _amount), updated_at = now()
    WHERE user_id = _uid RETURNING coins INTO nb;
  IF nb IS NULL THEN RAISE EXCEPTION 'speler % bestaat niet', _uid; END IF;
  INSERT INTO public.wd_coin_ledger (user_id, amount, balance, reason, table_id, hand_no)
    VALUES (_uid, _amount, nb, _reason, _table, _hand);
  RETURN nb;
END $$;
REVOKE ALL ON FUNCTION public.wd_book_coins(uuid, integer, text, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wd_book_coins(uuid, integer, text, uuid, integer) TO service_role;

-- ---------- beveiliging (RLS) ----------
ALTER TABLE public.wd_players         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wd_settings        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wd_settings_secret ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wd_tables          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wd_games           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wd_hands           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wd_game_secret     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wd_coin_ledger     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wd_admin_log       ENABLE ROW LEVEL SECURITY;

-- spelers: naam en statistieken zijn openbaar voor ingelogde spelers (scorebord)
DROP POLICY IF EXISTS wd_players_read ON public.wd_players;
CREATE POLICY wd_players_read ON public.wd_players FOR SELECT TO authenticated USING (true);

-- instellingen: openbaar deel voor iedereen (ook voor het registratiescherm)
DROP POLICY IF EXISTS wd_settings_read ON public.wd_settings;
CREATE POLICY wd_settings_read ON public.wd_settings FOR SELECT TO anon, authenticated USING (true);

-- uitnodigingscode: alleen beheer
DROP POLICY IF EXISTS wd_settings_secret_staff ON public.wd_settings_secret;
CREATE POLICY wd_settings_secret_staff ON public.wd_settings_secret FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

-- tafels en openbare spelstand: alle ingelogde spelers
DROP POLICY IF EXISTS wd_tables_read ON public.wd_tables;
CREATE POLICY wd_tables_read ON public.wd_tables FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS wd_games_read ON public.wd_games;
CREATE POLICY wd_games_read ON public.wd_games FOR SELECT TO authenticated USING (true);

-- handen: alleen je eigen hand. Een beheerder of moderator die NIET aan die tafel meespeelt, mag als scheidsrechter alles zien.
DROP POLICY IF EXISTS wd_hands_own ON public.wd_hands;
CREATE POLICY wd_hands_own ON public.wd_hands FOR SELECT TO authenticated USING (
  user_id = auth.uid()
  OR (
    public.wd_is_staff(auth.uid())
    AND NOT public.wd_plays_at(wd_hands.table_id, auth.uid())
  )
);

-- servergeheimen: niemand (alleen de service-sleutel, die RLS overslaat)
-- (geen policy = geen toegang)

-- grootboek: je eigen boekingen; beheer ziet alles
DROP POLICY IF EXISTS wd_coin_ledger_read ON public.wd_coin_ledger;
CREATE POLICY wd_coin_ledger_read ON public.wd_coin_ledger FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.wd_is_staff(auth.uid()));

-- beheerlog: alleen beheer
DROP POLICY IF EXISTS wd_admin_log_read ON public.wd_admin_log;
CREATE POLICY wd_admin_log_read ON public.wd_admin_log FOR SELECT TO authenticated USING (public.wd_is_staff(auth.uid()));

-- geen schrijfrechten voor spelers, ook niet via de standaard-rechten
REVOKE INSERT, UPDATE, DELETE ON public.wd_players, public.wd_settings, public.wd_settings_secret, public.wd_tables,
  public.wd_games, public.wd_hands, public.wd_game_secret, public.wd_coin_ledger, public.wd_admin_log FROM anon, authenticated;
REVOKE SELECT ON public.wd_game_secret FROM anon, authenticated;

-- ---------- live bijwerken (realtime) ----------
-- wd_hands valt onder RLS: elke speler krijgt alleen de wijzigingen van zijn eigen hand.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['wd_players', 'wd_settings', 'wd_tables', 'wd_games', 'wd_hands'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;

COMMIT;
