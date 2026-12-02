-- =====================================================================
-- Beveiliging deel 2: verborgen handen, scheidsrechter-weergave en
-- servercontrole in de klassieke modus
-- =====================================================================
-- Wat dit doet:
--  1. Spelers kunnen de tabel games niet meer direct lezen (daar staan alle
--     handen en de boneyard in). Ze lezen het spel via get_game_view(), dat
--     alleen hun eigen hand (en die van bots, die zij aansturen) laat zien.
--     Andere handen en de boneyard worden omgekeerde stenen
--     ({"value1":-1,"value2":-1,"hidden":true}); het aantal blijft zichtbaar.
--  2. Admins/moderators die NIET meespelen zien alles (scheidsrechter).
--  3. Realtime loopt via game_sync: een kopie van de spelstand zonder
--     geheime informatie.
--  4. Klassieke modus: de server deelt de stenen, laat trekken uit de
--     boneyard via classic_draw_tile() lopen en controleert elke zet
--     (juiste beurt, steen uit eigen hand, steen past bij een open eind,
--     maximaal één steen per zet). De server bepaalt winst en blokkade.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Hulpfuncties: stenen als sleutels ("2-5") en multiset-bewerkingen
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._sec_tile_key(_t jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT CASE
    WHEN jsonb_typeof(_t) = 'object'
     AND (_t ->> 'value1') ~ '^[0-6]$'
     AND (_t ->> 'value2') ~ '^[0-6]$'
    THEN least((_t ->> 'value1')::int, (_t ->> 'value2')::int)::text || '-' ||
         greatest((_t ->> 'value1')::int, (_t ->> 'value2')::int)::text
  END;
$$;

CREATE OR REPLACE FUNCTION public._sec_tile_keys(_arr jsonb)
RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT COALESCE(array_agg(k ORDER BY k), '{}'::text[])
  FROM (
    SELECT public._sec_tile_key(e) AS k
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_arr) = 'array' THEN _arr ELSE '[]'::jsonb END) e
  ) s
  WHERE k IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION public._sec_board_keys(_dominoes jsonb)
RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT COALESCE(array_agg(k ORDER BY k), '{}'::text[])
  FROM (
    SELECT public._sec_tile_key(d.v -> 'data') AS k
    FROM jsonb_each(CASE WHEN jsonb_typeof(_dominoes) = 'object' THEN _dominoes ELSE '{}'::jsonb END) AS d(key, v)
  ) s
  WHERE k IS NOT NULL;
$$;

-- _a min _b (elk element van _b haalt één exemplaar uit _a)
CREATE OR REPLACE FUNCTION public._sec_ms_minus(_a text[], _b text[])
RETURNS text[] LANGUAGE plpgsql IMMUTABLE SET search_path TO '' AS $$
DECLARE
  r text[] := COALESCE(_a, '{}'::text[]);
  x text;
  p int;
BEGIN
  FOREACH x IN ARRAY COALESCE(_b, '{}'::text[]) LOOP
    p := array_position(r, x);
    IF p IS NOT NULL THEN
      r := r[1:p-1] || r[p+1:cardinality(r)];
    END IF;
  END LOOP;
  RETURN r;
END;
$$;

-- Zit multiset _b helemaal in _a?
CREATE OR REPLACE FUNCTION public._sec_ms_contains(_a text[], _b text[])
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT cardinality(public._sec_ms_minus(_a, _b))
       = cardinality(COALESCE(_a, '{}'::text[])) - cardinality(COALESCE(_b, '{}'::text[]));
$$;

CREATE OR REPLACE FUNCTION public._sec_ms_equal(_a text[], _b text[])
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT COALESCE((SELECT array_agg(x ORDER BY x) FROM unnest(COALESCE(_a, '{}'::text[])) x), '{}'::text[])
       = COALESCE((SELECT array_agg(x ORDER BY x) FROM unnest(COALESCE(_b, '{}'::text[])) x), '{}'::text[]);
$$;

CREATE OR REPLACE FUNCTION public._sec_hand_pips(_hand jsonb)
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT COALESCE(sum((e ->> 'value1')::int + (e ->> 'value2')::int), 0)::int
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_hand) = 'array' THEN _hand ELSE '[]'::jsonb END) e
  WHERE public._sec_tile_key(e) IS NOT NULL;
$$;

-- Waardes van de open einden in een spelstand
CREATE OR REPLACE FUNCTION public._sec_open_values(_gs jsonb)
RETURNS integer[] LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT COALESCE(array_agg(DISTINCT (e ->> 'value')::int), '{}'::int[])
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_gs -> 'openEnds') = 'array' THEN _gs -> 'openEnds' ELSE '[]'::jsonb END) e
  WHERE (e ->> 'value') ~ '^[0-6]$';
$$;

-- Aantal open einden waar een steen (a,b) op past (voor changa-controle)
CREATE OR REPLACE FUNCTION public._sec_open_end_hits(_gs jsonb, _a integer, _b integer)
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT count(*)::int
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_gs -> 'openEnds') = 'array' THEN _gs -> 'openEnds' ELSE '[]'::jsonb END) e
  WHERE (e ->> 'value') ~ '^[0-6]$' AND (e ->> 'value')::int IN (_a, _b);
$$;


