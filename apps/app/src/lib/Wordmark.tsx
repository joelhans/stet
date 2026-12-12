import { Eye } from './Witness.js'

/** One of the four proofreader's dots wakes up under the name. */
export function Wordmark({ reading, asleep, className = '' }: { reading: boolean; asleep?: boolean; className?: string }) {
  return (
    <span className={`inline-flex flex-col items-center leading-none select-none ${className}`} aria-label={reading ? 'Stet, reading' : 'Stet'}>
      <span className="text-[21px] font-extrabold tracking-[-0.065em]" aria-hidden="true">
        stet
      </span>
      <span className="witness-signature flex items-center gap-[2px]" aria-hidden="true"
        data-state={reading ? 'reading' : asleep ? 'asleep' : 'awake'}>
        <span className="size-1 rounded-full bg-accent" />
        <Eye />
        <span className="size-1 rounded-full bg-accent" />
        <span className="size-1 rounded-full bg-accent" />
      </span>
    </span>
  )
}

/** The four dots on their own: the reader's signature wherever it speaks. */
export function Dots({ reading = false, className = '', label }: { reading?: boolean; className?: string; label?: string }) {
  return (
    <span
      className={`stet-dots flex gap-[3px] ${reading ? 'stet-dots-reading' : ''} ${className}`}
      aria-hidden={label ? undefined : true}
      role={label ? 'img' : undefined}
      aria-label={label}
    >
      {Array.from({ length: 4 }, (_, i) => (
        <span key={i} className="size-[4px] rounded-full bg-accent" style={{ animationDelay: `${i * 160}ms` }} />
      ))}
    </span>
  )
}
