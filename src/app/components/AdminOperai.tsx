import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '@/lib/supabase.ts'
import { useAuth } from '@/context/AuthContext.tsx'
import { ArrowLeft, HardHat, KeyRound, Mail, Plus, UserCheck, UserX } from 'lucide-react'
import logo from '@/assets/glgLogo.svg'

interface Operaio {
  id: string
  nome: string
  cognome: string
  username: string
  attivo: boolean
}

// mario.rossi da "Mario" "Rossi" (senza accenti, spazi o apostrofi)
function suggerisciUsername(nome: string, cognome: string) {
  const pulisci = (s: string) =>
    s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')
  return [pulisci(nome), pulisci(cognome)].filter(Boolean).join('.')
}

async function chiamaApi(body: object, percorso = '/api/operai') {
  const { data: { session } } = await supabase.auth.getSession()
  const res = await fetch(percorso, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session?.access_token ?? ''}`,
    },
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || 'Operazione non riuscita')
  return data
}

const inputClass = 'w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-accent-red focus:border-transparent font-logo'

export function AdminOperai() {
  const { user, isAdmin, loading: authLoading } = useAuth()
  const navigate = useNavigate()
  const [operai, setOperai] = useState<Operaio[]>([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [nome, setNome] = useState('')
  const [cognome, setCognome] = useState('')
  const [username, setUsername] = useState('')
  const [usernameToccato, setUsernameToccato] = useState(false)
  const [saving, setSaving] = useState(false)
  const [invioReport, setInvioReport] = useState(false)
  // Password appena generata: mostrata una volta sola
  const [credenziali, setCredenziali] = useState<{ username: string; password: string } | null>(null)

  useEffect(() => {
    if (authLoading) return
    if (!user) { navigate('/login'); return }
    if (!isAdmin) { navigate('/portale'); return }
    fetchOperai()
  }, [user, isAdmin, authLoading])

  useEffect(() => {
    if (!usernameToccato) setUsername(suggerisciUsername(nome, cognome))
  }, [nome, cognome, usernameToccato])

  async function fetchOperai() {
    const { data } = await supabase
      .from('profiles')
      .select('id, nome, cognome, username, attivo')
      .eq('ruolo', 'operaio')
      .order('cognome')
    setOperai(data || [])
    setLoading(false)
  }

  async function creaOperaio(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      const data = await chiamaApi({ azione: 'crea', nome, cognome, username })
      setCredenziali({ username: data.username, password: data.password })
      setShowForm(false)
      setNome(''); setCognome(''); setUsername(''); setUsernameToccato(false)
      fetchOperai()
    } catch (err: any) {
      alert('Errore: ' + err.message)
    }
    setSaving(false)
  }

  async function nuovaPassword(o: Operaio) {
    if (!confirm(`Generare una nuova password per ${o.nome} ${o.cognome}? Quella attuale smetterà di funzionare.`)) return
    try {
      const data = await chiamaApi({ azione: 'reimposta_password', user_id: o.id })
      setCredenziali({ username: o.username, password: data.password })
    } catch (err: any) {
      alert('Errore: ' + err.message)
    }
  }

  // Report della settimana scorsa inviato solo all'admin che lo chiede
  async function reportProva() {
    setInvioReport(true)
    try {
      const data = await chiamaApi({}, '/api/report-settimanale')
      alert(`Report inviato a ${data.destinatari.join(', ')}`)
    } catch (err: any) {
      alert('Errore: ' + err.message)
    }
    setInvioReport(false)
  }

  async function cambiaStato(o: Operaio) {
    const azione = o.attivo ? 'disattiva' : 'riattiva'
    if (!confirm(`${o.attivo ? 'Disattivare' : 'Riattivare'} ${o.nome} ${o.cognome}?`)) return
    try {
      await chiamaApi({ azione, user_id: o.id })
      fetchOperai()
    } catch (err: any) {
      alert('Errore: ' + err.message)
    }
  }

  return (
    <div className="min-h-screen bg-boero/15">
      <header className="bg-white shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center">
          <img src={logo} alt="GLG Costruzioni" className="h-10 w-auto" />
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <button
          onClick={() => navigate('/admin')}
          className="font-logo text-sm text-gray-500 hover:text-accent-red inline-flex items-center gap-1 mb-6"
        >
          <ArrowLeft className="size-4" /> Torna ai cantieri
        </button>

        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="font-logo text-3xl text-stone-700 mb-1">Operai</h1>
            <p className="font-logo text-gray-500">Accessi all'app ore</p>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              onClick={reportProva}
              disabled={invioReport}
              title="Invia a te il report della settimana scorsa"
              className="font-logo border border-gray-300 hover:border-accent-red text-stone-700 px-4 py-2 rounded-lg transition-colors inline-flex items-center gap-2 text-sm disabled:opacity-60"
            >
              <Mail className="size-4" /> {invioReport ? 'Invio...' : 'Report di prova'}
            </button>
            <button
              onClick={() => setShowForm(!showForm)}
              className="font-logo bg-accent-red hover:bg-stone-800 text-white px-4 py-2 rounded-lg transition-colors inline-flex items-center gap-2 text-sm"
            >
              <Plus className="size-4" /> Nuovo operaio
            </button>
          </div>
        </div>

        {credenziali && (
          <div className="bg-amber-50 border border-amber-300 rounded-lg p-6 mb-8 font-logo">
            <p className="text-stone-700 mb-3">
              Comunica queste credenziali all'operaio. La password <b>non verrà più mostrata</b>:
              al primo accesso gli verrà chiesto di sceglierne una nuova.
            </p>
            <p className="text-lg">Nome utente: <b>{credenziali.username}</b></p>
            <p className="text-lg">Password provvisoria: <b className="tracking-wider">{credenziali.password}</b></p>
            <button
              onClick={() => setCredenziali(null)}
              className="mt-4 text-sm text-gray-600 border border-gray-300 bg-white px-4 py-2 rounded-lg hover:border-stone-800"
            >
              Fatto, nascondi
            </button>
          </div>
        )}

        {showForm && (
          <form onSubmit={creaOperaio} className="bg-white rounded-lg shadow-sm p-6 mb-8">
            <h2 className="font-logo text-lg text-stone-700 mb-4">Nuovo operaio</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Nome *</label>
                <input required maxLength={60} value={nome} onChange={e => setNome(e.target.value)} className={inputClass} />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Cognome *</label>
                <input required maxLength={60} value={cognome} onChange={e => setCognome(e.target.value)} className={inputClass} />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Nome utente *</label>
                <input
                  required
                  maxLength={40}
                  pattern="[a-z0-9]+([._\-][a-z0-9]+)*"
                  title="Solo lettere minuscole e numeri, separati da punto (es. mario.rossi)"
                  value={username}
                  onChange={e => { setUsername(e.target.value.toLowerCase()); setUsernameToccato(true) }}
                  className={inputClass}
                />
              </div>
            </div>
            <div className="flex gap-3 mt-4">
              <button
                type="submit"
                disabled={saving}
                className="font-logo bg-accent-red hover:bg-stone-800 disabled:opacity-60 text-white px-6 py-2 rounded-lg transition-colors text-sm"
              >
                {saving ? 'Creazione...' : 'Crea operaio'}
              </button>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="font-logo text-gray-500 hover:text-stone-800 px-6 py-2 rounded-lg border border-gray-300 transition-colors text-sm"
              >
                Annulla
              </button>
            </div>
          </form>
        )}

        {loading ? (
          <div className="text-center py-20 text-gray-400 font-logo">Caricamento...</div>
        ) : operai.length === 0 ? (
          <div className="text-center py-20 bg-white rounded-lg shadow-sm">
            <HardHat className="size-16 text-gray-300 mx-auto mb-4" />
            <p className="font-logo text-gray-400">Nessun operaio ancora</p>
          </div>
        ) : (
          <div className="bg-white rounded-lg shadow-sm divide-y">
            {operai.map(o => (
              <div key={o.id} className="flex flex-wrap items-center justify-between gap-3 p-4 font-logo">
                <div>
                  <p className={o.attivo ? 'text-stone-700' : 'text-gray-400 line-through'}>
                    {o.cognome} {o.nome}
                  </p>
                  <p className="text-sm text-gray-500">
                    {o.username}{!o.attivo && ' · disattivato'}
                  </p>
                </div>
                <div className="flex gap-2">
                  {o.attivo && (
                    <button
                      onClick={() => nuovaPassword(o)}
                      className="text-sm text-gray-600 border border-gray-300 px-3 py-1.5 rounded-lg hover:border-stone-800 inline-flex items-center gap-1"
                    >
                      <KeyRound className="size-4" /> Nuova password
                    </button>
                  )}
                  <button
                    onClick={() => cambiaStato(o)}
                    className={`text-sm border px-3 py-1.5 rounded-lg inline-flex items-center gap-1 ${
                      o.attivo
                        ? 'text-accent-red border-accent-red/40 hover:bg-accent-red hover:text-white'
                        : 'text-green-700 border-green-300 hover:bg-green-700 hover:text-white'
                    }`}
                  >
                    {o.attivo ? <><UserX className="size-4" /> Disattiva</> : <><UserCheck className="size-4" /> Riattiva</>}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  )
}