-- ---------------------------------------------------------------------
-- Wie mag welke hand zien?
-- ---------------------------------------------------------------------
-- Positie van de ingelogde gebruiker als menselijke speler in de lobby (of NULL).
CREATE OR REPLACE FUNCTION public._sec_caller_position(_lobby_id uuid)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT lp.player_position
  FROM public.lobby_players lp
  WHERE lp.lobby_id = _lobby_id
    AND lp.user_id = (auth.uid())::text
    AND COALESCE(lp.is_bot, false) = false
  ORDER BY lp.player_position
  LIMIT 1;
$$;

-- Eigen positie + alle bot-posities (bots worden door de spelers aangestuurd).
CREATE OR REPLACE FUNCTION public._sec_visible_positions(_lobby_id uuid)
RETURNS integer[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  _me integer := public._sec_caller_position(_lobby_id);
BEGIN
  IF _me IS NULL THEN
    RETURN '{}'::int[];
  END IF;
  RETURN ARRAY[_me] || COALESCE((
    SELECT array_agg(lp.player_position ORDER BY lp.player_position)
    FROM public.lobby_players lp
    WHERE lp.lobby_id = _lobby_id AND COALESCE(lp.is_bot, false) = true
  ), '{}'::int[]);
END;
$$;

CREATE OR REPLACE FUNCTION public._sec_is_lobby_creator(_lobby_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.lobbies l
    WHERE l.id = _lobby_id AND l.created_by = (auth.uid())::text
  );
$$;

-- Verberg handen (behalve _visible) en de boneyard. Na afloop van het spel
-- (of voor de scheidsrechter) wordt alles getoond.
CREATE OR REPLACE FUNCTION public._sec_mask_state(_gs jsonb, _visible integer[], _reveal boolean)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path TO '' AS $$
DECLARE
  r jsonb := COALESCE(_gs, '{}'::jsonb) - 'playerHand';
  _ph constant jsonb := '{"value1":-1,"value2":-1,"hidden":true}'::jsonb;
  _hands jsonb;
  _out jsonb := '[]'::jsonb;
  _h jsonb;
  i int;
BEGIN
  IF _reveal OR COALESCE(r ->> 'isGameOver', 'false') = 'true' THEN
    RETURN r;
  END IF;

  IF jsonb_typeof(r -> 'playerHands') = 'array' THEN
    _hands := r -> 'playerHands';
    FOR i IN 0 .. jsonb_array_length(_hands) - 1 LOOP
      _h := _hands -> i;
      IF i = ANY(COALESCE(_visible, '{}'::int[])) THEN
        _out := _out || jsonb_build_array(_h);
      ELSE
        _out := _out || jsonb_build_array(COALESCE((
          SELECT jsonb_agg(_ph)
          FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_h) = 'array' THEN _h ELSE '[]'::jsonb END)
        ), '[]'::jsonb));
      END IF;
    END LOOP;
    r := jsonb_set(r, '{playerHands}', _out, true);
  END IF;

  IF jsonb_typeof(r -> 'boneyard') = 'array' THEN
    r := jsonb_set(r, '{boneyard}', COALESCE((
      SELECT jsonb_agg(CASE WHEN jsonb_typeof(e) = 'object' THEN _ph ELSE 'null'::jsonb END ORDER BY o)
      FROM jsonb_array_elements(r -> 'boneyard') WITH ORDINALITY AS x(e, o)
    ), '[]'::jsonb), true);
  END IF;

  RETURN r;
END;
$$;


