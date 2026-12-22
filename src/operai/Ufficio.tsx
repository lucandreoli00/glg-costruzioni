import { useCallback, useEffect, useState } from 'react'
import { Building2, CalendarOff, ChevronLeft, ChevronRight, Clock, LogOut } from 'lucide-react'
import { supabase } from '@/lib/supabase.ts'
import { lavorazioni, type ChiusuraAziendale, type Dati } from './dati.ts'
import { daIso, fmtOre, inChiusura, lavorativo, nomeGiorno, nomeMese, oggi } from './date.ts'
import { SETTIMANA, spostaMese } from './Calendario.tsx'
import { CantieriUfficio } from './UfficioCantieri.tsx'
import { ChiusureUfficio } from './UfficioChiusure.tsx'
import { useIndietro } from './indietro.tsx'

// Vista dell'ufficio (admin): consultazione e giorni di chiusura, sempre online.

interface Operaio { id: string; nome: string; cognome: string; attivo: boolean; created_at: string }
interface RigaOre {
  id: string; user_id: string; cantiere_id: string; data: string
  ora_inizio: string; ora_fine: string; pausa_inizio: string | null; pausa_fine: string | null
  ore: number; categoria_id: number; altre_categorie: number[]; nota: string | null
}
interface Mese { operai: Operaio[]; righe: RigaOre[]; assenze: { user_id: string; data: string }[] }

const TITOLI = { ore: 'Ore operai', cantieri: 'Cantieri', chiusure: 'Giorni di chiusura' }

const hhmm = (t: string | null) => (t ? t.slice(0, 5) : '')

