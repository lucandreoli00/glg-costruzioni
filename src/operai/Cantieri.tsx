import { MapPin } from 'lucide-react'
import type { Cantiere } from './dati.ts'

export function Cantieri({ cantieri }: { cantieri: Cantiere[] }) {
  const attivi = cantieri.filter((c) => c.stato === 'attivo')
  return (
    <div className="px-4 pb-4">
      <h1 className="text-2xl font-bold my-4">Cantieri attivi</h1>
      {attivi.length === 0 && <p className="text-stone-500">Nessun cantiere attivo.</p>}
      {attivi.map((c) => (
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
        </div>
      ))}
    </div>
  )
}
