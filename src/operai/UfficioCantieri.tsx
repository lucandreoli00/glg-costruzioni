import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, ExternalLink, FileText, MapPin } from 'lucide-react'
import { supabase } from '@/lib/supabase.ts'
import { openDocumento } from '@/lib/storage.ts'
import type { Cantiere, Dati } from './dati.ts'
import { fmtOre } from './date.ts'

// Cantieri per l'ufficio: elenco completo e scheda con documenti, clienti e ore.

const STATI: Record<string, string> = { attivo: 'Attivi', sospeso: 'Sospesi', completato: 'Completati' }

export function CantieriUfficio({ dati }: { dati: Dati }) {
  const [aperto, setAperto] = useState<Cantiere | null>(null)
  if (aperto) return <Scheda cantiere={aperto} dati={dati} onChiudi={() => setAperto(null)} />

  const gruppi = Object.keys(STATI)
    .concat([...new Set(dati.cantieri.map((c) => c.stato))].filter((s) => !(s in STATI)))
    .map((s) => [s, dati.cantieri.filter((c) => c.stato === s)] as const)
    .filter(([, l]) => l.length)

  return (
    <div className="px-4 pb-4">
      {gruppi.length === 0 && <p className="text-stone-500 mt-4">Nessun cantiere.</p>}
      {gruppi.map(([stato, lista]) => (
        <section key={stato}>
          <h2 className="text-sm font-semibold text-stone-400 uppercase mt-4 mb-2">{STATI[stato] ?? stato}</h2>
          {lista.map((c) => (
            <button key={c.id} onClick={() => setAperto(c)}
              className="w-full text-left border-2 border-stone-200 rounded-xl p-4 mb-2 flex items-center gap-2">
              <span className="flex-1">
                <b className="block">{c.nome}</b>
                {c.indirizzo && <span className="text-sm text-stone-500">{c.indirizzo}</span>}
              </span>
              <ChevronRight className="size-5 text-stone-400" />
            </button>
          ))}
        </section>
      ))}
    </div>
  )
}

interface Documento { id: string; nome: string; tipo: string; visibile: boolean; created_at: string; eliminato_da_cliente: boolean }
interface Scheda {
  note: string | null
  documenti: Documento[]
  clienti: { nome: string; cognome: string; azienda: string | null }[]
  ore: { user_id: string; ore: number }[]
  operai: Map<string, string>
}

function Scheda({ cantiere: c, dati, onChiudi }: { cantiere: Cantiere; dati: Dati; onChiudi: () => void }) {
  const [s, setS] = useState<Scheda | null>(null)
  const [errore, setErrore] = useState('')

  useEffect(() => {
    Promise.all([
      supabase.from('cantieri_note').select('note').eq('cantiere_id', c.id).maybeSingle(),
      supabase.from('documenti').select('id, nome, tipo, visibile, created_at, eliminato_da_cliente')
        .eq('cantiere_id', c.id).order('created_at', { ascending: false }),
      supabase.from('cantieri_utenti').select('profiles(nome, cognome, azienda)').eq('cantiere_id', c.id),
      supabase.from('registro_ore').select('user_id, ore').eq('cantiere_id', c.id),
      supabase.from('profiles').select('id, nome, cognome').eq('ruolo', 'operaio'),
    ]).then(([n, d, u, r, o]) => {
      if (n.error || d.error || u.error || r.error || o.error) { setErrore('Impossibile caricare il cantiere.'); return }
      setS({
        note: n.data?.note ?? null,
        documenti: d.data,
        clienti: u.data.flatMap((x) => (x.profiles ? [x.profiles as unknown as Scheda['clienti'][number]] : [])),
        ore: r.data,
        operai: new Map(o.data.map((x) => [x.id, `${x.cognome} ${x.nome}`])),
      })
    })
  }, [c.id])

  async function apri(d: Documento) {
    try { await openDocumento(d.id) } catch (e: any) { alert(e.message) }
  }

  // Ore totali sul cantiere, per operaio
  const perOperaio = new Map<string, number>()
  for (const r of s?.ore ?? []) perOperaio.set(r.user_id, (perOperaio.get(r.user_id) ?? 0) + Number(r.ore))
  const totale = [...perOperaio.values()].reduce((t, h) => t + h, 0)

  return (
    <div className="px-4 pb-6">
      <button onClick={onChiudi} className="inline-flex items-center gap-1 text-stone-500 py-3">
        <ChevronLeft className="size-5" /> Cantieri
      </button>
      <h1 className="text-2xl font-bold">{c.nome}</h1>
      {c.indirizzo && (
        <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(c.indirizzo)}`}
          target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-accent-red font-semibold py-1">
          <MapPin className="size-4" /> {c.indirizzo}
        </a>
      )}

      {errore && <p className="text-accent-red mt-4">{errore}</p>}
      {!s && !errore && <p className="text-stone-500 mt-4">Caricamento…</p>}

      {s && (
        <>
          {s.note && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 mt-4 text-sm whitespace-pre-line">
              <b className="block mb-1">Note interne</b>{s.note}
            </div>
          )}

          <h2 className="text-lg font-bold mt-6 mb-2">Documenti ({s.documenti.length})</h2>
          {s.documenti.length === 0 && <p className="text-stone-500 text-sm">Nessun documento.</p>}
          {s.documenti.map((d) => (
            <button key={d.id} onClick={() => apri(d)}
              className="w-full text-left border border-stone-200 rounded-xl p-3 mb-2 flex items-center gap-3">
              <FileText className="size-5 text-stone-400 shrink-0" />
              <span className="flex-1 min-w-0">
                <span className="block font-semibold truncate">{d.nome}</span>
                <span className="text-xs text-stone-500">
                  {new Date(d.created_at).toLocaleDateString('it-IT')}
                  {d.visibile ? ' · visibile al cliente' : ' · solo ufficio'}
                  {d.eliminato_da_cliente && ' · rimosso dal cliente'}
                </span>
              </span>
            </button>
          ))}

          <h2 className="text-lg font-bold mt-6 mb-2">Clienti</h2>
          {s.clienti.length === 0 && <p className="text-stone-500 text-sm">Nessun cliente collegato.</p>}
          {s.clienti.map((u, i) => (
            <p key={i} className="text-sm">{u.cognome} {u.nome}{u.azienda ? ` · ${u.azienda}` : ''}</p>
          ))}

          <h2 className="text-lg font-bold mt-6 mb-2">Ore registrate ({fmtOre(totale)} h)</h2>
          {perOperaio.size === 0 && <p className="text-stone-500 text-sm">Nessuna ora.</p>}
          {[...perOperaio.entries()].map(([uid, h]) => (
            <div key={uid} className="flex justify-between text-sm py-0.5">
              <span>{s.operai.get(uid) ?? '—'}</span><b>{fmtOre(h)} h</b>
            </div>
          ))}

          <a href={`/admin/cantiere/${c.id}`}
            className="mt-8 w-full border-2 border-stone-700 rounded-xl py-3 font-bold inline-flex items-center justify-center gap-2">
            <ExternalLink className="size-4" /> Gestisci sul sito
          </a>
        </>
      )}
    </div>
  )
}
