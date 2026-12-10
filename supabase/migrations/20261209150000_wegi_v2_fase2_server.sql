-- Wegi Domino v2 – fase 2: één atomaire stap voor de spelserver
-- De spelserver (Edge Function wegi) rekent een nieuwe spelstand uit en slaat die hier in één keer op:
-- openbare stand, geheime stand, handen, coins en statistieken. Lukt één ding niet, dan gebeurt niets.
-- 'rev' voorkomt dat twee verzoeken tegelijk elkaar overschrijven: klopt de rev niet meer, dan geeft dit NULL terug
-- en probeert de server het opnieuw met de nieuwste stand.

BEGIN;

CREATE OR REPLACE FUNCTION public.wd_commit_game(
  _table   uuid,
  _rev     integer,          -- de rev die de server las (0 = nieuw spel)
  _gid     text,
  _hand_no integer,
  _public  jsonb,            -- wat iedereen mag zien
  _secret  jsonb,            -- de volledige stand (alleen voor de server)
  _hands   jsonb,            -- [{seat, user_id, hand_no, tiles}]
  _book    jsonb,            -- [{uid, amount, reason, hand}]
  _stats   jsonb,            -- [{uid, games, wins, changas, points}]
  _table_patch jsonb         -- {status?, reason?, seats?}
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE cur integer; b jsonb; s jsonb;
BEGIN
  IF _rev = 0 THEN
    INSERT INTO public.wd_games (table_id, gid, hand_no, rev, state) VALUES (_table, _gid, _hand_no, 1, _public)
      ON CONFLICT (table_id) DO UPDATE SET gid = EXCLUDED.gid, hand_no = EXCLUDED.hand_no, rev = public.wd_games.rev + 1, state = EXCLUDED.state, updated_at = now();
  ELSE
    UPDATE public.wd_games SET gid = _gid, hand_no = _hand_no, rev = rev + 1, state = _public, updated_at = now()
      WHERE table_id = _table AND rev = _rev;
    IF NOT FOUND THEN RETURN NULL; END IF;   -- iemand anders was sneller
  END IF;
  SELECT rev INTO cur FROM public.wd_games WHERE table_id = _table;

  INSERT INTO public.wd_game_secret (table_id, secret, updated_at) VALUES (_table, _secret, now())
    ON CONFLICT (table_id) DO UPDATE SET secret = EXCLUDED.secret, updated_at = now();

  -- handen: alleen de stoelen die meedoen; lege stoelen weg
  DELETE FROM public.wd_hands WHERE table_id = _table
    AND seat NOT IN (SELECT (h->>'seat')::smallint FROM jsonb_array_elements(COALESCE(_hands, '[]'::jsonb)) h);
  INSERT INTO public.wd_hands (table_id, seat, user_id, hand_no, tiles, updated_at)
    SELECT _table, (h->>'seat')::smallint, NULLIF(h->>'user_id', '')::uuid, (h->>'hand_no')::integer, h->'tiles', now()
    FROM jsonb_array_elements(COALESCE(_hands, '[]'::jsonb)) h
    ON CONFLICT (table_id, seat) DO UPDATE SET user_id = EXCLUDED.user_id, hand_no = EXCLUDED.hand_no, tiles = EXCLUDED.tiles, updated_at = now()
    WHERE wd_hands.tiles IS DISTINCT FROM EXCLUDED.tiles OR wd_hands.user_id IS DISTINCT FROM EXCLUDED.user_id OR wd_hands.hand_no IS DISTINCT FROM EXCLUDED.hand_no;

  FOR b IN SELECT * FROM jsonb_array_elements(COALESCE(_book, '[]'::jsonb)) LOOP
    PERFORM public.wd_book_coins((b->>'uid')::uuid, (b->>'amount')::integer, b->>'reason', _table, NULLIF(b->>'hand', '')::integer);
  END LOOP;

  FOR s IN SELECT * FROM jsonb_array_elements(COALESCE(_stats, '[]'::jsonb)) LOOP
    UPDATE public.wd_players SET
      games = games + COALESCE((s->>'games')::integer, 0), wins = wins + COALESCE((s->>'wins')::integer, 0),
      changas = changas + COALESCE((s->>'changas')::integer, 0), points = points + COALESCE((s->>'points')::integer, 0), updated_at = now()
    WHERE user_id = (s->>'uid')::uuid;
  END LOOP;

  UPDATE public.wd_tables SET
    status = COALESCE(_table_patch->>'status', status),
    reason = COALESCE(_table_patch->>'reason', reason),
    seats  = COALESCE(_table_patch->'seats', seats),
    active_at = now()
  WHERE id = _table;

  RETURN cur;
END $$;
REVOKE ALL ON FUNCTION public.wd_commit_game(uuid, integer, text, integer, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wd_commit_game(uuid, integer, text, integer, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb) TO service_role;

-- stoelen wijzigen zonder dat twee spelers tegelijk op dezelfde plek gaan zitten
CREATE OR REPLACE FUNCTION public.wd_set_seats(_table uuid, _expected jsonb, _seats jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.wd_tables SET seats = _seats, active_at = now() WHERE id = _table AND seats = _expected AND status = 'open';
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.wd_set_seats(uuid, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wd_set_seats(uuid, jsonb, jsonb) TO service_role;

-- tafels zonder activiteit sluiten (na 2 uur)
CREATE OR REPLACE FUNCTION public.wd_close_idle(_before timestamptz)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n integer;
BEGIN
  UPDATE public.wd_tables SET status = 'closed', reason = 'inactief' WHERE status IN ('open', 'playing') AND active_at < _before;
  GET DIAGNOSTICS n = ROW_COUNT; RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.wd_close_idle(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wd_close_idle(timestamptz) TO service_role;

COMMIT;
