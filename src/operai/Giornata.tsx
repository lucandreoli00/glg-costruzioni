import { useState } from 'react'
import { Check, ChevronLeft, Minus, Plus, Trash2 } from 'lucide-react'
import { lavorazioni, type Dati, type Riga } from './dati.ts'
import { fmtOre, minuti, nomeGiorno, oggi, orario, oreRiga } from './date.ts'
import { useIndietro } from './indietro.tsx'

interface Props {
  data: string
  dati: Dati
  onSalva: (righe: Riga[], assente: boolean) => void
  onScarta: () => void
  onChiudi: () => void
}

type Passo = 'cantiere' | 'orario' | 'lavorazione' | 'pausa' | 'riepilogo' | 'assenza'
type Pausa = { inizio: string; fine: string } | null

const FINE_GIORNATA = '17:00'
const PAUSA_STANDARD = { inizio: '12:00', fine: '13:00' }

const bottone = 'w-full bg-accent-red text-white text-lg font-bold py-4 rounded-xl disabled:opacity-40'
const bottoneLinea = 'w-full border-2 border-stone-700 text-stone-700 text-lg font-bold py-3.5 rounded-xl'
const link = 'block w-full text-center text-stone-500 underline py-3'

const contiene = (r: Riga, p: NonNullable<Pausa>) => r.ora_inizio <= p.inizio && r.ora_fine >= p.fine
const ordina = (righe: Riga[]) => [...righe].sort((a, b) => a.ora_inizio.localeCompare(b.ora_inizio))

// La pausa va sulla riga che la contiene; le altre righe restano senza pausa
function conPausa(righe: Riga[], pausa: Pausa): Riga[] {
  return righe.map((r) => pausa && contiene(r, pausa)
    ? { ...r, pausa_inizio: pausa.inizio, pausa_fine: pausa.fine }
    : { ...r, pausa_inizio: null, pausa_fine: null })
}

function Orario({ etichetta, valore, onChange }: { etichetta: string; valore: string; onChange: (v: string) => void }) {
  const sposta = (d: number) => onChange(orario(Math.min(Math.max(minuti(valore) + d, 0), 23 * 60 + 45)))
  return (
    <div className="flex items-center gap-2 border-2 border-stone-300 rounded-xl p-2 mb-3">
      <span className="w-12 text-sm font-semibold text-stone-500">{etichetta}</span>
      <button type="button" aria-label="Meno 15 minuti" onClick={() => sposta(-15)}
        className="size-12 rounded-lg bg-stone-100 flex items-center justify-center"><Minus /></button>
      <input type="time" step={900} value={valore} onChange={(e) => e.target.value && onChange(e.target.value)}
        className="flex-1 min-w-0 text-3xl font-bold text-center bg-transparent" />
      <button type="button" aria-label="Più 15 minuti" onClick={() => sposta(15)}
        className="size-12 rounded-lg bg-stone-100 flex items-center justify-center"><Plus /></button>
    </div>
  )
}

