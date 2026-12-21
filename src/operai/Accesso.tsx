import { useState } from 'react'
import { supabase } from '@/lib/supabase.ts'
import logo from '@/assets/glgLogo.svg'

const DOMINIO = 'operai.glgcostruzioni.it'
const TELEFONO_UFFICIO = '039 616229'

const campo = 'w-full px-4 py-3.5 text-lg border-2 border-stone-300 rounded-xl focus:border-accent-red focus:outline-none'
const bottone = 'w-full bg-accent-red text-white text-lg font-bold py-4 rounded-xl disabled:opacity-60'

function Contenitore({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-white font-logo text-stone-700 flex flex-col justify-center px-6 py-10">
      <img src={logo} alt="GLG Costruzioni" className="h-16 w-auto mx-auto mb-8" />
      <div className="w-full max-w-sm mx-auto">{children}</div>
    </div>
  )
}

export function Login() {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [errore, setErrore] = useState('')
  const [attesa, setAttesa] = useState(false)

  async function entra(e: React.FormEvent) {
    e.preventDefault()
    setErrore('')
    setAttesa(true)
    // Operai: nome utente; ufficio: la propria email
    const accesso = username.trim().toLowerCase()
    const { error } = await supabase.auth.signInWithPassword({
      email: accesso.includes('@') ? accesso : `${accesso}@${DOMINIO}`,
      password,
    })
    if (error) {
      setErrore(navigator.onLine ? 'Nome utente o password non corretti' : 'Serve la connessione per il primo accesso')
    }
    setAttesa(false)
  }

  return (
    <Contenitore>
      <h1 className="text-2xl font-bold text-center mb-6">Registro ore</h1>
      <form onSubmit={entra} className="space-y-4">
        <div>
          <label className="block text-sm font-semibold mb-1">Nome utente <span className="font-normal text-stone-400">(ufficio: email)</span></label>
          <input
            required autoCapitalize="none" autoCorrect="off" autoComplete="username" placeholder="mario.rossi"
            value={username} onChange={(e) => setUsername(e.target.value)} className={campo}
          />
        </div>
        <div>
          <label className="block text-sm font-semibold mb-1">Password</label>
          <input
            required type="password" autoComplete="current-password"
            value={password} onChange={(e) => setPassword(e.target.value)} className={campo}
          />
        </div>
        {errore && <p className="text-accent-red font-semibold">{errore}</p>}
        <button disabled={attesa} className={bottone}>{attesa ? 'Accesso…' : 'Entra'}</button>
      </form>
      <p className="text-center text-stone-500 mt-8">
        Password dimenticata?<br />
        <a href={`tel:${TELEFONO_UFFICIO.replace(/\s/g, '')}`} className="text-accent-red font-semibold underline">
          Chiama l'ufficio: {TELEFONO_UFFICIO}
        </a>
      </p>
    </Contenitore>
  )
}

// Primo accesso: la password provvisoria data dall'ufficio va sostituita
export function NuovaPassword({ onFatto }: { onFatto: () => void }) {
  const [password, setPassword] = useState('')
  const [conferma, setConferma] = useState('')
  const [errore, setErrore] = useState('')
  const [attesa, setAttesa] = useState(false)

  async function salva(e: React.FormEvent) {
    e.preventDefault()
    if (password.length < 8) return setErrore('Almeno 8 caratteri')
    if (password !== conferma) return setErrore('Le due password non coincidono')
    setAttesa(true)
    const { error } = await supabase.auth.updateUser({ password, data: { password_set: true } })
    setAttesa(false)
    if (error) return setErrore(navigator.onLine ? 'Non riuscito, riprova' : 'Serve la connessione')
    onFatto()
  }

  return (
    <Contenitore>
      <h1 className="text-2xl font-bold text-center mb-2">Scegli la tua password</h1>
      <p className="text-center text-stone-500 mb-6">Sostituisce quella data dall'ufficio. Almeno 8 caratteri.</p>
      <form onSubmit={salva} className="space-y-4">
        <input required type="password" autoComplete="new-password" placeholder="Nuova password"
          value={password} onChange={(e) => setPassword(e.target.value)} className={campo} />
        <input required type="password" autoComplete="new-password" placeholder="Ripeti la password"
          value={conferma} onChange={(e) => setConferma(e.target.value)} className={campo} />
        {errore && <p className="text-accent-red font-semibold">{errore}</p>}
        <button disabled={attesa} className={bottone}>{attesa ? 'Salvataggio…' : 'Salva e continua'}</button>
      </form>
    </Contenitore>
  )
}
