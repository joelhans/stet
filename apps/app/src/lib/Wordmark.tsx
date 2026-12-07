/**
 * The name with the proofreader's mark under it: a row of dots that says
 * "let it stand". While the reader is working the dots fill in one after
 * another, so the logo is also the app's only progress indicator.
 */
export function Wordmark({ reading, className = '' }: { reading: boolean; className?: string }) {
  return (
    <span className={`inline-flex flex-col items-center leading-none select-none ${className}`} aria-label={reading ? 'Stet, reading' : 'Stet'}>
      <span className="text-[19px] font-semibold tracking-[-0.01em]" aria-hidden="true">
        stet
      </span>
      <Dots reading={reading} className="mt-[3px]" />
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