-- ---------------------------------------------------------------------
-- Klassieke modus: server deelt de stenen
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._sec_is_fresh_classic_state(_gs jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT COALESCE(_gs ->> 'wegaPhase', '') = ''
     AND COALESCE(_gs ->> 'isGameOver', 'false') <> 'true'
     AND COALESCE(_gs -> 'dominoes', '{}'::jsonb) = '{}'::jsonb
     AND COALESCE(_gs -> 'board', '{}'::jsonb) = '{}'::jsonb;
$$;

CREATE OR REPLACE FUNCTION public._sec_classic_deal(_gs jsonb, _lobby_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  _n int;
  _tiles jsonb;
  _hands jsonb := '[]'::jsonb;
  _boneyard jsonb;
  _starter int := 0;
  _found boolean := false;
  i int; d int; hi int; lo int;
  r jsonb;
BEGIN
  SELECT count(*)::int INTO _n FROM public.lobby_players WHERE lobby_id = _lobby_id;
  IF _n IS NULL OR _n < 1 THEN
    _n := GREATEST(CASE WHEN jsonb_typeof(_gs -> 'playerHands') = 'array' THEN jsonb_array_length(_gs -> 'playerHands') ELSE 0 END, 1);
  END IF;
  _n := LEAST(_n, 4);

  SELECT jsonb_agg(t ORDER BY gen_random_uuid()) INTO _tiles
  FROM (
    SELECT jsonb_build_object('value1', a, 'value2', b) AS t
    FROM generate_series(0, 6) a, generate_series(0, 6) b
    WHERE b >= a
  ) s;

  FOR i IN 0 .. _n - 1 LOOP
    _hands := _hands || jsonb_build_array((
      SELECT jsonb_agg(e ORDER BY o)
      FROM jsonb_array_elements(_tiles) WITH ORDINALITY AS x(e, o)
      WHERE o > i * 7 AND o <= (i + 1) * 7
    ));
  END LOOP;

  SELECT COALESCE(jsonb_agg(e ORDER BY o), '[]'::jsonb) INTO _boneyard
  FROM jsonb_array_elements(_tiles) WITH ORDINALITY AS x(e, o)
  WHERE o > _n * 7;

  -- Wie begint: hoogste dubbel, anders hoogste steen (zelfde regel als de app).
  <<doubles>>
  FOR d IN REVERSE 6 .. 0 LOOP
    FOR i IN 0 .. _n - 1 LOOP
      IF EXISTS (
        SELECT 1 FROM jsonb_array_elements(_hands -> i) e
        WHERE (e ->> 'value1')::int = d AND (e ->> 'value2')::int = d
      ) THEN
        _starter := i; _found := true;
        EXIT doubles;
      END IF;
    END LOOP;
  END LOOP;

  IF NOT _found THEN
    <<singles>>
    FOR hi IN REVERSE 6 .. 1 LOOP
      FOR lo IN REVERSE hi - 1 .. 0 LOOP
        FOR i IN 0 .. _n - 1 LOOP
          IF EXISTS (
            SELECT 1 FROM jsonb_array_elements(_hands -> i) e
            WHERE public._sec_tile_key(e) = lo::text || '-' || hi::text
          ) THEN
            _starter := i; _found := true;
            EXIT singles;
          END IF;
        END LOOP;
      END LOOP;
    END LOOP;
  END IF;

  r := COALESCE(_gs, '{}'::jsonb) - ARRAY[
    'playerHand', 'winner_position', 'gameEndReason', 'consecutivePasses', 'refereeView'
  ];
  r := r || jsonb_build_object(
    'dominoes', '{}'::jsonb,
    'board', '{}'::jsonb,
    'openEnds', '[]'::jsonb,
    'forbiddens', '{}'::jsonb,
    'nextDominoId', 0,
    'spinnerId', NULL,
    'isGameOver', false,
    'selectedHandIndex', NULL,
    'playerHands', _hands,
    'boneyard', _boneyard
  );
  RETURN jsonb_build_object('state', r, 'starter', _starter);
END;
$$;

REVOKE ALL ON FUNCTION public._sec_classic_deal(jsonb, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._sec_classic_deal(jsonb, uuid) TO authenticated;


-- ---------------------------------------------------------------------
-- Bewaking van schrijfacties uit de browser (vervangt de versie uit deel 1;
-- het Wega-gedeelte is ongewijzigd, het klassieke gedeelte is nieuw).
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._sec_games_client_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
DECLARE
  _from_client boolean;
  _s record;
  _old_phase text;
  _old_hands_empty boolean;
  _resettable boolean;
  _wega_protected text[] := ARRAY[
    'playerHands', 'boneyard', 'dominoes', 'board', 'openEnds', 'nextDominoId',
    'gameMode', 'wegaPhase', 'wegaStake',
    'isGameOver', 'winner_position', 'gameEndReason',
    'consecutivePasses', 'lastPlacerPosition', 'lastPlacerUserId', 'openingPlacements',
    'lastPasserAt', 'lastPasserPosition',
    'wegaClaimIndex', 'wegaClaimMissed', 'wegaClaimSequence', 'wegaClaimStartedAt',
    'wegaPenaltyClaimer', 'wegaStarterClaim', 'wegaVerzuimer',
    'coinRewardSnapshot'
  ];
  -- klassiek
  _old jsonb;
  _new jsonb;
  _gs jsonb;
  _deal jsonb;
  _caller_pos int;
  _visible int[];
  _hands_old jsonb;
  _hand_new jsonb;
  _merged jsonb := '[]'::jsonb;
  _removed text[] := '{}'::text[];
  _rm text[];
  _mover int;
  _n int;
  i int;
  _bo text[];
  _bn text[];
  _openv int[];
  _a int;
  _b int;
  _w int;
  _reason text;
BEGIN
  _from_client :=
    current_user IN ('authenticated', 'anon')
    OR COALESCE(current_setting('app.client_game_write', true), '') = 'on';

  IF NOT _from_client THEN
    RETURN NEW;
  END IF;

  IF auth.uid() IS NOT NULL AND public.can_moderate(auth.uid()) THEN
    RETURN NEW;
  END IF;

  SELECT * INTO _s FROM public._sec_lobby_settings(NEW.lobby_id);

  -- ================= Klassieke modus =================
  IF COALESCE(_s.game_mode, 'classic') <> 'wega_di_sen' THEN
    _new := COALESCE(NEW.game_state, '{}'::jsonb);

    IF TG_OP = 'INSERT' THEN
      IF NOT public._sec_is_fresh_classic_state(_new) THEN
        RAISE EXCEPTION 'Ongeldige startstand' USING ERRCODE = '42501';
      END IF;
      _deal := public._sec_classic_deal(_new, NEW.lobby_id);
      NEW.game_state := (_deal -> 'state') || jsonb_build_object('coinRewardSnapshot', COALESCE(_s.coin_reward, 0));
      NEW.current_player_turn := (_deal ->> 'starter')::int;
      NEW.winner_position := NULL;
      RETURN NEW;
    END IF;

    NEW.lobby_id := OLD.lobby_id;
    _old := COALESCE(OLD.game_state, '{}'::jsonb);
    _caller_pos := public._sec_caller_position(NEW.lobby_id);

    -- Nieuw spel: alleen als het vorige voorbij is, of door de host/maker.
    IF public._sec_is_fresh_classic_state(_new)
       AND (
          jsonb_typeof(_old -> 'playerHands') IS DISTINCT FROM 'array'
         OR COALESCE(_old ->> 'isGameOver', 'false') = 'true'
         OR COALESCE(NULLIF(_new ->> 'resetCounter', '')::int, 0) > COALESCE(NULLIF(_old ->> 'resetCounter', '')::int, 0)
       )
       AND (
         COALESCE(_old ->> 'isGameOver', 'false') = 'true'
         OR jsonb_typeof(_old -> 'playerHands') IS DISTINCT FROM 'array'
         OR _caller_pos = 0
         OR public._sec_is_lobby_creator(NEW.lobby_id)
       )
     THEN
      _deal := public._sec_classic_deal(_new, NEW.lobby_id);
      NEW.game_state := (_deal -> 'state') || jsonb_build_object('coinRewardSnapshot', COALESCE(_s.coin_reward, 0));
      NEW.current_player_turn := (_deal ->> 'starter')::int;
      NEW.winner_position := NULL;
      NEW.status := 'active';
      RETURN NEW;
    END IF;

    -- Spel is al afgelopen: niets meer aan de uitkomst veranderen.
    IF COALESCE(_old ->> 'isGameOver', 'false') = 'true' THEN
      NEW.game_state := public._sec_restore_keys(_new, _old, ARRAY[
        'playerHands', 'boneyard', 'dominoes', 'board', 'openEnds',
        'isGameOver', 'winner_position', 'gameEndReason', 'coinRewardSnapshot'
      ]) - 'playerHand';
      NEW.current_player_turn := OLD.current_player_turn;
      NEW.winner_position := OLD.winner_position;
      RETURN NEW;
    END IF;

    _hands_old := CASE WHEN jsonb_typeof(_old -> 'playerHands') = 'array' THEN _old -> 'playerHands' ELSE '[]'::jsonb END;
    _n := jsonb_array_length(_hands_old);
    _visible := public._sec_visible_positions(NEW.lobby_id);

    -- Handen samenvoegen: alleen zichtbare handen mogen veranderen, en dan
    -- alleen kleiner worden (trekken gaat via classic_draw_tile).
    FOR i IN 0 .. _n - 1 LOOP
      _hand_new := _new -> 'playerHands' -> i;
      IF i = ANY(_visible)
         AND jsonb_typeof(_hand_new) = 'array'
         AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(_hand_new) e WHERE (e ->> 'hidden') = 'true')
      THEN
        IF jsonb_array_length(_hand_new) <> cardinality(public._sec_tile_keys(_hand_new)) THEN
          RAISE EXCEPTION 'Ongeldige zet: onbekende steen in hand' USING ERRCODE = '42501';
        END IF;
        IF NOT public._sec_ms_contains(public._sec_tile_keys(_hands_old -> i), public._sec_tile_keys(_hand_new)) THEN
          RAISE EXCEPTION 'Ongeldige zet: hand bevat stenen die je niet hebt' USING ERRCODE = '42501';
        END IF;
        _rm := public._sec_ms_minus(public._sec_tile_keys(_hands_old -> i), public._sec_tile_keys(_hand_new));
        IF cardinality(_rm) > 0 THEN
          _removed := _removed || _rm;
          _mover := i;
        END IF;
        _merged := _merged || jsonb_build_array(_hand_new);
      ELSE
        _merged := _merged || jsonb_build_array(_hands_old -> i);
      END IF;
    END LOOP;

    _bo := public._sec_board_keys(_old -> 'dominoes');
    _bn := public._sec_board_keys(_new -> 'dominoes');

    IF NOT public._sec_ms_contains(_bn, _bo) THEN
      RAISE EXCEPTION 'Ongeldige zet: stenen verdwenen van tafel' USING ERRCODE = '42501';
    END IF;
    IF NOT public._sec_ms_equal(public._sec_ms_minus(_bn, _bo), _removed) THEN
      RAISE EXCEPTION 'Ongeldige zet: stenen op tafel kloppen niet met de hand' USING ERRCODE = '42501';
    END IF;
    IF cardinality(_removed) > 1 THEN
      RAISE EXCEPTION 'Ongeldige zet: maximaal één steen per beurt' USING ERRCODE = '42501';
    END IF;

    IF cardinality(_removed) = 1 THEN
      IF _mover IS DISTINCT FROM OLD.current_player_turn THEN
        RAISE EXCEPTION 'Ongeldige zet: niet aan de beurt' USING ERRCODE = '42501';
      END IF;
      _a := split_part(_removed[1], '-', 1)::int;
      _b := split_part(_removed[1], '-', 2)::int;
      _openv := public._sec_open_values(_old);
      IF cardinality(_bo) > 0 AND cardinality(_openv) > 0
         AND NOT (_a = ANY(_openv) OR _b = ANY(_openv)) THEN
        RAISE EXCEPTION 'Ongeldige zet: steen past niet' USING ERRCODE = '42501';
      END IF;
    ELSIF NEW.current_player_turn IS DISTINCT FROM OLD.current_player_turn THEN
      -- Passen: alleen voor een speler die je zelf bestuurt.
      IF NOT (OLD.current_player_turn = ANY(_visible)) THEN
        NEW.current_player_turn := OLD.current_player_turn;
      END IF;
    END IF;

    -- Nieuwe stand: samengevoegde handen, boneyard van de server.
    _gs := _new || jsonb_build_object('playerHands', _merged, 'boneyard', COALESCE(_old -> 'boneyard', '[]'::jsonb));
    _gs := public._sec_restore_keys(_gs, _old, ARRAY['coinRewardSnapshot', 'isGameOver', 'winner_position', 'gameEndReason']) - ARRAY['playerHand', 'refereeView'];

    -- De server bepaalt of het spel voorbij is.
    SELECT (o - 1)::int INTO _w
    FROM jsonb_array_elements(_merged) WITH ORDINALITY AS h(hand, o)
    WHERE jsonb_typeof(hand) = 'array' AND jsonb_array_length(hand) = 0
    ORDER BY o LIMIT 1;

    IF _w IS NOT NULL THEN
      _reason := 'normal';
      IF COALESCE(_new ->> 'gameEndReason', '') = 'changa'
         AND cardinality(_removed) = 1
         AND _mover = _w
         AND public._sec_open_end_hits(_old, _a, _b) >= 2 THEN
        _reason := 'changa';
      END IF;
      _gs := _gs || jsonb_build_object('isGameOver', true, 'winner_position', _w, 'gameEndReason', _reason);
      NEW.winner_position := _w;
    ELSE
      _openv := public._sec_open_values(_gs);
      IF cardinality(public._sec_board_keys(_gs -> 'dominoes')) > 0
         AND cardinality(_openv) > 0
         AND NOT EXISTS (
           SELECT 1
           FROM jsonb_array_elements(_merged) h,
                jsonb_array_elements(CASE WHEN jsonb_typeof(h) = 'array' THEN h ELSE '[]'::jsonb END) t
           WHERE public._sec_tile_key(t) IS NOT NULL
             AND ((t ->> 'value1')::int = ANY(_openv) OR (t ->> 'value2')::int = ANY(_openv))
         )
         AND NOT EXISTS (
           SELECT 1
           FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_gs -> 'boneyard') = 'array' THEN _gs -> 'boneyard' ELSE '[]'::jsonb END) t
           WHERE public._sec_tile_key(t) IS NOT NULL
             AND ((t ->> 'value1')::int = ANY(_openv) OR (t ->> 'value2')::int = ANY(_openv))
         )
      THEN
        SELECT (o - 1)::int INTO _w
        FROM jsonb_array_elements(_merged) WITH ORDINALITY AS h(hand, o)
        ORDER BY public._sec_hand_pips(hand), o
        LIMIT 1;
        _gs := _gs || jsonb_build_object('isGameOver', true, 'winner_position', _w, 'gameEndReason', 'blocked');
        NEW.winner_position := _w;
      END IF;
    END IF;

    NEW.game_state := _gs;
    RETURN NEW;
  END IF;

  -- ================= Wega di sen (ongewijzigd t.o.v. deel 1) =================
  IF TG_OP = 'INSERT' THEN
    IF public._sec_is_fresh_wega_state(NEW.game_state) THEN
      NEW.game_state := public._sec_fresh_wega_state(NEW.game_state, NEW.lobby_id)
        || jsonb_build_object('coinRewardSnapshot', COALESCE(_s.coin_reward, 0));
      NEW.current_player_turn := 0;
      NEW.winner_position := NULL;
      NEW.status := 'active';
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Wega: ongeldige startstand' USING ERRCODE = '42501';
  END IF;

  NEW.lobby_id := OLD.lobby_id;
  _old_phase := OLD.game_state ->> 'wegaPhase';
  _old_hands_empty := NOT EXISTS (
    SELECT 1
    FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(OLD.game_state -> 'playerHands') = 'array' THEN OLD.game_state -> 'playerHands' ELSE '[]'::jsonb END
    ) h
    WHERE jsonb_typeof(h) = 'array' AND jsonb_array_length(h) > 0
  );
  _resettable :=
    _old_phase IS NULL
    OR _old_phase = 'ended'
    OR COALESCE((OLD.game_state ->> 'isGameOver')::boolean, false)
    OR OLD.status = 'finished'
    OR (_old_phase = 'drawing' AND _old_hands_empty);

  IF _resettable AND public._sec_is_fresh_wega_state(NEW.game_state) THEN
    NEW.game_state := public._sec_fresh_wega_state(NEW.game_state, NEW.lobby_id)
      || jsonb_build_object('coinRewardSnapshot', COALESCE(_s.coin_reward, 0));
    NEW.current_player_turn := 0;
    NEW.winner_position := NULL;
    NEW.status := 'active';
    RETURN NEW;
  END IF;

  NEW.game_state := public._sec_restore_keys(NEW.game_state, OLD.game_state, _wega_protected) - ARRAY['playerHand', 'refereeView'];
  NEW.current_player_turn := OLD.current_player_turn;
  NEW.status := OLD.status;
  NEW.winner_position := OLD.winner_position;
  RETURN NEW;