export function Giornata({ data, dati, onSalva, onScarta, onChiudi }: Props) {
  const esistenti = ordina(dati.righe.filter((r) => r.data === data))
  const eraAssente = dati.assenze.includes(data)
  const futuro = data > oggi()
  const chiuso = dati.mesiChiusi.includes(data.slice(0, 7))
  const rifiutata = dati.coda.find((g) => g.data === data && g.errore)
  const attivi = dati.cantieri.filter((c) => c.stato === 'attivo')
  const ultimoCantiere = [...dati.righe].sort((a, b) => b.data.localeCompare(a.data))[0]?.cantiere_id
  const nomeCantiere = (id: string) => dati.cantieri.find((c) => c.id === id)?.nome ?? '—'
  // Le disattivate servono solo per i nomi delle ore già registrate
  const selezionabili = dati.categorie.filter((c) => c.attiva !== false)
  const nomeCategoria = (id: number) => dati.categorie.find((c) => c.id === id)?.nome ?? '—'

  function nuovaRiga(prima?: Riga): Riga {
    // Dopo una riga che finisce all'inizio della pausa standard, si riparte dalla fine della pausa
    const inizio = !prima ? '08:00' : prima.ora_fine === PAUSA_STANDARD.inizio ? PAUSA_STANDARD.fine : prima.ora_fine
    const fine = minuti(inizio) < minuti(FINE_GIORNATA) ? FINE_GIORNATA : orario(Math.min(minuti(inizio) + 60, 23 * 60 + 59))
    return {
      id: crypto.randomUUID(), cantiere_id: prima ? '' : ultimoCantiere ?? '', data,
      ora_inizio: inizio, ora_fine: fine, pausa_inizio: null, pausa_fine: null, categoria_id: 0, altre_categorie: [], nota: null,
    }
  }

  const pausaEsistente = esistenti.find((r) => r.pausa_inizio)
  const [righe, setRighe] = useState<Riga[]>(esistenti.length ? esistenti : [nuovaRiga()])
  const [pausa, setPausa] = useState<Pausa>(
    pausaEsistente ? { inizio: pausaEsistente.pausa_inizio!, fine: pausaEsistente.pausa_fine! } : null)
  const [passo, setPasso] = useState<Passo>(
    futuro || eraAssente ? 'assenza' : esistenti.length || chiuso ? 'riepilogo' : 'cantiere')
  const [idx, setIdx] = useState(0)
  const [daRiepilogo, setDaRiepilogo] = useState(false) // la riga si modifica e poi si torna al riepilogo
  const [cambiaPausa, setCambiaPausa] = useState(false)
  const [mostraNota, setMostraNota] = useState(false)
  const [errore, setErrore] = useState('')

  const riga = righe[idx]
  const aggiorna = (modifica: Partial<Riga>) =>
    setRighe((rr) => rr.map((r, i) => (i === idx ? { ...r, ...modifica } : r)))
  // Tocca per aggiungere, ritocca per togliere. Le lavorazioni non più in elenco si perdono:
  // senza un pulsante l'operaio non potrebbe toglierle.
  function alternaLavorazione(id: number) {
    const scelte = lavorazioni(riga).filter((x) => selezionabili.some((c) => c.id === x))
    const [prima = 0, ...altre] = scelte.includes(id) ? scelte.filter((x) => x !== id) : [...scelte, id]
    setErrore('')
    aggiorna({ categoria_id: prima, altre_categorie: altre })
  }
  const vai = (p: Passo) => { setErrore(''); setPasso(p) }

  // --- Passaggi tra le schermate ---

  function apriPausa(lista: Riga[]) {
    const ordinata = ordina(lista)
    const standardDentro = ordinata.some((r) => contiene(r, PAUSA_STANDARD))
    const stacco = ordinata.some((r, i) => i > 0 && ordinata[i - 1].ora_fine <= PAUSA_STANDARD.inizio && r.ora_inizio >= PAUSA_STANDARD.fine)
    setRighe(ordinata)
    if (standardDentro) { setPausa((p) => p ?? PAUSA_STANDARD); vai('pausa') }
    else if (stacco) { setPausa(null); vai('pausa') }
    else { setPausa(null); vai('riepilogo') }
  }

  function dopoLavorazione() {
    if (!riga.categoria_id) return setErrore('Scegli almeno una lavorazione')
    setMostraNota(false)
    if (daRiepilogo) { setDaRiepilogo(false); setRighe(ordina(righe)); return vai('riepilogo') }
    // Finito prima delle 17: si apre da solo il cantiere successivo
    if (minuti(riga.ora_fine) < minuti(FINE_GIORNATA)) {
      setRighe([...righe, nuovaRiga(riga)])
      setIdx(idx + 1)
      return vai('cantiere')
    }
    apriPausa(righe)
  }

  function controllaOrario() {
    if (minuti(riga.ora_fine) <= minuti(riga.ora_inizio)) return setErrore("L'ora di fine deve essere dopo l'inizio")
    const sovrapposta = righe.some((r, i) => i !== idx && r.ora_inizio < riga.ora_fine && riga.ora_inizio < r.ora_fine)
    if (sovrapposta) return setErrore('Si sovrappone a un altro cantiere della giornata')
    vai('lavorazione')
  }

  function indietro() {
    setErrore('')
    if (passo === 'riepilogo' || passo === 'assenza') return onChiudi()
    if (passo === 'orario') return vai('cantiere')
    if (passo === 'lavorazione') return vai('orario')
    if (passo === 'pausa') { setCambiaPausa(false); setIdx(righe.length - 1); return vai('lavorazione') }
    if (passo === 'cantiere' && daRiepilogo) { setDaRiepilogo(false); return vai('riepilogo') }
    if (passo === 'cantiere' && idx > 0) {
      setRighe(righe.filter((_, i) => i !== idx))
      setIdx(idx - 1)
      return vai('lavorazione')
    }
    onChiudi()
  }

  // Quanti passi indietro mancano per tornare al calendario
  const primaDelCantiere = daRiepilogo ? 2 : 1 + 3 * idx
  useIndietro({
    cantiere: primaDelCantiere, orario: primaDelCantiere + 1, lavorazione: primaDelCantiere + 2,
    pausa: 1 + 3 * righe.length, riepilogo: 1, assenza: 1,
  }[passo], indietro)

  function modificaRiga(i: number) { setIdx(i); setDaRiepilogo(true); vai('cantiere') }

  function aggiungiRiga() {
    const ultima = ordina(righe)[righe.length - 1]
    setRighe([...righe, nuovaRiga(ultima)])
    setIdx(righe.length)
    setDaRiepilogo(true)
    vai('cantiere')
  }

  function confermaPausa(p: Pausa) {
    if (p && minuti(p.fine) <= minuti(p.inizio)) return setErrore('La fine della pausa deve essere dopo l\'inizio')
    if (p && !righe.some((r) => contiene(r, p))) return setErrore('La pausa deve stare dentro un orario di lavoro')
    setPausa(p)
    setCambiaPausa(false)
    vai('riepilogo')
  }

  // --- Schermate ---

  const totale = conPausa(righe, pausa).reduce((t, r) => t + oreRiga(r), 0)
  const progresso = { cantiere: 1, orario: 2, lavorazione: 3, pausa: 4 }[passo as string] ?? 0

  let titolo = ''
  let corpo: React.ReactNode = null
  let piede: React.ReactNode = null

  if (passo === 'cantiere') {
    const prima = idx > 0 && !daRiepilogo ? righe[idx - 1] : null
    titolo = prima ? `Dopo le ${prima.ora_fine}, dove hai lavorato?` : 'Dove hai lavorato?'
    const elenco = [...attivi].sort((a, b) => (a.id === ultimoCantiere ? -1 : b.id === ultimoCantiere ? 1 : 0))
    corpo = (
      <>
        {prima && (
          <div className="bg-boero/40 rounded-xl px-3 py-2 text-sm flex justify-between mb-3">
            <span>✓ {nomeCantiere(prima.cantiere_id)} {prima.ora_inizio}–{prima.ora_fine}</span>
          </div>
        )}
        {elenco.map((c) => (
          <button key={c.id} onClick={() => aggiorna({ cantiere_id: c.id })}
            className={`w-full text-left border-2 rounded-xl p-3 mb-2 ${
              riga.cantiere_id === c.id ? 'border-accent-red bg-red-50' : 'border-stone-300'}`}>
            {c.id === ultimoCantiere && !prima && (
              <span className="block text-[10px] font-bold uppercase tracking-wide text-accent-red">Ultimo usato</span>
            )}
            <span className="block text-base font-semibold">{c.nome}</span>
            {c.indirizzo && <span className="block text-xs text-stone-500">{c.indirizzo}</span>}
          </button>
        ))}
        {elenco.length === 0 && <p className="text-stone-500">Nessun cantiere attivo: chiama l'ufficio.</p>}
      </>
    )
    piede = (
      <>
        <button disabled={!riga.cantiere_id} onClick={() => vai('orario')} className={bottone}>Avanti</button>
        {prima && (
          <button onClick={() => { const resto = righe.filter((_, i) => i !== idx); setIdx(idx - 1); apriPausa(resto) }}
            className={link}>No, ho finito alle {prima.ora_fine}</button>
        )}
        {idx === 0 && !daRiepilogo && !esistenti.length && (
          <button onClick={() => onSalva([], true)} className={link}>Ero assente</button>
        )}
      </>
    )
  }

  if (passo === 'orario') {
    titolo = 'Che orario hai fatto qui?'
    corpo = (
      <>
        <p className="text-sm text-stone-500 mb-3">{nomeCantiere(riga.cantiere_id)}</p>
        <Orario etichetta="Dalle" valore={riga.ora_inizio} onChange={(v) => aggiorna({ ora_inizio: v })} />
        <Orario etichetta="Alle" valore={riga.ora_fine} onChange={(v) => aggiorna({ ora_fine: v })} />
        <p className="text-xs text-stone-500 text-center">I tasti − / + spostano di 15 minuti. Tocca l'ora per scriverla.</p>
      </>
    )
    piede = <button onClick={controllaOrario} className={bottone}>Avanti</button>
  }

  if (passo === 'lavorazione') {
    titolo = 'Che lavori hai fatto?'
    const scelte = lavorazioni(riga)
    corpo = (
      <>
        <p className="text-sm text-stone-500">{nomeCantiere(riga.cantiere_id)} · {riga.ora_inizio}–{riga.ora_fine}</p>
        <p className="text-sm text-stone-500 mb-3">Puoi sceglierne più di una.</p>
        <div className="grid grid-cols-2 gap-2">
          {selezionabili.map((c) => {
            const scelta = scelte.includes(c.id)
            return (
              <button key={c.id} aria-pressed={scelta} onClick={() => alternaLavorazione(c.id)}
                className={`relative border-2 rounded-xl px-1 py-3 text-sm font-semibold ${
                  scelta ? 'border-accent-red bg-red-50' : 'border-stone-300'}`}>
                {scelta && <Check className="absolute top-1 right-1 size-3 text-accent-red" />}
                {c.nome}
              </button>
            )
          })}
        </div>
        {mostraNota || riga.nota ? (
          <textarea value={riga.nota ?? ''} maxLength={500} rows={3} placeholder="Nota (facoltativa)"
            onChange={(e) => aggiorna({ nota: e.target.value })}
            className="w-full mt-3 border-2 border-stone-300 rounded-xl p-3 text-base" />
        ) : (
          <button onClick={() => setMostraNota(true)}
            className="w-full mt-3 border-2 border-dashed border-stone-300 rounded-xl p-3 text-stone-500 text-left">
            + Aggiungi una nota (facoltativa)
          </button>
        )}
      </>
    )
    piede = <button onClick={dopoLavorazione} className={bottone}>Avanti</button>
  }

  if (passo === 'pausa') {
    const standardDentro = righe.some((r) => contiene(r, PAUSA_STANDARD))
    titolo = standardDentro ? 'Hai fatto la pausa pranzo?' : 'Pausa pranzo'
    if (cambiaPausa) {
      const p = pausa ?? PAUSA_STANDARD
      corpo = (
        <>
          <Orario etichetta="Dalle" valore={p.inizio} onChange={(v) => setPausa({ ...p, inizio: v })} />
          <Orario etichetta="Alle" valore={p.fine} onChange={(v) => setPausa({ ...p, fine: v })} />
        </>
      )
      piede = (
        <>
          <button onClick={() => confermaPausa(p)} className={bottone}>Conferma pausa</button>
          <button onClick={() => confermaPausa(null)} className={link}>Nessuna pausa</button>
        </>
      )
    } else if (standardDentro) {
      corpo = (
        <div className="text-center mt-6">
          <p className="text-5xl font-bold">{(pausa ?? PAUSA_STANDARD).inizio} – {(pausa ?? PAUSA_STANDARD).fine}</p>
          <p className="text-stone-500 mt-2">pausa standard</p>
        </div>
      )
      piede = (
        <>
          <button onClick={() => confermaPausa(pausa ?? PAUSA_STANDARD)} className={bottone}>Sì, confermo</button>
          <button onClick={() => setCambiaPausa(true)} className={`${bottoneLinea} mt-2`}>Cambia orario pausa</button>
          <button onClick={() => confermaPausa(null)} className={link}>Nessuna pausa</button>
        </>
      )
    } else {
      corpo = (
        <div className="text-center mt-6">
          <p className="text-4xl font-bold">{PAUSA_STANDARD.inizio} – {PAUSA_STANDARD.fine}</p>
          <p className="text-stone-500 mt-2">tra i cantieri: già esclusa dalle ore ✓</p>
        </div>
      )
      piede = (
        <>
          <button onClick={() => confermaPausa(null)} className={bottone}>Avanti</button>
          <button onClick={() => { setPausa(null); setCambiaPausa(true) }} className={link}>Ho fatto un'altra pausa</button>
        </>
      )
    }
  }

  if (passo === 'riepilogo') {
    const finali = conPausa(righe, pausa)
    const modificabile = !chiuso
    titolo = chiuso ? 'Ore registrate' : 'Controlla e salva'
    corpo = (
      <>
        {rifiutata && (
          <div className="bg-red-50 border border-accent-red text-accent-red rounded-xl p-3 mb-3 text-sm font-semibold">
            ⚠ {rifiutata.errore}
            <button onClick={onScarta} className="block underline mt-1 font-normal">
              Annulla la mia modifica e ricarica quella dell'ufficio
            </button>
          </div>
        )}
        {chiuso && <p className="bg-stone-100 rounded-xl px-3 py-2 mb-3 text-sm">🔒 Mese chiuso: per correzioni chiama l'ufficio.</p>}
        {finali.map((r, i) => (
          <div key={r.id} className="border-2 border-stone-200 rounded-xl p-3 mb-2 flex items-start gap-2">
            <button disabled={!modificabile} onClick={() => modificaRiga(i)} className="flex-1 text-left">
              <span className="flex justify-between gap-2 font-bold">
                <span>{nomeCantiere(r.cantiere_id)}</span><span className="whitespace-nowrap">{fmtOre(oreRiga(r))} h</span>
              </span>
              <span className="block text-sm text-stone-500">
                {r.ora_inizio}–{r.ora_fine} · {lavorazioni(r).map(nomeCategoria).join(', ')}
              </span>
              {r.nota && <span className="block text-sm text-stone-500 italic">{r.nota}</span>}
            </button>
            {modificabile && (
              <button aria-label="Elimina riga" onClick={() => { setRighe(righe.filter((_, j) => j !== i)); setIdx(0) }}
                className="p-2 text-stone-400"><Trash2 className="size-5" /></button>
            )}
          </div>
        ))}
        {finali.length === 0 && <p className="text-stone-500 my-4">Nessuna ora: salvando, la giornata resta vuota.</p>}
        {modificabile && finali.length > 0 && (
          <button onClick={() => vai('pausa')} className="block w-full text-center text-sm text-stone-500 my-2 underline">
            {pausa && righe.some((r) => contiene(r, pausa)) ? `Pausa ${pausa.inizio}–${pausa.fine}` : 'Nessuna pausa nelle ore'} · cambia
          </button>
        )}
        <div className="flex justify-between text-xl font-bold border-t-2 border-stone-700 pt-3 mt-2">
          <span>Totale</span><span>{fmtOre(totale)} h</span>
        </div>
        {modificabile && (
          <button onClick={aggiungiRiga} className="block w-full text-center text-accent-red font-semibold mt-4">
            + Aggiungi un altro cantiere
          </button>
        )}
      </>
    )
    piede = modificabile && <button onClick={() => onSalva(finali, false)} className={bottone}>Salva la giornata</button>
  }

  if (passo === 'assenza') {
    titolo = eraAssente ? 'Eri assente' : 'Giorno futuro'
    corpo = (
      <p className="text-stone-500">
        {eraAssente
          ? 'Questa giornata è segnata come assenza.'
          : 'Per i giorni futuri puoi segnare solo un\'assenza già nota, per esempio le ferie.'}
      </p>
    )
    piede = chiuso ? null : eraAssente ? (
      <button onClick={() => (futuro ? onSalva([], false) : (setRighe([nuovaRiga()]), setIdx(0), vai('cantiere')))}
        className={bottone}>
        {futuro ? 'Togli assenza' : 'Togli assenza e inserisci le ore'}
      </button>
    ) : (
      <button onClick={() => onSalva([], true)} className={bottone}>Segna assente</button>
    )
  }

  return (
    <div className="min-h-full flex flex-col">
      <div className="px-4 pt-3">
        <button onClick={indietro}
          className="text-stone-500 font-semibold inline-flex items-center -ml-1 py-1">
          <ChevronLeft className="size-5" />{passo === 'riepilogo' || passo === 'assenza' ? 'Calendario' : 'Indietro'}
        </button>
        <p className="text-sm text-stone-500 capitalize">{nomeGiorno(data)}{righe.length > 1 && progresso ? ` · cantiere ${idx + 1}` : ''}</p>
        {progresso > 0 && (
          <div className="flex gap-1 mt-2">
            {[1, 2, 3, 4].map((n) => (
              <span key={n} className={`flex-1 h-1.5 rounded-full ${n <= progresso ? 'bg-accent-red' : 'bg-stone-200'}`} />
            ))}
          </div>
        )}
        <h1 className="text-2xl font-bold leading-tight mt-3 mb-3">{titolo}</h1>
      </div>
      <div className="flex-1 px-4">{corpo}</div>
      {/* Sempre in vista mentre l'elenco scorre */}
      <div className="sticky bottom-0 z-10 bg-white border-t border-stone-100 px-4 pt-3 pb-[max(env(safe-area-inset-bottom),16px)]">
        {errore && <p className="text-accent-red font-semibold mb-2">{errore}</p>}
        {piede}
      </div>
    </div>
  )
}
