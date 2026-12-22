import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, MapPin } from 'lucide-react'
import { supabase } from '@/lib/supabase.ts'
import type { Cantiere } from './dati.ts'
import { Documenti, type Cartella, type Doc } from './Documenti.tsx'
import { useIndietro } from './indietro.tsx'

export function Cantieri({ cantieri }: { cantieri: Cantiere[] }) {
  const attivi = cantieri.filter((c) => c.stato === 'attivo')
  const [aperto, setAperto] = useState<Cantiere | null>(null)
  if (aperto) return <Scheda cantiere={aperto} onChiudi={() => setAperto(null)} />

  return (
    <div className="px-4 pb-4">
      <h1 className="text-2xl font-bold my-4">Cantieri attivi</h1>
      {attivi.length === 0 && <p className="text-stone-500">Nessun cantiere attivo.</p>}
      {attivi.map((c) => (
        <button key={c.id} onClick={() => setAperto(c)}
          className="w-full text-left border-2 border-stone-200 rounded-xl p-4 mb-3 flex items-center gap-2">
          <span className="flex-1">
            <b className="block text-lg">{c.nome}</b>
            {c.indirizzo && <span className="text-stone-500">{c.indirizzo}</span>}
          </span>
          <ChevronRight className="size-5 text-stone-400" />
        </button>
      ))}
    </div>
  )
}

// Scheda del cantiere: indirizzo e documenti resi visibili agli operai (servono la rete)
function Scheda({ cantiere: c, onChiudi }: { cantiere: Cantiere; onChiudi: () => void }) {
  useIndietro(1, onChiudi)
  const [docs, setDocs] = useState<Doc[] | null>(null)
  const [cartelle, setCartelle] = useState<Cartella[]>([])
  const [errore, setErrore] = useState(false)

  useEffect(() => {
    Promise.all([
      supabase.from('documenti').select('id, nome, cartella_id').eq('cantiere_id', c.id).order('nome'),
      supabase.from('cartelle_documenti').select('id, nome').eq('cantiere_id', c.id).order('nome'),
    ]).then(([d, k]) => {
      setErrore(!!d.error)
      setDocs(d.data ?? [])
      setCartelle(k.data ?? [])
    })
  }, [c.id])

  return (
    <div className="px-4 pb-6">
      <button onClick={onChiudi} className="inline-flex items-center gap-1 text-stone-500 py-3">
        <ChevronLeft className="size-5" /> Cantieri
      </button>
      <h1 className="text-2xl font-bold">{c.nome}</h1>
      {c.indirizzo && (
        <>
          <p className="text-stone-500">{c.indirizzo}</p>
          <a
            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(c.indirizzo)}`}
            target="_blank" rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-accent-red font-semibold mt-2 py-1"
          >
            <MapPin className="size-4" /> Apri in Mappe
          </a>
        </>
      )}

      <h2 className="text-lg font-bold mt-6 mb-1">Documenti</h2>
      {errore ? (
        <p className="text-sm text-stone-500">
          {navigator.onLine ? 'Impossibile caricare i documenti.' : 'Senza rete i documenti non sono disponibili.'}
        </p>
      ) : docs === null ? (
        <p className="text-sm text-stone-500">Caricamento…</p>
      ) : docs.length === 0 ? (
        <p className="text-sm text-stone-500">Nessun documento.</p>
      ) : (
        <Documenti docs={docs} cartelle={cartelle} azione="visualizza" />
      )}
    </div>
  )
}
