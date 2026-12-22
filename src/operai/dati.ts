import { supabase } from '@/lib/supabase.ts'

export interface Profilo { id: string; nome: string; cognome: string; ruolo: string; attivo: boolean; created_at: string }
export interface Cantiere { id: string; nome: string; indirizzo: string | null; stato: string }
export interface Categoria { id: number; nome: string; attiva?: boolean } // manca nelle copie salvate da versioni precedenti
// id e descrizione mancano nelle copie salvate da versioni precedenti
export interface ChiusuraAziendale { id?: number; dal: string; al: string; descrizione?: string | null }
export interface Riga {
  id: string
  cantiere_id: string
  data: string
  ora_inizio: string
  ora_fine: string
  pausa_inizio: string | null
  pausa_fine: string | null
  categoria_id: number
  altre_categorie?: number[] // oltre alla prima; manca nelle righe salvate da versioni precedenti
  nota: string | null
}
// Tutte le lavorazioni della riga, nell'ordine di scelta
export const lavorazioni = (r: Pick<Riga, 'categoria_id' | 'altre_categorie'>) =>
  [r.categoria_id, ...(r.altre_categorie ?? [])].filter(Boolean)

// Giornata salvata sul telefono e non ancora accettata dal server
export interface Giornata { data: string; righe: Riga[]; assente: boolean; salvata: number; errore?: string }

export interface Dati {
  profilo: Profilo | null
  cantieri: Cantiere[]
  categorie: Categoria[]
  mesiChiusi: string[] // 'YYYY-MM'
  chiusureAziendali: ChiusuraAziendale[]
  righe: Riga[]
  assenze: string[]
  coda: Giornata[]
}

export const DATI_VUOTI: Dati = {
  profilo: null, cantieri: [], categorie: [], mesiChiusi: [], chiusureAziendali: [],
  righe: [], assenze: [], coda: [],
}

// --- Copia locale (uso senza rete) ---

const chiave = (uid: string) => `glg-ore:${uid}`
export const ULTIMO_UTENTE = 'glg-ore:ultimo'

export function leggiLocale(uid: string): Dati {
  try {
    return { ...DATI_VUOTI, ...JSON.parse(localStorage.getItem(chiave(uid)) || '{}') }
  } catch {
    return DATI_VUOTI
  }
}
export function scriviLocale(uid: string, d: Dati) {
  localStorage.setItem(chiave(uid), JSON.stringify(d))
  localStorage.setItem(ULTIMO_UTENTE, uid)
}
export function cancellaLocale(uid: string) {
  localStorage.removeItem(chiave(uid))
  localStorage.removeItem(ULTIMO_UTENTE)
}

// --- Server ---

const hhmm = (t: string | null) => (t ? t.slice(0, 5) : null)

// Scarica i dati di riferimento e quelli dell'operaio dalla data 'dal' in poi.
// Le giornate ancora in coda restano quelle del telefono.
export async function scarica(uid: string, dal: string, d: Dati): Promise<Dati> {
  const risposte = await Promise.all([
    supabase.from('profiles').select('id, nome, cognome, ruolo, attivo, created_at').eq('id', uid).single(),
    supabase.from('cantieri').select('id, nome, indirizzo, stato').order('nome'),
    supabase.from('categorie_lavorazione').select('id, nome, attiva').order('ordine'),
    supabase.from('chiusure_mensili').select('mese'),
    supabase.from('chiusure_aziendali').select('id, dal, al, descrizione'),
    supabase.from('registro_ore')
      .select('id, cantiere_id, data, ora_inizio, ora_fine, pausa_inizio, pausa_fine, categoria_id, altre_categorie, nota')
      .eq('user_id', uid).gte('data', dal),
    supabase.from('assenze').select('data').eq('user_id', uid).gte('data', dal),
  ] as const)
  const errore = risposte.find((r) => r.error)?.error
  if (errore) throw errore
  const [p, c, k, cm, ca, r, a] = risposte

  const inCoda = new Set(d.coda.map((g) => g.data))
  const tieni = (data: string) => data < dal || inCoda.has(data)
  return {
    ...d,
    profilo: p.data,
    cantieri: c.data ?? [],
    categorie: k.data ?? [],
    mesiChiusi: (cm.data ?? []).map((x) => x.mese.slice(0, 7)),
    chiusureAziendali: ca.data ?? [],
    righe: [
      ...d.righe.filter((x) => tieni(x.data)),
      ...(r.data ?? []).filter((x) => !inCoda.has(x.data)).map((x) => ({
        ...x,
        ora_inizio: hhmm(x.ora_inizio)!,
        ora_fine: hhmm(x.ora_fine)!,
        pausa_inizio: hhmm(x.pausa_inizio),
        pausa_fine: hhmm(x.pausa_fine),
      })),
    ],
    assenze: [
      ...d.assenze.filter(tieni),
      ...(a.data ?? []).map((x) => x.data).filter((x) => !inCoda.has(x)),
    ],
  }
}

export async function scaricaChiusure(): Promise<ChiusuraAziendale[]> {
  const { data, error } = await supabase.from('chiusure_aziendali').select('id, dal, al, descrizione')
  if (error) throw error
  return data
}

// Applica subito sul telefono una giornata e la mette in coda di invio
export function applica(d: Dati, g: Omit<Giornata, 'salvata'>): Dati {
  return {
    ...d,
    righe: [...d.righe.filter((r) => r.data !== g.data), ...g.righe],
    assenze: g.assente ? [...d.assenze.filter((x) => x !== g.data), g.data] : d.assenze.filter((x) => x !== g.data),
    coda: [...d.coda.filter((x) => x.data !== g.data), { ...g, salvata: Date.now() }],
  }
}

function spiegaErrore(msg: string) {
  if (/Mese chiuso/i.test(msg)) return "Mese già chiuso dall'ufficio: chiama l'ufficio per correggere."
  if (/sovrapposizioni|overlap|exclusion/i.test(msg)) return 'Orari sovrapposti: controlla gli orari.'
  if (/row-level security|policy/i.test(msg)) return 'Non accettata: cantiere non più attivo o data futura.'
  if (/assente/i.test(msg)) return msg
  return 'Non accettata dal server: riprova o chiama l\'ufficio.'
}

// Invia la coda. Restituisce l'esito per ogni giornata inviata:
// null = accettata, testo = rifiutata. Si ferma alla prima mancanza di rete.
export async function invia(coda: Giornata[]) {
  const esiti = new Map<string, { salvata: number; errore: string | null }>()
  for (const g of coda.filter((x) => !x.errore)) {
    const { error } = await supabase.rpc('salva_giornata', {
      p_data: g.data, p_righe: g.righe, p_assente: g.assente,
    })
    if (error && !error.code) break // rete assente: si riprova più tardi
    esiti.set(g.data, { salvata: g.salvata, errore: error ? spiegaErrore(error.message) : null })
  }
  return esiti
}

// Rinuncia a una giornata rifiutata: al prossimo aggiornamento torna quella del server
export function scarta(d: Dati, data: string): Dati {
  return { ...d, coda: d.coda.filter((g) => g.data !== data) }
}

// Registra gli esiti sulla coda attuale, ignorando le giornate
// modificate di nuovo mentre l'invio era in corso.
export function registraEsiti(d: Dati, esiti: Awaited<ReturnType<typeof invia>>): Dati {
  const coda = d.coda.flatMap((g) => {
    const e = esiti.get(g.data)
    if (!e || e.salvata !== g.salvata) return [g]
    return e.errore ? [{ ...g, errore: e.errore }] : []
  })
  return { ...d, coda }
}
