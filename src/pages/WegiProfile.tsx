// Wegi v2: je profiel: je cijfers, waar je coins heen gingen, en je account (e-mail, wachtwoord, uitloggen, beperkingen)
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { WegiLayout, fmt, card, untilText, type WegiCtx } from '@/components/wegi/WegiLayout';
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
      <Account c={c} />
    </>
  );
}

// Je account: e-mail, wachtwoord wijzigen, uitloggen, en wat er op dit moment op je account staat
function Account({ c }: { c: WegiCtx }) {
  const { t, i18n } = useTranslation();
  const { user, signOut } = useAuth();
  const nav = useNavigate();
  const [pw, setPw] = useState(''), [pw2, setPw2] = useState(''), [busy, setBusy] = useState(false);
  const change = async () => {
    if (pw.length < 8 || !/(?=.*[A-Za-z])(?=.*\d)/.test(pw)) { toast.error(t('bh.wachtwoordEis')); return; }
    if (pw !== pw2) { toast.error(t('account.nietGelijk')); return; }
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) toast.error(error.message); else { toast.success(t('account.gewijzigd')); setPw(''); setPw2(''); }
  };
  return (
    <div className="grid md:grid-cols-2 gap-4">
      <section className={card + ' flex flex-col gap-3'}>
        <h2 className="font-bold">{t('account.kop')}</h2>
        <div className="text-sm"><span className="text-white/70">{t('account.naam')}: </span>{c.me.name}</div>
        <div className="text-sm"><span className="text-white/70">{t('account.email')}: </span>{user?.email || '—'}</div>
        {c.admin || c.mod ? <div className="text-sm"><span className="text-white/70">{t('bh.rol')}: </span>{t(c.admin ? 'bh.rol_admin' : 'bh.rol_moderator')}</div> : null}
        <Button variant="secondary" className="self-start" onClick={async () => { await signOut(); nav('/'); }}>{t('home.uitloggen')}</Button>
      </section>
      <section className={card + ' flex flex-col gap-2'}>
        <h2 className="font-bold">{t('account.wachtwoordKop')}</h2>
        <Input className="text-black" type="password" autoComplete="new-password" placeholder={t('account.nieuw')} value={pw} onChange={e => setPw(e.target.value)} />
        <Input className="text-black" type="password" autoComplete="new-password" placeholder={t('account.herhaal')} value={pw2} onChange={e => setPw2(e.target.value)} />
        <p className="text-xs text-white/60">{t('bh.wachtwoordEis')}</p>
        <Button className="self-start" disabled={busy || !pw} onClick={change}>{t('account.wijzig')}</Button>
      </section>
      <section className={card + ' flex flex-col gap-2 md:col-span-2'}>
        <h2 className="font-bold">{t('account.beperkingen')}</h2>
        {c.limits.length ? c.limits.map(r => (
          <div key={r.id} className="text-sm">• {t('beperking.k_' + r.kind)} — {untilText(t, r.until, i18n.language)}{r.reason ? ` · ${t('beperking.reden')}: ${r.reason}` : ''}</div>
        )) : <p className="text-sm text-white/60">{t('account.geenBeperkingen')}</p>}
      </section>
    </div>
  );
}
