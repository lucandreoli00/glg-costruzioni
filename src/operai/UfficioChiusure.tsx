import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Trash2 } from 'lucide-react'
import { supabase } from '@/lib/supabase.ts'
import { scaricaChiusure, type ChiusuraAziendale } from './dati.ts'
import { daIso, oggi } from './date.ts'

// Giorni di chiusura dell'azienda: nei giorni indicati le ore non risultano mancanti.
// Sabati, domeniche e festività nazionali sono già esclusi da date.ts.

const giorno = (s: string) =>
  daIso(s).toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
const periodo = (c: { dal: string; al: string }) =>
  c.dal === c.al ? giorno(c.dal) : `${giorno(c.dal)} – ${giorno(c.al)}`

const CAMPO = 'mt-1 block w-full min-w-0 h-12 rounded-xl border-2 border-stone-200 bg-white px-3 text-base'

export function ChiusureUfficio({ chiusure, onCambia }: {
  chiusure: ChiusuraAziendale[]; onCambia: (c: ChiusuraAziendale[]) => void
}) {
  const [dal, setDal] = useState('')
  const [al, setAl] = useState('')
  const [descrizione, setDescrizione] = useState('')
  const [occupato, setOccupato] = useState(false)
  const [errore, setErrore] = useState('')

  const ricarica = useCallback(async () => {
    try {
      onCambia(await scaricaChiusure())
    } catch {
      setErrore("Impossibile aggiornare l'elenco: controlla la connessione.")
    }
  }, [onCambia])
  useEffect(() => { ricarica() }, [ricarica])

  async function aggiungi(e: FormEvent) {
    e.preventDefault()
    const fine = al || dal // un giorno solo: basta la prima data
    if (!dal) return setErrore('Scegli il giorno di chiusura')
    if (fine < dal) return setErrore("L'ultimo giorno deve essere uguale o successivo al primo")
    const doppia = chiusure.find((c) => c.dal <= fine && dal <= c.al)
    if (doppia) return setErrore(`Si sovrappone a una chiusura già inserita: ${periodo(doppia)}`)
    setErrore('')
    setOccupato(true)
    const { error } = await supabase.from('chiusure_aziendali')
      .insert({ dal, al: fine, descrizione: descrizione.trim() || null })
    if (error) setErrore('Chiusura non salvata: controlla la connessione e riprova.')
    else { setDal(''); setAl(''); setDescrizione(''); await ricarica() }
    setOccupato(false)
  }

  async function elimina(c: ChiusuraAziendale) {
    if (!confirm(`Eliminare la chiusura ${periodo(c)}? I giorni feriali torneranno lavorativi.`)) return
    setErrore('')
    setOccupato(true)
    const { error } = await supabase.from('chiusure_aziendali').delete().eq('id', c.id)
    if (error) setErrore('Chiusura non eliminata: controlla la connessione e riprova.')
    else await ricarica()
    setOccupato(false)
  }

  const adesso = oggi()
  const ordinate = [...chiusure].sort((a, b) => a.dal.localeCompare(b.dal))
  const gruppi = [
    ['In corso e future', ordinate.filter((c) => c.al >= adesso)],
    ['Passate', ordinate.filter((c) => c.al < adesso).reverse()],
  ] as const

  return (
    <div className="px-4 pb-6">
      <p className="text-sm text-stone-500 my-3">
        Nei giorni di chiusura agli operai non viene segnalato che mancano le ore. Sabati, domeniche e festività nazionali sono già esclusi.
      </p>

      <form onSubmit={aggiungi} className="border-2 border-stone-200 rounded-xl p-4">
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm font-semibold min-w-0">Dal
            <input type="date" value={dal} onChange={(e) => setDal(e.target.value)} className={CAMPO} />
          </label>
          <label className="text-sm font-semibold min-w-0">Al (facoltativo)
            <input type="date" value={al} min={dal || undefined} onChange={(e) => setAl(e.target.value)} className={CAMPO} />
          </label>
        </div>
        <label className="text-sm font-semibold block mt-3">Motivo (facoltativo)
          <input value={descrizione} maxLength={80} placeholder="Es. ferie di Natale"
            onChange={(e) => setDescrizione(e.target.value)} className={CAMPO} />
        </label>
        {errore && <p role="alert" className="text-accent-red text-sm font-semibold mt-3">{errore}</p>}
        <button disabled={occupato} className="w-full bg-accent-red text-white font-bold py-3.5 rounded-xl mt-4 disabled:opacity-50">
          Aggiungi chiusura
        </button>
      </form>

      {chiusure.length === 0 && <p className="text-stone-500 mt-5">Nessuna chiusura inserita.</p>}
      {gruppi.map(([titolo, lista]) => lista.length > 0 && (
        <section key={titolo}>
          <h2 className="text-sm font-semibold text-stone-400 uppercase mt-5 mb-2">{titolo}</h2>
          {lista.map((c) => (
            <div key={c.id ?? c.dal} className="border-2 border-stone-200 rounded-xl pl-4 pr-1 py-2 mb-2 flex items-center gap-2">
              <span className="flex-1 min-w-0 break-words">
                <b className="block">{periodo(c)}</b>
                {c.descrizione && <span className="text-sm text-stone-500">{c.descrizione}</span>}
              </span>
              <button aria-label={`Elimina chiusura ${periodo(c)}`} disabled={occupato || !c.id} onClick={() => elimina(c)}
                className="size-11 shrink-0 flex items-center justify-center text-stone-500 disabled:opacity-30">
                <Trash2 className="size-5" />
              </button>
            </div>
          ))}
        </section>
      ))}
    </div>
  )
}
