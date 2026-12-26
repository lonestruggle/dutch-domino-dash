ALTER TABLE public.wd_players DROP CONSTRAINT IF EXISTS wd_players_name_check;

ALTER TABLE public.wd_players ADD CONSTRAINT wd_players_name_check CHECK (char_length(btrim(name)) BETWEEN 2 AND 32);

DO $$

DECLARE r record;

BEGIN

  FOR r IN

    SELECT w.user_id, btrim(p.username) AS nieuw, w.name AS oud

    FROM public.wd_players w JOIN public.profiles p ON p.user_id = w.user_id

    WHERE w.name IS DISTINCT FROM btrim(p.username)

      AND char_length(btrim(p.username)) BETWEEN 2 AND 32

  LOOP

    BEGIN

      UPDATE public.wd_players SET name = r.nieuw, updated_at = now() WHERE user_id = r.user_id;

    EXCEPTION WHEN unique_violation THEN

      RAISE NOTICE 'Niet hernoemd: % blijft %, want % is al bezet', r.user_id, r.oud, r.nieuw;

    END;

  END LOOP;

END $$;

CREATE OR REPLACE FUNCTION public.wd_sync_player_name()

RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$

BEGIN

  IF NEW.username IS DISTINCT FROM OLD.username AND char_length(btrim(NEW.username)) BETWEEN 2 AND 32 THEN

    BEGIN

      UPDATE public.wd_players SET name = btrim(NEW.username), updated_at = now() WHERE user_id = NEW.user_id;

    EXCEPTION WHEN unique_violation THEN

      NULL;

    END;

  END IF;

  RETURN NEW;

END $$;

DROP TRIGGER IF EXISTS wd_sync_player_name ON public.profiles;

CREATE TRIGGER wd_sync_player_name AFTER UPDATE OF username ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.wd_sync_player_name();