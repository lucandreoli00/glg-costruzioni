import { useCallback, useEffect, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { Building2, Clock, LogOut, WifiOff } from 'lucide-react'
import { supabase } from '@/lib/supabase.ts'
import { Login, NuovaPassword } from './Accesso.tsx'
import { AvvisoNotifiche } from './AvvisoNotifiche.tsx'
import { Calendario } from './Calendario.tsx'
import { Cantieri } from './Cantieri.tsx'
import { Giornata } from './Giornata.tsx'
import { GiornoChiuso } from './GiornoChiuso.tsx'
import { Ufficio } from './Ufficio.tsx'
import {
  applica, cancellaLocale, DATI_VUOTI, invia, leggiLocale, registraEsiti, scarica, scarta, scriviLocale,
  ULTIMO_UTENTE, type ChiusuraAziendale, type Dati, type Riga,
} from './dati.ts'
import { chiusura, iso, oggi } from './date.ts'
import { useIndietro } from './indietro.tsx'
import { disiscrivi } from './notifiche.ts'

// Si scarica dal primo giorno del mese precedente (o da quello visualizzato, se più vecchio)
function dalGiorno(mese: string) {
  const d = new Date()
  const scorso = iso(new Date(d.getFullYear(), d.getMonth() - 1, 1))
  return `${mese}-01` < scorso ? `${mese}-01` : scorso
}

function useOnline() {
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const su = () => setOnline(true), giu = () => setOnline(false)
    window.addEventListener('online', su)
    window.addEventListener('offline', giu)
    return () => { window.removeEventListener('online', su); window.removeEventListener('offline', giu) }
  }, [])
  return online
}

