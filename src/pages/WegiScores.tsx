// Wegi v2: ranglijst (coins, gewonnen, changa's)
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { WegiLayout, fmt, card } from '@/components/wegi/WegiLayout';
import { wdb, type WdPlayer } from '@/lib/wegi/api';
import { ghostScoreRows } from '@/lib/wegi/ghosts';
import { useGhostCfg, useGhostList } from '@/lib/wegi/useGhosts';

type Sort = 'coins' | 'wins' | 'changas' | 'games';

export default function WegiScores() {
  const { t } = useTranslation();
  return <WegiLayout title={t('wegiLobby.ranglijst')}>{c => <Scores uid={c.uid} />}</WegiLayout>;
}

function Scores({ uid }: { uid: string }) {
  const { t } = useTranslation();
  const [sort, setSort] = useState<Sort>('coins');
  const [real, setRows] = useState<WdPlayer[]>([]);
  // ghost-namen staan er alleen tussen als de beheerder dat aan heeft gezet
  const cfg = useGhostCfg(), ghosts = useGhostList(cfg.scores_on);
  const rows = cfg.scores_on ? [...real, ...(ghostScoreRows(ghosts) as WdPlayer[])].sort((a, b) => b[sort] - a[sort]).slice(0, 100) : real;
  useEffect(() => {
    wdb.from('wd_players').select('user_id, name, coins, games, wins, changas, points, status').eq('status', 'actief').order(sort, { ascending: false }).limit(100)
      .then((r: { data: WdPlayer[] | null }) => setRows(r.data || []));
  }, [sort]);
  const th = (k: Sort, label: string) => <th className="text-right px-2"><button className={sort === k ? 'font-bold underline' : 'text-white/70'} onClick={() => setSort(k)}>{label}</button></th>;
  return (
    <div className={card + ' overflow-x-auto'}>
      <table className="w-full text-sm">
        <thead><tr className="text-left"><th className="px-2">#</th><th className="px-2">{t('wegiLobby.speler')}</th>{th('coins', 'Coins')}{th('wins', t('wegiLobby.gewonnen'))}{th('changas', 'Changa')}{th('games', t('wegiLobby.gespeeld'))}</tr></thead>
        <tbody>{rows.map((r, i) => (
          <tr key={r.user_id} className={'border-t border-white/10' + (r.user_id === uid ? ' bg-yellow-400/10 font-semibold' : '')}>
            <td className="px-2 py-1.5">{i + 1}</td><td className="px-2">{r.name}</td>
            <td className="px-2 text-right">{fmt(r.coins)}</td><td className="px-2 text-right">{fmt(r.wins)}</td><td className="px-2 text-right">{fmt(r.changas)}</td><td className="px-2 text-right">{fmt(r.games)}</td>
          </tr>))}
        </tbody>
      </table>
      {!rows.length ? <p className="text-sm text-white/60 p-2">{t('wegiLobby.nogNiemand')}</p> : null}
    </div>
  );
}
