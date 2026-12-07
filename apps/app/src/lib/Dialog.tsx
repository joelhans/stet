import type { ReactNode } from 'react'

/** Scrim plus the dialog box. Children use `.field`, `Muted`, `ErrorText`, `Footer`, and `PrimaryButton`. */
export function Dialog({ title, id, onClose, children }: { title: string; id: string; onClose: () => void; children: ReactNode }) {
  return (
    <>
      <div className="fixed inset-0 z-10 bg-[rgb(20_18_14/0.35)]" role="presentation" onClick={onClose} />
      <div
        className="fixed top-1/2 left-1/2 z-20 max-h-[calc(100vh-32px)] w-[min(560px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-[10px] border border-line bg-panel px-[22px] py-5 text-[13px] shadow-[0_20px_60px_rgb(0_0_0/0.18)]"
        role="dialog"
        aria-labelledby={`${id}-title`}
      >
        <h2 id={`${id}-title`} className="mb-1.5 text-base font-bold">
          {title}
        </h2>
        {children}
      </div>
    </>
  )
}

export function Muted({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <p className={`mb-3.5 leading-normal text-muted ${className}`}>{children}</p>
}

export function ErrorText({ children }: { children: ReactNode }) {
  return <p className="mb-2.5 whitespace-pre-wrap text-warn">{children}</p>
}

export function Footer({ children }: { children: ReactNode }) {
  return <footer className="mt-4 flex items-center justify-end gap-2">{children}</footer>
}

export const primary = 'border-accent bg-accent text-white hover:border-accent'

export const code = 'rounded bg-bg px-1 text-xs'
