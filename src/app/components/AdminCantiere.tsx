import { useEffect, useState, useRef } from 'react'
import { useNavigate, useParams } from 'react-router'
import { supabase } from '@/lib/supabase.ts'
import { openDocumento, docPath, sanitizeFilename } from '@/lib/storage.ts'
import { useAuth } from '@/context/AuthContext.tsx'
import { ArrowLeft, LogOut, Upload, Trash2, Eye, EyeOff, Users, FileText, Image, File, UserPlus, Folder, FolderPlus, FolderUp, Pencil } from 'lucide-react'
import logo from '@/assets/glgLogo.svg'

interface Cantiere {
  id: string
  nome: string
  indirizzo: string
  stato: string
  cantieri_note: { note: string } | null
}

interface Documento {
  id: string
  nome: string
  tipo: string
  url: string
  visibile: boolean
  created_at: string
  caricato_da: string
  eliminato_da_cliente?: boolean
  cartella_id: string | null
}

interface Cartella { id: string; nome: string }

interface Cliente {
  id: string
  nome: string
  cognome: string
  azienda: string
  ruolo_cantiere: string
}

// Formati accettati: tipo in tabella e MIME per lo storage (per i DWG il browser ne invia
// di diversi, o nessuno, e lo storage li rifiuterebbe)
const FORMATI: Record<string, [tipo: string, mime: string]> = {
  pdf: ['pdf', 'application/pdf'],
  dwg: ['dwg', 'application/octet-stream'],
  jpg: ['img', 'image/jpeg'],
  jpeg: ['img', 'image/jpeg'],
  png: ['img', 'image/png'],
  webp: ['img', 'image/webp'],
  xlsx: ['excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  xls: ['excel', 'application/vnd.ms-excel'],
}
const MAX_BYTE = 20 * 1024 * 1024 // limite del bucket

const estensione = (nome: string) => nome.split('.').pop()?.toLowerCase() ?? ''

export function AdminCantiere() {
  const { id } = useParams()
  const { user, profile, isAdmin, loading: authLoading } = useAuth()
  const navigate = useNavigate()

  const [cantiere, setCantiere] = useState<Cantiere | null>(null)
  const [documenti, setDocumenti] = useState<Documento[]>([])
  const [cartelle, setCartelle] = useState<Cartella[]>([])
  const [cartellaUpload, setCartellaUpload] = useState('') // '' = senza cartella
  const [clienti, setClienti] = useState<Cliente[]>([])
  const [loading, setLoading] = useState(true)
  const [avanzamento, setAvanzamento] = useState<{ fatti: number; totale: number } | null>(null) // null = fermo
  const [showInvita, setShowInvita] = useState(false)
  const [modoInvito, setModoInvito] = useState<'esistente' | 'nuovo'>('esistente')
  const [utentiEsistenti, setUtentiEsistenti] = useState<{id: string, nome: string, cognome: string, azienda: string | null}[]>([])
  const [utenteSelezionato, setUtenteSelezionato] = useState('')
  const [emailInvito, setEmailInvito] = useState('')
  const [nomeInvito, setNomeInvito] = useState('')
  const [cognomeInvito, setCognomeInvito] = useState('')
  const [aziendaInvito, setAziendaInvito] = useState('')
  const [inviting, setInviting] = useState(false)
  const [tab, setTab] = useState<'documenti' | 'clienti' | 'log'>('documenti')
  const [log, setLog] = useState<any[]>([])
  const fileInputRef = useRef<HTMLInputElement>(null)
  const cartellaInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (authLoading) return
    if (!user) { navigate('/login'); return }
    if (!isAdmin) { navigate('/portale'); return }
    fetchAll()
  }, [user, isAdmin, authLoading, id])

  async function fetchAll() {
    const [
      { data: cant },
      { data: docs },
      { data: cu },
      { data: cart }
    ] = await Promise.all([
      supabase.from('cantieri').select('*, cantieri_note(note)').eq('id', id).single(),
      supabase.from('documenti').select('*').eq('cantiere_id', id).order('created_at', { ascending: false }),
      supabase.from('cantieri_utenti').select('*, profiles(nome, cognome, azienda)').eq('cantiere_id', id),
      supabase.from('cartelle_documenti').select('id, nome').eq('cantiere_id', id).order('nome')
    ])

    setCantiere(cant)
    setDocumenti(docs || [])
    setCartelle(cart || [])
    setClienti((cu || []).map((c: any) => ({
      id: c.user_id,
      nome: c.profiles.nome,
      cognome: c.profiles.cognome,
      azienda: c.profiles.azienda,
      ruolo_cantiere: c.ruolo_cantiere
    })))
    setLoading(false)
  }

  async function fetchLog() {
    const { data } = await supabase
      .from('log_accessi')
      .select('*, profiles(nome, cognome), documenti!inner(nome, cantiere_id)')
      .eq('documenti.cantiere_id', id)
      .order('created_at', { ascending: false })
      .limit(50)
    setLog(data || [])
  }

  // Uno o più file, oppure un'intera cartella del computer. Le cartelle qui hanno un solo
  // livello: "Progetto/Impianti/x.pdf" finisce nella cartella "Progetto / Impianti".
  async function caricaFile(e: React.ChangeEvent<HTMLInputElement>) {
    const scelti = Array.from(e.target.files ?? [])
      .filter(f => !/^(\.|~\$|thumbs\.db$|desktop\.ini$)/i.test(f.name)) // file di sistema e temporanei
    e.target.value = ''
    if (!scelti.length) return

    const idCartelle = new Map(cartelle.map(c => [c.nome, c.id]))
    const scartati: string[] = []

    for (const [i, file] of scelti.entries()) {
      setAvanzamento({ fatti: i, totale: scelti.length })
      try {
        await caricaUno(file, idCartelle)
      } catch (err: any) {
        scartati.push(`${file.webkitRelativePath || file.name}: ${err.message}`)
      }
    }

    setAvanzamento(null)
    fetchAll()
    if (scartati.length) {
      const altri = scartati.length > 15 ? `\n…e altri ${scartati.length - 15}` : ''
      alert(`Caricati ${scelti.length - scartati.length} file su ${scelti.length}. Non caricati:\n\n${scartati.slice(0, 15).join('\n')}${altri}`)
    }
  }

  async function caricaUno(file: File, idCartelle: Map<string, string>) {
    const formato = FORMATI[estensione(file.name)]
    if (!formato) throw new Error('formato non ammesso')
    if (file.size > MAX_BYTE) throw new Error('supera i 20 MB')
    const [tipo, mime] = formato

    const percorso = file.webkitRelativePath.split('/').slice(0, -1)
    const cartellaId = percorso.length
      ? await trovaOCreaCartella(percorso.join(' / ').slice(0, 60).trim(), idCartelle)
      : cartellaUpload || null

    const path = `${id}/${crypto.randomUUID()}_${sanitizeFilename(file.name)}`
    const { error: erroreFile } = await supabase.storage
      .from('documenti')
      .upload(path, new Blob([file], { type: mime }))
    if (erroreFile) throw erroreFile

    // Salva in DB (salviamo il path, non l'URL pubblico)
    const { error } = await supabase.from('documenti').insert({
      cantiere_id: id,
      nome: file.name,
      tipo,
      url: path,
      visibile: false,
      caricato_da: user!.id,
      cartella_id: cartellaId
    })
    if (error) {
      await supabase.storage.from('documenti').remove([path]) // niente file orfani
      throw error
    }
  }

  async function trovaOCreaCartella(nome: string, idCartelle: Map<string, string>) {
    const esistente = idCartelle.get(nome)
    if (esistente) return esistente
    const { data, error } = await supabase.from('cartelle_documenti')
      .insert({ cantiere_id: id, nome }).select('id').single()
    if (error) throw error
    idCartelle.set(nome, data.id)
    return data.id as string
  }

  async function toggleVisibilita(doc: Documento) {
    await supabase.from('documenti')
      .update({ visibile: !doc.visibile })
      .eq('id', doc.id)
    fetchAll()
  }

  // --- Cartelle (un livello per cantiere) ---

  async function nuovaCartella() {
    const nome = prompt('Nome della nuova cartella')?.trim()
    if (!nome) return
    const { error } = await supabase.from('cartelle_documenti').insert({ cantiere_id: id, nome })
    if (error) alert(error.code === '23505' ? 'Esiste già una cartella con questo nome' : 'Errore: ' + error.message)
    fetchAll()
  }

  async function rinominaCartella(c: Cartella) {
    const nome = prompt('Nuovo nome della cartella', c.nome)?.trim()
    if (!nome || nome === c.nome) return
    const { error } = await supabase.from('cartelle_documenti').update({ nome }).eq('id', c.id)
    if (error) alert(error.code === '23505' ? 'Esiste già una cartella con questo nome' : 'Errore: ' + error.message)
    fetchAll()
  }

  async function eliminaCartella(c: Cartella) {
    if (!confirm(`Eliminare la cartella "${c.nome}"? I documenti non vengono cancellati: restano "Senza cartella".`)) return
    await supabase.from('cartelle_documenti').delete().eq('id', c.id)
    if (cartellaUpload === c.id) setCartellaUpload('')
    fetchAll()
  }

  // Tutti i documenti che sono ora nella cartella; quelli caricati dopo partono "Solo ufficio"
  async function visibilitaCartella(c: Cartella, visibile: boolean) {
    const domanda = visibile
      ? `Rendere visibili agli operai tutti i documenti della cartella "${c.nome}"?`
      : `Riportare a "Solo ufficio" tutti i documenti della cartella "${c.nome}"?`
    if (!confirm(domanda)) return
    const { error } = await supabase.from('documenti').update({ visibile }).eq('cartella_id', c.id)
    if (error) alert('Errore: ' + error.message)
    fetchAll()
  }

  async function spostaDocumento(doc: Documento, cartellaId: string) {
    await supabase.from('documenti').update({ cartella_id: cartellaId || null }).eq('id', doc.id)
    fetchAll()
  }

  async function eliminaDocumento(doc: Documento) {
    if (!confirm(`Eliminare "${doc.nome}"?`)) return
    const path = docPath(doc.url)
    await supabase.storage.from('documenti').remove([path])
    await supabase.from('documenti').delete().eq('id', doc.id)
    fetchAll()
  }

  async function invitaCliente(e: React.FormEvent) {
  e.preventDefault()
  setInviting(true)

  try {
    const { data: { session } } = await supabase.auth.getSession()
    const res = await fetch('/api/invite', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session?.access_token ?? ''}`,
      },
      body: JSON.stringify({
        email: emailInvito,
        nome: nomeInvito,
        cognome: cognomeInvito,
        azienda: aziendaInvito,
        cantiere_id: id
      })
    })

    if (!res.ok) {
      const data = await res.json()
      throw new Error(data.error)
    }

    setShowInvita(false)
    setEmailInvito('')
    setNomeInvito('')
    setCognomeInvito('')
    setAziendaInvito('')
    fetchAll()
  } catch (err: any) {
    alert('Errore: ' + err.message)
  }
  setInviting(false)
}

  async function rimuoviCliente(clienteId: string) {
    if (!confirm('Rimuovere questo cliente dal cantiere?')) return
    await supabase.from('cantieri_utenti')
      .delete()
      .eq('cantiere_id', id)
      .eq('user_id', clienteId)
    fetchAll()
  }

  async function apriFormInvito() {
    setShowInvita(true)
    const { data } = await supabase
      .from('profiles')
      .select('id, nome, cognome, azienda')
      .eq('ruolo', 'cliente')
    const giàAssegnati = new Set(clienti.map(c => c.id))
    setUtentiEsistenti((data || []).filter(u => !giàAssegnati.has(u.id)))
  }

  async function assegnaEsistente(e: React.FormEvent) {
    e.preventDefault()
    if (!utenteSelezionato) return
    setInviting(true)
    await supabase.from('cantieri_utenti').upsert(
      { cantiere_id: id, user_id: utenteSelezionato, ruolo_cantiere: 'cliente' },
      { onConflict: 'cantiere_id,user_id' }
    )
    setShowInvita(false)
    setUtenteSelezionato('')
    setInviting(false)
    fetchAll()
  }

  function getIcona(tipo: string) {
    switch (tipo) {
      case 'img': return <Image className="size-5 text-accent-red" />
      case 'pdf': return <FileText className="size-5 text-accent-red" />
      default: return <File className="size-5 text-accent-red" />
    }
  }

  return (
    <div className="min-h-screen bg-boero/15">

      {/* Header */}
      <header className="bg-white shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <img src={logo} alt="GLG Costruzioni" className="h-10 w-auto shrink-0" />
          <div className="flex items-center gap-4 min-w-0">
            <span className="font-logo text-sm text-gray-600 truncate">
              {profile?.nome} {profile?.cognome}
            </span>
            <button
              onClick={() => supabase.auth.signOut().then(() => navigate('/login'))}
              className="font-logo text-sm text-gray-500 hover:text-accent-red transition-colors inline-flex items-center gap-1 shrink-0"
            >
              <LogOut className="size-4" />
              Esci
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">

        {/* Back + titolo */}
        <button
          onClick={() => navigate('/admin')}
          className="font-logo text-sm text-gray-500 hover:text-accent-red transition-colors inline-flex items-center gap-1 mb-6"
        >
          <ArrowLeft className="size-4" />
          Tutti i cantieri
        </button>

        {loading ? (
          <div className="text-center py-20 text-gray-400 font-logo">Caricamento...</div>
        ) : (
          <>
            {/* Info cantiere */}
            <div className="bg-white rounded-lg shadow-sm p-6 mb-6">
              <div className="flex flex-col items-start sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0 max-w-full break-words">
                  <h1 className="font-logo text-3xl text-stone-700 mb-1">{cantiere?.nome}</h1>
                  <p className="font-logo text-gray-500">{cantiere?.indirizzo}</p>
                  {cantiere?.cantieri_note?.note && (
                    <p className="font-logo text-sm text-amber-700 bg-amber-50 px-3 py-1 rounded mt-2">
                      Note: {cantiere.cantieri_note.note}
                    </p>
                  )}
                </div>
                <span className={`font-logo text-sm px-3 py-1 rounded-full ${
                  cantiere?.stato === 'attivo' ? 'bg-green-100 text-green-700'
                  : cantiere?.stato === 'completato' ? 'bg-gray-100 text-gray-600'
                  : 'bg-amber-100 text-amber-700'
                }`}>
                  {cantiere?.stato}
                </span>
              </div>
            </div>

            {/* Tabs */}
            <div className="flex flex-wrap gap-2 mb-6">
              {(['documenti', 'clienti', 'log'] as const).map(t => (
                <button
                  key={t}
                  onClick={() => { setTab(t); if (t === 'log') fetchLog() }}
                  className={`font-logo text-sm px-4 py-2 rounded-lg transition-colors capitalize ${
                    tab === t
                      ? 'bg-accent-red text-white'
                      : 'bg-white text-gray-600 hover:text-accent-red border border-gray-200'
                  }`}
                >
                  {t === 'documenti' ? `Documenti (${documenti.length})`
                    : t === 'clienti' ? `Clienti (${clienti.length})`
                    : 'Log Accessi'}
                </button>
              ))}
            </div>

            {/* TAB DOCUMENTI */}
            {tab === 'documenti' && (
              <div>
                {/* Upload */}
                <div className="bg-white rounded-lg shadow-sm p-6 mb-6">
                  <h2 className="font-logo text-lg text-stone-700 mb-4">Carica Documenti</h2>
                  <button
                    type="button"
                    disabled={!!avanzamento}
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full border-2 border-dashed border-gray-300 rounded-lg p-8 text-center cursor-pointer hover:border-accent-red transition-colors disabled:cursor-wait"
                  >
                    <Upload className="size-8 text-gray-400 mx-auto mb-2" />
                    <p className="font-logo text-gray-500 text-sm">
                      {avanzamento
                        ? `Caricamento ${avanzamento.fatti + 1} di ${avanzamento.totale}: non chiudere la pagina`
                        : 'Clicca per selezionare uno o più file'}
                    </p>
                    <p className="font-logo text-gray-400 text-xs mt-1">
                      PDF, DWG, immagini, Excel · massimo 20 MB l'uno
                    </p>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    className="hidden"
                    onChange={caricaFile}
                    accept={Object.keys(FORMATI).map(e => `.${e}`).join(',')}
                  />
                  <input
                    ref={cartellaInputRef}
                    type="file"
                    className="hidden"
                    onChange={caricaFile}
                    {...{ webkitdirectory: '' }}
                  />
                  <div className="flex flex-wrap items-center gap-2 mt-4 font-logo text-sm">
                    <label className="text-gray-500">Carica in:</label>
                    <select value={cartellaUpload} onChange={e => setCartellaUpload(e.target.value)}
                      className="border border-gray-300 rounded-lg px-2 py-1 max-w-full">
                      <option value="">Senza cartella</option>
                      {cartelle.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
                    </select>
                    <button onClick={() => cartellaInputRef.current?.click()} disabled={!!avanzamento}
                      title="Crea qui le cartelle con gli stessi nomi e ci carica i file"
                      className="inline-flex items-center gap-1 text-accent-red hover:text-stone-800 disabled:opacity-60 sm:ml-auto">
                      <FolderUp className="size-4" /> Carica cartella intera
                    </button>
                    <button onClick={nuovaCartella}
                      className="inline-flex items-center gap-1 text-accent-red hover:text-stone-800">
                      <FolderPlus className="size-4" /> Nuova cartella
                    </button>
                  </div>
                </div>

                {/* Lista documenti */}
                {documenti.length === 0 && cartelle.length === 0 ? (
                  <div className="text-center py-12 bg-white rounded-lg shadow-sm">
                    <FileText className="size-12 text-gray-300 mx-auto mb-3" />
                    <p className="font-logo text-gray-400">Nessun documento caricato</p>
                  </div>
                ) : (
                  <div className="space-y-4">
                  {[...cartelle, null].map(cart => {
                    // Senza cartella: anche se la cartella non risulta (es. campo assente)
                    const docs = documenti.filter(d => cart
                      ? d.cartella_id === cart.id
                      : !cartelle.some(c => c.id === d.cartella_id))
                    if (!cart && !docs.length) return null
                    return (
                  <div key={cart?.id ?? 'nessuna'} className="bg-white rounded-lg shadow-sm">
                    {cartelle.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-gray-100 bg-gray-50 rounded-t-lg">
                        <Folder className="size-4 text-gray-400" />
                        <span className="font-logo text-sm font-medium text-stone-700 flex-1 min-w-0 break-words">
                          {cart?.nome ?? 'Senza cartella'} <span className="text-gray-400">({docs.length})</span>
                        </span>
                        {cart && (
                          <>
                            {docs.some(d => !d.visibile) && (
                              <button onClick={() => visibilitaCartella(cart, true)}
                                className="font-logo text-xs px-3 py-1 rounded-full transition-colors inline-flex items-center gap-1 bg-green-100 text-green-700 hover:bg-green-200">
                                <Eye className="size-3" /> Rendi tutto visibile agli operai
                              </button>
                            )}
                            {docs.some(d => d.visibile) && (
                              <button onClick={() => visibilitaCartella(cart, false)}
                                className="font-logo text-xs px-3 py-1 rounded-full transition-colors inline-flex items-center gap-1 bg-gray-100 text-gray-500 hover:bg-gray-200">
                                <EyeOff className="size-3" /> Tutto solo ufficio
                              </button>
                            )}
                            <button onClick={() => rinominaCartella(cart)} title="Rinomina"
                              className="text-gray-400 hover:text-accent-red p-1"><Pencil className="size-4" /></button>
                            <button onClick={() => eliminaCartella(cart)} title="Elimina cartella"
                              className="text-gray-400 hover:text-red-500 p-1"><Trash2 className="size-4" /></button>
                          </>
                        )}
                      </div>
                    )}
                  <div className="divide-y divide-gray-100">
                    {docs.length === 0 && <p className="font-logo text-sm text-gray-400 p-4">Cartella vuota</p>}
                    {docs.map(doc => {
                      const daCliente = clienti.some(c => c.id === doc.caricato_da)
                      return (
                      <div key={doc.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4">
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="shrink-0">{getIcona(doc.tipo)}</span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <p className="font-logo text-sm font-medium text-stone-700 min-w-0 break-words">{doc.nome}</p>
                              {daCliente && (
                                <span className="font-logo text-xs px-2 py-0.5 rounded-full bg-blue-100 text-blue-700">
                                  cliente
                                </span>
                              )}
                              {doc.eliminato_da_cliente && (
                                <span className="font-logo text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-700">
                                  rimosso dal cliente
                                </span>
                              )}
                            </div>
                            <p className="font-logo text-xs text-gray-400">
                              {new Date(doc.created_at).toLocaleDateString('it-IT')} · {doc.tipo.toUpperCase()}
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                          {cartelle.length > 0 && (
                            <select value={doc.cartella_id ?? ''} onChange={e => spostaDocumento(doc, e.target.value)}
                              title="Sposta in cartella"
                              className="font-logo text-xs border border-gray-200 rounded-lg px-1 py-1 max-w-24 sm:max-w-32">
                              <option value="">Senza cartella</option>
                              {cartelle.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
                            </select>
                          )}
                          <button
                            onClick={() => toggleVisibilita(doc)}
                            className={`font-logo text-xs px-3 py-1 rounded-full transition-colors inline-flex items-center gap-1 ${
                              doc.visibile
                                ? 'bg-green-100 text-green-700 hover:bg-green-200'
                                : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                            }`}
                          >
                            {doc.visibile ? <><Eye className="size-3" /> Visibile agli operai</> : <><EyeOff className="size-3" /> Solo ufficio</>}
                          </button>
                            <button
                             onClick={() => openDocumento(doc.id).catch((e: any) => alert(e.message))}
                                className="text-gray-400 hover:text-accent-red transition-colors p-1"
                            >
                            <Eye className="size-4" />
                            </button>
                          <button
                            onClick={() => eliminaDocumento(doc)}
                            className="text-gray-400 hover:text-red-500 transition-colors p-1"
                          >
                            <Trash2 className="size-4" />
                          </button>
                        </div>
                      </div>
                    )})}
                  </div>
                  </div>
                    )
                  })}
                  </div>
                )}
              </div>
            )}

            {/* TAB CLIENTI */}
            {tab === 'clienti' && (
              <div>
                <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
                  <h2 className="font-logo text-lg text-stone-700">Clienti assegnati</h2>
                  <button
                    onClick={() => showInvita ? setShowInvita(false) : apriFormInvito()}
                    className="font-logo bg-accent-red hover:bg-stone-800 text-white px-4 py-2 rounded-lg transition-colors inline-flex items-center gap-2 text-sm"
                  >
                    <UserPlus className="size-4" />
                    Aggiungi Cliente
                  </button>
                </div>

                {/* Form invito */}
                {showInvita && (
                  <div className="bg-white rounded-lg shadow-sm p-6 mb-6">
                    {/* Toggle modo */}
                    <div className="flex flex-wrap gap-2 mb-5">
                      {(['esistente', 'nuovo'] as const).map(modo => (
                        <button
                          key={modo}
                          type="button"
                          onClick={() => setModoInvito(modo)}
                          className={`font-logo text-sm px-4 py-1.5 rounded-lg border transition-colors ${
                            modoInvito === modo
                              ? 'bg-accent-red text-white border-accent-red'
                              : 'text-gray-600 border-gray-300 hover:border-accent-red'
                          }`}
                        >
                          {modo === 'esistente' ? 'Utente esistente' : 'Nuovo cliente'}
                        </button>
                      ))}
                    </div>

                    {/* Seleziona esistente */}
                    {modoInvito === 'esistente' && (
                      <form onSubmit={assegnaEsistente}>
                        {utentiEsistenti.length === 0 ? (
                          <p className="font-logo text-sm text-gray-400 py-2">
                            Nessun utente disponibile da aggiungere.
                          </p>
                        ) : (
                          <div className="mb-4">
                            <label className="block text-sm font-medium text-gray-700 mb-1">Seleziona utente</label>
                            <select
                              required
                              value={utenteSelezionato}
                              onChange={e => setUtenteSelezionato(e.target.value)}
                              className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-accent-red focus:border-transparent font-logo"
                            >
                              <option value="">— Seleziona —</option>
                              {utentiEsistenti.map(u => (
                                <option key={u.id} value={u.id}>
                                  {u.nome} {u.cognome}{u.azienda ? ` — ${u.azienda}` : ''}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                        <div className="flex gap-3">
                          <button
                            type="submit"
                            disabled={inviting || !utenteSelezionato}
                            className="font-logo bg-accent-red hover:bg-stone-800 disabled:opacity-60 text-white px-6 py-2 rounded-lg transition-colors text-sm"
                          >
                            {inviting ? 'Salvataggio...' : 'Aggiungi al cantiere'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowInvita(false)}
                            className="font-logo text-gray-500 hover:text-stone-800 px-6 py-2 rounded-lg border border-gray-300 transition-colors text-sm"
                          >
                            Annulla
                          </button>
                        </div>
                      </form>
                    )}

                    {/* Nuovo cliente */}
                    {modoInvito === 'nuovo' && (
                      <form onSubmit={invitaCliente}>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">Email *</label>
                            <input
                              type="email"
                              required
                              value={emailInvito}
                              onChange={e => setEmailInvito(e.target.value)}
                              className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-accent-red focus:border-transparent font-logo"
                            />
                          </div>
                          <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">Azienda</label>
                            <input
                              type="text"
                              value={aziendaInvito}
                              onChange={e => setAziendaInvito(e.target.value)}
                              className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-accent-red focus:border-transparent font-logo"
                            />
                          </div>
                          <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">Nome *</label>
                            <input
                              type="text"
                              required
                              value={nomeInvito}
                              onChange={e => setNomeInvito(e.target.value)}
                              className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-accent-red focus:border-transparent font-logo"
                            />
                          </div>
                          <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">Cognome *</label>
                            <input
                              type="text"
                              required
                              value={cognomeInvito}
                              onChange={e => setCognomeInvito(e.target.value)}
                              className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-accent-red focus:border-transparent font-logo"
                            />
                          </div>
                        </div>
                        <div className="flex gap-3 mt-4">
                          <button
                            type="submit"
                            disabled={inviting}
                            className="font-logo bg-accent-red hover:bg-stone-800 disabled:opacity-60 text-white px-6 py-2 rounded-lg transition-colors text-sm"
                          >
                            {inviting ? 'Invio in corso...' : 'Invia Invito'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowInvita(false)}
                            className="font-logo text-gray-500 hover:text-stone-800 px-6 py-2 rounded-lg border border-gray-300 transition-colors text-sm"
                          >
                            Annulla
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}

                {/* Lista clienti */}
                {clienti.length === 0 ? (
                  <div className="text-center py-12 bg-white rounded-lg shadow-sm">
                    <Users className="size-12 text-gray-300 mx-auto mb-3" />
                    <p className="font-logo text-gray-400">Nessun cliente assegnato</p>
                  </div>
                ) : (
                  <div className="bg-white rounded-lg shadow-sm divide-y divide-gray-100">
                    {clienti.map(cliente => (
                      <div key={cliente.id} className="flex items-center justify-between gap-3 p-4">
                        <div className="min-w-0 break-words">
                          <p className="font-logo text-sm font-medium text-stone-700">
                            {cliente.nome} {cliente.cognome}
                          </p>
                          <p className="font-logo text-xs text-gray-400">
                            {cliente.azienda || 'Nessuna azienda'} · {cliente.ruolo_cantiere}
                          </p>
                        </div>
                        <button
                          onClick={() => rimuoviCliente(cliente.id)}
                          className="text-gray-400 hover:text-red-500 transition-colors p-1"
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB LOG */}
            {tab === 'log' && (
              <div className="bg-white rounded-lg shadow-sm divide-y divide-gray-100">
                {log.length === 0 ? (
                  <div className="text-center py-12">
                    <p className="font-logo text-gray-400">Nessun accesso registrato</p>
                  </div>
                ) : (
                  log.map(entry => (
                    <div key={entry.id} className="flex items-center justify-between gap-3 p-4">
                      <div className="min-w-0 break-words">
                        <p className="font-logo text-sm font-medium text-stone-700">
                          {entry.profiles?.nome} {entry.profiles?.cognome}
                        </p>
                        <p className="font-logo text-xs text-gray-400">
                          {entry.documenti?.nome}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <span className={`font-logo text-xs px-2 py-1 rounded-full ${
                          entry.azione === 'scarica'
                            ? 'bg-blue-100 text-blue-700'
                            : 'bg-gray-100 text-gray-600'
                        }`}>
                          {entry.azione}
                        </span>
                        <p className="font-logo text-xs text-gray-400 mt-1">
                          {new Date(entry.created_at).toLocaleString('it-IT')}
                        </p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  )
}