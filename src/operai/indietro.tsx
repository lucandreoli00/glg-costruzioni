import { useEffect, useRef, useState } from 'react'

// Tasto indietro del telefono.
// Ogni schermata aperta sopra la principale occupa una o più voci della cronologia: il tasto
// ne consuma una e qui si chiude la schermata più in alto. Sotto resta una voce di guardia,
// che sulla schermata principale mostra l'avviso invece di chiudere l'app.
// Chrome salta le voci aggiunte senza un tocco dell'utente: per questo si aggiungono dopo un tocco.

interface Schermata { livelli: number; chiudi: () => void }

const DURATA_AVVISO = 3000
const aperte: Schermata[] = []

// La guardia serve solo nell'app installata su Android: altrove non c'è un'app da chiudere
const guardia = /Android/i.test(navigator.userAgent) && matchMedia('(display-mode: standalone)').matches ? 1 : 0

const posizione = (): number => history.state?.indietro ?? 0

function prepara() {
  const servono = aperte.reduce((t, s) => t + s.livelli, guardia)
  for (let i = posizione() + 1; i <= servono; i++) history.pushState({ indietro: i }, '')
}

// Registra una schermata: 'chiudi' fa un passo indietro, 'livelli' è quanti passi mancano
// per uscirne (0 = non è aperta). L'ultima aperta è la prima a rispondere al tasto.
export function useIndietro(livelli: number, chiudi: () => void) {
  const rif = useRef<Schermata>({ livelli, chiudi })
  const aperta = livelli > 0

  useEffect(() => { rif.current.chiudi = chiudi })
  useEffect(() => {
    if (!aperta) return
    const s = rif.current
    aperte.push(s)
    return () => { aperte.splice(aperte.indexOf(s), 1) }
  }, [aperta])
  useEffect(() => {
    rif.current.livelli = livelli
    if (aperta) prepara()
  }, [aperta, livelli])
}

// Ascolta il tasto e, sulla schermata principale, avvisa prima di uscire
export function TastoIndietro() {
  const [avviso, setAvviso] = useState(false)

  useEffect(() => {
    let ignora = false
    let timer = 0

    const indietro = () => {
      if (ignora) { ignora = false; return }
      const s = aperte[aperte.length - 1]
      if (s) return s.chiudi()
      if (!guardia) return
      setAvviso(true)
      // Alla prima voce della cronologia il prossimo tocco del tasto chiude l'app
      if (posizione() > 0) { ignora = true; history.go(-posizione()) }
      clearTimeout(timer)
      timer = window.setTimeout(() => { setAvviso(false); prepara() }, DURATA_AVVISO)
    }
    const tocco = () => { clearTimeout(timer); setAvviso(false); prepara() }

    window.addEventListener('popstate', indietro)
    window.addEventListener('click', tocco)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('popstate', indietro)
      window.removeEventListener('click', tocco)
    }
  }, [])

  if (!avviso) return null
  return (
    <div role="status" className="fixed inset-x-0 bottom-24 z-50 flex justify-center px-4 pointer-events-none font-logo">
      <p className="bg-stone-800 text-white rounded-xl px-5 py-3 shadow-lg text-center">
        Vuoi uscire dall'app? Premi di nuovo indietro per uscire
      </p>
    </div>
  )
}
