import { supabase } from '@/lib/supabase.ts'
import { VAPID_PUBBLICA } from '@/lib/vapid.ts'

// Promemoria sul telefono (notifiche push). Su iPhone esistono solo nell'app
// aggiunta alla schermata Home: in Safari 'PushManager' manca.
export const notifichePossibili = () =>
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

// Falso finché su Vercel mancano le chiavi, o se il server non risponde
export async function notificheConfigurate(): Promise<boolean> {
  try {
    const r = await fetch('/api/promemoria')
    return r.ok && (await r.json()).attive === true
  } catch {
    return false
  }
}

// Iscrive il telefono e lo comunica al server. Con conferma arriva subito una notifica di prova.
export async function iscrivi(conferma: boolean) {
  const sw = await navigator.serviceWorker.ready
  const iscrizione = await sw.pushManager.getSubscription()
    ?? await sw.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: VAPID_PUBBLICA })
  const { data } = await supabase.auth.getSession()
  const r = await fetch('/api/promemoria', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token}` },
    body: JSON.stringify({ iscrizione: iscrizione.toJSON(), conferma }),
  })
  if (!r.ok) throw new Error(`Iscrizione non riuscita (${r.status})`)
}

// All'uscita il telefono non deve più ricevere i promemoria di chi è uscito.
// Senza rete la riga resta sul server, che la toglie al primo invio rifiutato.
export async function disiscrivi() {
  try {
    const sw = await navigator.serviceWorker?.getRegistration('/app/')
    const iscrizione = await sw?.pushManager?.getSubscription()
    if (!iscrizione) return
    await iscrizione.unsubscribe()
    await supabase.from('iscrizioni_push').delete().eq('endpoint', iscrizione.endpoint)
  } catch {
    // l'uscita prosegue comunque
  }
}
