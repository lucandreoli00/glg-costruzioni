import { supabase } from './supabase'

const DOMINIO_OPERAI = 'operai.glgcostruzioni.it'

// Accesso con email o nome utente (es. mario.rossi), uguale per sito e app ore.
// Restituisce l'id dell'utente entrato.
export async function accedi(accesso: string, password: string) {
  const chi = accesso.trim().toLowerCase()

  // Gli operai hanno come email nomeutente@dominio interno: si entra direttamente
  const { data, error } = await supabase.auth.signInWithPassword({
    email: chi.includes('@') ? chi : `${chi}@${DOMINIO_OPERAI}`,
    password,
  })
  if (!error) return data.user.id
  if (chi.includes('@') || error.code !== 'invalid_credentials') throw error

  // Admin e clienti hanno un'email vera: la trova il server a partire dal nome utente
  const res = await fetch('/api/accesso', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: chi, password }),
  })
  if (!res.ok) throw error
  const { data: sessione, error: erroreSessione } = await supabase.auth.setSession(await res.json())
  if (erroreSessione) throw erroreSessione
  return sessione.user!.id
}
