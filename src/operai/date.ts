// Date in formato 'YYYY-MM-DD' e orari 'HH:MM', sempre nell'ora locale del telefono.

const pad = (n: number) => String(n).padStart(2, '0')

export const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const oggi = () => iso(new Date())

export function daIso(s: string) {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export const minuti = (t: string) => {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}
export const orario = (min: number) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`

// Domenica di Pasqua (algoritmo di Meeus/Jones/Butcher)
function pasqua(y: number) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const mese = Math.floor((h + l - 7 * m + 114) / 31)
  const giorno = ((h + l - 7 * m + 114) % 31) + 1
  return new Date(y, mese - 1, giorno)
}

const FESTE_FISSE: Record<string, string> = {
  '01-01': 'Capodanno',
  '01-06': 'Epifania',
  '04-25': 'Festa della Liberazione',
  '05-01': 'Festa dei lavoratori',
  '06-02': 'Festa della Repubblica',
  '08-15': 'Ferragosto',
  '10-04': "San Francesco d'Assisi", // festa nazionale dal 2026 (legge 151/2025)
  '11-01': 'Ognissanti',
  '12-08': 'Immacolata Concezione',
  '12-25': 'Natale',
  '12-26': 'Santo Stefano',
}

// Nome della festività nazionale, o null se il giorno non è festivo
export function festivita(s: string): string | null {
  const fissa = FESTE_FISSE[s.slice(5)]
  if (fissa) return fissa
  const pasquetta = pasqua(Number(s.slice(0, 4)))
  pasquetta.setDate(pasquetta.getDate() + 1)
  return s === iso(pasquetta) ? "Lunedì dell'Angelo" : null
}

interface Periodo { dal: string; al: string; descrizione?: string | null }

// Azienda chiusa, per una chiusura inserita dall'ufficio, una festività nazionale o il fine settimana:
// restituisce il motivo da mostrare, o null se quel giorno non è di chiusura.
// 'sabato' = chiuso solo perché è sabato: chi ha lavorato può inserire le ore lo stesso.
export function chiusura(s: string, chiusure: Periodo[]): { motivo: string | null; sabato: boolean } | null {
  const c = chiusure.find((x) => s >= x.dal && s <= x.al)
  const festa = festivita(s)
  const g = daIso(s).getDay()
  const riposo = g === 0 || g === 6 ? 'Fine settimana' : null
  if (!c && !festa && !riposo) return null
  return { motivo: c?.descrizione || festa || riposo, sabato: g === 6 && !c && !festa }
}

// Lun-ven, escluse festività nazionali e chiusure aziendali
export const lavorativo = (s: string, chiusure: Periodo[]) => !chiusura(s, chiusure)

export function oreRiga(r: { ora_inizio: string; ora_fine: string; pausa_inizio: string | null; pausa_fine: string | null }) {
  const pausa = r.pausa_inizio && r.pausa_fine ? minuti(r.pausa_fine) - minuti(r.pausa_inizio) : 0
  return (minuti(r.ora_fine) - minuti(r.ora_inizio) - pausa) / 60
}

export const fmtOre = (n: number) => n.toLocaleString('it-IT', { maximumFractionDigits: 2 })

export const nomeGiorno = (s: string) =>
  daIso(s).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })

export const nomeMese = (mese: string) =>
  daIso(`${mese}-01`).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })
