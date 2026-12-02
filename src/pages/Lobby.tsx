import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { Users, Play, LogOut, Copy, Plus, Minus, Bot, Coins } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { BackgroundSelector } from '@/components/BackgroundSelector';
import { TableBackgroundSelector } from '@/components/TableBackgroundSelector';
import { DominoSkinSelector } from '@/components/DominoSkinSelector';
import { useLobbies } from '@/hooks/useLobbies';
import { useGameVersion, type GameVersion } from '@/hooks/useGameVersion';
import { useUserRoles } from '@/hooks/useUserRoles';
import { AlertTriangle } from 'lucide-react';

interface LobbyPlayer {
  id: string;
  user_id: string | null;
  username: string;
  player_position: number;
  joined_at: string;
  is_bot?: boolean;
  bot_name?: string | null;
  coins?: number | null;
  client_version?: string | null;
}

interface LobbyDetails {
  id: string;
  name: string;
  created_by: string;
  max_players: number;
  status: string;
  players: LobbyPlayer[];
  game_mode?: 'classic' | 'wega_di_sen';
  wega_stake?: number;
  game_version?: GameVersion;
}

export default function Lobby() {
  const params = useParams();
  const lobbyId = params.lobbyId;
  const navigate = useNavigate();
  const { user, isAuthenticated, loading: authLoading } = useAuth();
  const { toast } = useToast();
  const { t } = useTranslation();
  const { addBot, removeBot } = useLobbies();
  const { version: localVersion, setVersion: setLocalVersion } = useGameVersion();
  const { canAccessDevTools } = useUserRoles();
  const [lobby, setLobby] = useState<LobbyDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedBackground, setSelectedBackground] = useState<string>('domino-table-2');
  const [selectedTableBackground, setSelectedTableBackground] = useState<string | null>(null);
  const [selectedDominoSkinId, setSelectedDominoSkinId] = useState<string | null>(null);
  const [gameMode, setGameMode] = useState<'classic' | 'wega_di_sen'>('classic');
  const [wegaStake, setWegaStake] = useState<number>(10);
  
  console.log('Lobby params:', params);
  console.log('Lobby ID extracted:', lobbyId);

  const fetchLobby = async () => {
    if (!lobbyId) return;

    console.log('fetchLobby called with lobbyId:', lobbyId);

    const { data, error } = await supabase
      .from('lobbies')
      .select(`
        *,
        lobby_players(*)
      `)
      .eq('id', lobbyId)
      .single();
    if (!error && data && (data as any).domino_skin_id !== undefined) {
      setSelectedDominoSkinId((data as any).domino_skin_id ?? null);
    }

    if (error) {
      console.error('Error fetching lobby:', error);
      toast({
        title: t('common.error'),
        description: t('lobbyPage.toastLoadFail'),
        variant: "destructive"
      });
      navigate('/');
      return;
    }

    setLobby({
      ...(data as any),
      players: data.lobby_players || []
    });

    const mode = ((data as any).game_mode ?? 'classic') as 'classic' | 'wega_di_sen';
    const stake = (data as any).wega_stake ?? 10;
    setGameMode(mode);
    setWegaStake(stake);

    // Fetch coin balances for human players (single query)
    const humanIds = (data.lobby_players || [])
      .filter((p: any) => !p.is_bot && p.user_id)
      .map((p: any) => p.user_id as string);
    if (humanIds.length > 0) {
      const { data: profs } = await supabase
        .rpc('get_lobby_co_players', { p_lobby_id: lobbyId });
      const coinMap = new Map<string, number>();
      (profs || []).forEach((p: any) => coinMap.set(p.user_id, p.coins ?? 0));
      setLobby((prev) => prev ? {
        ...prev,
        players: prev.players.map((pl) => ({
          ...pl,
          coins: pl.user_id ? coinMap.get(pl.user_id) ?? null : null,
        })),
      } : prev);
    }
    setLoading(false);
  };

  // Schrijf onze lokale clientversie bij de lobby-speler-rij zodat anderen
  // mismatches kunnen zien (optie A: waarschuwing).
  useEffect(() => {
    if (!lobby || !user) return;
    const me = lobby.players.find((p) => p.user_id === user.id && !p.is_bot);
    if (!me) return;
    if (me.client_version === localVersion) return;
    (async () => {
      await supabase
        .from('lobby_players')
        .update({ client_version: localVersion } as any)
        .eq('lobby_id', lobby.id)
        .eq('user_id', user.id);
    })();
  }, [lobby, user, localVersion]);

  // Forceer de lobby-versie (optie B: host bepaalt voor iedereen).
  // Als onze lokale versie afwijkt: opslaan + harde reload zodat we de juiste
  // bundel laden voordat het spel start.
  useEffect(() => {
    if (!lobby?.game_version) return;
    if (lobby.game_version === localVersion) return;
    setLocalVersion(lobby.game_version);
    setTimeout(() => window.location.reload(), 50);
  }, [lobby?.game_version, localVersion, setLocalVersion]);

  const startGame = async () => {
    if (!lobby || !user) return;

    if (lobby.created_by !== user.id) {
      toast({
        title: t('common.error'),
        description: t('lobbyPage.toastOnlyCreator'),
        variant: "destructive"
      });
      return;
    }

    if (lobby.players.length < 1) {
      toast({
        title: t('common.error'), 
        description: t('lobbyPage.toastNeedPlayer'),
        variant: "destructive"
      });
      return;
    }

    const playersCount = lobby.players.length;
    const isWega = (lobby.game_mode ?? 'classic') === 'wega_di_sen';
    let playerHands: Array<Array<{value1:number;value2:number}>> = [];
    let boneyard: Array<{value1:number;value2:number}> = [];
    let starterPlayerIndex = 0;

    if (isWega) {
      // Wega di sen: 26 stenen (zonder 0-0 en 6-6), lege handen, drawing phase
      const fullSet: Array<{value1:number;value2:number}> = [];
      for (let i = 0; i <= 6; i++) {
        for (let j = i; j <= 6; j++) {
          if (i === j && (i === 0 || i === 6)) continue;
          fullSet.push({ value1: i, value2: j });
        }
      }
      for (let i = fullSet.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [fullSet[i], fullSet[j]] = [fullSet[j], fullSet[i]];
      }
      playerHands = lobby.players.map(() => []);
      boneyard = fullSet;
    } else {
      const fullSet: Array<{value1:number;value2:number}> = [];
      for (let i = 0; i <= 6; i++) {
        for (let j = i; j <= 6; j++) {
          fullSet.push({ value1: i, value2: j });
        }
      }
      for (let i = fullSet.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [fullSet[i], fullSet[j]] = [fullSet[j], fullSet[i]];
      }
      for (let p = 0; p < playersCount; p++) {
        playerHands.push(fullSet.slice(p * 7, (p + 1) * 7));
      }
      boneyard = fullSet.slice(playersCount * 7);
      for (let i = 0; i < playersCount; i++) {
        if (!lobby.players[i].is_bot) { starterPlayerIndex = i; break; }
      }
    }

    // Create initial game state met LEEG bord
    const initialGameState: any = {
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
      currentPlayer: starterPlayerIndex
    };

    if (isWega) {
      initialGameState.gameMode = 'wega_di_sen';
      initialGameState.wegaStake = lobby.wega_stake ?? 10;
      initialGameState.wegaPhase = 'drawing';
    }

    // Resolve selected domino skin (host-chosen)
    let dominoSkinUrl: string | null = null;
    let dominoSkinCss: string | null = null;
    if (selectedDominoSkinId) {
      const { data: skinRow } = await supabase
        .from('domino_skins')
        .select('image_url, css_background')
        .eq('id', selectedDominoSkinId)
        .maybeSingle();
      if (skinRow) {
        dominoSkinUrl = skinRow.image_url;
        dominoSkinCss = skinRow.css_background;
      }
    }

    // Verwijder eventueel bestaand spel voor deze lobby en maak een nieuw spel aan.
    // (UPDATE faalde soms met "Failed to fetch"; DELETE+INSERT is robuuster.)
    // Via de server: spelers mogen de tabel games niet meer direct lezen.
    const { error: deleteError } = await supabase.rpc('delete_lobby_games', {
      _lobby_id: lobby.id,
    });

    if (deleteError) {
      console.error('Game delete error:', deleteError);
    }

    const { error: createError } = await supabase
      .from('games')
      .insert({
        lobby_id: lobby.id,
        current_player_turn: starterPlayerIndex,
        game_state: initialGameState,
        status: 'active',
        background_choice: selectedBackground,
        table_background_url: selectedTableBackground,
        domino_skin_url: dominoSkinUrl,
        domino_skin_css: dominoSkinCss,
      });

    if (createError) {
      console.error('Game creation error:', createError);
      toast({
        title: t('common.error'),
        description: t('lobbyPage.toastCreateGameFail', { msg: createError.message }),
        variant: "destructive"
      });
      return;
    }

    // Navigate to game. Other players also detect the created game row below.
    navigate(`/game/${lobby.id}`);
  };

  const leaveLobby = async () => {
    if (!user || !lobbyId) return;

    const { error } = await supabase
      .from('lobby_players')
      .delete()
      .eq('lobby_id', lobbyId)
      .eq('user_id', user.id);

    if (error) {
      toast({
        title: t('common.error'),
        description: t('lobbyPage.toastLeaveFail'),
        variant: "destructive"
      });
      return;
    }

    navigate('/');
  };

  const copyLobbyLink = async () => {
    const lobbyUrl = `${window.location.origin}/lobby/${lobbyId}`;
    try {
      await navigator.clipboard.writeText(lobbyUrl);
      toast({
        title: t('common.success'),
        description: t('lobbyPage.toastCopied')
      });
    } catch (error) {
      toast({
        title: t('common.error'), 
        description: t('lobbyPage.toastCopyFail'),
        variant: "destructive"
      });
    }
  };

  const handleAddBot = async () => {
    if (!user || !lobbyId) return;
    
    const { error } = await addBot(lobbyId, user);
    if (error) {
      toast({
        title: t('common.error'),
        description: typeof error === 'string' ? error : error.message || t('lobbyPage.toastBotAddFail'),
        variant: "destructive"
      });
    } else {
      toast({
        title: t('common.success'),
        description: t('lobbyPage.toastBotAdded')
      });
    }
  };

  const handleRemoveBot = async (position: number) => {
    if (!user || !lobbyId) return;
    
    const { error } = await removeBot(lobbyId, position, user);
    if (error) {
      toast({
        title: t('common.error'),
        description: typeof error === 'string' ? error : error.message || t('lobbyPage.toastBotRemoveFail'),
        variant: "destructive"
      });
    } else {
      toast({
        title: t('common.success'),
        description: t('lobbyPage.toastBotRemoved')
      });
    }
  };

  useEffect(() => {
    console.log('Lobby useEffect - authLoading:', authLoading, 'isAuthenticated:', isAuthenticated, 'user:', user);
    
    // Wait for auth to finish loading
    if (authLoading) return;
    
    if (!isAuthenticated) {
      console.log('Not authenticated, redirecting to lobbies');
      navigate('/lobbies');
      return;
    }

    fetchLobby();

    // Subscribe to lobby changes with enhanced monitoring
    const channel = supabase
      .channel(`lobby-${lobbyId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'lobbies', filter: `id=eq.${lobbyId}` },
        (payload) => {
          console.log('🎮 Lobby status change detected:', payload);
          if (payload.eventType === 'UPDATE' && payload.new.status === 'playing') {
            console.log('🚀 Game started! Navigating to game...');
            // Force navigation to game for all players
            navigate(`/game/${lobbyId}`, { replace: true });
          } else {
            fetchLobby();
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'lobby_players', filter: `lobby_id=eq.${lobbyId}` },
        () => fetchLobby()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'game_sync', filter: `lobby_id=eq.${lobbyId}` },
        (payload) => {
          console.log('🎲 Game row change detected:', payload);
          if ((payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') && payload.new.status === 'active') {
            navigate(`/game/${lobbyId}`, { replace: true });
          }
        }
      )
      .subscribe((status) => {
        console.log('📡 Subscription status:', status);
        if (status === 'SUBSCRIBED') {
          console.log('✅ Successfully subscribed to lobby changes');
        } else if (status === 'CHANNEL_ERROR') {
          console.error('❌ Subscription error - falling back to polling');
        }
      });

    // Add polling fallback mechanism - check every 3 seconds
    const pollInterval = setInterval(async () => {
      if (!lobbyId) return;
      
      console.log('🔄 Polling lobby status...');
      const [{ data, error }, { data: gameData, error: gameError }] = await Promise.all([
        supabase
        .from('lobbies')
        .select('status')
        .eq('id', lobbyId)
          .single(),
        supabase
          .from('game_sync')
          .select('game_id,status')
          .eq('lobby_id', lobbyId)
          .eq('status', 'active')
          .limit(1)
          .maybeSingle()
      ]);
        
      if ((!error && data && data.status === 'playing') || (!gameError && gameData)) {
        console.log('🎯 Polling detected game started! Navigating...');
        clearInterval(pollInterval);
        navigate(`/game/${lobbyId}`, { replace: true });
      }
    }, 3000);

    return () => {
      console.log('🧹 Cleaning up lobby subscriptions and polling');
      clearInterval(pollInterval);
      supabase.removeChannel(channel);
    };
  }, [lobbyId, isAuthenticated, authLoading, navigate]);

  if (!isAuthenticated) {
    return null;
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto"></div>
          <p className="mt-2 text-muted-foreground">{t('lobbyPage.loading')}</p>
        </div>
      </div>
    );
  }

  if (!lobby) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Card className="w-full max-w-md">
          <CardContent className="pt-6 text-center">
            <p className="text-muted-foreground">{t('lobbyPage.notFound')}</p>
            <Button onClick={() => navigate('/lobbies')} className="mt-4">
              {t('lobbyPage.backToLobbies')}
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const isLobbyCreator = user?.id === lobby.created_by;
  console.log('Debug lobby creator check:', { userId: user?.id, createdBy: lobby.created_by, isLobbyCreator });
  const playerSlots = Array.from({ length: lobby.max_players }, (_, index) => {
    const player = lobby.players.find(p => p.player_position === index);
    return { position: index, player };
  });

  return (
    <div className="relative min-h-screen p-2 sm:p-4">
      <div
        className="pointer-events-none absolute inset-0 -z-10 bg-cover bg-center"
        style={{ backgroundImage: "url('/lovable-uploads/07b47c70-696f-408c-9981-c04375940eea.png')" }}
        aria-hidden="true"
      />
      <div className="absolute inset-0 -z-10 bg-black/60 backdrop-blur-sm" aria-hidden="true" />
      <div className="max-w-2xl mx-auto">
        <Card className="bg-white/10 backdrop-blur-md border-white/20 text-white">
          <CardHeader className="pb-4">
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 sm:gap-0 sm:justify-between">
              <CardTitle className="flex items-center gap-2 text-lg sm:text-xl text-white">
                <Users className="h-5 w-5" />
                <span className="truncate">{lobby.name}</span>
                {gameMode === 'wega_di_sen' && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-yellow-500/20 px-2 py-0.5 text-yellow-100 text-xs">
                    <Coins className="h-3 w-3" /> {wegaStake}
                  </span>
                )}
              </CardTitle>
              <div className="flex flex-wrap gap-2 w-full sm:w-auto">
                <Button 
                  variant="outline" 
                  onClick={copyLobbyLink}
                  size="sm"
                  className="flex-1 sm:flex-none border-white/30 bg-white/10 text-white hover:bg-white/20"
                >
                  <Copy className="h-4 w-4 mr-1 sm:mr-2" />
                  <span className="hidden xs:inline">{t('lobbyPage.shareLink')}</span>
                  <span className="xs:hidden">{t('lobbyPage.share')}</span>
                </Button>
                <Button 
                  variant="outline" 
                  onClick={leaveLobby}
                  size="sm"
                  className="flex-1 sm:flex-none border-white/30 bg-white/10 text-white hover:bg-white/20"
                >
                  <LogOut className="h-4 w-4 mr-1 sm:mr-2" />
                  {t('lobbyPage.leave')}
                </Button>
                {isLobbyCreator && (
                  <Button 
                    onClick={startGame}
                    size="sm"
                    className="w-full sm:w-auto bg-primary hover:bg-primary/80 text-white"
                  >
                    <Play className="h-4 w-4 mr-1 sm:mr-2" />
                    {t('lobbyPage.startGame')}
                  </Button>
                )}
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Versiebeheer + mismatch waarschuwing */}
            {(() => {
              const lobbyVer = (lobby.game_version ?? 'beta') as GameVersion;
              const mismatched = lobby.players.filter(
                (p) => !p.is_bot && p.user_id && p.client_version && p.client_version !== lobbyVer
              );
              return (
                <div className="rounded-lg border border-white/20 p-3 bg-black/20 space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-semibold">{t('lobbyPage.gameVersion')}</span>
                    {canAccessDevTools && isLobbyCreator ? (
                      <Select
                        value={lobbyVer}
                        onValueChange={async (v) => {
                          await supabase
                            .from('lobbies')
                            .update({ game_version: v } as any)
                            .eq('id', lobby.id);
                        }}
                      >
                        <SelectTrigger className="h-7 w-28 bg-white text-black border-white/70 [&>span]:text-black [&_svg]:text-black">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="bg-white text-black border-white/70">
                          <SelectItem value="stable" className="text-black focus:bg-black/10 focus:text-black">stable</SelectItem>
                          <SelectItem value="beta" className="text-black focus:bg-black/10 focus:text-black">beta</SelectItem>
                        </SelectContent>
                      </Select>
                    ) : (
                      <span className="rounded bg-primary/30 px-2 py-0.5 text-xs">{lobbyVer}</span>
                    )}
                    <span className="text-xs text-white/60">{t('lobbyPage.yourVersion', { v: localVersion })}</span>
                  </div>
                  {mismatched.length > 0 && (
                    <div className="flex items-start gap-2 rounded border border-yellow-400/50 bg-yellow-500/10 p-2 text-xs text-yellow-100">
                      <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                      <div>
                        {t('lobbyPage.mismatchWarning')}
                        <ul className="mt-1 list-disc list-inside">
                          {mismatched.map((p) => (
                            <li key={p.id}>{p.username} ({p.client_version})</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            <div className="space-y-2">
              {playerSlots.map(({ position, player }) => (
                <div
                  key={position}
                  className="flex items-center justify-between p-3 border border-white/20 rounded-lg"
                >
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-sm font-medium">
                      {position + 1}
                    </div>
                    <span>
                      {player ? (
                        <div className="flex items-center gap-2">
                          <span>{player.username}</span>
                          {player.is_bot && (
                            <Bot className="h-4 w-4 text-white/70" />
                          )}
                          {player.user_id === lobby.created_by && (
                            <span className="text-xs bg-primary/10 text-primary px-2 py-1 rounded">
                              {t('lobbyPage.creator')}
                            </span>
                          )}
                          {!player.is_bot && typeof player.coins === 'number' && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-yellow-500/20 px-2 py-0.5 text-yellow-100 text-xs">
                              <Coins className="h-3 w-3" /> {player.coins}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-muted-foreground">{t('lobbyPage.waitingForPlayer')}</span>
                      )}
                    </span>
                  </div>
                      {isLobbyCreator && (
                        <div className="shrink-0">
                          {player && player.is_bot ? (
                            <Button 
                              variant="outline" 
                              size="sm"
                              onClick={() => handleRemoveBot(position)}
                              className="border-white/40 bg-black/40 text-white hover:bg-black/60 hover:text-white"
                              aria-label={t('lobbyPage.removeBot')}
                            >
                              <Minus className="h-4 w-4" />
                            </Button>
                          ) : !player ? (
                            <Button 
                              variant="outline" 
                              size="sm"
                              onClick={handleAddBot}
                              className="border-white/40 bg-black/40 text-white hover:bg-black/60 hover:text-white"
                              aria-label={t('lobbyPage.addBot')}
                            >
                              <Plus className="h-4 w-4 mr-1" />
                              <Bot className="h-4 w-4" />
                            </Button>
                          ) : null}
                        </div>
                      )}
                </div>
              ))}
            </div>

            {/* Background selectors for lobby creator */}
            {isLobbyCreator && (
              <div className="space-y-3 sm:space-y-4">
                <div className="rounded-lg border border-white/20 p-3 space-y-3 bg-black/20">
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <Coins className="h-4 w-4" /> {t('lobbies.gameMode')}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <Label className="text-white/80">{t('lobbyPage.mode')}</Label>
                      <Select
                        value={gameMode}
                        onValueChange={async (v) => {
                          const newMode = v as 'classic' | 'wega_di_sen';
                          setGameMode(newMode);
                          if (lobbyId) {
                            await supabase
                              .from('lobbies')
                              .update({ game_mode: newMode } as any)
                              .eq('id', lobbyId);
                          }
                        }}
                      >
                        <SelectTrigger className="bg-white text-black border-white/70 [&>span]:text-black [&_svg]:text-black">
                          <SelectValue className="text-black" />
                        </SelectTrigger>
                        <SelectContent className="bg-white text-black border-white/70">
                          <SelectItem value="classic" className="text-black focus:bg-black/10 focus:text-black">{t('lobbies.classic')}</SelectItem>
                          <SelectItem value="wega_di_sen" className="text-black focus:bg-black/10 focus:text-black">{t('lobbies.wega')}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    {gameMode === 'wega_di_sen' && (
                      <div>
                        <Label className="text-white/80">{t('lobbyPage.stakeCoins')}</Label>
                        <Input
                          type="number"
                          min={1}
                          value={wegaStake}
                          onChange={(e) => setWegaStake(parseInt(e.target.value) || 1)}
                          className="bg-white text-black placeholder:text-black/50 border-white/70"
                          onBlur={async () => {
                            if (lobbyId) {
                              await supabase
                                .from('lobbies')
                                .update({ wega_stake: Math.max(1, wegaStake) } as any)
                                .eq('id', lobbyId);
                            }
                          }}
                        />
                      </div>
                    )}
                  </div>
                </div>
                <BackgroundSelector
                  selectedBackground={selectedBackground}
                  onBackgroundChange={setSelectedBackground}
                />
                <TableBackgroundSelector
                  selectedTableBackground={selectedTableBackground}
                  onTableBackgroundChange={setSelectedTableBackground}
                />
                <DominoSkinSelector
                  selectedSkinId={selectedDominoSkinId}
                  onSelect={async (skinId) => {
                    setSelectedDominoSkinId(skinId);
                    if (lobbyId) {
                      await supabase
                        .from('lobbies')
                        .update({ domino_skin_id: skinId } as any)
                        .eq('id', lobbyId);
                    }
                  }}
                />
              </div>
            )}

            {lobby.status === 'waiting' && (
              <div className="text-center p-3 sm:p-4 bg-muted rounded-lg">
                <p className="text-sm text-muted-foreground">
                  {isLobbyCreator 
                    ? t('lobbyPage.waitingHost')
                    : t('lobbyPage.waitingForHost')
                  }
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}