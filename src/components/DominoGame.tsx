import { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { GameBoard } from '@/components/GameBoard';
import { PlayerHand } from '@/components/PlayerHand';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Switch } from '@/components/ui/switch';
import { DominoTile } from '@/components/DominoTile';
import { BoneyardTile } from '@/components/BoneyardTile';
import { BoneyardScatter } from '@/components/BoneyardScatter';
import { useIsMobile } from '@/hooks/use-mobile';
import { Trophy, PartyPopper, Star, Eye, ArrowLeft, Grid3X3, Menu, X, ChevronDown, ChevronUp } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useGameVisualSettings } from '@/hooks/useGameVisualSettings';
import { useUserPermissions } from '@/hooks/useUserPermissions';
import { useUserRoles } from '@/hooks/useUserRoles';
import { useAppSettings } from '@/hooks/useAppSettings';
import { cn } from '@/lib/utils';
import type { DominoData, DominoState, OpenEnd, ShakeAnimationProfile } from '@/types/domino';

interface DominoGameProps {
  gameHook: any;
}

export const DominoGame = ({ gameHook }: DominoGameProps) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const { startShakeAnimation, isAnimating: isVisualAnimating } = useGameVisualSettings();
  const { canHardSlam } = useUserPermissions();
  const { isAdmin, isDev } = useUserRoles();
  const { getSetting } = useAppSettings();
  
  const {
    gameState,
    findLegalMoves,
    selectHandDomino,
    drawFromBoneyard,
    startNewGame,
    hasDifferentNeighbor,
    rotateDomino,
    botDebugInfo,
    syncState,
    gameData
  } = gameHook;
  // Strikte legal-move check (mét pip-match). In Wega di sen is `findLegalMoves`
  // permissief (alle open ends), maar de pas-knop en geblokkeerd-detectie moeten
  // de klassieke regels gebruiken zodat een speler alleen kan/moet passen wanneer
  // er écht geen matchende steen is.
  const findLegalMovesStrict = gameHook.findLegalMovesStrict || findLegalMoves;
  const playerUserIds = useMemo(
    () => (syncState?.allPlayers || []).map((player: any) => player.user_id).filter(Boolean),
    [syncState?.allPlayers]
  );
  const currentTurnUserId = useMemo(
    () => (syncState?.allPlayers || []).find((p: any) => p.position === syncState?.currentPlayer)?.user_id || null,
    [syncState?.allPlayers, syncState?.currentPlayer]
  );

  // Hard Slam logic - separate local button state from global effect
  const canUseHardSlam = canHardSlam && !gameState?.isGameOver;
  const [localHardSlamActive, setLocalHardSlamActive] = useState(false);
  const hardSlamActive = localHardSlamActive; // Local activation controls when to send hard slam to database

  const [showGameOverDialog, setShowGameOverDialog] = useState(false);
  const [hasShownDialog, setHasShownDialog] = useState(false);
  const [showBoneyardDialog, setShowBoneyardDialog] = useState(false);
  const [boneyardViewEnabled, setBoneyardViewEnabled] = useState(false);
  const [previewDomino, setPreviewDomino] = useState<{ domino: DominoData; index: number } | null>(null);
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [headerOpen, setHeaderOpen] = useState(false);
  const [visibleBotHandPosition, setVisibleBotHandPosition] = useState<number | null>(null);
  const [fixShapeIndex, setFixShapeIndex] = useState(0);
  const [isFixingTable, setIsFixingTable] = useState(false);
  const [moveCooldownNowMs, setMoveCooldownNowMs] = useState(() => Date.now());
  const previewTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [startingNewGame, setStartingNewGame] = useState(false);
  const [confirmNewGameOpen, setConfirmNewGameOpen] = useState(false);
  const [devConsoleVisible, setDevConsoleVisible] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem('devConsoleVisible') === 'true';
  });
  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem('devConsoleVisible', String(devConsoleVisible));
  }, [devConsoleVisible]);
  const { toast } = useToast();

  const actuallyStartNewGame = async () => {
    setStartingNewGame(true);
    try {
      await startNewGame();
    } finally {
      setTimeout(() => setStartingNewGame(false), 800);
      setConfirmNewGameOpen(false);
    }
  };

  const handleStartNewGame = async () => {
    if (!syncState?.isHost) {
      toast({ title: t('game.onlyHost'), description: t('game.onlyHostNewGame'), variant: 'destructive' });
      return;
    }
    if (startingNewGame) return;

    const boardHasDominoes = Boolean(gameState && gameState.board && Object.keys(gameState.board).length > 0);
    if (boardHasDominoes) {
      setConfirmNewGameOpen(true);
      return;
    }

    await actuallyStartNewGame();
  };

  
  // Reset dialog shown flag when game starts new
  useEffect(() => {
    if (!gameState?.isGameOver && hasShownDialog) {
      setHasShownDialog(false);
    }
  }, [gameState?.isGameOver, hasShownDialog]);

  // Reset local hard slam state when move is executed
  useEffect(() => {
    if (!gameState?.hardSlamNextMove && !gameState?.isHardSlamming) {
      setLocalHardSlamActive(false);
    }
  }, [gameState?.hardSlamNextMove, gameState?.isHardSlamming]);

  // Track hard slam state for animation timing
  const [previousIsHardSlamming, setPreviousIsHardSlamming] = useState<boolean>(false);
  const [processedHardSlamEvents, setProcessedHardSlamEvents] = useState<Set<string>>(new Set());

  // Handle hard slam animation using the new triggerHardSlamAnimation flag
  useEffect(() => {
    const shouldTriggerAnimation = gameState?.triggerHardSlamAnimation || false;
    const hardSlamDominoId = gameState?.hardSlamDominoId;
    const animationProfile = gameState?.hardSlamAnimationProfile as ShakeAnimationProfile | undefined;
    const animationEventId = animationProfile?.eventId || hardSlamDominoId || null;
    const dominoExists = hardSlamDominoId && gameState?.dominoes?.[hardSlamDominoId];
    
    console.log('🔥 Hard slam animation check:', {
      triggerHardSlamAnimation: shouldTriggerAnimation,
      hardSlamDominoId,
      dominoExists: !!dominoExists,
      animationEventId
    });

    // Trigger animation if BOTH conditions are met:
    // 1. triggerHardSlamAnimation flag is true (set for all players via database)
    // 2. AND the hard slam domino exists on the board
    if (shouldTriggerAnimation && dominoExists && animationEventId && startShakeAnimation) {
      const alreadyProcessed = processedHardSlamEvents.has(animationEventId);
      
      if (!alreadyProcessed) {
        console.log('🔥 Triggering GLOBAL shake animation for ALL dominoes on board (hard slam trigger)');
        startShakeAnimation({
          isOtherPlayerHardSlam: true,
          profile: animationProfile
        });
        setProcessedHardSlamEvents(prev => new Set(prev).add(animationEventId));
      }
    }
    
    // Clean up processed events when animation flag becomes inactive
    if (!shouldTriggerAnimation && previousIsHardSlamming) {
      setProcessedHardSlamEvents(new Set());
    }
    
    setPreviousIsHardSlamming(shouldTriggerAnimation);
  }, [
    gameState?.triggerHardSlamAnimation,
    gameState?.hardSlamDominoId,
    gameState?.hardSlamAnimationProfile,
    gameState?.dominoes,
    processedHardSlamEvents,
    previousIsHardSlamming,
    startShakeAnimation
  ]);

  useEffect(() => {
    return () => {
      if (previewTimeoutRef.current) {
        clearTimeout(previewTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const lockUntil = Number(gameState?.moveCooldownUntilMs || 0);
    const now = Date.now();
    if (lockUntil <= now) {
      setMoveCooldownNowMs(now);
      return;
    }

    const timeout = setTimeout(() => {
      setMoveCooldownNowMs(Date.now());
    }, Math.max(10, lockUntil - now + 15));

    return () => clearTimeout(timeout);
  }, [gameState?.moveCooldownUntilMs]);

  // Show dialog when game becomes over - but prevent multiple triggers
  useEffect(() => {
    if (gameState?.isGameOver && !hasShownDialog) {
      // Small delay to ensure all state updates are complete
      const timeoutId = setTimeout(() => {
        setShowGameOverDialog(true);
        setHasShownDialog(true);
      }, 100);
      return () => clearTimeout(timeoutId);
    }
  }, [gameState?.isGameOver, hasShownDialog]);

  // Access the passMove function from Game.tsx
  const passMove = gameHook.passMove || (() => {
    console.warn('passMove function not available');
  });

  const blockedDebug = useMemo(() => {
    if (!gameState) return null;

    const boardDominoes = Object.values(gameState.dominoes || {}) as DominoState[];
    const openEnds = (gameState.openEnds || []) as OpenEnd[];
    const openValues = openEnds.map((end) => end.value);
    const requiredValues = Array.from(new Set<number>(openValues));
    const singleRequiredValue = requiredValues.length === 1 ? requiredValues[0] : null;
    const boardTilesWithSingleValue = singleRequiredValue === null
      ? 0
      : boardDominoes.filter(
          (domino) => domino.data.value1 === singleRequiredValue || domino.data.value2 === singleRequiredValue
        ).length;

    const resolvedPlayerCount = syncState?.allPlayers?.length || gameState.playerHands?.length || 1;
    const allHands = Array.from({ length: resolvedPlayerCount }, (_, index) => {
      const remoteHand = gameState.playerHands?.[index];
      if (Array.isArray(remoteHand)) return remoteHand;
      if (index === syncState?.playerPosition) return gameState.playerHand || [];
      return [];
    });
    const handPlayableTileCounts = allHands.map((hand) =>
      hand.reduce((count, domino) => count + (findLegalMovesStrict(domino).length > 0 ? 1 : 0), 0)
    );
    const anyHandPlayable = handPlayableTileCounts.some((count) => count > 0);
    const boneyardPlayableTileCount = (gameState.boneyard || []).reduce(
      (count, domino) => count + (domino && findLegalMovesStrict(domino).length > 0 ? 1 : 0),
      0
    );
    const allHandsNonEmpty = allHands.every((hand) => hand.length > 0);
    const sevenXRuleTriggered = singleRequiredValue !== null && openEnds.length >= 2 && boardTilesWithSingleValue >= 7;
    const blockedWouldTriggerNow =
      Object.keys(gameState.board || {}).length > 0 &&
      allHandsNonEmpty &&
      (sevenXRuleTriggered || (!anyHandPlayable && boneyardPlayableTileCount === 0));

    return {
      openEndsCount: openEnds.length,
      openValues,
      requiredValues,
      singleRequiredValue,
      boardTilesWithSingleValue,
      handPlayableTileCounts,
      boneyardPlayableTileCount,
      boneyardSize: gameState.boneyard?.length || 0,
      sevenXRuleTriggered,
      blockedWouldTriggerNow,
    };
  }, [findLegalMovesStrict, gameState, syncState?.allPlayers?.length, syncState?.playerPosition]);


  if (syncState?.isLoading) {
    return (
      <div className="min-h-screen bg-transparent flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto mb-4"></div>
          <p className="text-lg">Loading game...</p>
        </div>
      </div>
    );
  }

  const isMyTurn = syncState?.currentPlayer === syncState?.playerPosition;
  const isMoveLockedByAnimation =
    isVisualAnimating || moveCooldownNowMs < Number(gameState?.moveCooldownUntilMs || 0);
  const currentPlayerName = syncState?.allPlayers?.find((p: any) => p.position === syncState?.currentPlayer)?.username || 'Unknown';
  

  
  // Determine if current player won (has empty hand OR is winner from blocked game)
  const didIWin = gameState?.isGameOver && (
    gameState?.playerHand?.length === 0 || 
    syncState?.playerPosition === gameState?.winner_position
  );
  
  // Check if this was a blocked game - reliable detection:
  // Blocked game = game over + all players still have dominoes + winner determined by points
  // IMPORTANT: Only check for blocked game if there are actually dominoes on the board
  const boardHasDominoes = gameState?.board && Object.keys(gameState.board).length > 0;
  
  const allPlayersHaveDominoes = gameState?.isGameOver && syncState?.allPlayers?.every((_, index) => {
    const playerHand = (gameState as any)?.playerHands?.[index] || [];
    return playerHand.length > 0;
  });
  
  const isBlockedGame = boardHasDominoes && gameState?.isGameOver && allPlayersHaveDominoes && gameState?.winner_position !== undefined;
  
  console.log('🔍 DominoGame - Blocked game detection:', {
    boardHasDominoes: boardHasDominoes,
    isGameOver: gameState?.isGameOver,
    allPlayersHaveDominoes: allPlayersHaveDominoes,
    winnerPosition: gameState?.winner_position,
    isBlockedGame: isBlockedGame,
    didIWin: didIWin,
    playerHandLength: gameState?.playerHand?.length,
    playerPosition: syncState?.playerPosition,
    showGameOverDialog: showGameOverDialog,
    playerHands: (gameState as any)?.playerHands?.map((hand: any, i: number) => ({ player: i, handSize: hand?.length || 0 }))
  });
  
  const fixLayoutOptions: Array<{ key: 'l-0' | 'l-90' | 'l-180' | 'l-270'; label: string }> = [
    { key: 'l-0', label: 'L 0°' },
    { key: 'l-90', label: 'L 90°' },
    { key: 'l-180', label: 'L 180°' },
    { key: 'l-270', label: 'L 270°' },
  ];
  const activeFixLayout = fixLayoutOptions[fixShapeIndex % fixLayoutOptions.length];

  // Calculate legal moves for selected domino
  const selectedDomino = gameState?.selectedHandIndex !== null ? gameState?.playerHand[gameState.selectedHandIndex] : null;
  const legalMoves = selectedDomino ? findLegalMoves(selectedDomino) : [];

  // Enhanced pass logic - knop altijd zichtbaar, enabled wanneer speler kan passen
  let canPass = false;
  let hasAnyLegalMoves = false;
  
  if (isMyTurn && gameState?.playerHand && gameState.playerHand.length > 0) {
    console.log('🔍 Checking pass conditions for player...');
    
    // Check if any domino in hand has legal moves
    for (const domino of gameState.playerHand) {
      const moves = findLegalMovesStrict(domino);
      console.log(`🔍 Domino ${domino.value1}|${domino.value2}: ${moves.length} moves`);
      if (moves.length > 0) {
        hasAnyLegalMoves = true;
        break;
      }
    }
    
    const boneyardEmpty = !gameState?.boneyard?.length || gameState.boneyard.length === 0;
    canPass = !hasAnyLegalMoves && boneyardEmpty;
    
    console.log('🔍 Pass check result:', {
      isMyTurn,
      hasAnyLegalMoves,
      boneyardEmpty,
      boneyardSize: gameState?.boneyard?.length || 0,
      canPass
    });
  }

  // Pas knop is altijd zichtbaar maar alleen enabled wanneer speler kan passen
  const shouldEnablePassButton = canPass && isMyTurn && !gameState?.isGameOver;
  const boardDominoCount = Object.keys(gameState?.dominoes || {}).length;
  const canFixTable =
    isMyTurn &&
    !gameState?.isGameOver &&
    !isMoveLockedByAnimation &&
    boardDominoCount >= 2 &&
    !isFixingTable;

  const handleFixTable = async () => {
    if (!gameHook.fixTableStones) {
      toast({ title: t('game.notAvailable'), description: t('game.fixNotConnected'), variant: 'destructive' });
      return;
    }

    if (!canFixTable) return;
    setIsFixingTable(true);
    try {
      const appliedShape = await gameHook.fixTableStones(activeFixLayout.key);
      if (appliedShape) {
        setFixShapeIndex((prev) => (prev + 1) % fixLayoutOptions.length);
      }
    } finally {
      setIsFixingTable(false);
    }
  };

  // Add index to legal moves for executeMove
  const legalMovesWithIndex = legalMoves.map(move => ({
    ...move,
    index: gameState?.selectedHandIndex
  }));


  // Handle boneyard stone preview
  const handleStonePreview = (domino: DominoData, index: number) => {
    setPreviewDomino({ domino, index });
    
    if (previewTimeoutRef.current) {
      clearTimeout(previewTimeoutRef.current);
    }

    // Auto-hide preview after 3 seconds
    previewTimeoutRef.current = setTimeout(() => {
      setPreviewDomino(null);
      previewTimeoutRef.current = null;
    }, 3000);
  };

  // Handle boneyard stone pick
  const handleBoneyardPick = (index: number) => {
    if (gameState?.boneyard && gameState.boneyard[index]) {
      gameHook.drawSpecificFromBoneyard(index, syncState?.currentPlayer);
      setShowBoneyardDialog(false);
      setPreviewDomino(null);
      if (previewTimeoutRef.current) {
        clearTimeout(previewTimeoutRef.current);
        previewTimeoutRef.current = null;
      }
    }
  };

  // Handle preview click to pick the stone directly
  const handlePreviewClick = () => {
    if (previewDomino) {
      handleBoneyardPick(previewDomino.index);
    }
  };

  const canInspectBotHands = isAdmin || isDev;
  const showDevLockstepInfo = canInspectBotHands && devConsoleVisible;
  // Alleen open tonen als de server de echte boneyard meestuurt (scheidsrechter);
  // anders zijn het omgedraaide stenen zonder waarde.
  const boneyardIsRevealed = (gameState?.boneyard || []).some(
    (d: { value1?: number } | null) => !!d && typeof d.value1 === 'number' && d.value1 >= 0
  );
  const adminBoneyardFaceUp = isAdmin && boneyardIsRevealed && Boolean(getSetting('admin_boneyard_face_up', false));
  const visibleBotHandPlayer = visibleBotHandPosition !== null
    ? syncState?.allPlayers?.find((p: any) => p.position === visibleBotHandPosition)
    : null;
  const visibleBotHand = visibleBotHandPosition !== null
    ? (gameState?.playerHands?.[visibleBotHandPosition] || [])
    : [];
  const activeHardSlamProfile = gameState?.hardSlamAnimationProfile as ShakeAnimationProfile | undefined;
  const hardSlamPhaseMs = activeHardSlamProfile ? Math.max(0, Date.now() - activeHardSlamProfile.startedAtMs) : 0;

  return (
    <div className="min-h-screen bg-transparent p-2 md:p-4">
      <div className="max-w-6xl mx-auto space-y-3 md:space-y-6">
        {/* Top Navigation - inklapbaar, standaard dicht */}
        <Card className="p-2 md:p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center space-x-2 md:space-x-4">
              <h2 className={`font-bold ${isMobile ? "text-lg" : "text-2xl"}`}>{t('home.title')}</h2>
              <Badge variant={isMyTurn ? "default" : "secondary"} className={isMobile ? "text-xs" : ""}>
                {isMyTurn ? t('game.yourTurn') : t('game.turnOf', { name: currentPlayerName })}
              </Badge>
            </div>
            <Button
              variant="outline"
              size={isMobile ? "sm" : "default"}
              onClick={() => setHeaderOpen(v => !v)}
              className="flex items-center gap-1"
              aria-expanded={headerOpen}
            >
              <Menu className={`${isMobile ? "h-3 w-3" : "h-4 w-4"}`} />
              <span className={isMobile ? "text-xs" : ""}>{t('game.menu')}</span>
              {headerOpen
                ? <ChevronUp className={`${isMobile ? "h-3 w-3" : "h-4 w-4"}`} />
                : <ChevronDown className={`${isMobile ? "h-3 w-3" : "h-4 w-4"}`} />}
            </Button>
          </div>

          {headerOpen && (
            <div className="animate-accordion-down">
              <div className="flex items-center justify-end flex-wrap gap-2 mt-3 pt-3 border-t">
                <Button
                  onClick={() => navigate('/lobbies')}
                  variant="outline"
                  size={isMobile ? "sm" : "default"}
                  className="flex items-center space-x-1 md:space-x-2"
                >
                  <ArrowLeft className={`${isMobile ? "h-3 w-3" : "h-4 w-4"}`} />
                  <span className={isMobile ? "text-xs" : ""}>
                    {isMobile ? t('game.lobby') : t('game.backToLobby')}
                  </span>
                </Button>
                <Button
                  onClick={handleStartNewGame}
                  disabled={!syncState?.isHost || startingNewGame}
                  variant="default"
                  size={isMobile ? "sm" : "default"}
                  className={isMobile ? "text-xs" : ""}
                >
                  {startingNewGame ? t('game.starting') : t('game.startNew')}
                </Button>
                {canInspectBotHands && (
                  <Button
                    variant={devConsoleVisible ? "default" : "outline"}
                    size={isMobile ? "sm" : "default"}
                    onClick={() => setDevConsoleVisible(v => !v)}
                    title={devConsoleVisible ? "Debug console verbergen" : "Debug console tonen"}
                    className="p-2"
                  >
                    <Eye className={`${isMobile ? "h-3 w-3" : "h-4 w-4"}`} />
                  </Button>
                )}
                {!isMobile && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowMobileMenu(!showMobileMenu)}
                    className="p-2"
                  >
                    {showMobileMenu ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
                  </Button>
                )}
              </div>

              {/* Game Info Row */}
              <div className="flex items-center justify-between mt-3 pt-3 border-t">
                <span className={`text-muted-foreground ${isMobile ? "text-xs" : "text-sm"}`}>
                   {t('game.boneyard')}: {gameState?.boneyard?.length || 0} {isMobile ? "" : t('game.tiles')}
                </span>
                <div className="flex items-center space-x-2">
                  <Switch
                    checked={boneyardViewEnabled}
                    onCheckedChange={setBoneyardViewEnabled}
                    id="boneyard-view"
                  />
                  <label htmlFor="boneyard-view" className={`text-muted-foreground ${isMobile ? "text-xs" : "text-sm"}`}>
                     {t('game.boneyardView')}
                  </label>
                </div>
              </div>
            </div>
          )}
        </Card>

        {showDevLockstepInfo && (
          <Card className="border-dashed border-amber-400 bg-amber-50/70 p-3">
            <div className="mb-1 flex items-center gap-2 text-xs font-semibold text-amber-900">
              <span>DEV DEBUG CONSOLE</span>
            </div>
            <div className="mb-2 rounded border border-amber-300 bg-amber-100/70 p-2">
              <div className="mb-1 text-[11px] font-semibold text-amber-900">Hard Slam lockstep</div>
              {activeHardSlamProfile ? (
                <div className="grid gap-1 text-[11px] text-amber-900/90 md:grid-cols-2">
                  <div><strong>Event:</strong> {activeHardSlamProfile.eventId}</div>
                  <div><strong>Seed:</strong> {activeHardSlamProfile.seed}</div>
                  <div><strong>Server start:</strong> {new Date(activeHardSlamProfile.startedAtMs).toLocaleTimeString()}</div>
                  <div><strong>Local phase:</strong> {hardSlamPhaseMs} ms</div>
                </div>
              ) : (
                <div className="text-[11px] text-amber-900/80">Geen actief hard slam profiel.</div>
              )}
            </div>
            <div className="rounded border border-amber-300 bg-amber-100/70 p-2">
              <div className="mb-1 text-[11px] font-semibold text-amber-900">Bot engine</div>
              <div className="grid gap-1 text-[11px] text-amber-900/90 md:grid-cols-2">
                <div><strong>Status:</strong> {botDebugInfo?.status || 'n/a'}</div>
                <div><strong>Details:</strong> {botDebugInfo?.details || 'n/a'}</div>
                <div><strong>Turn:</strong> {botDebugInfo?.currentPlayer ?? syncState?.currentPlayer}</div>
                <div><strong>Controller:</strong> {botDebugInfo?.controllerPosition ?? 'n/a'}</div>
                <div><strong>Turn key:</strong> {botDebugInfo?.turnKey || '-'}</div>
                <div><strong>Legal moves:</strong> {botDebugInfo?.legalMoves ?? 0}</div>
                <div><strong>Boneyard:</strong> {botDebugInfo?.boneyardSize ?? gameState?.boneyard?.length ?? 0}</div>
                <div><strong>Updated:</strong> {botDebugInfo?.updatedAt ? new Date(botDebugInfo.updatedAt).toLocaleTimeString() : '-'}</div>
              </div>
            </div>
            <div className="mt-2 rounded border border-amber-300 bg-amber-100/70 p-2">
              <div className="mb-1 text-[11px] font-semibold text-amber-900">Blocked debug</div>
              {blockedDebug ? (
                <div className="grid gap-1 text-[11px] text-amber-900/90 md:grid-cols-2">
                  <div><strong>Open ends:</strong> {blockedDebug.openEndsCount}</div>
                  <div><strong>Open values:</strong> {blockedDebug.openValues.length ? blockedDebug.openValues.join(', ') : '-'}</div>
                  <div><strong>Unique open values:</strong> {blockedDebug.requiredValues.length ? blockedDebug.requiredValues.join(', ') : '-'}</div>
                  <div><strong>Single X value:</strong> {blockedDebug.singleRequiredValue ?? '-'}</div>
                  <div><strong>X-tiles on board:</strong> {blockedDebug.singleRequiredValue !== null ? `${blockedDebug.boardTilesWithSingleValue}/7` : '-'}</div>
                  <div><strong>Playable in boneyard:</strong> {blockedDebug.boneyardPlayableTileCount}/{blockedDebug.boneyardSize}</div>
                  <div><strong>Playable tiles per hand:</strong> {blockedDebug.handPlayableTileCounts.map((count, index) => `P${index}:${count}`).join(' | ') || '-'}</div>
                  <div><strong>7x-X rule:</strong> {blockedDebug.sevenXRuleTriggered ? 'YES' : 'NO'}</div>
                  <div><strong>Would block now:</strong> {blockedDebug.blockedWouldTriggerNow ? 'YES' : 'NO'}</div>
                </div>
              ) : (
                <div className="text-[11px] text-amber-900/80">Geen blocked debug data.</div>
              )}
            </div>
          </Card>
        )}

        {/* Players List */}
        <Card className={isMobile ? "p-2" : "p-4"}>
          <h3 className={`font-semibold leading-none ${isMobile ? "mb-2 text-xs" : "mb-3 text-sm"}`}>{t('lobby.players')}</h3>
          <div className="flex flex-wrap gap-1.5">
            {syncState?.allPlayers?.map((player: any) => {
              const isCurrentPlayer = player.position === syncState?.currentPlayer;
              const isMyTurn = syncState?.currentPlayer === syncState?.playerPosition && player.position === syncState?.playerPosition;
              const canOpenBotHand = canInspectBotHands && player.is_bot;
              return (
                <Badge 
                  key={player.position} 
                  variant={isCurrentPlayer ? "default" : "outline"}
                  role={canOpenBotHand ? 'button' : undefined}
                  tabIndex={canOpenBotHand ? 0 : undefined}
                  onClick={canOpenBotHand ? () => setVisibleBotHandPosition(player.position) : undefined}
                  onKeyDown={canOpenBotHand ? (event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      setVisibleBotHandPosition(player.position);
                    }
                  } : undefined}
                  className={cn(
                    "flex items-center space-x-1 px-2 py-0.5 transition-all duration-300",
                    isMobile ? "text-[11px]" : "text-xs",
                    canOpenBotHand && "cursor-pointer hover:bg-accent hover:text-accent-foreground",
                    isCurrentPlayer && "ring-2 ring-primary ring-offset-1 bg-primary text-primary-foreground",
                    isMyTurn && "animate-pulse shadow-lg"
                  )}
                >
                  <span>{player.username}</span>
                  <span className="text-[10px] opacity-75">
                    ({gameState?.playerHands?.[player.position]?.length || 0})
                  </span>
                  {canOpenBotHand && <Eye className="ml-1 h-3 w-3" />}
                  {isCurrentPlayer && <span className="text-[10px] ml-1">🎯</span>}
                </Badge>
              );
            })}
          </div>
          {/* Turn indicator */}
          <div className={isMobile ? "mt-2 pt-1.5 border-t" : "mt-3 pt-2 border-t"}>
            <div className={cn(
              "text-center font-medium leading-tight transition-all duration-300",
              isMobile ? "text-xs" : "text-base",
              syncState?.currentPlayer === syncState?.playerPosition 
                ? "text-primary animate-pulse" 
                : "text-muted-foreground"
            )}>
              {syncState?.currentPlayer === syncState?.playerPosition 
                ? `🎯 ${t('game.yourTurn')}!`
                : t('game.turnOf', { name: syncState?.allPlayers?.find(p => p.position === syncState?.currentPlayer)?.username || t('game.player') })
              }
            </div>
          </div>
        </Card>

        {/* Game Board */}
        <GameBoard 
          gameState={gameState}
          legalMoves={legalMovesWithIndex}
          playerUserIds={playerUserIds}
          currentTurnUserId={currentTurnUserId}
          onMoveExecute={(move) => {
            if (isMoveLockedByAnimation) return;
            // Pass local hard slam state to the move execution
            const moveWithHardSlam = { ...move, localHardSlamActive };
            gameHook.executeMove(moveWithHardSlam);
            
            // Reset local hard slam after move execution
            if (localHardSlamActive) {
              setLocalHardSlamActive(false);
            }
          }}
          onCenterView={() => {}}
          hasDifferentNeighbor={hasDifferentNeighbor}
          backgroundChoice={gameData?.background_choice}
          tableBackgroundUrl={gameData?.table_background_url}
          onRotateDomino={rotateDomino}
          isMyTurn={syncState?.currentPlayer === syncState?.playerPosition && !isMoveLockedByAnimation}
          
        />

        {/* Player Hand */}
        <PlayerHand
          hand={gameState?.playerHand || []}
          selectedIndex={gameState?.selectedHandIndex}
          onDominoSelect={selectHandDomino}
          isMyTurn={isMyTurn}
          flippedTiles={gameHook?.wegaFlipMap}
          onTileDoubleClick={gameHook?.flipWegaTile}
        />

        {canInspectBotHands && (
          <Dialog open={visibleBotHandPosition !== null} onOpenChange={(open) => !open && setVisibleBotHandPosition(null)}>
            <DialogContent className="max-w-sm">
              <DialogHeader>
                <DialogTitle>{visibleBotHandPlayer?.username || 'Bot'} — hand</DialogTitle>
              </DialogHeader>
              <div className="flex flex-wrap justify-center gap-2 py-2">
                {visibleBotHand.length > 0 ? visibleBotHand.map((domino: DominoData, index: number) => (
                  <DominoTile
                    key={`${domino.value1}-${domino.value2}-${index}`}
                    data={domino}
                    orientation={domino.value1 === domino.value2 ? 'vertical' : 'horizontal'}
                  />
                )) : (
                  <p className="text-sm text-muted-foreground">{t('game.noTilesInHand')}</p>
                )}
              </div>
            </DialogContent>
          </Dialog>
        )}

        {/* Game Actions */}
        <Card className={isMobile ? "p-2" : "p-4"}>
          <div id="playerhand-toolbar-slot" className="flex flex-wrap items-center gap-1 mb-2 empty:hidden" />
          {isMobile ? (
            /* Mobile Actions - Compact Layout */
            <div className="space-y-1.5">
              <div className="grid grid-cols-2 gap-1.5">
                <Button 
                  onClick={boneyardViewEnabled ? () => setShowBoneyardDialog(true) : drawFromBoneyard}
                  disabled={!gameState?.boneyard?.length || !isMyTurn}
                  variant="outline"
                  size="sm"
                  className="text-[11px] h-8 px-2"
                >
                  Boneyard ({gameState?.boneyard?.length || 0})
                </Button>
                <Button 
                  onClick={passMove}
                  disabled={!shouldEnablePassButton}
                  variant={shouldEnablePassButton ? "destructive" : "outline"}
                  size="sm"
                  className={`text-[11px] h-8 px-2 ${shouldEnablePassButton ? "bg-orange-500 hover:bg-orange-600 text-white" : ""}`}
                >
                  {t('game.pass')}
                </Button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <Button
                  onClick={handleFixTable}
                  disabled={!canFixTable}
                  variant="outline"
                  size="sm"
                  className="text-[11px] h-8 px-2"
                >
                  {isFixingTable ? t('game.fixing') : t('game.fixTiles')}
                </Button>
                <Button 
                  onClick={() => gameHook.manualBlockedCheck?.()}
                  disabled={!isMyTurn}
                  variant="outline"
                  size="sm"
                  className="text-[11px] h-8 px-2 bg-slate-100 hover:bg-slate-200"
                >
                  🔧 {t('game.checkBlocked')}
                </Button>
{canHardSlam && (
                  <Button
                    onClick={() => {
                      setLocalHardSlamActive(true);
                    }}
                    disabled={!canUseHardSlam || hardSlamActive || !isMyTurn}
                    size="sm"
                    className={cn(
                      "text-[11px] h-8 px-2 transition-all duration-300",
                      hardSlamActive 
                        ? "bg-gradient-to-r from-orange-500 to-red-500 text-white animate-pulse shadow-lg shadow-orange-500/50" 
                        : canUseHardSlam 
                          ? "bg-gradient-to-r from-yellow-400 to-orange-500 hover:from-orange-500 hover:to-red-500 text-black hover:text-white shadow-md hover:shadow-lg" 
                          : "bg-gray-300 text-gray-500 cursor-not-allowed"
                    )}
                  >
                    {hardSlamActive ? `${t('game.hardSlamReady')} 🔥` : `${t('game.hardSlam')} 💥`}
                  </Button>
                )}
              </div>
              {gameState?.isGameOver && (
                <div className="text-center">
                  <span className="text-xs font-semibold text-green-600 block mb-1">{t('game.gameOver')}!</span>
                  {!showGameOverDialog && (
                    <Button 
                      size="sm" 
                      variant="outline"
                      onClick={() => setShowGameOverDialog(true)}
                      className="text-[11px] h-7 px-2"
                    >
                      <Trophy className="h-3 w-3 mr-1" />
                      {t('game.showResult')}
                    </Button>
                  )}
                </div>
              )}
            </div>
          ) : (
            /* Desktop Actions - Horizontal Layout */
            <div className="flex items-center justify-between">
              <div className="flex space-x-2">
                <Button 
                  onClick={boneyardViewEnabled ? () => setShowBoneyardDialog(true) : drawFromBoneyard}
                  disabled={!gameState?.boneyard?.length || !isMyTurn}
                  variant="outline"
                  className="flex items-center space-x-2"
                >
                  {boneyardViewEnabled && <Grid3X3 className="h-4 w-4" />}
                  <span>{t('game.drawFromBoneyard')} ({gameState?.boneyard?.length || 0})</span>
                </Button>
                <Button 
                  onClick={passMove}
                  disabled={!shouldEnablePassButton}
                  variant={shouldEnablePassButton ? "destructive" : "outline"}
                  className={shouldEnablePassButton ? "bg-orange-500 hover:bg-orange-600 text-white" : ""}
                >
                  {t('game.pass')}
                </Button>
                <Button
                  onClick={handleFixTable}
                  disabled={!canFixTable}
                  variant="outline"
                >
                  {isFixingTable ? t('game.fixing') : t('game.fixTiles')}
                </Button>
                <Button 
                  onClick={() => gameHook.manualBlockedCheck?.()}
                  disabled={!isMyTurn}
                  variant="outline"
                  className="bg-slate-100 hover:bg-slate-200"
                >
                  🔧 {t('game.checkBlocked')}
                </Button>
                {canHardSlam && (
                  <Button
                    onClick={() => {
                      setLocalHardSlamActive(true);
                    }}
                    disabled={!canUseHardSlam || hardSlamActive || !isMyTurn}
                    className={cn(
                      "transition-all duration-300",
                      hardSlamActive 
                        ? "bg-gradient-to-r from-orange-500 to-red-500 text-white animate-pulse shadow-lg shadow-orange-500/50" 
                        : canUseHardSlam 
                          ? "bg-gradient-to-r from-yellow-400 to-orange-500 hover:from-orange-500 hover:to-red-500 text-black hover:text-white shadow-md hover:shadow-lg" 
                          : "bg-gray-300 text-gray-500 cursor-not-allowed"
                    )}
                  >
                    {hardSlamActive ? `${t('game.hardSlamReady')} 🔥` : `${t('game.hardSlam')} 💥`}
                  </Button>
                )}
              </div>
              <div className="text-sm text-muted-foreground flex items-center">
                {gameState?.isGameOver ? (
                  <>
                    <span className="font-semibold text-green-600 mr-2">{t('game.gameOver')}!</span>
                    {!showGameOverDialog && (
                      <Button 
                        size="sm" 
                        variant="outline"
                        onClick={() => setShowGameOverDialog(true)}
                        className="text-xs py-1 h-7"
                      >
                        <Trophy className="h-3 w-3 mr-1" />
                        {t('game.showResult')}
                      </Button>
                    )}
                  </>
                ) : (
                  <span>{t('game.inProgress')}</span>
                )}
              </div>
            </div>
          )}
        </Card>

        {/* Boneyard Dialog */}
        <Dialog 
          open={showBoneyardDialog && isMyTurn} 
          onOpenChange={(open) => {
            if (!open) setShowBoneyardDialog(false);
          }}
        >
          <DialogContent className={isMobile ? "max-w-[95vw] max-h-[85vh]" : "sm:max-w-2xl"}>
            <DialogHeader>
              <DialogTitle className={`text-center ${isMobile ? "text-base" : ""}`}>
                {t('game.chooseBoneyardTile')}
              </DialogTitle>
            </DialogHeader>
            {adminBoneyardFaceUp ? (
              <div
                className={`grid ${isMobile ? "grid-cols-5" : "grid-cols-7"} gap-4 p-6 rounded-xl ${isMobile ? "min-h-[260px]" : "min-h-[320px]"} relative overflow-auto`}
                style={{
                  background:
                    "radial-gradient(ellipse at center, hsl(155 45% 28%) 0%, hsl(155 55% 18%) 100%)",
                  boxShadow:
                    "inset 0 2px 12px rgba(0,0,0,0.45), inset 0 -2px 6px rgba(255,255,255,0.05)",
                  border: "1px solid hsl(40 35% 35% / 0.5)",
                }}
              >
                {gameState?.boneyard?.map((domino: any, index: number) => (
                  <button
                    key={index}
                    type="button"
                    onClick={() => handleBoneyardPick(index)}
                    className="relative cursor-pointer hover:scale-110 transition-all"
                    aria-label={t('game.drawTileAria')}
                  >
                    <DominoTile data={domino} orientation="horizontal" flipped={false} />
                  </button>
                ))}
              </div>
            ) : (
              <BoneyardScatter
                slotCount={gameState?.boneyard?.length || 0}
                skin={{
                  image_url: gameData?.domino_skin_url ?? null,
                  css_background: gameData?.domino_skin_css ?? null,
                }}
                onPick={handleBoneyardPick}
              />
            )}
          </DialogContent>
        </Dialog>

        {/* Game Over Dialog */}
        <Dialog 
          open={(gameState?.isGameOver && showGameOverDialog) || false} 
          onOpenChange={(open) => {
            if (!open) setShowGameOverDialog(false);
          }}
        >
          <DialogContent className={`sm:max-w-md text-center ${didIWin 
            ? 'bg-gradient-to-br from-yellow-50 to-orange-50 border-2 border-yellow-300' 
            : 'bg-gradient-to-br from-red-50 to-gray-50 border-2 border-red-300'
          }`}>
            <DialogHeader>
              <DialogTitle className={`text-3xl font-bold text-center flex items-center justify-center gap-2 mb-4 ${
                didIWin ? 'text-yellow-700' : 'text-red-700'
              }`}>
                {didIWin ? (
                  <>
                    <Trophy className="w-8 h-8 text-yellow-500 animate-bounce" />
                    {t('game.congratulations')}
                    <Trophy className="w-8 h-8 text-yellow-500 animate-bounce" />
                  </>
                ) : (
                  <>
                    😔 {t('game.unfortunately')} 😔
                  </>
                )}
              </DialogTitle>
            </DialogHeader>
            
            <div className="space-y-6">
              {didIWin ? (
                <>
                  {/* Winner - Celebration Icons */}
                  <div className="flex justify-center space-x-4">
                    <PartyPopper className="w-12 h-12 text-purple-500 animate-pulse" />
                    <Star className="w-12 h-12 text-yellow-500 animate-spin" />
                    <PartyPopper className="w-12 h-12 text-purple-500 animate-pulse" />
                  </div>
                  
                   {/* Winner Message */}
                   <div className="bg-white/70 rounded-lg p-4 border border-yellow-200">
                     <h3 className="text-xl font-semibold text-gray-800 mb-2">
                        🎉 {t('game.youWin')} 🎉
                     </h3>
                     <p className="text-gray-600">
                       {(gameState as any)?.gameEndReason === 'changa'
                          ? t('game.winChanga')
                         : isBlockedGame 
                            ? t('game.winBlocked')
                            : t('game.winAllPlayed')
                       }
                     </p>
                   </div>
                  
                  {/* Decorative elements */}
                  <div className="flex justify-center space-x-8 text-2xl">
                    <span className="animate-bounce delay-100">🎊</span>
                    <span className="animate-bounce delay-200">🏆</span>
                    <span className="animate-bounce delay-300">🎊</span>
                  </div>
                </>
              ) : (
                <>
                  {/* Loser - Sad Icons */}
                  <div className="flex justify-center space-x-4">
                    <span className="text-6xl animate-pulse">😢</span>
                    <span className="text-6xl animate-pulse delay-300">😞</span>
                    <span className="text-6xl animate-pulse delay-500">😔</span>
                  </div>
                  
                   {/* Loser Message */}
                   <div className="bg-white/70 rounded-lg p-4 border border-red-200">
                     <h3 className="text-xl font-semibold text-gray-800 mb-2">
                        {t('game.youLose')}
                     </h3>
                     <p className="text-gray-600">
                       {(gameState as any)?.gameEndReason === 'changa'
                          ? t('game.loseChanga')
                         : isBlockedGame 
                            ? t('game.loseBlocked')
                            : t('game.loseAllPlayed')
                       }
                     </p>
                     <p className="text-sm text-gray-500 mt-2">
                        {t('game.goodLuck')} 🍀
                     </p>
                   </div>
                  
                  {/* Decorative elements */}
                  <div className="flex justify-center space-x-8 text-2xl">
                    <span className="animate-bounce delay-100">💔</span>
                    <span className="animate-bounce delay-200">😭</span>
                    <span className="animate-bounce delay-300">💔</span>
                  </div>
                </>
              )}
              
              {/* Action Buttons */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <Button 
                  onClick={() => setShowGameOverDialog(false)}
                  variant="outline"
                  className="font-medium py-3 text-base flex items-center justify-center shadow hover:shadow-md transition-all"
                >
                  <Eye className="h-4 w-4 mr-2" />
                  {t('game.viewGame')}
                </Button>
                
                <Button 
                  onClick={handleStartNewGame}
                  disabled={!syncState?.isHost || startingNewGame}
                  className={`font-bold py-3 text-base shadow-lg hover:shadow-xl transition-all duration-200 hover:scale-105 ${
                    didIWin 
                      ? 'bg-gradient-to-r from-yellow-400 to-orange-500 hover:from-yellow-500 hover:to-orange-600 text-white' 
                      : 'bg-gradient-to-r from-blue-400 to-blue-600 hover:from-blue-500 hover:to-blue-700 text-white'
                  }`}
                >
                  🎮 {startingNewGame ? t('game.starting') : t('game.startNew')}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>

        {/* Bevestiging nieuw spel */}
        <AlertDialog open={confirmNewGameOpen} onOpenChange={setConfirmNewGameOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t('game.newGameTitle')}</AlertDialogTitle>
              <AlertDialogDescription>
                {t('game.newGameBody')}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <div className="flex justify-end gap-2">
              <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
              <AlertDialogAction onClick={actuallyStartNewGame} disabled={startingNewGame}>
                {startingNewGame ? t('game.starting') : t('game.startNew')}
              </AlertDialogAction>
            </div>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  );
};