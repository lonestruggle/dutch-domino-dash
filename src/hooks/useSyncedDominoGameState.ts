import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { GameState, DominoData, ShakeAnimationProfile } from '@/types/domino';
import { Json, Tables } from '@/integrations/supabase/types';
import { useTranslation } from 'react-i18next';

export type PersistedGameState = GameState & Record<string, unknown>;

export interface SyncedGamePlayer {
  username: string;
  position: number;
  is_bot: boolean;
  user_id?: string;
}

export interface SyncedGameState {
  isLoading: boolean;
  isHost: boolean;
  playerPosition: number;
  allPlayers: SyncedGamePlayer[];
  gameState: PersistedGameState | null;
  currentPlayer: number;
  gameData: Tables<'games'> | null;
}

const isDominoData = (value: unknown): value is DominoData => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Partial<DominoData>;
  return typeof v.value1 === 'number' && typeof v.value2 === 'number';
};

const toDominoArray = (value: unknown): DominoData[] =>
  Array.isArray(value) ? value.filter(isDominoData) : [];

const toDominoHands = (value: unknown): DominoData[][] =>
  Array.isArray(value) ? value.map((hand) => toDominoArray(hand)) : [];

/** Like toDominoArray, maar behoudt null-slots (gebruikt door Wega boneyard scatter zodat posities stabiel blijven). */
const toDominoArrayPreserveNulls = (value: unknown): Array<DominoData | null> =>
  Array.isArray(value)
    ? value.map((v) => (isDominoData(v) ? (v as DominoData) : null))
    : [];

const asPersistedGameState = (value: Json | null | undefined): PersistedGameState | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as unknown as PersistedGameState;
};

const getResetCounter = (value: Json | null | undefined): number => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 0;
  const maybeCounter = (value as Record<string, unknown>).resetCounter;
  return typeof maybeCounter === 'number' ? maybeCounter : 0;
};

const parseServerTimestampMs = (payload: { commit_timestamp?: string; new?: { updated_at?: string | null } }): number | null => {
  const raw = payload.commit_timestamp || payload.new?.updated_at || null;
  if (!raw) return null;

  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : null;
};

