import { useEffect, useState } from 'react'
import { MapPin } from 'lucide-react'
import { supabase } from '@/lib/supabase.ts'
import type { Cantiere } from './dati.ts'
import { Documenti, type Cartella, type Doc } from './Documenti.tsx'

export function Cantieri({ cantieri }: { cantieri: Cantiere[] }) {
  const attivi = cantieri.filter((c) => c.stato === 'attivo')
  // Documenti che l'ufficio ha reso visibili agli operai (servono la rete)
  const [docs, setDocs] = useState<(Doc & { cantiere_id: string })[] | null>(null)
  const [cartelle, setCartelle] = useState<(Cartella & { cantiere_id: string })[]>([])

  useEffect(() => {
    Promise.all([
      supabase.from('documenti').select('id, nome, cantiere_id, cartella_id').order('nome'),
      supabase.from('cartelle_documenti').select('id, nome, cantiere_id').order('nome'),
    ]).then(([d, c]) => {
      setDocs(d.error ? null : d.data)
      setCartelle(c.data ?? [])
    })
  }, [])

  return (
    <div className="px-4 pb-4">
      <h1 className="text-2xl font-bold my-4">Cantieri attivi</h1>
      {attivi.length === 0 && <p className="text-stone-500">Nessun cantiere attivo.</p>}
      {attivi.map((c) => {
        const suoi = docs?.filter((d) => d.cantiere_id === c.id) ?? []
        return (
          <div key={c.id} className="border-2 border-stone-200 rounded-xl p-4 mb-3">
            <b className="block text-lg">{c.nome}</b>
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
            {suoi.length > 0 && (
              <div className="mt-3 border-t border-stone-100 pt-2">
                <Documenti docs={suoi} cartelle={cartelle.filter((x) => x.cantiere_id === c.id)} azione="visualizza" />
              </div>
            )}
          </div>
        )
      })}
      {docs === null && !navigator.onLine && (
        <p className="text-sm text-stone-500">Senza rete i documenti non sono disponibili.</p>
      )}
    </div>
  )
}
