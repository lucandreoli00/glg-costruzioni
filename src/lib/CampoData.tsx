// Campo data. Su iPhone quello nativo ha una larghezza minima propria, che lo fa uscire dal riquadro
// (la toglie appearance-none), e da vuoto non mostra nulla: solo lì si aggiunge "gg/mm/aaaa".
export function CampoData({ value, onChange, min, className = '' }: {
  value: string | null; onChange: (v: string) => void; min?: string; className?: string
}) {
  return (
    <span className="relative block min-w-0">
      <input type="date" value={value ?? ''} min={min} onChange={(e) => onChange(e.target.value)}
        className={`block appearance-none min-w-0 max-w-full ${className}`} />
      {!value && (
        <span aria-hidden="true"
          className="hidden supports-[-webkit-touch-callout:none]:flex absolute inset-0 items-center px-4 text-base font-normal text-gray-400 pointer-events-none">
          gg/mm/aaaa
        </span>
      )}
    </span>
  )
}
