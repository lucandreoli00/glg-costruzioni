import { FileText, Folder } from 'lucide-react'
import { openDocumento } from '@/lib/storage.ts'

// Elenco documenti raggruppato per cartella (operai e ufficio).

export interface Doc { id: string; nome: string; cartella_id: string | null; info?: string }
export interface Cartella { id: string; nome: string }

export function Documenti({ docs, cartelle, azione }: { docs: Doc[]; cartelle: Cartella[]; azione?: 'visualizza' }) {
  async function apri(id: string) {
    try { await openDocumento(id, azione) } catch (e: any) { alert(e.message) }
  }
  const gruppi = [...cartelle, null]
    .map((c) => [c, docs.filter((d) => c
      ? d.cartella_id === c.id
      : !cartelle.some((x) => x.id === d.cartella_id))] as const) // senza cartella o cartella non trovata
    .filter(([, l]) => l.length)

  return (
    <>
      {gruppi.map(([c, lista]) => (
        <div key={c?.id ?? 'nessuna'} className="mb-2">
          {gruppi.length > 1 || c ? (
            <p className="flex items-center gap-1.5 text-sm font-semibold text-stone-500 mt-2 mb-1">
              <Folder className="size-4" /> {c?.nome ?? 'Altri documenti'}
            </p>
          ) : null}
          {lista.map((d) => (
            <button key={d.id} onClick={() => apri(d.id)}
              className="w-full text-left flex items-center gap-2 py-2 pl-1">
              <FileText className="size-5 text-stone-400 shrink-0" />
              <span className="min-w-0">
                <span className="block font-semibold truncate">{d.nome}</span>
                {d.info && <span className="block text-xs text-stone-500">{d.info}</span>}
              </span>
            </button>
          ))}
        </div>
      ))}
    </>
  )
}
