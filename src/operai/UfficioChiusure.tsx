import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Trash2 } from 'lucide-react'
import { supabase } from '@/lib/supabase.ts'
import { scaricaChiusure, type ChiusuraAziendale } from './dati.ts'
import { CampoData } from '@/lib/CampoData.tsx'
import { daIso, festivita, iso, oggi } from './date.ts'

// Giorni di chiusura dell'azienda: le ore non risultano mancanti e l'operaio non può inserire nulla.
// Sabati, domeniche e festività nazionali valgono allo stesso modo senza doverle inserire (vedi date.ts).

const giorno = (s: string) =>
  daIso(s).toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
const periodo = (c: { dal: string; al: string }) =>
  c.dal === c.al ? giorno(c.dal) : `${giorno(c.dal)} – ${giorno(c.al)}`

// Festività dei prossimi 12 mesi
function prossimeFestivita() {
  const d = daIso(oggi())
  const fine = new Date(d.getFullYear() + 1, d.getMonth(), d.getDate())
  const feste: { data: string; nome: string }[] = []
  for (; d < fine; d.setDate(d.getDate() + 1)) {
    const nome = festivita(iso(d))
    if (nome) feste.push({ data: iso(d), nome })
  }
  return feste
}

const CAMPO = 'block w-full min-w-0 h-12 rounded-xl border-2 border-stone-200 bg-white px-3 text-base'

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
    if (!confirm(`Eliminare la chiusura ${periodo(c)}? I giorni torneranno lavorativi, tranne sabati, domeniche e festività.`)) return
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
        Nei giorni di chiusura gli operai vedono solo un avviso e non possono inserire ore o assenze. Sabati, domeniche e festività nazionali sono già chiusi: non serve aggiungerli. Di sabato chi ha lavorato può comunque inserire le ore.
      </p>

      <form onSubmit={aggiungi} className="border-2 border-stone-200 rounded-xl p-4">
        <div className="grid grid-cols-1 min-[480px]:grid-cols-2 gap-3">
          <label className="text-sm font-semibold min-w-0"><span className="block mb-1">Dal</span>
            <CampoData value={dal} onChange={setDal} className={CAMPO} />
          </label>
          <label className="text-sm font-semibold min-w-0"><span className="block mb-1">Al (facoltativo)</span>
            <CampoData value={al} min={dal || undefined} onChange={setAl} className={CAMPO} />
          </label>
        </div>
        <label className="text-sm font-semibold block mt-3"><span className="block mb-1">Motivo (facoltativo)</span>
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

      <h2 className="text-sm font-semibold text-stone-400 uppercase mt-5 mb-2">Festività nazionali (automatiche)</h2>
      <ul className="border-2 border-stone-200 rounded-xl px-4 py-2 text-sm">
        {prossimeFestivita().map((f) => (
          <li key={f.data} className="flex justify-between gap-3 py-1">
            <span>{f.nome}</span><span className="text-stone-500 whitespace-nowrap">{giorno(f.data)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