END;
$$;


-- ---------------------------------------------------------------------
-- Trekken uit de boneyard (klassiek) - alleen via de server
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.classic_draw_tile(_lobby_id uuid, _position integer, _index integer DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  _g public.games;
  _gs jsonb;
  _bone jsonb;
  _len int;
  _pick int;
  _tile jsonb;
  _hand jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF NOT (_position = ANY(public._sec_visible_positions(_lobby_id))) THEN
    RAISE EXCEPTION 'Niet toegestaan voor deze speler' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO _g FROM public.games WHERE lobby_id = _lobby_id ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
  IF _g.id IS NULL THEN
    RAISE EXCEPTION 'Game not found';
  END IF;
  _gs := COALESCE(_g.game_state, '{}'::jsonb);

  IF COALESCE(_gs ->> 'wegaPhase', '') <> '' THEN
    RAISE EXCEPTION 'Niet beschikbaar in Wega' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(_gs ->> 'isGameOver', 'false') = 'true' THEN
    RAISE EXCEPTION 'Het spel is al afgelopen' USING ERRCODE = '42501';
  END IF;
  IF _g.current_player_turn IS DISTINCT FROM _position THEN
    RAISE EXCEPTION 'Niet aan de beurt' USING ERRCODE = '42501';
  END IF;

  -- Alleen echte stenen (geen lege plekken) tellen.
  SELECT COALESCE(jsonb_agg(e ORDER BY o), '[]'::jsonb) INTO _bone
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_gs -> 'boneyard') = 'array' THEN _gs -> 'boneyard' ELSE '[]'::jsonb END) WITH ORDINALITY AS x(e, o)
  WHERE public._sec_tile_key(e) IS NOT NULL;
  _len := jsonb_array_length(_bone);
  IF _len = 0 THEN
    RAISE EXCEPTION 'De boneyard is leeg' USING ERRCODE = '42501';
  END IF;

  IF _index IS NOT NULL AND _index >= 0 AND _index < _len THEN
    _pick := _index;
  ELSE
    _pick := floor(random() * _len)::int;
  END IF;

  _tile := _bone -> _pick;
  _bone := _bone - _pick;
  _hand := COALESCE(_gs -> 'playerHands' -> _position, '[]'::jsonb) || jsonb_build_array(_tile);

  _gs := jsonb_set(_gs, ARRAY['playerHands', _position::text], _hand, true);
  _gs := jsonb_set(_gs, '{boneyard}', _bone, true);

  UPDATE public.games SET game_state = _gs, updated_at = now() WHERE id = _g.id;
  RETURN _tile;
