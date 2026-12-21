// Wegi v2 beheer: ghost-spelers. Online teller, tafels in de lobby, namen op de ranglijst en de namenlijst zelf.
// Alleen voor beheerders (de database weigert schrijven door anderen). Deze pagina is alleen Nederlands.
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { supabase } from '@/integrations/supabase/client';
import { wdb } from '@/lib/wegi/api';
import { card, fmt } from '@/components/wegi/WegiLayout';
import { useOnlineCount } from '@/lib/wegi/online';
import { GHOST_KEY, cleanCfg, ghostOnline, newGhostStats, onlineRange, type Ghost, type GhostCfg } from '@/lib/wegi/ghosts';
import { GHOST_CFG_Q, GHOST_LIST_Q, useGhostCfg, useGhostList, useNow } from '@/lib/wegi/useGhosts';

const chip = (on: boolean) => 'px-3 py-1.5 rounded-full text-sm border transition ' + (on ? 'bg-amber-400 text-black border-amber-300 font-semibold' : 'border-white/25 hover:bg-white/10');

export function GhostAdmin() {
  const qc = useQueryClient();
  const saved = useGhostCfg(), list = useGhostList(), real = useOnlineCount(), now = useNow(5000);
  const [f, setF] = useState<GhostCfg | null>(null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [armed, setArmed] = useState<string | null>(null);
  const key = JSON.stringify(saved);
  useEffect(() => { setF(cleanCfg(JSON.parse(key))); }, [key]);
  if (!f) return <p className="text-white/70">Laden…</p>;

  const set = (p: Partial<GhostCfg>) => setF({ ...f, ...p });
  const num = (k: keyof GhostCfg, label: string) => (
    <label className="flex flex-col gap-1 text-sm">{label}
      <Input type="number" inputMode="numeric" min={0} className="text-black h-9 w-28" value={String(f[k])} onChange={e => set({ [k]: e.target.value === '' ? 0 : Number(e.target.value) } as Partial<GhostCfg>)} />
    </label>
  );
  const sw = (k: 'online_on' | 'tables_on' | 'scores_on', label: string) => (
    <label className="flex items-center gap-3 cursor-pointer"><Switch checked={f[k]} onCheckedChange={v => set({ [k]: v } as Partial<GhostCfg>)} /><b>{label}</b><span className="text-sm text-white/70">{f[k] ? 'aan' : 'uit'}</span></label>
  );
  const save = async () => {
    setBusy(true);
    try {
      const value = cleanCfg(f);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase.from as any)('app_settings').upsert({ setting_key: GHOST_KEY, setting_value: value, description: 'Ghost-spelers: online teller, lobby-tafels, ranglijst' }, { onConflict: 'setting_key' });
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: GHOST_CFG_Q });
      toast.success('Opgeslagen');
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const refresh = () => qc.invalidateQueries({ queryKey: GHOST_LIST_Q });
  const act = async (fn: () => PromiseLike<{ error: { message: string; code?: string } | null }>, ok?: string) => {
    const { error } = await fn();
    if (error) toast.error(error.code === '23505' ? 'Die naam staat al in de lijst.' : error.message); else if (ok) toast.success(ok);
    await refresh();
  };
  const add = () => {
    const n = name.trim();
    if (n.length < 2 || n.length > 32) { toast.error('Een naam heeft 2 tot 32 tekens.'); return; }
    if (list.some(g => g.name.toLowerCase() === n.toLowerCase())) { toast.error('Die naam staat al in de lijst.'); return; }
    act(() => wdb.from('wd_ghosts').insert({ name: n, active: true, ...newGhostStats() }), `${n} toegevoegd`).then(() => setName(''));
  };
  const toggle = (g: Ghost) => act(() => wdb.from('wd_ghosts').update({ active: !g.active }).eq('id', g.id));
  const allOn = (on: boolean) => act(() => wdb.from('wd_ghosts').update({ active: on }).neq('active', on), on ? 'Alle namen aangezet' : 'Alle namen uitgezet');
  const remove = (g: Ghost) => {
    if (armed !== g.id) { setArmed(g.id); setTimeout(() => setArmed(a => (a === g.id ? null : a)), 5000); return; }
    setArmed(null); act(() => wdb.from('wd_ghosts').delete().eq('id', g.id), `${g.name} verwijderd`);
  };

  const clean = cleanCfg(f), [lo, hi] = onlineRange(clean), shown = ghostOnline(clean, now);
  const activeN = list.filter(g => g.active).length;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-white/70">Ghost-spelers zijn verzonnen namen die de site drukker laten lijken. Ze spelen niet echt mee en veranderen niets aan het spel, de coins of de statistieken van echte spelers. Elk onderdeel zet je hier apart aan of uit.</p>
      <div className="grid md:grid-cols-2 gap-4">
        <section className={card + ' flex flex-col gap-3'}>
          {sw('online_on', 'Online teller')}
          <p className="text-xs text-white/60">Aan: het groene bolletje toont een aantal dat om de 1 à 2 minuten met 1 of 2 op of neer gaat. Zijn er echt meer mensen online, dan wordt het echte aantal getoond. Uit: alleen wie er echt is.</p>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={chip(f.online_mode === 'bereik')} onClick={() => set({ online_mode: 'bereik' })}>Tussen minimum en maximum</button>
            <button type="button" className={chip(f.online_mode === 'basis')} onClick={() => set({ online_mode: 'basis' })}>Basisgetal met speling</button>
          </div>
          <div className="flex flex-wrap gap-3">
            {f.online_mode === 'bereik' ? <>{num('online_min', 'Minimum')}{num('online_max', 'Maximum')}</> : <>{num('online_base', 'Basisgetal')}{num('online_spread', 'Speling (±)')}</>}
          </div>
          <p className="text-sm text-white/80">Bereik: {lo} tot {hi} · echt online nu: <b>{real}</b>{shown !== null ? <> · getoond na opslaan: <b>{Math.max(real, shown)}</b></> : null}</p>
        </section>

        <section className={card + ' flex flex-col gap-3'}>
          {sw('tables_on', 'Tafels in de lobby')}
          <p className="text-xs text-white/60">Tafels die bezig zijn staan altijd op “geen kijkers”. Wachtende tafels zijn om en om “één speler tegen bots” en een tafel met ghosts die niet start. Wie op aanschuiven tikt, krijgt de melding dat de tafel vol is. Het is wisselvallig: een tafel blijft 2 tot 5 minuten staan en verdwijnt dan of maakt plaats voor een andere. De aantallen hieronder zijn het hoogste aantal; vaak staan er minder en soms staat er geen enkele.</p>
          <div className="flex flex-wrap gap-3">{num('tables_playing', 'Hoogstens bezig (0–8)')}{num('tables_open', 'Hoogstens wachten (0–6)')}</div>
          <p className="text-sm text-white/80">Actieve namen: <b>{activeN}</b>. Elke naam zit aan hooguit één tafel; zijn er te weinig namen, dan komen er minder tafels.</p>
        </section>

        <section className={card + ' flex flex-col gap-3'}>
          {sw('scores_on', 'Ghosts op de ranglijst')}
          <p className="text-xs text-white/60">Aan: de actieve namen staan met hun cijfers tussen de echte spelers op de ranglijst. Uit: alleen echte spelers.</p>
        </section>
      </div>
      <div className="sticky bottom-3 flex justify-end"><Button disabled={busy} className="shadow-lg" onClick={save}>Instellingen opslaan</Button></div>

      <section className={card + ' flex flex-col gap-3'}>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-bold">Namen ({activeN} van {list.length} actief)</h3>
          <div className="ml-auto flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => allOn(true)}>Alles aan</Button>
            <Button size="sm" variant="secondary" onClick={() => allOn(false)}>Alles uit</Button>
          </div>
        </div>
        <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); add(); }}>
          <Input aria-label="Nieuwe naam" className="text-black h-9 w-56" maxLength={32} placeholder="Nieuwe naam" value={name} onChange={e => setName(e.target.value)} />
          <Button type="submit" size="sm">Toevoegen</Button>
        </form>
        <p className="text-xs text-white/60">Een nieuwe naam krijgt vanzelf geloofwaardige cijfers. De schakelaar werkt meteen; een uitgezette naam verdwijnt uit lobby en ranglijst.</p>
        <div className="flex flex-col">
          {list.map(g => (
            <div key={g.id} className={'flex flex-wrap items-center gap-3 border-t border-white/10 py-2 text-sm ' + (g.active ? '' : 'opacity-60')}>
              <Switch aria-label={g.name + ' actief'} checked={g.active} onCheckedChange={() => toggle(g)} />
              <b className="min-w-[7rem]">{g.name}</b>
              <span className="text-white/70">🪙 {fmt(g.coins)} · {fmt(g.games)} gespeeld · {fmt(g.wins)} gewonnen · Changa {fmt(g.changas)}</span>
              <Button size="sm" variant={armed === g.id ? 'destructive' : 'secondary'} className="ml-auto h-7" onClick={() => remove(g)}>{armed === g.id ? 'Zeker?' : 'Verwijderen'}</Button>
            </div>))}
          {!list.length ? <p className="text-sm text-white/60">Nog geen namen.</p> : null}
        </div>
      </section>
    </div>
  );
}
