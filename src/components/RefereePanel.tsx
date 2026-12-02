import { useState } from 'react';
import { Eye, ChevronDown, ChevronUp } from 'lucide-react';
import type { DominoData } from '@/types/domino';

interface RefereePlayer {
  username: string;
  position: number;
  is_bot: boolean;
}

interface RefereePanelProps {
  players: RefereePlayer[];
  playerHands: Array<Array<DominoData | null> | undefined>;
  boneyard: Array<DominoData | null>;
  currentPlayer: number;
}

const isRealTile = (d: DominoData | null | undefined): d is DominoData =>
  !!d && typeof d.value1 === 'number' && d.value1 >= 0 && typeof d.value2 === 'number' && d.value2 >= 0;

const TileChip = ({ tile }: { tile: DominoData }) => (
  <span className="inline-flex items-center rounded border border-white/30 bg-white/90 px-1.5 py-0.5 font-mono text-xs font-semibold text-black">
    {tile.value1}|{tile.value2}
  </span>
);

/**
 * Scheidsrechter-weergave: alleen zichtbaar voor admins/moderators die niet
 * meespelen. De server geeft hen alle handen en de boneyard; gewone spelers
 * krijgen die gegevens nooit binnen.
 */
const RefereePanel = ({ players, playerHands, boneyard, currentPlayer }: RefereePanelProps) => {
  const [open, setOpen] = useState(true);
  const remaining = boneyard.filter(isRealTile);

  return (
    <div className="fixed right-3 top-20 z-50 w-72 max-w-[calc(100vw-1.5rem)] rounded-xl border border-amber-400/60 bg-black/85 text-white shadow-2xl backdrop-blur">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-sm font-semibold text-amber-300"
        aria-expanded={open}
      >
        <span className="inline-flex items-center gap-2">
          <Eye className="h-4 w-4" />
          Scheidsrechter
        </span>
        {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
      </button>
      {open && (
        <div className="max-h-[60vh] space-y-3 overflow-auto px-3 pb-3 text-sm">
          {[...players]
            .sort((a, b) => a.position - b.position)
            .map((player) => {
              const hand = (playerHands[player.position] || []).filter(isRealTile);
              const pips = hand.reduce((sum, d) => sum + d.value1 + d.value2, 0);
              const isTurn = player.position === currentPlayer;
              return (
                <div key={player.position}>
                  <div className="mb-1 flex items-center justify-between text-xs text-white/80">
                    <span className={isTurn ? 'font-bold text-amber-300' : ''}>
                      {isTurn ? '▶ ' : ''}
                      {player.username}
                      {player.is_bot ? ' (bot)' : ''}
                    </span>
                    <span>
                      {hand.length} stenen · {pips} ogen
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {hand.length === 0 ? (
                      <span className="text-xs text-white/50">geen stenen</span>
                    ) : (
                      hand.map((tile, i) => <TileChip key={`${player.position}-${i}`} tile={tile} />)
                    )}
                  </div>
                </div>
              );
            })}
          <div>
            <div className="mb-1 text-xs text-white/80">Boneyard · {remaining.length} stenen</div>
            <div className="flex flex-wrap gap-1">
              {remaining.length === 0 ? (
                <span className="text-xs text-white/50">leeg</span>
              ) : (
                remaining.map((tile, i) => <TileChip key={`b-${i}`} tile={tile} />)
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default RefereePanel;
