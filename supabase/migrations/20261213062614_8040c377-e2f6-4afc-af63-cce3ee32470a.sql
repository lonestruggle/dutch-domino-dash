-- Wegi Domino – beperkingen per speler, schakelaars voor iedereen, moderators.

-- 1) Schakelaars voor iedereen: chat, emotes, hard slaan, Mega, glijden (elk apart), meekijken, onderhoudsmodus.

-- 2) Beperkingen per speler (ook tijdelijk bannen), met reden en einddatum. Alleen de server schrijft ze

--    (na controle of je beheerder of moderator bent); een speler leest alleen zijn eigen beperkingen.

-- 3) Meekijken houdt rekening met de schakelaar en met een beperking 'meekijken' of 'ban'.

-- 4) Emotes en praatjes aan tafel gaan voortaan via de server (tabel wd_chat); spelers kunnen ze niet zelf schrijven.

-- Moderators: de rol 'moderator' bestond al. Wat een moderator mag, controleert de server (handlers.js).



BEGIN;



-- beheerder of moderator (wd_is_staff blijft alleen beheerders: alleen zij zien andermans stenen en coins)

CREATE OR REPLACE FUNCTION public.wd_is_mod(_uid uuid)

RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$

  SELECT public.has_role(_uid, 'admin') OR public.has_role(_uid, 'moderator')

$$;



-- 1) schakelaars voor iedereen

ALTER TABLE public.wd_settings ADD COLUMN IF NOT EXISTS chat_enabled    boolean NOT NULL DEFAULT true;

ALTER TABLE public.wd_settings ADD COLUMN IF NOT EXISTS emotes_enabled  boolean NOT NULL DEFAULT true;

ALTER TABLE public.wd_settings ADD COLUMN IF NOT EXISTS slam_enabled    boolean NOT NULL DEFAULT true;   -- hard slaan

ALTER TABLE public.wd_settings ADD COLUMN IF NOT EXISTS mega_enabled    boolean NOT NULL DEFAULT true;

ALTER TABLE public.wd_settings ADD COLUMN IF NOT EXISTS glide_enabled   boolean NOT NULL DEFAULT true;   -- schuiven/glijden

ALTER TABLE public.wd_settings ADD COLUMN IF NOT EXISTS watch_enabled   boolean NOT NULL DEFAULT true;

ALTER TABLE public.wd_settings ADD COLUMN IF NOT EXISTS maintenance     boolean NOT NULL DEFAULT false;



-- 2) beperkingen per speler

CREATE TABLE IF NOT EXISTS public.wd_restrictions (

  id          bigserial PRIMARY KEY,

  user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,

  kind        text NOT NULL CHECK (kind IN ('ban', 'chat', 'emotes', 'slam', 'mega', 'glide', 'create', 'coins', 'watch', 'avatar')),

  until       timestamptz,                                   -- leeg = altijd

  reason      text CHECK (reason IS NULL OR char_length(reason) <= 200),

  created_by  uuid REFERENCES auth.users(id) ON DELETE SET NULL,

  created_at  timestamptz NOT NULL DEFAULT now(),

  lifted_at   timestamptz,                                   -- opgeheven

  lifted_by   uuid REFERENCES auth.users(id) ON DELETE SET NULL

);

CREATE INDEX IF NOT EXISTS wd_restrictions_open ON public.wd_restrictions (user_id) WHERE lifted_at IS NULL;

ALTER TABLE public.wd_restrictions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.wd_restrictions FROM anon;

REVOKE INSERT, UPDATE, DELETE ON public.wd_restrictions FROM authenticated;

GRANT SELECT ON public.wd_restrictions TO authenticated;

DROP POLICY IF EXISTS wd_restrictions_read ON public.wd_restrictions;

CREATE POLICY wd_restrictions_read ON public.wd_restrictions FOR SELECT TO authenticated

  USING (user_id = auth.uid() OR public.wd_is_mod(auth.uid()));



CREATE OR REPLACE FUNCTION public.wd_restricted(_uid uuid, _kind text)

RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$

  SELECT EXISTS (SELECT 1 FROM public.wd_restrictions r

                 WHERE r.user_id = _uid AND r.kind = _kind AND r.lifted_at IS NULL AND (r.until IS NULL OR r.until > now()))

$$;



-- 3) meekijken: beheerders en moderators altijd (ze zien alleen wat kijkers zien, geen stenen); spelers aan tafel altijd; anderen alleen als het mag

CREATE OR REPLACE FUNCTION public.wd_may_watch(_table uuid, _uid uuid)

RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$

  SELECT public.wd_is_mod(_uid)

      OR public.wd_seated(_table, _uid)

      OR (EXISTS (SELECT 1 FROM public.wd_tables t WHERE t.id = _table AND t.allow_watch)

          AND COALESCE((SELECT s.watch_enabled FROM public.wd_settings s WHERE s.id = 1), true)

          AND NOT public.wd_restricted(_uid, 'watch')

          AND NOT public.wd_restricted(_uid, 'ban'))

$$;



-- 4) emotes en praatjes aan tafel gaan via de server: alleen de server schrijft ze hier, na controle.

--    Wie de tafel mag zien (spelers aan tafel, kijkers als het mag, beheer) ontvangt ze live.

CREATE TABLE IF NOT EXISTS public.wd_chat (

  id        bigserial PRIMARY KEY,

  table_id  uuid NOT NULL REFERENCES public.wd_tables(id) ON DELETE CASCADE,

  seat      smallint NOT NULL CHECK (seat BETWEEN 0 AND 3),

  text      text NOT NULL CHECK (char_length(text) <= 40),

  at        timestamptz NOT NULL DEFAULT now()

);

CREATE INDEX IF NOT EXISTS wd_chat_table ON public.wd_chat (table_id, at);

ALTER TABLE public.wd_chat ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.wd_chat FROM anon;

REVOKE INSERT, UPDATE, DELETE ON public.wd_chat FROM authenticated;

GRANT SELECT ON public.wd_chat TO authenticated;

DROP POLICY IF EXISTS wd_chat_read ON public.wd_chat;

CREATE POLICY wd_chat_read ON public.wd_chat FOR SELECT TO authenticated USING (public.wd_may_watch(table_id, auth.uid()));

DO $$

BEGIN

  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')

     AND NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'wd_chat') THEN

    ALTER PUBLICATION supabase_realtime ADD TABLE public.wd_chat;

  END IF;

END $$;



COMMIT;