export function App() {
  const online = useOnline()
  const [sessione, setSessione] = useState<Session | null | undefined>(undefined)
  const [dati, setDati] = useState<Dati>(DATI_VUOTI)
  const rif = useRef(dati)
  const inCorso = useRef(false)
  const [tab, setTab] = useState<'ore' | 'cantieri'>('ore')
  const [mese, setMese] = useState(oggi().slice(0, 7))
  const [giorno, setGiorno] = useState<string | null>(null)
  const [lavorato, setLavorato] = useState<string | null>(null) // sabato aperto con "Ho lavorato lo stesso"
  useIndietro(tab === 'cantieri' ? 1 : 0, () => setTab('ore'))

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSessione(data.session))
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, s) => setSessione(s))
    return () => subscription.unsubscribe()
  }, [])

  // Senza rete la sessione scaduta non si può rinnovare: si apre comunque l'ultimo utente
  const uid = sessione?.user.id ?? (sessione === null && !online ? localStorage.getItem(ULTIMO_UTENTE) : null)

  const salvaStato = useCallback((d: Dati) => {
    rif.current = d
    setDati(d)
    if (uid) scriviLocale(uid, d)
  }, [uid])

  const sincronizza = useCallback(async () => {
    if (!uid || !sessione || inCorso.current) return
    inCorso.current = true
    try {
      if (rif.current.coda.length) salvaStato(registraEsiti(rif.current, await invia(rif.current.coda)))
      salvaStato(await scarica(uid, dalGiorno(mese), rif.current))
    } catch {
      // senza rete: resta la copia sul telefono
    } finally {
      inCorso.current = false
    }
  }, [uid, sessione, mese, salvaStato])

  useEffect(() => {
    if (!uid) return
    rif.current = leggiLocale(uid)
    setDati(rif.current)
  }, [uid])

  useEffect(() => { sincronizza() }, [sincronizza, online])

  useEffect(() => {
    const visibile = () => document.visibilityState === 'visible' && sincronizza()
    document.addEventListener('visibilitychange', visibile)
    return () => document.removeEventListener('visibilitychange', visibile)
  }, [sincronizza])

  const cambiaChiusure = useCallback((chiusureAziendali: ChiusuraAziendale[]) =>
    salvaStato({ ...rif.current, chiusureAziendali }), [salvaStato])

  async function esci() {
    const daInviare = rif.current.coda.some((g) => !g.errore)
    if (daInviare && !confirm('Ci sono ore non ancora inviate all\'ufficio: uscendo andranno perse. Uscire lo stesso?')) return
    if (!daInviare && !confirm('Vuoi uscire?')) return
    await disiscrivi()
    await supabase.auth.signOut({ scope: 'local' })
    if (uid) cancellaLocale(uid)
    rif.current = DATI_VUOTI
    setDati(DATI_VUOTI)
    setGiorno(null)
  }

  function salvaGiornata(righe: Riga[], assente: boolean) {
    if (!giorno) return
    salvaStato(applica(rif.current, { data: giorno, righe, assente }))
    setGiorno(null)
    sincronizza()
  }

  function scartaGiornata() {
    if (!giorno) return
    salvaStato(scarta(rif.current, giorno))
    setGiorno(null)
    sincronizza()
  }

  // --- Schermate di accesso ---

  if (sessione === undefined) return null
  if (!uid) return <Login />
  if (sessione?.user.user_metadata?.password_set === false) {
    // updateUser aggiorna la sessione (evento USER_UPDATED): l'app prosegue da sola
    return <NuovaPassword onFatto={() => supabase.auth.refreshSession()} />
  }

  const p = dati.profilo
  if (p?.ruolo === 'admin') return <Ufficio dati={dati} onChiusure={cambiaChiusure} onEsci={esci} />
  if (p && (p.ruolo !== 'operaio' || !p.attivo)) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center p-8 text-center font-logo text-stone-700">
        <p className="text-xl font-bold mb-2">{p.ruolo !== 'operaio' ? 'App riservata agli operai' : 'Account disattivato'}</p>
        <p className="text-stone-500 mb-6">Per informazioni chiama l'ufficio.</p>
        <button onClick={esci} className="border-2 border-stone-700 rounded-xl px-6 py-3 font-bold">Esci</button>
      </div>
    )
  }

  // Un sabato con ore già inserite si riapre come una giornata normale
  const chiusa = giorno ? chiusura(giorno, dati.chiusureAziendali) : null
  const sabatoAperto = !!chiusa?.sabato
    && (lavorato === giorno || dati.righe.some((r) => r.data === giorno))

  // --- App ---

  return (
    <div className="h-dvh flex flex-col bg-white font-logo text-stone-700">
      {!giorno && (
        <header className="flex items-center justify-between px-4 pt-[max(env(safe-area-inset-top),12px)] pb-2 border-b border-stone-100">
          <span className="text-xl font-bold">{tab === 'ore' ? 'Le mie ore' : 'Cantieri'}</span>
          <button onClick={esci} className="text-sm text-stone-500 inline-flex items-center gap-1 py-2">
            {p ? `${p.nome} ${p.cognome[0]}.` : ''} <LogOut className="size-4" />
          </button>
        </header>
      )}
      {!online && (
        <p className="bg-amber-50 text-amber-800 text-sm px-4 py-2 flex items-center gap-2">
          <WifiOff className="size-4 shrink-0" /> Senza rete: le ore restano sul telefono e partono appena torna la connessione.
        </p>
      )}

      <main className={`flex-1 overflow-y-auto ${giorno ? 'pt-[env(safe-area-inset-top)]' : ''}`}>
        {giorno && chiusa && !sabatoAperto ? (
          <GiornoChiuso
            data={giorno}
            dati={dati}
            onLavorato={() => setLavorato(giorno)}
            onScarta={scartaGiornata}
            onChiudi={() => setGiorno(null)}
          />
        ) : giorno ? (
          <Giornata
            key={giorno}
            data={giorno}
            dati={dati}
            onSalva={salvaGiornata}
            onScarta={scartaGiornata}
            onChiudi={() => setGiorno(null)}
          />
        ) : tab === 'ore' ? (
          <>
            {sessione && p && <AvvisoNotifiche online={online} />}
            <Calendario dati={dati} mese={mese} onMese={setMese} onApri={(s) => { setLavorato(null); setGiorno(s) }} />
          </>
        ) : (
          <Cantieri cantieri={dati.cantieri} />
        )}
      </main>

      {!giorno && (
        <nav className="flex border-t border-stone-200 pb-[env(safe-area-inset-bottom)]">
          {([['ore', 'Ore', Clock], ['cantieri', 'Cantieri', Building2]] as const).map(([id, nome, Icona]) => (
            <button key={id} onClick={() => setTab(id)}
              className={`flex-1 flex flex-col items-center gap-0.5 py-3 text-sm font-semibold ${
                tab === id ? 'text-accent-red' : 'text-stone-400'}`}>
              <Icona className="size-6" />{nome}
            </button>
          ))}
        </nav>
      )}
    </div>
  )
}
