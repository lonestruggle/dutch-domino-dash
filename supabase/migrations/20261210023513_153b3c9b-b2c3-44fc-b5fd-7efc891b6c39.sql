CREATE OR REPLACE FUNCTION public.wd_is_staff(_uid uuid)

RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$

  SELECT public.has_role(_uid, 'admin')

$$;

CREATE OR REPLACE FUNCTION public._sec_profiles_protect()

RETURNS trigger

LANGUAGE plpgsql

SET search_path TO ''

AS $$

BEGIN

  IF current_user NOT IN ('authenticated', 'anon') THEN

    RETURN NEW;

  END IF;

  IF auth.uid() IS NOT NULL AND public.is_admin(auth.uid()) THEN

    RETURN NEW;

  END IF;

  NEW.id                     := OLD.id;

  NEW.user_id                := OLD.user_id;

  NEW.username               := OLD.username;

  NEW.created_at             := OLD.created_at;

  NEW.coins                  := OLD.coins;

  NEW.win_streak             := OLD.win_streak;

  NEW.last_daily_bonus       := OLD.last_daily_bonus;

  NEW.invitation_code        := OLD.invitation_code;

  NEW.invited_by             := OLD.invited_by;

  NEW.selected_glove_skin_id := OLD.selected_glove_skin_id;

  IF NOT (auth.uid() IS NOT NULL AND public.can_moderate(auth.uid())) THEN

    NEW.games_played := OLD.games_played;

    NEW.games_won    := OLD.games_won;

  END IF;

  RETURN NEW;

END;

$$;

DROP POLICY IF EXISTS "Moderators can view all profiles for moderation" ON public.profiles;

ALTER TABLE public.wd_tables ADD COLUMN IF NOT EXISTS allow_watch boolean NOT NULL DEFAULT true;

CREATE OR REPLACE FUNCTION public.wd_seated(_table uuid, _uid uuid)

RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$

  SELECT EXISTS (SELECT 1 FROM public.wd_tables t WHERE t.id = _table AND t.seats @> jsonb_build_array(jsonb_build_object('uid', _uid::text)))

      OR public.wd_plays_at(_table, _uid)

$$;

CREATE OR REPLACE FUNCTION public.wd_may_watch(_table uuid, _uid uuid)

RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$

  SELECT public.has_role(_uid, 'admin')

      OR public.wd_seated(_table, _uid)

      OR EXISTS (SELECT 1 FROM public.wd_tables t WHERE t.id = _table AND t.allow_watch)

$$;

DROP POLICY IF EXISTS wd_games_read ON public.wd_games;

CREATE POLICY wd_games_read ON public.wd_games FOR SELECT TO authenticated USING (public.wd_may_watch(table_id, auth.uid()));

CREATE TABLE IF NOT EXISTS public.wd_watchers (

  table_id  uuid NOT NULL REFERENCES public.wd_tables(id) ON DELETE CASCADE,

  user_id   uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,

  hidden    boolean NOT NULL DEFAULT false,

  seen_at   timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (table_id, user_id)

);

ALTER TABLE public.wd_watchers ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.wd_watchers FROM anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.wd_sync_player_name() FROM PUBLIC, anon, authenticated;