export const useSyncedDominoGameState = (gameId: string, userId: string, ignoringSync = false) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [syncState, setSyncState] = useState<SyncedGameState>({
    isLoading: true,
    isHost: false,
    playerPosition: 0,
    allPlayers: [],
    gameState: null,
    currentPlayer: 0,
    gameData: null
  });
  const startLockRef = useRef(false);
  const selfUpdateSuppressUntilRef = useRef<number>(0);
  const syncStateRef = useRef(syncState);
  const hardSlamServerStartByEventRef = useRef<Record<string, number>>({});

  useEffect(() => {
    syncStateRef.current = syncState;
  }, [syncState]);

  const applyServerHardSlamStart = useCallback((state: PersistedGameState | null): PersistedGameState | null => {
    if (!state?.hardSlamAnimationProfile) return state;

    const profile = state.hardSlamAnimationProfile as ShakeAnimationProfile;
    if (!profile || typeof profile.eventId !== 'string') return state;

    const serverStartMs = hardSlamServerStartByEventRef.current[profile.eventId];
    if (typeof serverStartMs !== 'number' || Number.isNaN(serverStartMs) || profile.startedAtMs === serverStartMs) {
      return state;
    }

    return {
      ...state,
      hardSlamAnimationProfile: {
        ...profile,
        startedAtMs: serverStartMs,
      },
    };
  }, []);

  const buildLocalGameState = useCallback((persistedGameState: PersistedGameState | null, playerPosition: number): PersistedGameState | null => {
    if (!persistedGameState) return null;

    const persistedHands = toDominoHands(persistedGameState.playerHands);
    const playerHand = persistedHands[playerPosition] || [];

    // Deterministic random rotation per domino id (so it stays stable across re-syncs)
    const rotFromId = (id: string): number => {
      let h = 2166136261 >>> 0;
      for (let i = 0; i < id.length; i++) {
        h ^= id.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
      }
      const norm = (h % 100000) / 100000; // 0..1
      return (norm - 0.5) * 30; // -15..+15 graden
    };
    const rawDominoes = persistedGameState.dominoes || {};
    const dominoesWithRotation: typeof rawDominoes = {};
    for (const id in rawDominoes) {
      const d = rawDominoes[id] as any;
      if (d && (d.rotation === undefined || d.rotation === null)) {
        dominoesWithRotation[id] = { ...d, rotation: rotFromId(id) };
      } else {
        dominoesWithRotation[id] = d;
      }
    }

    const localGameState: PersistedGameState = {
      ...persistedGameState,
      dominoes: dominoesWithRotation,
      board: persistedGameState.board || {},
      playerHand: [...playerHand],
      playerHands: persistedHands,
      boneyard: toDominoArrayPreserveNulls(persistedGameState.boneyard) as unknown as DominoData[],
      openEnds: persistedGameState.openEnds || [],
      forbiddens: persistedGameState.forbiddens || {},
      nextDominoId: persistedGameState.nextDominoId || 0,
      spinnerId: persistedGameState.spinnerId || null,
      isGameOver: persistedGameState.isGameOver || false,
      selectedHandIndex: persistedGameState.selectedHandIndex || null,
      hardSlamNextMove: persistedGameState.hardSlamNextMove || false,
      isHardSlamming: persistedGameState.isHardSlamming || false,
      hardSlamDominoId: persistedGameState.hardSlamDominoId,
      triggerHardSlamAnimation: persistedGameState.triggerHardSlamAnimation || false,
      hardSlamAnimationProfile: persistedGameState.hardSlamAnimationProfile,
      hardSlamActorUserId: typeof persistedGameState.hardSlamActorUserId === 'string' ? persistedGameState.hardSlamActorUserId : null,
      lastMoveActorUserId: typeof persistedGameState.lastMoveActorUserId === 'string' ? persistedGameState.lastMoveActorUserId : null,
      moveCooldownUntilMs:
        typeof persistedGameState.moveCooldownUntilMs === 'number'
          ? persistedGameState.moveCooldownUntilMs
          : 0,
    };

    // Defensive fix: remove any tiles from hands/boneyard that already appear on the table
    const keyOf = (d: DominoData) => `${Math.min(d.value1, d.value2)}|${Math.max(d.value1, d.value2)}`;
    const placedKeys = new Set<string>();
    for (const id in localGameState.dominoes) {
      placedKeys.add(keyOf(localGameState.dominoes[id].data));
    }
    if (placedKeys.size > 0) {
      const sanitizedHands = (localGameState.playerHands || []).map((hand: DominoData[] = []) =>
        hand.filter((d) => !placedKeys.has(keyOf(d)))
      );
      localGameState.playerHands = sanitizedHands;
      localGameState.playerHand = sanitizedHands[playerPosition] || [];
      localGameState.boneyard = (localGameState.boneyard || []).map((d) =>
        d && placedKeys.has(keyOf(d)) ? (null as unknown as DominoData) : d
      );
    }

    return applyServerHardSlamStart(localGameState);
  }, [applyServerHardSlamStart]);


  // Load initial game state from database
  const loadGameState = useCallback(async (forceReload = false) => {
    if (!gameId || !userId) {
      console.log('Missing gameId or userId:', { gameId, userId });
      return;
    }
    
    if (ignoringSync) {
      console.log('🚫 IGNORING LOAD GAME STATE - we are in the middle of an update');
      return;
    }

    // Only suppress reloads if not forced and within self-update window
    if (!forceReload && Date.now() < selfUpdateSuppressUntilRef.current) {
      console.log('⏭️ Skipping load during local update window');
      return;
    }
    
    console.log('Loading game state for gameId:', gameId, 'userId:', userId);
    
    try {
      // Get game data via de server: alleen je eigen hand (en die van bots)
      // is zichtbaar, andere handen en de boneyard zijn omgedraaide stenen.
      // Moderators/admins die niet meespelen krijgen de scheidsrechter-weergave.
      const { data: gameView, error: gameError } = await supabase.rpc('get_game_view', {
        _lobby_id: gameId,
      });

      if (gameError) {
        console.error('Game error:', gameError);
        throw gameError;
      }

      const gameData = (gameView ?? null) as unknown as Tables<'games'> | null;

      console.log('Game data:', gameData);

      // Get player position
      const { data: playerData, error: playerError } = await supabase
        .from('lobby_players')
        .select('*')
        .eq('lobby_id', gameId)
        .eq('user_id', userId)
        .maybeSingle();

      if (playerError) {
        console.error('Player error:', playerError);
        throw playerError;
      }

      console.log('Player data:', playerData);

      // Get all players
      const { data: allPlayersData, error: allPlayersError } = await supabase
        .from('lobby_players')
        .select('*')
        .eq('lobby_id', gameId)
        .order('player_position');

      if (allPlayersError) {
        console.error('All players error:', allPlayersError);
        throw allPlayersError;
      }

      console.log('All players data:', allPlayersData);

      const allPlayers = allPlayersData?.map(p => ({
        username: p.username || 'Unknown',
        position: p.player_position,
        is_bot: p.is_bot || false,
        user_id: p.user_id || undefined
      })) || [];

      // Extract player's hand from game state
      const playerPosition = playerData?.player_position || 0;
      const persistedGameState = asPersistedGameState(gameData?.game_state);
      const localGameState = buildLocalGameState(persistedGameState, playerPosition);
      
      console.log('🔍 LOADED FROM DATABASE:', {
        dominoes: Object.keys(persistedGameState?.dominoes || {}),
        board: Object.keys(persistedGameState?.board || {}),
        currentPlayer: gameData?.current_player_turn
      });

      setSyncState({
        isLoading: false,
        isHost: playerData?.player_position === 0,
        playerPosition: playerData?.player_position || 0,
        allPlayers,
        gameState: localGameState,
        currentPlayer: gameData?.current_player_turn || 0, // ALWAYS use database column as source of truth
        gameData: gameData
      });

      console.log('Sync state updated:', {
        isLoading: false,
        isHost: playerData?.player_position === 0,
        playerPosition: playerData?.player_position || 0,
        allPlayers,
        gameState: localGameState,
        currentPlayer: gameData?.current_player_turn || 0, // ALWAYS use database column as source of truth
        gameData: gameData
      });

      console.log('🎯 CURRENT PLAYER DEBUG:', {
        databaseColumn: gameData?.current_player_turn,
        gameStateField: persistedGameState?.currentPlayer,
        finalCurrentPlayer: gameData?.current_player_turn || 0
      });

    } catch (error) {
      console.error('Error loading game state:', error);
      toast({
        title: "Error",
        description: "Failed to load game state",
        variant: "destructive"
      });
    }
  }, [buildLocalGameState, gameId, userId, toast, ignoringSync]);

  // Update game state in database with MANDATORY turn advancement
  const updateGameState = useCallback(async (newGameState: PersistedGameState | null, nextPlayerTurn: number) => {
    if (!gameId || !newGameState) return;

    console.log('🔄 Updating game state with MANDATORY turn advancement:', { 
      gameId, 
      currentTurn: syncState.currentPlayer,
      nextPlayerTurn 
    });

    try {
      // Mark this as a self-initiated update to prevent immediate reload flicker
      selfUpdateSuppressUntilRef.current = Date.now() + 200;

      console.log('📤 UPDATING DATABASE:', {
        gameId,
        nextPlayerTurn,
        dominoesCount: Object.keys(newGameState?.dominoes || {}).length,
        timestamp: new Date().toISOString()
      });

      const { error } = await supabase.rpc('update_game_state_for_lobby', {
        _lobby_id: gameId,
        _game_state: newGameState as unknown as Json,
        _current_player_turn: nextPlayerTurn,
      });

      if (error) {
        console.error('Error updating game state:', error);
        const msg = (error as any)?.message || '';
        if (msg.includes('Game not found')) {
          toast({
            title: t('game.notFound'),
            description: t('game.notFoundDesc'),
            variant: "destructive"
          });
        } else {
          toast({
            title: t('common.error'),
            description: t('game.updateFailed', { message: msg ? `: ${msg}` : '' }),
            variant: "destructive"
          });
        }
      } else {
        console.log('✅ DATABASE UPDATE SUCCESS with turn advanced to:', nextPlayerTurn);
      }
    } catch (error) {
      console.error('Error updating game state:', error);
    }
  }, [gameId, syncState.currentPlayer, t, toast]);

  // Validate game move using server-side function
  const validateGameMove = useCallback(async (gameId: string, playerPosition: number, moveData: Json) => {
    try {
      const { data, error } = await supabase.rpc('validate_game_move', {
        _game_id: gameId,
        _player_position: playerPosition,
        _move_data: moveData
      });

      if (error) {
        console.error('Move validation error:', error);
        return false;
      }

      return data;
    } catch (error) {
      console.error('Error validating move:', error);
      return false;
    }
  }, []);

  // Start new game (updates database)
  const startNewGame = useCallback(async () => {
    if (!gameId || !syncState.isHost) return undefined;
    if (startLockRef.current) {
      console.log('🚫 startNewGame ignored - already in progress');
      return undefined;
    }
    startLockRef.current = true;

    try {
      // Lees lobby modus
      const { data: lobbyData } = await supabase
        .from('lobbies')
        .select('game_mode, wega_stake')
        .eq('id', gameId)
        .maybeSingle();
      const gameMode = (lobbyData?.game_mode as string) || 'classic';
      const wegaStake = (lobbyData?.wega_stake as number) || 10;

      // === Wega di sen modus: 26 stenen, geen uitdeling, drawing phase ===
      if (gameMode === 'wega_di_sen') {
        const fullSet: DominoData[] = [];
        for (let i = 0; i <= 6; i++) {
          for (let j = i; j <= 6; j++) {
            if (i === j && (i === 0 || i === 6)) continue; // skip 0-0 en 6-6
            fullSet.push({ value1: i, value2: j });
          }
        }
        for (let i = fullSet.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [fullSet[i], fullSet[j]] = [fullSet[j], fullSet[i]];
        }
        const emptyHands: DominoData[][] = syncState.allPlayers.map(() => []);
        const myName = syncState.allPlayers.find(p => p.position === syncState.playerPosition)?.username || 'Unknown';
        const wegaState: PersistedGameState = {
          dominoes: {},
          board: {},
          playerHands: emptyHands,
          boneyard: fullSet,
          openEnds: [],
          forbiddens: {},
          nextDominoId: 0,
          spinnerId: null,
          isGameOver: false,
          selectedHandIndex: null,
          playerHand: [],
          gameMode,
          wegaStake,
          wegaPhase: 'drawing',
          lastResetById: userId,
          lastResetByName: myName,
          lastResetAt: new Date().toISOString(),
          resetCounter: getResetCounter(syncState.gameData?.game_state) + 1,
          resetReason: 'wega_new_game',
        } as PersistedGameState;
        // De server schudt zelf opnieuw; laad direct de echte (verborgen) stand.
        await updateGameState(wegaState, 0);
        await loadGameState(true);
        setTimeout(() => loadGameState(true), 1300);
        return undefined;
      }

      // === Classic modus: zoals voorheen ===
      // Create full domino set and shuffle
      const fullSet = [] as Array<{ value1: number; value2: number }>;
      for (let i = 0; i <= 6; i++) {
        for (let j = i; j <= 6; j++) {
          fullSet.push({ value1: i, value2: j });
        }
      }
      
      // Shuffle the domino set
      for (let i = fullSet.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [fullSet[i], fullSet[j]] = [fullSet[j], fullSet[i]];
      }
  
      // Create hands for each player
      const playerHands: DominoData[][] = [];
      const playersCount = syncState.allPlayers.length;
      
      for (let p = 0; p < playersCount; p++) {
        playerHands.push(fullSet.slice(p * 7, (p + 1) * 7));
      }
      
      const boneyard = fullSet.slice(playersCount * 7);
  
      // Bepaal wie mag beginnen volgens domino regels
      let starterPlayerIndex = 0;
      
      // Helper functie om te checken of een speler een specifieke domino heeft
      const hasDoubleValue = (playerHand: DominoData[], value: number) => {
        return playerHand.some(domino => domino.value1 === value && domino.value2 === value);
      };
      
      const hasHighestNonDouble = (playerHand: DominoData[], value1: number, value2: number) => {
        return playerHand.some(domino => 
          (domino.value1 === value1 && domino.value2 === value2) ||
          (domino.value1 === value2 && domino.value2 === value1)
        );
      };
      
      // Stap 1: Zoek naar dubbele stenen van hoog naar laag (6|6, 5|5, 4|4, 3|3, 2|2, 1|1, 0|0)
      let foundStarter = false;
      for (let doubleValue = 6; doubleValue >= 0 && !foundStarter; doubleValue--) {
        for (let i = 0; i < playersCount; i++) {
          if (hasDoubleValue(playerHands[i], doubleValue)) {
            starterPlayerIndex = i;
            foundStarter = true;
            console.log(`🎯 Speler ${i} begint met dubbel ${doubleValue}`);
            break;
          }
        }
      }
      
      // Stap 2: Als niemand een dubbele heeft, zoek naar hoogste enkele steen
      if (!foundStarter) {
        // Zoek van hoog naar laag: 6|5, 6|4, 6|3, 6|2, 6|1, 6|0, dan 5|4, 5|3, etc.
        for (let high = 6; high >= 0 && !foundStarter; high--) {
          for (let low = high - 1; low >= 0 && !foundStarter; low--) {
            for (let i = 0; i < playersCount; i++) {
              if (hasHighestNonDouble(playerHands[i], high, low)) {
                starterPlayerIndex = i;
                foundStarter = true;
                console.log(`🎯 Speler ${i} begint met hoogste steen ${high}|${low}`);
                break;
              }
            }
          }
        }
      }
      
      // Fallback: als er iets misgaat, begin gewoon met eerste speler
      if (!foundStarter) {
        console.log('🎯 Fallback: Speler 0 begint');
      }
      
      // Start met VOLLEDIG leeg bord - FORCE RESET + METADATA
      const myName = syncState.allPlayers.find(p => p.position === syncState.playerPosition)?.username || 'Unknown';
      const newGameState: PersistedGameState = {
        dominoes: {}, // VOLLEDIG LEEG
        board: {}, // VOLLEDIG LEEG  
        playerHands,
        boneyard,
        openEnds: [], // GEEN OPEN ENDS
        forbiddens: {},
        nextDominoId: 0, // Start bij 0
        spinnerId: null,
        isGameOver: false,
        selectedHandIndex: null,
        playerHand: playerHands[syncState.playerPosition] || [],
        // Reset metadata for logging/audit
        lastResetById: userId,
        lastResetByName: myName,
        lastResetAt: new Date().toISOString(),
        resetCounter: getResetCounter(syncState.gameData?.game_state) + 1,
        resetReason: 'manual'
      };
  
      console.log('🔥 FORCING EMPTY BOARD - startNewGame:', {
        dominoes: Object.keys(newGameState.dominoes),
        board: Object.keys(newGameState.board),
        openEnds: newGameState.openEnds.length,
        starterPlayer: starterPlayerIndex,
        resetBy: myName,
        resetCounter: newGameState.resetCounter
      });
  
      await updateGameState(newGameState, starterPlayerIndex);

      // De server deelt de stenen zelf opnieuw (deze lokale verdeling wordt
      // genegeerd), dus laad meteen de echte stand met alleen je eigen hand.
      await loadGameState(true);

      // FORCE herlaad van de game state na het opslaan (na suppressie-venster)
      setTimeout(() => {
        loadGameState(true);
      }, 1300);

      return undefined;
    } finally {
      startLockRef.current = false;
    }
  }, [gameId, syncState.isHost, syncState.allPlayers, syncState.playerPosition, syncState.gameData, updateGameState, loadGameState, userId]);



  // Load initial game state and listen for updates
  useEffect(() => {
    loadGameState();
    
    // Subscribe to game changes - when other player makes a move
    const channel = supabase
      .channel(`game-${gameId}`)
      .on(
        'postgres_changes',
        // game_sync is een openbare kopie van de spelstand zonder geheime
        // informatie (alle handen en de boneyard zijn omgedraaid).
        { event: 'UPDATE', schema: 'public', table: 'game_sync', filter: `lobby_id=eq.${gameId}` },
        (payload) => {
          const currentSyncState = syncStateRef.current;
          const newGameState = asPersistedGameState(payload.new?.public_state as Json);
          const newCurrentPlayer = payload.new?.current_player_turn;
          const hardSlamProfile = newGameState?.hardSlamAnimationProfile as ShakeAnimationProfile | undefined;
          const hardSlamEventId = hardSlamProfile?.eventId;
          const serverStartMs = parseServerTimestampMs({
            commit_timestamp: (payload as { commit_timestamp?: string }).commit_timestamp,
            new: { updated_at: payload.new?.updated_at as string | null | undefined }
          });

          if (hardSlamEventId && serverStartMs !== null) {
            hardSlamServerStartByEventRef.current[hardSlamEventId] = serverStartMs;
          }

          const isHardSlamUpdate =
            newGameState?.hardSlamNextMove ||
            newGameState?.isHardSlamming ||
            newGameState?.triggerHardSlamAnimation;
          
          console.log('🔄 Realtime update received:', {
            currentPlayer: newCurrentPlayer,
            oldCurrentPlayer: currentSyncState.currentPlayer,
            isHardSlam: isHardSlamUpdate,
            suppressUntil: selfUpdateSuppressUntilRef.current,
            now: Date.now()
          });
          
          // For hard slam updates, force immediate reload
          if (isHardSlamUpdate) {
            console.log('🔥 HARD SLAM DETECTED - Applying strict lockstep with server timestamp');

            const localRealtimeGameState = buildLocalGameState(newGameState, currentSyncState.playerPosition);
            if (localRealtimeGameState) {
              setSyncState((prevState) => {
                // De realtime-kopie bevat geen echte handen: behoud de handen en
                // boneyard die we al kenden tot de volledige herlaadactie hieronder.
                const prevGs = prevState.gameState;
                const merged = prevGs
                  ? {
                      ...localRealtimeGameState,
                      playerHand: prevGs.playerHand,
                      playerHands: prevGs.playerHands,
                      boneyard: prevGs.boneyard,
                    }
                  : localRealtimeGameState;
                return {
                  ...prevState,
                  gameState: merged,
                  currentPlayer: typeof newCurrentPlayer === 'number' ? newCurrentPlayer : prevState.currentPlayer,
                };
              });
            }

            // Follow-up reload to keep full state consistency.
            setTimeout(() => {
              loadGameState(true);
            }, 100);
            return;
          }

          // STALE CLOSURE FIX: Use payload.old instead of syncState.currentPlayer
          // This prevents stale closure issues after multiple turn changes
          const oldCurrentPlayer = payload.old?.current_player_turn;
          const isTurnChange = newCurrentPlayer !== undefined && newCurrentPlayer !== oldCurrentPlayer;
          
          console.log('🔍 TURN CHANGE DEBUG:', {
            newCurrentPlayer,
            oldCurrentPlayer,
            syncStateCurrentPlayer: currentSyncState.currentPlayer,
            isTurnChange,
            payloadOld: payload.old,
            payloadNew: payload.new
          });
          
          // Force reload for turn changes even during self-update suppression window
          if (isTurnChange) {
            console.log('🎯 TURN CHANGE DETECTED - Force reload!', {
              from: oldCurrentPlayer,
              to: newCurrentPlayer,
              fixingStaleClosureIssue: true
            });
            
            // Skip self-update suppression for turn changes to ensure immediate sync
            selfUpdateSuppressUntilRef.current = 0;
            
            // Force immediate update of currentPlayer in local state
            setSyncState(prevState => ({
              ...prevState,
              currentPlayer: newCurrentPlayer
            }));
            
            loadGameState(true);
            return;
          }

          // Skip reload if this update was triggered by ourselves very recently
          if (Date.now() < selfUpdateSuppressUntilRef.current) {
            console.log('⏭️ Skipping realtime reload (self update in progress)');
            return;
          }

          console.log('🔄 Game updated by other player, reloading state...', payload);
          // Minimal delay for database consistency
          setTimeout(() => {
            loadGameState(true);
          }, 100);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [gameId, userId, loadGameState, buildLocalGameState]);

  return {
    syncState,
    loadGameState,
    updateGameState,
    startNewGame,
    validateGameMove
  };
};