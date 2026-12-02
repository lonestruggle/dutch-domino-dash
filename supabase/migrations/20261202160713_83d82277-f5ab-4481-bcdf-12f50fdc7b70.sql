-- =====================================================================
-- Beveiliging deel 1: munten, uitslagen en Wega-spelstand dichtzetten
-- =====================================================================
-- Wat dit oplost:
--  1. transfer_coins / wega_settle / _wega_finalize_game waren door iedereen
--     (ook zonder login) direct aan te roepen -> munten van iedereen te stelen.
--  2. Spelers konden via "update own profile" hun eigen munten, win_streak,
--     statistieken en skin rechtstreeks aanpassen.
--  3. record_game_outcome vertrouwde volledig op wat de browser stuurde:
--     willekeurige spelers laten betalen, onbeperkt herhalen met nieuwe ids.
--  4. Tijdens een Wega-spel kon een speler de hele spelstand overschrijven
--     (handen, winnaar, fase) en zo de inzet van anderen winnen.
--  5. De inzet werd pas bij de uitbetaling uit de lobby gelezen; de host kon
--     hem tijdens het spel nog verhogen.
--
-- Bewust NIET in dit deel (volgt in deel 2):
--  - handen/boneyard verbergen voor medespelers (scheidsrechter-weergave
--    voor admins/moderators blijft dan behouden);
--  - klassieke modus volledig via de server laten lopen.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. Interne functies niet meer via de API aanroepbaar
--    (aanroepen vanuit andere SECURITY DEFINER-functies blijft werken,
--     edge functions met de service role ook)
-- ---------------------------------------------------------------------
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'transfer_coins',
        'wega_settle',
        '_wega_finalize_game',
        '_wega_open_ends',
        '_wega_tail_values',
        '_wega_build_claim_sequence',
        '_wega_resolve_actor',
        'recalculate_profile_game_stats',
        'recalc_lobby_player_count',
        'cleanup_expired_invitations',
        'cleanup_expired_lobbies',
        'get_users_without_display_name'
      )
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.sig);
  END LOOP;
END
$$;


-- ---------------------------------------------------------------------
-- 2. Profielen: spelers mogen alleen hun eigen naam/bio/status/avatar
--    wijzigen. Munten, streak, statistieken en skin alleen via de server
--    (of door een admin; statistieken ook door moderators).
--    Trigger draait als de aanroeper (geen SECURITY DEFINER), zodat
--    current_user laat zien of het een directe API-aanroep is.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._sec_profiles_protect()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  -- Server-functies (SECURITY DEFINER) en service role: niets aanpassen.
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF auth.uid() IS NOT NULL AND public.is_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  NEW.id                     := OLD.id;
  NEW.user_id                := OLD.user_id;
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

DROP TRIGGER IF EXISTS trg_sec_profiles_protect ON public.profiles;
CREATE TRIGGER trg_sec_profiles_protect
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public._sec_profiles_protect();


-- ---------------------------------------------------------------------
-- 3. Hulpfuncties voor de spelstand-bewaking
-- ---------------------------------------------------------------------