export function Ufficio({ dati, onChiusure, onEsci }: {
  dati: Dati; onChiusure: (c: ChiusuraAziendale[]) => void; onEsci: () => void
}) {
  const [tab, setTab] = useState<keyof typeof TITOLI>('ore')
  const [mese, setMese] = useState(oggi().slice(0, 7))
  const [giorno, setGiorno] = useState<string | null>(null)
  useIndietro(tab !== 'ore' ? 1 : 0, () => setTab('ore'))
  useIndietro(giorno ? 1 : 0, () => setGiorno(null))
  const [m, setM] = useState<Mese | null>(null)
  const [errore, setErrore] = useState(false)

  const carica = useCallback(async () => {
    const dal = `${mese}-01`
    const al = `${spostaMese(mese, 1)}-01`
    const [o, r, a] = await Promise.all([
      supabase.from('profiles').select('id, nome, cognome, attivo, created_at').eq('ruolo', 'operaio').order('cognome'),
      supabase.from('registro_ore')
        .select('id, user_id, cantiere_id, data, ora_inizio, ora_fine, pausa_inizio, pausa_fine, ore, categoria_id, altre_categorie, nota')
        .gte('data', dal).lt('data', al).order('ora_inizio'),
      supabase.from('assenze').select('user_id, data').gte('data', dal).lt('data', al),
    ])
    if (o.error || r.error || a.error) { setErrore(true); return }
    setErrore(false)
    setM({ operai: o.data, righe: r.data, assenze: a.data })
  }, [mese])

  useEffect(() => { setM(null); carica() }, [carica])
  useEffect(() => {
    const visibile = () => document.visibilityState === 'visible' && carica()
    document.addEventListener('visibilitychange', visibile)
    return () => document.removeEventListener('visibilitychange', visibile)
  }, [carica])

  const adesso = oggi()
  const p = dati.profilo
  const oreDi = (uid: string, s: string) =>
    (m?.righe ?? []).filter((r) => r.user_id === uid && r.data === s).reduce((t, r) => t + Number(r.ore), 0)
  const assente = (uid: string, s: string) => (m?.assenze ?? []).some((a) => a.user_id === uid && a.data === s)
  // Operai che dovevano compilare quel giorno e non l'hanno fatto
  const mancanti = (s: string) =>
    s >= adesso || !lavorativo(s, dati.chiusureAziendali) ? [] :
      (m?.operai ?? []).filter((o) => o.attivo && s >= o.created_at.slice(0, 10) && !oreDi(o.id, s) && !assente(o.id, s))

  return (
    <div className="h-dvh flex flex-col bg-white font-logo text-stone-700">
      {!giorno && (
        <header className="flex items-center justify-between px-4 pt-[max(env(safe-area-inset-top),12px)] pb-2 border-b border-stone-100">
          <span className="text-xl font-bold">{TITOLI[tab]}</span>
          <button onClick={onEsci} className="text-sm text-stone-500 inline-flex items-center gap-1 py-2">
            {p ? `${p.nome} ${p.cognome[0]}.` : ''} <LogOut className="size-4" />
          </button>
        </header>
      )}
      {errore && (
        <p className="bg-amber-50 text-amber-800 text-sm px-4 py-2">Impossibile aggiornare: controlla la connessione.</p>
      )}

      <main className={`flex-1 overflow-y-auto ${giorno ? 'pt-[env(safe-area-inset-top)]' : ''}`}>
        {tab === 'cantieri' ? (
          <CantieriUfficio dati={dati} />
        ) : tab === 'chiusure' ? (
          <ChiusureUfficio chiusure={dati.chiusureAziendali} onCambia={onChiusure} />
        ) : giorno ? (
          <Giorno
            data={giorno}
            m={m}
            dati={dati}
            mancanti={mancanti(giorno)}
            onChiudi={() => setGiorno(null)}
          />
        ) : (
          <div className="px-4 pb-4">
            <div className="flex items-center justify-between my-3">
              <button aria-label="Mese precedente" onClick={() => setMese(spostaMese(mese, -1))}
                className="size-11 rounded-xl border border-stone-200 flex items-center justify-center">
                <ChevronLeft />
              </button>
              <b className="text-lg capitalize">{nomeMese(mese)}</b>
              <button aria-label="Mese successivo" disabled={mese >= adesso.slice(0, 7)} onClick={() => setMese(spostaMese(mese, 1))}
                className="size-11 rounded-xl border border-stone-200 flex items-center justify-center disabled:opacity-30">
                <ChevronRight />
              </button>
            </div>

            <div className="bg-boero/40 rounded-xl px-4 py-2.5 flex justify-between mb-3">
              <span>Totale mese</span>
              <b>{m ? `${fmtOre(m.righe.reduce((t, r) => t + Number(r.ore), 0))} h` : '…'}</b>
            </div>

            <Griglia mese={mese} adesso={adesso} onApri={setGiorno} cella={(s) => {
              if (!m) return { cls: 'border-stone-200', txt: '' }
              const ore = m.righe.filter((r) => r.data === s).reduce((t, r) => t + Number(r.ore), 0)
              const manca = mancanti(s).length
              if (manca) return { cls: 'bg-red-50 border-accent-red text-accent-red', txt: `! ${manca}` }
              if (ore > 0) return { cls: 'bg-emerald-50 border-emerald-200 text-emerald-800', txt: fmtOre(ore) }
              if (inChiusura(s, dati.chiusureAziendali)) return { cls: 'bg-stone-50 border-dashed border-stone-300 text-stone-500', txt: 'Chiuso' }
              if (!lavorativo(s, dati.chiusureAziendali)) return { cls: 'border-dashed border-stone-200 text-stone-300', txt: '' }
              return { cls: s > adesso ? 'border-stone-200 text-stone-300' : 'border-stone-200', txt: '' }
            }} />

            <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] mt-3 text-stone-500">
              <span>numero = ore totali del giorno</span><span>! 2 = due operai non hanno compilato</span>
            </div>
          </div>
        )}
      </main>

      {!giorno && (
        <nav className="flex border-t border-stone-200 pb-[env(safe-area-inset-bottom)]">
          {([['ore', 'Ore', Clock], ['cantieri', 'Cantieri', Building2], ['chiusure', 'Chiusure', CalendarOff]] as const).map(([id, nome, Icona]) => (
            <button key={id} onClick={() => setTab(id)}
              className={`flex-1 flex flex-col items-center gap-0.5 py-3 text-sm font-semibold ${
                tab === id ? 'text-accent-red' : 'text-stone-400'}`}>
              <Icona className="size-6" />{nome}
            </button>
          ))}
        </nav>
      )}
    </div>
  )
}

