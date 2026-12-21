import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import '@/styles/index.css'

createRoot(document.getElementById('root')!).render(<App />)

// Service worker solo in produzione: in sviluppo interferirebbe con Vite
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/app/sw.js', { scope: '/app/' })
}
