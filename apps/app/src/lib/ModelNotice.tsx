import { AlertCircle } from 'lucide-react'

export function ModelNotice({ text, className = '' }: { text: string; className?: string }) {
  return (
    <p className={`flex items-start gap-2 text-xs leading-relaxed text-fg ${className}`} role="status">
      <AlertCircle size={14} className="mt-0.5 shrink-0 text-caution" aria-hidden />
      <span className="min-w-0 text-balance break-words">
        {text.split(/(`[^`]+`)/).map((part, i) =>
          i % 2 ? <code key={i} className="inline-block max-w-full rounded bg-wash px-1 select-all">{part.slice(1, -1)}</code> : part,
        )}
      </span>
    </p>
  )
}
