// Wegi v2: je profiel: je cijfers en waar je coins heen gingen
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { WegiLayout, fmt, card, type WegiCtx } from '@/components/wegi/WegiLayout';
import { wdb } from '@/lib/wegi/api';

interface Row { id: number; amount: number; balance: number; reason: string; created_at: string; hand_no: number | null }

export default function WegiProfile() {
  const { t } = useTranslation();
  return <WegiLayout title={t('wegiLobby.profiel')}>{c => <Profile c={c} />}</WegiLayout>;
}

function Profile({ c }: { c: WegiCtx }) {
  const { t, i18n } = useTranslation();
  const [rows, setRows] = useState<Row[]>([]);
  useEffect(() => {
    wdb.from('wd_coin_ledger').select('id, amount, balance, reason, created_at, hand_no').eq('user_id', c.uid).order('created_at', { ascending: false }).limit(100)
      .then((r: { data: Row[] | null }) => setRows(r.data || []));
  }, [c.uid, c.me.coins]);
  const m = c.me;
  const stat = (label: string, v: number | string) => <div className={card + ' flex flex-col items-center min-w-[110px]'}><span className="text-2xl font-bold">{v}</span><span className="text-xs text-white/70">{label}</span></div>;
  const when = (s: string) => new Date(s).toLocaleString(i18n.language?.startsWith('en') ? 'en-GB' : 'nl-NL', { dateStyle: 'short', timeStyle: 'short' });
  return (
    <>
      <div className="flex flex-wrap gap-3">
        {stat(t('wegiLobby.speler'), m.name)}{stat('Coins', fmt(m.coins))}{stat(t('wegiLobby.gespeeld'), fmt(m.games))}{stat(t('wegiLobby.gewonnen'), fmt(m.wins))}{stat('Changa', fmt(m.changas))}{stat(t('wegiLobby.punten'), fmt(m.points))}
      </div>
      <div className={card + ' overflow-x-auto'}>
        <h2 className="font-bold mb-2">{t('wegiLobby.coinsGeschiedenis')}</h2>
        <table className="w-full text-sm">
          <thead><tr className="text-left text-white/70"><th className="px-2">{t('wegiLobby.wanneer')}</th><th className="px-2">{t('wegiLobby.waarom')}</th><th className="px-2 text-right">+/-</th><th className="px-2 text-right">{t('wegiLobby.saldo')}</th></tr></thead>
          <tbody>{rows.map(r => (
            <tr key={r.id} className="border-t border-white/10">
              <td className="px-2 py-1">{when(r.created_at)}</td><td className="px-2">{t('wegiLobby.reden.' + r.reason, { defaultValue: r.reason })}{r.hand_no ? ` · ${t('wegiLobby.hand')} ${r.hand_no}` : ''}</td>
              <td className={'px-2 text-right ' + (r.amount >= 0 ? 'text-green-300' : 'text-red-300')}>{r.amount >= 0 ? '+' : ''}{fmt(r.amount)}</td><td className="px-2 text-right">{fmt(r.balance)}</td>
            </tr>))}
          </tbody>
        </table>
        {!rows.length ? <p className="text-sm text-white/60 p-2">{t('wegiLobby.nogNiets')}</p> : null}
      </div>
    </>
  );
}
