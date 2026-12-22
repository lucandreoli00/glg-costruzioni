import { useEffect, useState } from 'react'
import { Bell, X } from 'lucide-react'
import { iscrivi, notificheConfigurate, notifichePossibili } from './notifiche.ts'

const RIMANDATO = 'glg-ore:notifiche-rimandate'
const PAUSA = 7 * 24 * 3600 * 1000 // chi chiude il riquadro lo rivede dopo una settimana

// Riquadro sopra il calendario: compare finché l'operaio non sceglie se ricevere i promemoria.
// Il permesso si può chiedere solo dopo un tocco.
export function AvvisoNotifiche({ online }: { online: boolean }) {
  const possibili = notifichePossibili()
  const [configurate, setConfigurate] = useState(false)
  const [permesso, setPermesso] = useState(possibili ? Notification.permission : 'denied')
  const [chiuso, setChiuso] = useState(() => Date.now() - Number(localStorage.getItem(RIMANDATO)) < PAUSA)
  const [stato, setStato] = useState<'' | 'attesa' | 'fatto' | 'errore'>('')

  // Già attive: si ripete l'iscrizione a ogni apertura, perché il telefono può cambiarla da solo
  useEffect(() => {
    if (!possibili || !online) return
    notificheConfigurate().then((si) => {
      setConfigurate(si)
      if (si && Notification.permission === 'granted') iscrivi(false).catch(() => {})
    })
  }, [possibili, online])

  async function attiva() {
    setStato('attesa')
    try {
      const p = await Notification.requestPermission()
      setPermesso(p)
      if (p !== 'granted') return setStato('')
      await iscrivi(true)
      setStato('fatto')
    } catch {
      setStato('errore')
    }
  }

  function chiudi() {
    localStorage.setItem(RIMANDATO, String(Date.now()))
    setChiuso(true)
  }

  if (!possibili || !configurate || chiuso || permesso === 'denied' || (permesso === 'granted' && !stato)) return null

  return (
    <div className="mx-4 mt-3 border border-stone-200 bg-stone-50 rounded-xl p-3">
      <div className="flex items-start gap-3">
        <Bell className="size-6 shrink-0 text-accent-red mt-0.5" />
        <p className="flex-1 text-sm">
          {stato === 'fatto' ? <><b>Promemoria attivi.</b> Ti abbiamo mandato una notifica di prova.</>
            : stato === 'errore' ? <><b>Non ha funzionato.</b> Controlla la connessione e riprova.</>
            : <><b>Vuoi un promemoria?</b> Ti avvisiamo a fine giornata se mancano le ore.</>}
        </p>
        <button aria-label="Chiudi" onClick={stato === 'fatto' ? () => setStato('') : chiudi}
          className="-m-2 p-2 text-stone-400"><X className="size-5" /></button>
      </div>
      {stato !== 'fatto' && (
        <button onClick={attiva} disabled={!online || stato === 'attesa'}
          className="w-full mt-3 border-2 border-stone-700 rounded-xl py-2.5 font-bold disabled:opacity-50">
          {stato === 'attesa' ? 'Un momento…' : stato === 'errore' ? 'Riprova' : 'Attiva i promemoria'}
        </button>
      )}
    </div>
  )
}