-- Spelmodus + inzet van een lobby (omzeilt RLS, alleen-lezen).
CREATE OR REPLACE FUNCTION public._sec_lobby_settings(_lobby_id uuid)
RETURNS TABLE(game_mode text, wega_stake integer, coin_reward integer, player_count integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT
    COALESCE(l.game_mode, 'classic'),
    COALESCE(l.wega_stake, 10),
    COALESCE(l.coin_reward, 0),
    (SELECT count(*)::int FROM public.lobby_players lp WHERE lp.lobby_id = l.id)
  FROM public.lobbies l
  WHERE l.id = _lobby_id;
$$;

-- Zet sleutels in _new terug naar de waarde in _old (of verwijder ze als
-- ze in _old niet bestonden).
CREATE OR REPLACE FUNCTION public._sec_restore_keys(_new jsonb, _old jsonb, _keys text[])
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO ''
AS $$
DECLARE
  k text;
  r jsonb := COALESCE(_new, '{}'::jsonb);
  o jsonb := COALESCE(_old, '{}'::jsonb);
BEGIN
  FOREACH k IN ARRAY _keys LOOP
    IF o ? k THEN
      r := jsonb_set(r, ARRAY[k], o -> k, true);
    ELSE
      r := r - k;
    END IF;
  END LOOP;
  RETURN r;
END;
$$;

-- Is dit een geldige, verse Wega-startstand (nog niets gespeeld/gepakt)?
CREATE OR REPLACE FUNCTION public._sec_is_fresh_wega_state(_gs jsonb)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $$
  SELECT
    COALESCE(_gs ->> 'wegaPhase', '') = 'drawing'
    AND COALESCE((_gs ->> 'isGameOver')::boolean, false) = false
    AND COALESCE(_gs -> 'dominoes', '{}'::jsonb) = '{}'::jsonb
    AND COALESCE(_gs -> 'board', '{}'::jsonb) = '{}'::jsonb
    AND NOT EXISTS (
      SELECT 1
      FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(_gs -> 'playerHands') = 'array' THEN _gs -> 'playerHands' ELSE '[]'::jsonb END
      ) h
      WHERE jsonb_typeof(h) = 'array' AND jsonb_array_length(h) > 0
    );
$$;

