import { useEffect, useState } from 'react'
import { Check, CircleAlert, Copy, FileText, FolderOpen, GitPullRequest, RotateCcw, Sparkles } from 'lucide-react'
import { checkLogin, LOGIN_COMMAND, PROVIDERS, type CliLogin, type ProviderId } from '@stet/ai'
import { platform } from '../platform/index.js'
import { Wordmark } from './Wordmark.js'
import { Witness } from './Witness.js'
import type { Quartet } from './quartet.js'
import { code, primary } from './Dialog.js'

export interface WelcomeProps {
  quartet: Quartet
  provider: ProviderId
  /** Use this CLI for reading; saved like a choice in Settings. */
  onPick: (provider: ProviderId) => void
  onSample: () => void
  onOpen: () => void
  onOpenPr?: () => void
  /** A blank draft, in place of whatever is open. */
  onBlank: () => void
  onClose: () => void
}

/**
 * The first screen on a first launch: what Stet is in a line, whether the
 * `claude` or `codex` it runs is installed and signed in (with the one
 * command that fixes each), and ways to start a draft. No model call.
 */
export function Welcome({ quartet, provider, onPick, onSample, onOpen, onOpenPr, onBlank, onClose }: WelcomeProps) {
  const [logins, setLogins] = useState<Partial<Record<ProviderId, CliLogin>>>({})
  const [checking, setChecking] = useState(false)

  async function check() {
    const runner = platform.commands
    if (!runner) return
    setChecking(true)
    const found = await Promise.all(PROVIDERS.map(async (p) => [p.id, await checkLogin(runner, p.program).catch(() => null)] as const))
    setLogins(Object.fromEntries(found.filter(([, l]) => l !== null)))
    setChecking(false)
  }
  useEffect(() => void check(), [])

  // Once the chosen CLI is missing and the other one works, choose the one that works.
  useEffect(() => {
    const ready = (id: ProviderId) => logins[id]?.version && logins[id]?.signedIn !== false
    const other = PROVIDERS.find((p) => p.id !== provider)!.id
    if (logins[provider] && !ready(provider) && ready(other)) onPick(other)
  }, [logins])

  return (
    <div className="fixed inset-0 z-20 overflow-y-auto bg-bg text-[13px]" role="dialog" aria-modal="true" aria-labelledby="welcome-title" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className="mx-auto grid min-h-full w-full max-w-[1120px] content-center gap-10 px-[5vw] py-10 lg:grid-cols-2 lg:gap-20">
        <div>
        <Wordmark reading={false} className="brand" />
        <h1 id="welcome-title" className="mt-8 mb-5 text-[clamp(32px,4vw,58px)] leading-[1.04] font-extrabold tracking-[-0.055em] text-balance">
          A second pair of eyes. <span className="text-accent-deep">Or two.</span>
        </h1>
        <p className="m-0 max-w-md text-[17px] leading-relaxed">
          Stet reads your draft, asks questions, and leaves notes beside the lines. Every word in the draft is yours.
        </p>
        </div>
        <div>
        <div className="w-52"><Witness quartet={quartet} busy={checking} /></div>
        <section className="mt-7" aria-labelledby="welcome-model">
          <div className="mb-2 flex items-baseline gap-2">
            <h2 id="welcome-model" className="m-0 flex-1 text-[14px]">
              Stet reads with the CLI you already use
            </h2>
            {platform.commands && (
              <button className="border-transparent bg-transparent text-muted hover:border-line" onClick={() => void check()} disabled={checking}>
                <RotateCcw size={12} strokeWidth={2} className={`mr-1 inline align-[-1px] ${checking ? 'animate-spin [animation-direction:reverse]' : ''}`} aria-hidden />
                Check again
              </button>
            )}
          </div>
          <p className="mt-0 mb-3 leading-normal text-muted">It runs on your Claude or ChatGPT plan. Stet never sees a key or a token.</p>
          <div className="grid gap-1.5" role="radiogroup" aria-label="Provider">
            {PROVIDERS.map((p) => (
              <ProviderRow key={p.id} label={p.label} program={p.program} helpURL={p.helpURL} login={logins[p.id]} chosen={provider === p.id} onPick={() => onPick(p.id)} />
            ))}
          </div>
          <p className="mt-2 mb-0 text-[12px] leading-normal text-muted">Without one, Stet still runs its offline checks: long sentences and long paragraphs.</p>
        </section>

        <section className="mt-9 grid gap-2" aria-label="Start">
          <button className={`${primary} flex items-center justify-center gap-2 py-2.5 text-[14px]`} onClick={onSample}>
            <Sparkles size={15} strokeWidth={2} aria-hidden />
            Try it on a sample draft
          </button>
          <div className="grid grid-cols-2 gap-2">
            <button className="flex items-center justify-center gap-2 py-2" onClick={onOpen}>
              <FolderOpen size={14} strokeWidth={2} aria-hidden />
              Open a draft…
            </button>
            {onOpenPr && (
              <button className="flex items-center justify-center gap-2 py-2" onClick={onOpenPr}>
                <GitPullRequest size={14} strokeWidth={2} aria-hidden />
                Open a PR…
              </button>
            )}
            <button className={`flex items-center justify-center gap-2 py-2 ${onOpenPr ? 'col-span-2' : ''}`} onClick={onBlank}>
              <FileText size={14} strokeWidth={2} aria-hidden />
              Start on a blank page
            </button>
          </div>
        </section>
        </div>
      </div>
    </div>
  )
}