function Griglia({ mese, adesso, onApri, cella }: {
  mese: string; adesso: string; onApri: (s: string) => void
  cella: (s: string) => { cls: string; txt: string }
}) {
  const primo = daIso(`${mese}-01`)
  const giorni = new Date(primo.getFullYear(), primo.getMonth() + 1, 0).getDate()
  const vuoti = (primo.getDay() + 6) % 7
  return (
    <div className="grid grid-cols-7 gap-1.5">
      {SETTIMANA.map((g, i) => <div key={i} className="text-center text-xs font-semibold text-stone-400">{g}</div>)}
      {Array.from({ length: vuoti }, (_, i) => <div key={`v${i}`} />)}
      {Array.from({ length: giorni }, (_, i) => {
        const s = `${mese}-${String(i + 1).padStart(2, '0')}`
        const c = cella(s)
        return (
          <button key={s} onClick={() => onApri(s)}
            className={`h-14 rounded-xl border flex flex-col items-center justify-center font-semibold ${c.cls} ${
              s === adesso ? 'outline-3 outline-stone-700 outline-offset-1' : ''}`}>
            <span>{i + 1}</span>
            <small className="text-[10px] leading-tight">{c.txt}</small>
          </button>
        )
      })}
    </div>
  )
}

function Giorno({ data, m, dati, mancanti, onChiudi }: {
  data: string; m: Mese | null; dati: Dati; mancanti: Operaio[]; onChiudi: () => void
}) {
  const nomeCantiere = (id: string) => dati.cantieri.find((c) => c.id === id)?.nome ?? '—'
  const nomeCategoria = (id: number) => dati.categorie.find((c) => c.id === id)?.nome ?? ''
  const righe = (m?.righe ?? []).filter((r) => r.data === data)
  const chiusura = dati.chiusureAziendali.find((c) => inChiusura(data, [c]))
  const assenti = (m?.assenze ?? []).filter((a) => a.data === data).map((a) => a.user_id)
  // Operai con qualcosa da mostrare quel giorno
  const operai = (m?.operai ?? []).filter((o) =>
    righe.some((r) => r.user_id === o.id) || assenti.includes(o.id) || mancanti.some((x) => x.id === o.id))
  const totale = righe.reduce((t, r) => t + Number(r.ore), 0)

  return (
    <div className="px-4 pb-6">
      <button onClick={onChiudi} className="inline-flex items-center gap-1 text-stone-500 py-3">
        <ChevronLeft className="size-5" /> Calendario
      </button>
      <h1 className="text-2xl font-bold capitalize">{nomeGiorno(data)}</h1>
      <p className="text-stone-500 mb-4">Totale {fmtOre(totale)} h</p>
      {chiusura && (
        <p className="bg-stone-100 rounded-xl px-4 py-2.5 mb-3 text-sm">
          Azienda chiusa{chiusura.descrizione ? `: ${chiusura.descrizione}` : ''}
        </p>
      )}

      {operai.length === 0 && <p className="text-stone-500">Nessuna ora registrata.</p>}
      {operai.map((o) => {
        const sue = righe.filter((r) => r.user_id === o.id)
        const manca = mancanti.some((x) => x.id === o.id)
        return (
          <div key={o.id} className={`border-2 rounded-xl p-3 mb-2 ${manca ? 'border-accent-red bg-red-50' : 'border-stone-200'}`}>
            <div className="flex justify-between font-bold">
              <span>{o.cognome} {o.nome}</span>
              {sue.length > 0 && <span className="whitespace-nowrap">{fmtOre(sue.reduce((t, r) => t + Number(r.ore), 0))} h</span>}
            </div>
            {manca && <p className="text-accent-red text-sm font-semibold">Non compilato</p>}
            {assenti.includes(o.id) && <p className="text-stone-500 text-sm">Assente</p>}
            {sue.map((r) => (
              <div key={r.id} className="mt-2 text-sm">
                <div className="flex justify-between gap-2">
                  <span className="font-semibold">{nomeCantiere(r.cantiere_id)}</span>
                  <span className="whitespace-nowrap">{fmtOre(Number(r.ore))} h</span>
                </div>
                <div className="text-stone-500">
                  {hhmm(r.ora_inizio)}–{hhmm(r.ora_fine)}
                  {r.pausa_inizio && ` · pausa ${hhmm(r.pausa_inizio)}–${hhmm(r.pausa_fine)}`} · {lavorazioni(r).map(nomeCategoria).join(', ')}
                </div>
                {r.nota && <div className="text-stone-600 italic">“{r.nota}”</div>}
              </div>
            ))}
          </div>
        )
      })}
    </div>
  )
}
