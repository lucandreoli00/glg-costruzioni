import { CalendarOff, ChevronLeft } from 'lucide-react'
import type { Dati } from './dati.ts'
import { chiusura, fmtOre, nomeGiorno, oggi, oreRiga } from './date.ts'
import { useIndietro } from './indietro.tsx'

// Giorno di chiusura aziendale, festività o fine settimana: solo l'avviso, niente ore né assenze.
// Di sabato, se non è anche festa o chiusura, chi ha lavorato può passare all'inserimento delle ore.
// Una giornata rifiutata dal server si può sempre annullare,
// altrimenti la segnalazione resterebbe sul calendario per sempre.
export function GiornoChiuso({ data, dati, onLavorato, onScarta, onChiudi }: {
  data: string; dati: Dati; onLavorato: () => void; onScarta: () => void; onChiudi: () => void
}) {
  useIndietro(1, onChiudi)
  const chiusa = chiusura(data, dati.chiusureAziendali)
  const motivo = chiusa?.motivo
  const apribile = chiusa?.sabato && data <= oggi() && !dati.mesiChiusi.includes(data.slice(0, 7))
  const ore = dati.righe.filter((r) => r.data === data).reduce((t, r) => t + oreRiga(r), 0)
  const assente = dati.assenze.includes(data)
  const rifiutata = dati.coda.find((g) => g.data === data && g.errore)

  return (
    <div className="min-h-full flex flex-col px-4 pt-3 pb-[max(env(safe-area-inset-bottom),16px)]">
      <button onClick={onChiudi} className="self-start text-stone-500 font-semibold inline-flex items-center -ml-1 py-1">
        <ChevronLeft className="size-5" />Calendario
      </button>
      <p className="text-sm text-stone-500 capitalize">{nomeGiorno(data)}</p>

      <div className="flex-1 flex flex-col items-center justify-center text-center py-8">
        <CalendarOff className="size-14 text-stone-400" />
        <h1 className="text-2xl font-bold mt-4">Azienda chiusa</h1>
        {motivo && <p className="text-lg mt-1 max-w-full break-words">{motivo}</p>}
        <p className="text-stone-500 mt-3">{apribile ? 'Se hai lavorato, puoi inserire le ore.' : 'In questo giorno non si inseriscono ore o assenze.'}</p>
        {(ore > 0 || assente) && (
          <p className="bg-stone-100 rounded-xl px-4 py-2.5 mt-5 text-sm">
            {ore > 0 ? `Hai già registrato ${fmtOre(ore)} h` : 'Hai già segnato un\'assenza'}: per correzioni chiama l'ufficio.
          </p>
        )}
        {rifiutata && (
          <div className="bg-red-50 border border-accent-red text-accent-red rounded-xl p-3 mt-5 text-sm font-semibold">
            ⚠ {rifiutata.errore}
            <button onClick={onScarta} className="block mx-auto underline mt-1 font-normal">
              Annulla la mia modifica e ricarica quella dell'ufficio
            </button>
          </div>
        )}
      </div>

      {apribile && (
        <button onClick={onLavorato} className="w-full bg-accent-red text-white text-lg font-bold py-4 rounded-xl mb-3">
          Ho lavorato lo stesso
        </button>
      )}
      <button onClick={onChiudi} className="w-full border-2 border-stone-700 text-stone-700 text-lg font-bold py-3.5 rounded-xl">
        Torna al calendario
      </button>
    </div>
  )
}