function ProviderRow({ label, program, helpURL, login, chosen, onPick }: { label: string; program: 'claude' | 'codex'; helpURL: string; login: CliLogin | undefined; chosen: boolean; onPick: () => void }) {
  const state = !platform.commands ? 'browser' : !login ? 'checking' : login.version === null ? 'missing' : login.signedIn === false ? 'signedOut' : 'ready'
  const status = {
    browser: 'desktop app only',
    checking: 'checking…',
    missing: 'not installed',
    signedOut: 'not signed in',
    ready: login?.signedIn ? 'signed in' : `${program} ${login?.version?.split(/\s+/)[0] ?? ''}`,
  }[state]
  return (
    <label className={`grid cursor-pointer grid-cols-[auto_1fr_auto] items-baseline gap-x-2.5 rounded-lg border px-3 py-2.5 ${chosen ? 'border-accent bg-accent-soft' : 'border-line bg-panel hover:border-line-strong'}`}>
      <input type="radio" name="welcome-provider" checked={chosen} onChange={onPick} />
      <span className="font-semibold">{label}</span>
      <span className={`inline-flex items-center gap-1 text-xs whitespace-nowrap ${state === 'ready' ? 'text-done' : state === 'missing' || state === 'signedOut' ? 'text-caution' : 'text-muted'}`}>
        {state === 'ready' ? <Check size={12} strokeWidth={2.5} aria-hidden /> : state === 'missing' || state === 'signedOut' ? <CircleAlert size={12} strokeWidth={2} aria-hidden /> : null}
        {status}
      </span>
      {state === 'missing' && (
        <span className="col-span-2 col-start-2 mt-1 leading-normal text-muted">
          Install it, then sign in once from a terminal.{' '}
          <a className="text-accent" href={helpURL} target="_blank" rel="noreferrer">
            How to install {program}
          </a>
        </span>
      )}
      {state === 'signedOut' && (
        <span className="col-span-2 col-start-2 mt-1 leading-normal text-muted">
          Run this once in a terminal, then Check again: <Command text={LOGIN_COMMAND[program]} />
        </span>
      )}
    </label>
  )
}

/** A terminal command to copy: the writer's own clipboard, nothing the model wrote. */
function Command({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      <code className={code}>{text}</code>
      <button
        type="button"
        className="border-transparent bg-transparent p-0.5 text-muted hover:border-line"
        aria-label={`Copy ${text}`}
        onClick={(e) => {
          e.preventDefault()
          void navigator.clipboard.writeText(text).then(() => setCopied(true))
        }}
      >
        {copied ? <Check size={12} strokeWidth={2.5} aria-hidden /> : <Copy size={12} strokeWidth={2} aria-hidden />}
      </button>
    </span>
  )
}