-- Bouw de verse Wega-stand opnieuw op met een SERVER-geschudde boneyard
-- (26 stenen, zonder 0-0 en 6-6), lege handen en de inzet uit de lobby.
CREATE OR REPLACE FUNCTION public._sec_fresh_wega_state(_gs jsonb, _lobby_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  _s record;
  _boneyard jsonb;
  _hands jsonb;
  r jsonb;
BEGIN
  SELECT * INTO _s FROM public._sec_lobby_settings(_lobby_id);

  SELECT jsonb_agg(t ORDER BY gen_random_uuid())
    INTO _boneyard
  FROM (
    SELECT jsonb_build_object('value1', i, 'value2', j) AS t
    FROM generate_series(0, 6) i, generate_series(0, 6) j
    WHERE j >= i AND NOT (i = j AND i IN (0, 6))
  ) tiles;

  SELECT COALESCE(jsonb_agg('[]'::jsonb), '[]'::jsonb)
    INTO _hands
  FROM generate_series(1, GREATEST(COALESCE(_s.player_count, 0), 1));

  r := COALESCE(_gs, '{}'::jsonb) - ARRAY[
    'winner_position', 'gameEndReason', 'consecutivePasses',
    'lastPlacerPosition', 'lastPlacerUserId', 'openingPlacements',
    'lastPasserAt', 'lastPasserPosition',
    'wegaClaimIndex', 'wegaClaimMissed', 'wegaClaimSequence', 'wegaClaimStartedAt',
    'wegaPenaltyClaimer', 'wegaStarterClaim', 'wegaVerzuimer'
  ];
  r := r || jsonb_build_object(
    'gameMode', 'wega_di_sen',
    'wegaPhase', 'drawing',
    'wegaStake', COALESCE(_s.wega_stake, 10),
    'isGameOver', false,
    'dominoes', '{}'::jsonb,
    'board', '{}'::jsonb,
    'openEnds', '[]'::jsonb,
    'nextDominoId', 0,
    'playerHands', _hands,
    'boneyard', _boneyard
  );
  RETURN r;
END;
$$;

REVOKE ALL ON FUNCTION public._sec_lobby_settings(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sec_fresh_wega_state(jsonb, uuid) FROM PUBLIC, anon, authenticated;
-- De trigger hieronder draait als de aanroeper en moet deze helpers kunnen gebruiken:
GRANT EXECUTE ON FUNCTION public._sec_lobby_settings(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public._sec_fresh_wega_state(jsonb, uuid) TO authenticated;


-- ---------------------------------------------------------------------
-- 4. Bewaking van schrijfacties op games die uit de browser komen
--    (direct via de API, of via update_game_state_for_lobby).
--    Server-functies (wega_submit_move, wega_pass, ...) worden niet geraakt.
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

  -- ===== Klassieke modus =====
  -- Alleen de inzet vastleggen bij de start, zodat de host hem tijdens het
  -- spel niet meer kan verhogen. (Volledige server-controle volgt in deel 2.)
  IF COALESCE(_s.game_mode, 'classic') <> 'wega_di_sen' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.game_state := COALESCE(NEW.game_state, '{}'::jsonb)
        || jsonb_build_object('coinRewardSnapshot', COALESCE(_s.coin_reward, 0));
    ELSE
      NEW.lobby_id := OLD.lobby_id;
      NEW.game_state := public._sec_restore_keys(NEW.game_state, OLD.game_state, ARRAY['coinRewardSnapshot']);
    END IF;
    RETURN NEW;
  END IF;

  -- ===== Wega di sen =====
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

  -- UPDATE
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
    -- Nieuw Wega-spel: server schudt, client-volgorde wordt genegeerd.
    NEW.game_state := public._sec_fresh_wega_state(NEW.game_state, NEW.lobby_id)
      || jsonb_build_object('coinRewardSnapshot', COALESCE(_s.coin_reward, 0));
    NEW.current_player_turn := 0;
    NEW.winner_position := NULL;
    NEW.status := 'active';
    RETURN NEW;
  END IF;

  -- Lopend spel: alleen cosmetische velden (bijv. Hard Slam-animatie)
  -- mogen vanuit de browser veranderen. Alles wat de uitkomst bepaalt
  -- wordt stil teruggezet naar de serverwaarde.
  NEW.game_state := public._sec_restore_keys(NEW.game_state, OLD.game_state, _wega_protected);
  NEW.current_player_turn := OLD.current_player_turn;
  NEW.status := OLD.status;
  NEW.winner_position := OLD.winner_position;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sec_games_client_guard ON public.games;
CREATE TRIGGER trg_sec_games_client_guard
  BEFORE INSERT OR UPDATE ON public.games
  FOR EACH ROW EXECUTE FUNCTION public._sec_games_client_guard();


-- update_game_state_for_lobby blijft bestaan (de app gebruikt hem), maar
-- markeert zijn schrijfactie als "uit de browser" zodat de bewaking hierboven
-- ook daar geldt.
CREATE OR REPLACE FUNCTION public.update_game_state_for_lobby(
  _lobby_id uuid,
  _game_state jsonb,
  _current_player_turn integer
)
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
    OR EXISTS (
      SELECT 1
      FROM public.lobby_players lp
      WHERE lp.lobby_id = _lobby_id
        AND lp.user_id = (auth.uid())::text
    )
  ) THEN
    RAISE EXCEPTION 'Not authorized to update this game';
  END IF;

  PERFORM set_config('app.client_game_write', 'on', true);

  UPDATE public.games
  SET
    game_state = _game_state,
    current_player_turn = _current_player_turn,
    updated_at = now()
  WHERE lobby_id = _lobby_id;

  IF NOT FOUND THEN
    PERFORM set_config('app.client_game_write', 'off', true);
    RAISE EXCEPTION 'Game not found';
  END IF;

  PERFORM set_config('app.client_game_write', 'off', true);
END;
$$;


-- ---------------------------------------------------------------------
-- 5. Wega-uitbetaling: inzet uit de spelstand (vastgelegd bij de start)
--    in plaats van uit de lobby, die de host nog kan wijzigen.
--    Verder identiek aan de vorige versie.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._wega_finalize_game(_game_id uuid, _lobby_id uuid, _state jsonb, _winner_pos integer, _reason text, _multiplier integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  _stake int;
  _hands jsonb;
  _winner_user uuid;
  _other_user uuid;
  _other_pos int;
  _new_state jsonb := _state;
BEGIN
  _stake := NULLIF(_state ->> 'wegaStake', '')::int;
  IF _stake IS NULL THEN
    SELECT COALESCE(wega_stake, 10) INTO _stake FROM public.lobbies WHERE id = _lobby_id;
  END IF;
  _hands := COALESCE(_state->'playerHands', '[]'::jsonb);

  SELECT user_id::uuid INTO _winner_user FROM public.lobby_players
    WHERE lobby_id = _lobby_id AND player_position = _winner_pos AND COALESCE(is_bot,false)=false LIMIT 1;

  IF _winner_user IS NOT NULL THEN
    FOR _other_pos IN 0..jsonb_array_length(_hands)-1 LOOP
      IF _other_pos <> _winner_pos THEN
        SELECT user_id::uuid INTO _other_user FROM public.lobby_players
          WHERE lobby_id = _lobby_id AND player_position = _other_pos AND COALESCE(is_bot,false)=false LIMIT 1;
        IF _other_user IS NOT NULL THEN
          PERFORM public.transfer_coins(_other_user, _winner_user, _stake * _multiplier);
          PERFORM public.log_game_event(_game_id, _lobby_id, 'coin_transfer',
            jsonb_build_object('from', _other_user, 'to', _winner_user, 'amount', _stake * _multiplier, 'reason', _reason),
            _winner_pos, NULL, 'ended');
        END IF;
      END IF;
    END LOOP;
  END IF;

  _new_state := jsonb_set(_new_state, '{wegaPhase}', '"ended"'::jsonb, true);
  _new_state := jsonb_set(_new_state, '{isGameOver}', 'true'::jsonb, true);
  _new_state := jsonb_set(_new_state, '{gameEndReason}', to_jsonb(_reason), true);
  _new_state := jsonb_set(_new_state, '{winner_position}', to_jsonb(_winner_pos), true);

  UPDATE public.games SET game_state = _new_state, status = 'finished', winner_position = _winner_pos, updated_at = now()
    WHERE id = _game_id;

  PERFORM public.log_game_event(_game_id, _lobby_id, 'game_ended',
    jsonb_build_object('winner_position', _winner_pos, 'reason', _reason, 'multiplier', _multiplier,
                       'stake', _stake, 'final_hands', _hands),
    _winner_pos, NULL, 'ended');

  RETURN _new_state;
END;
$function$;

REVOKE ALL ON FUNCTION public._wega_finalize_game(uuid, uuid, jsonb, integer, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._wega_finalize_game(uuid, uuid, jsonb, integer, text, integer) TO service_role;


-- ---------------------------------------------------------------------
-- 6. Uitslag opslaan: de server bepaalt zelf wie er meedeed, wie won en
--    hoeveel er betaald wordt. De browser kan alleen nog zeggen "het spel
--    is klaar"; winnaar, spelers en ogen worden uit de database gehaald.
--    Signatuur blijft gelijk, zodat de app niet hoeft te veranderen.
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
      SELECT lp.player_position AS pos,
             COALESCE((
               SELECT sum((t ->> 'value1')::int + (t ->> 'value2')::int)
               FROM jsonb_array_elements(
                 CASE WHEN jsonb_typeof(_hands -> lp.player_position) = 'array' THEN _hands -> lp.player_position ELSE '[]'::jsonb END
               ) t
             ), 0)::int AS pips
      FROM public.lobby_players lp WHERE lp.lobby_id = _lobby_id
    )
    SELECT min(pips) INTO _min_pips FROM pip;
    WITH pip AS (
      SELECT lp.player_position AS pos,
             COALESCE((
               SELECT sum((t ->> 'value1')::int + (t ->> 'value2')::int)
               FROM jsonb_array_elements(
                 CASE WHEN jsonb_typeof(_hands -> lp.player_position) = 'array' THEN _hands -> lp.player_position ELSE '[]'::jsonb END
               ) t
             ), 0)::int AS pips
      FROM public.lobby_players lp WHERE lp.lobby_id = _lobby_id
    )
    SELECT COALESCE(array_agg(pos ORDER BY pos), '{}') INTO _tied_positions FROM pip WHERE pips = _min_pips;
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
