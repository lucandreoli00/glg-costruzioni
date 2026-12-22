import { useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'

// Campo password con l'occhio per vedere quello che si scrive
export function CampoPassword({ className = '', ...props }: Omit<React.ComponentProps<'input'>, 'type'>) {
  const [visibile, setVisibile] = useState(false)
  return (
    <div className="relative">
      <input
        {...props}
        type={visibile ? 'text' : 'password'}
        autoCapitalize="none" autoCorrect="off" spellCheck={false}
        // Edge ha già un occhio suo: si nasconde per non averne due
        className={`${className} pr-12 [&::-ms-reveal]:hidden`}
      />
      <button
        type="button"
        onClick={() => setVisibile(!visibile)}
        aria-label={visibile ? 'Nascondi password' : 'Mostra password'}
        className="absolute inset-y-0 right-0 w-12 flex items-center justify-center text-gray-500 hover:text-stone-800"
      >
        {visibile ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
      </button>
    </div>
  )
}
