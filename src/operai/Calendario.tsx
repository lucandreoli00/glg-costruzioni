import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { Dati } from './dati.ts'
import { daIso, fmtOre, inChiusura, iso, lavorativo, nomeMese, oggi, oreRiga } from './date.ts'

interface Props {
  dati: Dati
  mese: string // 'YYYY-MM'
  onMese: (mese: string) => void
  onApri: (data: string) => void
}

export const SETTIMANA = ['L', 'M', 'M', 'G', 'V', 'S', 'D']

export function spostaMese(mese: string, delta: number) {
  const d = daIso(`${mese}-01`)
  d.setMonth(d.getMonth() + delta)
  return iso(d).slice(0, 7)
}

export function Calendario({ dati, mese, onMese, onApri }: Props) {
  const adesso = oggi()
  const inizio = dati.profilo?.created_at.slice(0, 10) ?? adesso
  const primo = daIso(`${mese}-01`)
  const giorni = new Date(primo.getFullYear(), primo.getMonth() + 1, 0).getDate()
  const vuoti = (primo.getDay() + 6) % 7 // lunedì = prima colonna
  const date = Array.from({ length: giorni }, (_, i) => `${mese}-${String(i + 1).padStart(2, '0')}`)

  const oreGiorno = (s: string) => dati.righe.filter((r) => r.data === s).reduce((t, r) => t + oreRiga(r), 0)
  const totaleMese = date.reduce((t, s) => t + oreGiorno(s), 0)
  const chiuso = dati.mesiChiusi.includes(mese)
  const meseProssimo = spostaMese(adesso.slice(0, 7), 1)
  const rifiutate = dati.coda.filter((g) => g.errore)
  const oggiDaFare = !inChiusura(adesso, dati.chiusureAziendali) && !dati.assenze.includes(adesso) && oreGiorno(adesso) === 0

  function stato(s: string) {
    const inCoda = dati.coda.find((g) => g.data === s)
    if (inCoda) return inCoda.errore
      ? { cls: 'bg-red-600 border-red-600 text-white', txt: '⚠ errore' }
      : { cls: 'bg-amber-50 border-amber-300 text-amber-800', txt: '⏳ invio' }
    if (dati.assenze.includes(s)) return { cls: 'bg-stone-100 border-stone-200 text-stone-500', txt: 'Ass.' }
    const ore = oreGiorno(s)
    if (ore > 0) return { cls: 'bg-emerald-50 border-emerald-200 text-emerald-800', txt: `✓ ${fmtOre(ore)}` }
    const lav = lavorativo(s, dati.chiusureAziendali)
    if (s < adesso && s >= inizio && lav) return { cls: 'bg-red-50 border-accent-red text-accent-red', txt: '! manca' }
    if (inChiusura(s, dati.chiusureAziendali)) return { cls: 'bg-stone-50 border-dashed border-stone-300 text-stone-500', txt: 'Chiuso' }
    if (!lav) return { cls: 'border-dashed border-stone-200 text-stone-300', txt: '' }
    return { cls: s > adesso ? 'border-stone-200 text-stone-300' : 'border-stone-200', txt: '' }
  }

  return (
    <div className="px-4 pb-4">
      <div className="flex items-center justify-between my-3">
        <button aria-label="Mese precedente" onClick={() => onMese(spostaMese(mese, -1))}
          className="size-11 rounded-xl border border-stone-200 flex items-center justify-center">
          <ChevronLeft />
        </button>
        <b className="text-lg capitalize">{nomeMese(mese)}</b>
        <button aria-label="Mese successivo" disabled={mese >= meseProssimo} onClick={() => onMese(spostaMese(mese, 1))}
          className="size-11 rounded-xl border border-stone-200 flex items-center justify-center disabled:opacity-30">
          <ChevronRight />
        </button>
      </div>

      <div className="bg-boero/40 rounded-xl px-4 py-2.5 flex justify-between mb-3">
        <span>Totale mese</span><b>{fmtOre(totaleMese)} h</b>
      </div>

      {chiuso && (
        <p className="bg-stone-100 rounded-xl px-4 py-2.5 mb-3 text-sm">
          🔒 Mese chiuso dall'ufficio: solo consultazione.
        </p>
      )}
      {rifiutate.length > 0 && (
        <p className="bg-red-50 border border-accent-red text-accent-red rounded-xl px-4 py-2.5 mb-3 text-sm font-semibold">
          {rifiutate.length === 1 ? 'Una giornata non è stata accettata' : `${rifiutate.length} giornate non sono state accettate`}: tocca il giorno con ⚠ per vedere il motivo.
        </p>
      )}

      <div className="grid grid-cols-7 gap-1.5">
        {SETTIMANA.map((g, i) => (
          <div key={i} className="text-center text-xs font-semibold text-stone-400">{g}</div>
        ))}
        {Array.from({ length: vuoti }, (_, i) => <div key={`v${i}`} />)}
        {date.map((s) => {
          const st = stato(s)
          return (
            <button
              key={s}
              onClick={() => onApri(s)}
              className={`h-14 rounded-xl border flex flex-col items-center justify-center font-semibold ${st.cls} ${
                s === adesso ? 'outline-3 outline-stone-700 outline-offset-1' : ''}`}
            >
              <span>{Number(s.slice(8))}</span>
              <small className="text-[10px] leading-tight">{s === adesso && !st.txt ? 'oggi' : st.txt}</small>
            </button>
          )
        })}
      </div>

      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] mt-3 text-stone-500">
        <span>✓ compilato</span><span>! mancante</span><span>⏳ da inviare</span><span>Ass. assente</span><span>Chiuso = azienda chiusa</span>
      </div>

      {mese === adesso.slice(0, 7) && oggiDaFare && !chiuso && (
        <button onClick={() => onApri(adesso)} className="w-full bg-accent-red text-white text-lg font-bold py-4 rounded-xl mt-5">
          + Inserisci le ore di oggi
        </button>
      )}
    </div>
  )
}