END;
$$;

REVOKE ALL ON FUNCTION public.classic_draw_tile(uuid, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.classic_draw_tile(uuid, integer, integer) TO authenticated;


-- ---------------------------------------------------------------------
-- Spel lezen: eigen hand + bots zichtbaar, rest omgedraaid.
-- Scheidsrechter: moderator/admin die niet meespeelt (of _referee = true).
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_game_view(_lobby_id uuid, _referee boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  _uid uuid := auth.uid();
  _mod boolean;
  _pos int;
  _is_member boolean;
  _g public.games;
  _state jsonb;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  _mod := public.can_moderate(_uid);
  _pos := public._sec_caller_position(_lobby_id);
  _is_member := EXISTS (
    SELECT 1 FROM public.lobby_players WHERE lobby_id = _lobby_id AND user_id = _uid::text
  );
  IF NOT _is_member AND NOT _mod THEN
    RAISE EXCEPTION 'Not authorized to view this game' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO _g FROM public.games WHERE lobby_id = _lobby_id ORDER BY created_at DESC LIMIT 1;
  IF _g.id IS NULL THEN
    RETURN NULL;
  END IF;

  IF _mod AND (_referee OR _pos IS NULL) THEN
    _state := public._sec_mask_state(_g.game_state, NULL, true) || '{"refereeView": true}'::jsonb;
  ELSE
    _state := public._sec_mask_state(_g.game_state, public._sec_visible_positions(_lobby_id), false);
  END IF;

  RETURN to_jsonb(_g) || jsonb_build_object('game_state', _state);
END;
$$;

REVOKE ALL ON FUNCTION public.get_game_view(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_game_view(uuid, boolean) TO authenticated;


-- Spel(len) van een lobby verwijderen (de lobby doet DELETE + INSERT bij start).
CREATE OR REPLACE FUNCTION public.delete_lobby_games(_lobby_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF NOT (
    public.can_moderate(auth.uid())
    OR EXISTS (SELECT 1 FROM public.lobby_players WHERE lobby_id = _lobby_id AND user_id = (auth.uid())::text)
  ) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.games WHERE lobby_id = _lobby_id;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_lobby_games(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_lobby_games(uuid) TO authenticated;


-- ---------------------------------------------------------------------
-- game_sync: openbare kopie van de spelstand voor realtime (geen geheimen)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.game_sync (
  game_id uuid PRIMARY KEY REFERENCES public.games(id) ON DELETE CASCADE,
  lobby_id uuid NOT NULL,
  current_player_turn integer,
  status text,
  winner_position integer,
  public_state jsonb,
  created_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS game_sync_lobby_id_idx ON public.game_sync (lobby_id);
ALTER TABLE public.game_sync REPLICA IDENTITY FULL;
ALTER TABLE public.game_sync ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Players and moderators can view game sync" ON public.game_sync;
CREATE POLICY "Players and moderators can view game sync"
  ON public.game_sync FOR SELECT TO authenticated
  USING (
    public.can_moderate(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.lobby_players lp
      WHERE lp.lobby_id = game_sync.lobby_id AND lp.user_id = (auth.uid())::text
    )
  );

REVOKE ALL ON public.game_sync FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.game_sync FROM authenticated;
GRANT SELECT ON public.game_sync TO authenticated;

CREATE OR REPLACE FUNCTION public._sec_games_sync()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  INSERT INTO public.game_sync (game_id, lobby_id, current_player_turn, status, winner_position, public_state, created_at, updated_at)
  VALUES (NEW.id, NEW.lobby_id, NEW.current_player_turn, NEW.status, NEW.winner_position,
          public._sec_mask_state(NEW.game_state, '{}'::int[], false), NEW.created_at, COALESCE(NEW.updated_at, now()))
  ON CONFLICT (game_id) DO UPDATE SET
    lobby_id = EXCLUDED.lobby_id,
    current_player_turn = EXCLUDED.current_player_turn,
    status = EXCLUDED.status,
    winner_position = EXCLUDED.winner_position,
    public_state = EXCLUDED.public_state,
    updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sec_games_sync ON public.games;
CREATE TRIGGER trg_sec_games_sync
  AFTER INSERT OR UPDATE ON public.games
  FOR EACH ROW EXECUTE FUNCTION public._sec_games_sync();

-- Bestaande spellen meteen overnemen.
INSERT INTO public.game_sync (game_id, lobby_id, current_player_turn, status, winner_position, public_state, created_at, updated_at)
SELECT g.id, g.lobby_id, g.current_player_turn, g.status, g.winner_position,
       public._sec_mask_state(g.game_state, '{}'::int[], false), g.created_at, COALESCE(g.updated_at, now())
FROM public.games g
ON CONFLICT (game_id) DO NOTHING;

-- Realtime aanzetten voor game_sync.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'game_sync'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.game_sync;
  END IF;
END
$$;


-- ---------------------------------------------------------------------
-- games: alleen moderators/admins mogen de tabel nog direct lezen.
-- Spelers lezen via get_game_view(); schrijven via de bestaande functies.
-- ---------------------------------------------------------------------
DO $$
DECLARE
  p record;
BEGIN
  FOR p IN
    SELECT policyname, cmd
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'games'
      AND cmd IN ('SELECT', 'ALL', 'UPDATE', 'DELETE')
      AND COALESCE(qual, '') ILIKE '%lobby_players%'
  LOOP
    EXECUTE format('DROP POLICY %I ON public.games', p.policyname);
  END LOOP;
END
$$;

DROP POLICY IF EXISTS "Moderators can view all games" ON public.games;
CREATE POLICY "Moderators can view all games"
  ON public.games FOR SELECT TO authenticated
  USING (public.can_moderate(auth.uid()));


-- ---------------------------------------------------------------------
-- Herstel: record_game_outcome uit deel 1 gaf bij een geblokkeerd spel de
-- fout 'column reference "pips" is ambiguous'. Kolommen hernoemd.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_game_outcome(_game_id uuid, _lobby_id uuid, _winner_user_id uuid, _is_blocked boolean, _players jsonb)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  _game public.games;
  _gs jsonb;
  _hands jsonb;
  _reason text;
  _blocked boolean;
  _changa boolean;
  _winner_pos int;
  _winner_user uuid;
  _min_pips int;
  _tied_positions int[] := '{}';
  _tied_count int := 0;
  _client jsonb;
  p record;
  active_season uuid; me_in_lobby boolean; uid uuid; pos int; pts int; pips int;
  won bool; slams int; turns int; uname text; won_changa bool; is_tied bool;
  _stake int; _seats int; _pot int; _streak int; _bonus int; _share int;
BEGIN
  SELECT public.can_moderate(auth.uid()) OR EXISTS (
    SELECT 1 FROM public.lobby_players lp WHERE lp.lobby_id = _lobby_id AND lp.user_id = (auth.uid())::text
  ) INTO me_in_lobby;
  IF NOT me_in_lobby THEN RAISE EXCEPTION 'Not authorized to record this game outcome'; END IF;
  IF EXISTS (SELECT 1 FROM public.game_results WHERE game_id = _game_id) THEN RETURN true; END IF;

  -- Het spel moet echt bestaan, bij deze lobby horen en afgelopen zijn.
  SELECT * INTO _game FROM public.games WHERE id = _game_id AND lobby_id = _lobby_id FOR UPDATE;
  IF _game.id IS NULL THEN RAISE EXCEPTION 'Game not found for this lobby'; END IF;
  _gs := COALESCE(_game.game_state, '{}'::jsonb);
  IF NOT (COALESCE((_gs ->> 'isGameOver')::boolean, false) OR _game.status = 'finished') THEN
    RAISE EXCEPTION 'Game is not finished';
  END IF;
  -- Nogmaals controleren nu de rij vergrendeld is (gelijktijdige aanroepen).
  IF EXISTS (SELECT 1 FROM public.game_results WHERE game_id = _game_id) THEN RETURN true; END IF;

  _hands   := CASE WHEN jsonb_typeof(_gs -> 'playerHands') = 'array' THEN _gs -> 'playerHands' ELSE '[]'::jsonb END;
  _reason  := _gs ->> 'gameEndReason';
  _blocked := _reason = 'blocked';
  _changa  := _reason = 'changa';

  _winner_pos := COALESCE(NULLIF(_gs ->> 'winner_position', '')::int, _game.winner_position);
  IF _winner_pos IS NULL THEN
    SELECT (o - 1)::int INTO _winner_pos
    FROM jsonb_array_elements(_hands) WITH ORDINALITY AS h(hand, o)
    WHERE jsonb_typeof(hand) = 'array' AND jsonb_array_length(hand) = 0
    ORDER BY o LIMIT 1;
  END IF;

  -- Gelijkspel bij geblokkeerd spel: meerdere spelers met het laagste aantal ogen.
  IF _blocked THEN
    WITH pip AS (
      SELECT lp.player_position AS p_pos,
             COALESCE((
               SELECT sum((t ->> 'value1')::int + (t ->> 'value2')::int)
               FROM jsonb_array_elements(
                 CASE WHEN jsonb_typeof(_hands -> lp.player_position) = 'array' THEN _hands -> lp.player_position ELSE '[]'::jsonb END
               ) t
             ), 0)::int AS p_pips
      FROM public.lobby_players lp WHERE lp.lobby_id = _lobby_id
    )
    SELECT min(p_pips) INTO _min_pips FROM pip;
    WITH pip AS (
      SELECT lp.player_position AS p_pos,
             COALESCE((
               SELECT sum((t ->> 'value1')::int + (t ->> 'value2')::int)
               FROM jsonb_array_elements(
                 CASE WHEN jsonb_typeof(_hands -> lp.player_position) = 'array' THEN _hands -> lp.player_position ELSE '[]'::jsonb END
               ) t
             ), 0)::int AS p_pips
      FROM public.lobby_players lp WHERE lp.lobby_id = _lobby_id
    )
    SELECT COALESCE(array_agg(p_pos ORDER BY p_pos), '{}') INTO _tied_positions FROM pip WHERE p_pips = _min_pips;
    IF COALESCE(array_length(_tied_positions, 1), 0) > 1 THEN
      _tied_count := array_length(_tied_positions, 1);
    ELSE
      _tied_positions := '{}';
    END IF;
  END IF;

  SELECT lp.user_id::uuid INTO _winner_user
  FROM public.lobby_players lp
  WHERE lp.lobby_id = _lobby_id AND lp.player_position = _winner_pos
    AND COALESCE(lp.is_bot, false) = false AND lp.user_id IS NOT NULL
  LIMIT 1;

  -- Inzet zoals vastgelegd bij de start van het spel (anders lobby-waarde).
  _stake := COALESCE(NULLIF(_gs ->> 'coinRewardSnapshot', '')::int,
                     (SELECT COALESCE(coin_reward, 0) FROM public.lobbies WHERE id = _lobby_id), 0);
  _stake := LEAST(GREATEST(_stake, 0), 10);
  SELECT GREATEST(count(*),1) INTO _seats FROM public.lobby_players WHERE lobby_id = _lobby_id;
  _pot := _stake * _seats;

  active_season := public.get_active_season_id();
  INSERT INTO public.game_results (game_id, lobby_id, season_id, winner_user_id, is_blocked_game)
  VALUES (_game_id, _lobby_id, active_season, CASE WHEN _tied_count > 0 THEN NULL ELSE _winner_user END, _blocked);

  -- Alleen echte (menselijke) spelers uit deze lobby.
  FOR p IN
    SELECT lp.player_position, lp.user_id::uuid AS user_id
    FROM public.lobby_players lp
    WHERE lp.lobby_id = _lobby_id AND COALESCE(lp.is_bot, false) = false AND lp.user_id IS NOT NULL
    ORDER BY lp.player_position
  LOOP
    uid := p.user_id;
    pos := p.player_position;

    -- Cosmetische statistieken mogen uit de browser komen (alleen voor deze speler).
    SELECT e INTO _client FROM jsonb_array_elements(COALESCE(_players, '[]'::jsonb)) e
      WHERE (e ->> 'user_id') = uid::text LIMIT 1;
    slams := LEAST(GREATEST(COALESCE((_client ->> 'hard_slams_used')::int, 0), 0), 1000);
    turns := LEAST(GREATEST(COALESCE((_client ->> 'turns_played')::int, 0), 0), 1000);
    pts   := LEAST(GREATEST(COALESCE((_client ->> 'points_scored')::int, 0), 0), 1000);

    pips := COALESCE((
      SELECT sum((t ->> 'value1')::int + (t ->> 'value2')::int)
      FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(_hands -> pos) = 'array' THEN _hands -> pos ELSE '[]'::jsonb END
      ) t
    ), 0);
    is_tied    := pos = ANY(_tied_positions);
    won        := _tied_count = 0 AND pos = _winner_pos;
    won_changa := won AND _changa;

    SELECT username INTO uname FROM public.profiles WHERE user_id = uid LIMIT 1;
    INSERT INTO public.game_player_stats (game_id, user_id, username, player_position, points_scored, pips_remaining, won, hard_slams_used, turns_played, won_by_changa)
    VALUES (_game_id, uid, uname, pos, pts, pips, won, slams, turns, won_changa);

    -- Iedere speler betaalt de inzet
    IF _stake > 0 THEN
      UPDATE public.profiles SET coins = GREATEST(coins - _stake, 0), updated_at = now() WHERE user_id = uid;
    END IF;

    IF _tied_count > 0 THEN
      IF is_tied THEN
        _share := _pot / _tied_count;
        UPDATE public.profiles SET coins = coins + _share, updated_at = now() WHERE user_id = uid;
      ELSE
        UPDATE public.profiles SET win_streak = 0 WHERE user_id = uid;
      END IF;
    ELSIF uid IS DISTINCT FROM _winner_user THEN
      UPDATE public.profiles SET win_streak = 0 WHERE user_id = uid;
    END IF;
  END LOOP;

  IF _tied_count = 0 AND _winner_user IS NOT NULL THEN
    UPDATE public.profiles SET win_streak = win_streak + 1 WHERE user_id = _winner_user
    RETURNING win_streak INTO _streak;
    _bonus := CASE _streak WHEN 3 THEN 25 WHEN 5 THEN 50 WHEN 10 THEN 100 ELSE 0 END;
    UPDATE public.profiles SET coins = coins + _pot + _bonus, updated_at = now()
    WHERE user_id = _winner_user;
  END IF;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.record_game_outcome(uuid, uuid, uuid, boolean, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_game_outcome(uuid, uuid, uuid, boolean, jsonb) TO authenticated;
