import { useEffect, useState, type RefObject } from 'react'
import { AlertCircle, ChevronUp, GitPullRequest, Trash2 } from 'lucide-react'
import { fetchPullRequest, isPrUrl, type PrFile, type PullRequest } from './github.js'
import { fileNameOf } from './recentStore.js'
import type { SyncedEntry } from './sync.js'
import { platform } from '../platform/index.js'
import { Dialog, ErrorText, Footer, Muted, code, primary } from './Dialog.js'

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

export type BranchStatus = { checking: true } | { failed: string } | { gone: true; movedTo?: string } | { current: boolean } | null

export function BranchMenu({
  ref,
  file,
  status,
  onPull,
  onOpen,
  onMove,
}: {
  ref: RefObject<HTMLDivElement | null>
  file: PrFile
  status: BranchStatus
  onPull: () => void
  onOpen: (pr: PullRequest, path: string) => Promise<void>
  onMove: (path: string) => Promise<void>
}) {
  const [picking, setPicking] = useState<'move' | 'switch' | null>(null)
  const [moving, setMoving] = useState(false)
  const [error, setError] = useState('')
  const gone = status && 'gone' in status ? status : null
  const failed = status && 'failed' in status
  const checking = status && 'checking' in status
  async function follow(path: string) {
    setMoving(true)
    setError('')
    try {
      await onMove(path)
    } catch (e) {
      setError(errorText(e))
      setMoving(false)
    }
  }
  return (
    <>
      <button className="quiet-action min-w-0" popoverTarget="branch-actions" title={`#${file.number} ${file.title} · Branch actions`}>
        <GitPullRequest size={14} className="shrink-0" aria-hidden />
        <span className="truncate">
          {file.owner}/{file.repo} · {file.branch}
        </span>
        {gone || failed ? (
          <AlertCircle size={15} className="shrink-0 text-caution" aria-label="Branch needs attention" />
        ) : (
          <ChevronUp size={13} className="shrink-0" aria-hidden />
        )}
      </button>
      <div
        ref={ref}
        id="branch-actions"
        popover="auto"
        onToggle={(e) => {
          if (e.newState === 'closed') setPicking(null)
        }}
        className="fixed top-auto right-[3vw] bottom-14 left-auto m-0 max-h-[calc(100dvh-5rem)] w-80 overflow-y-auto rounded-2xl border border-line bg-panel p-3 text-sm whitespace-normal text-fg shadow-lg [overflow-wrap:anywhere]"
      >
        {picking ? (
          <OpenPrDialog
            current={file}
            moving={picking === 'move'}
            onClose={() => setPicking(null)}
            onOpen={async (pr, path) => {
              if (picking === 'move') return onMove(path)
              ref.current?.hidePopover()
              try {
                await onOpen(pr, path)
              } catch (e) {
                setError(errorText(e))
                ref.current?.showPopover()
              }
            }}
          />
        ) : (
          <>
            <p className="px-2 font-bold">
              #{file.number} · {file.title}
            </p>
            <p className="px-2 text-xs text-muted">{file.branch}</p>
            <div className="mt-2 grid" role="status">
              {gone && (
                <div className="mb-1 rounded-xl bg-wash p-3">
                  <p className="font-bold">{gone.movedTo ? 'This file moved' : 'File missing from this branch'}</p>
                  <p className="mt-1 text-xs text-muted">{file.path}</p>
                  {gone.movedTo && <p className="font-semibold">{gone.movedTo}</p>}
                  <p className="mt-2 text-xs leading-relaxed">Your edits, drafts, feedback and recording can follow this file to its new location.</p>
                  {gone.movedTo && (
                    <button className="mt-2 w-full rounded-lg bg-accent font-bold text-white" disabled={moving} onClick={() => void follow(gone.movedTo!)}>
                      {moving ? 'Moving…' : 'Follow the move'}
                    </button>
                  )}
                  <button className="mt-1 w-full" disabled={moving} onClick={() => setPicking('move')}>
                    {gone.movedTo ? 'Choose a different destination…' : 'Choose the new file…'}
                  </button>
                </div>
              )}
              {error && <ErrorText>{error}</ErrorText>}
              {failed && <p className="px-2 py-1 text-xs text-caution">Couldn’t check the branch. This draft may be out of date. {status.failed}</p>}
              {status && 'current' in status && (
                <p className="px-2 py-1 text-xs text-done">{status.current ? 'Up to date with the branch.' : 'Pulled the latest changes.'}</p>
              )}
              <button disabled={moving || !!checking} onClick={onPull}>
                {checking ? 'Checking branch…' : failed ? 'Try again' : 'Pull from branch'}
              </button>
              <button
                disabled={moving}
                onClick={() => {
                  setError('')
                  setPicking('switch')
                }}
              >
                Open another file…
              </button>
              <button
                onClick={() => {
                  ref.current?.hidePopover()
                  void platform.openURL(file.url)
                }}
              >
                Open PR on GitHub
              </button>
            </div>
          </>
        )}
      </div>
    </>
  )
}

/**
 * Paste a pull request's link, pick one of its Markdown files, and Stet pulls it from the PR's branch.
 * With `moving`, the open file is gone from its branch: the dialog lists that PR's files at once, and
 * the one picked is where its work moves.
 */
export function OpenPrDialog({
  onOpen,
  onClose,
  current,
  moving,
  listSynced,
  onOpenSynced,
  onRemoveSynced,
  openNow,
}: {
  onOpen: (pr: PullRequest, path: string) => Promise<void>
  onClose: () => void
  current?: PrFile
  moving?: boolean
  /** With sync on: the files the writer's other machines sync, to open here without going through GitHub first. */
  listSynced?: (() => Promise<SyncedEntry[]>) | null
  onOpenSynced?: (entry: SyncedEntry) => Promise<void>
  /** Deletes a file's synced copy from the server and takes it off the list; each computer keeps its own. */
  onRemoveSynced?: (entry: SyncedEntry) => Promise<void>
  /** The synced file open now (`identityOf`), marked in the list rather than offered. */
  openNow?: string
}) {
  const gh = platform.commands!
  const [url, setUrl] = useState(current?.url ?? '')
  const [pr, setPr] = useState<PullRequest | null>(null)
  /** 'find' while looking up the PR, a file's path while pulling it. */
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [installed, setInstalled] = useState<boolean | undefined>(undefined)
  const [synced, setSynced] = useState<SyncedEntry[] | 'loading' | { error: string } | null>(listSynced && !current ? 'loading' : null)
  useEffect(() => {
    void gh.detect('gh').then((v) => setInstalled(v !== null))
    if (current) void find()
    if (listSynced && !current) void listSynced().then(setSynced, (e) => setSynced({ error: errorText(e) }))
  }, [])

  /** The synced file whose removal is being asked about, then removed. */
  const [removing, setRemoving] = useState<{ identity: string; busy?: boolean } | null>(null)
  async function removeSynced(entry: SyncedEntry) {
    setRemoving({ identity: entry.identity, busy: true })
    setError('')
    try {
      await onRemoveSynced!(entry)
      setSynced((s) => (Array.isArray(s) ? s.filter((x) => x.identity !== entry.identity) : s))
      setRemoving(null)
    } catch (e) {
      setError(errorText(e))
      setRemoving({ identity: entry.identity })
    }
  }

  async function pickSynced(entry: SyncedEntry) {
    setBusy(entry.identity)
    setError('')
    try {
      await onOpenSynced!(entry)
    } catch (e) {
      setError(errorText(e))
      setBusy(null)
    }
  }

  async function pick(found: PullRequest, path: string) {
    setBusy(path)
    setError('')
    try {
      await onOpen(found, path)
    } catch (e) {
      setError(errorText(e))
      setBusy(null)
    }
  }

  async function find() {
    if (!isPrUrl(url)) {
      setError('Paste the link to a pull request on GitHub, like https://github.com/owner/repo/pull/123.')
      return
    }
    setBusy('find')
    setError('')
    setPr(null)
    try {
      const found = await fetchPullRequest(gh, url)
      const files = found.files.filter((f) => f !== current?.path)
      setPr({ ...found, files })
      setBusy(null)
      // Moving work is the writer's call, even with one file to pick.
      if (files.length === 1 && !current) await pick(found, files[0]!)
    } catch (e) {
      setError(errorText(e))
      setBusy(null)
    }
  }

  const files =
    pr &&
    (pr.files.length === 0 ? (
      <Muted>{current ? 'No other Markdown files in this pull request.' : 'This pull request adds or changes no Markdown files.'}</Muted>
    ) : (
      <ul className="grid gap-1">
        {pr.files.map((path) => (
          <li key={path} className="min-w-0">
            <button
              className="flex w-full flex-col items-start rounded-xl border-0 bg-wash px-3 py-2.5 text-left hover:bg-accent-soft"
              disabled={busy !== null}
              title={path}
              onClick={() => void pick(pr, path)}
            >
              <span className="w-full truncate font-semibold">
                {busy === path ? `${moving ? 'Moving to' : 'Pulling'} ${fileNameOf(path)}…` : fileNameOf(path)}
              </span>
              {path.includes('/') && <span className="w-full truncate text-xs text-muted">{path.slice(0, path.lastIndexOf('/'))}</span>}
            </button>
          </li>
        ))}
      </ul>
    ))
  if (current)
    return (
      <>
        <p className="px-2 font-bold">{moving ? `Where did ${fileNameOf(current.path)} move?` : 'Open another file'}</p>
        <p className="mt-1 mb-3 px-2 text-xs leading-relaxed text-muted">
          {moving ? 'Your edits, feedback, brief and recording move to the file you choose.' : 'Each file keeps its own drafts, feedback and recording.'}
        </p>
        {busy === 'find' && <Muted>Finding files…</Muted>}
        {error && <ErrorText>{error}</ErrorText>}
        {files}
        <button className="mt-2 w-full" onClick={onClose}>
          Back
        </button>
      </>
    )
  return (
    <Dialog id="open-pr" title="Open from a pull request" onClose={onClose}>
      {synced === 'loading' && <Muted>Looking for synced files…</Muted>}
      {synced && typeof synced === 'object' && 'error' in synced && <p className="mb-3.5 leading-normal text-caution">Couldn’t list your synced files. {synced.error}</p>}
      {Array.isArray(synced) && synced.length > 0 && (
        <div className="mb-4">
          <p className="mb-1.5 font-semibold">Synced files</p>
          <ul className="grid gap-1">
            {synced.map((entry) => (
              <li key={entry.identity} className="min-w-0">
                <div className="flex items-stretch gap-1">
                  <button
                    className="flex min-w-0 flex-1 flex-col items-start rounded-xl border-0 bg-wash px-3 py-2.5 text-left hover:bg-accent-soft"
                    disabled={busy !== null || entry.identity === openNow}
                    title={`${entry.pr.owner}/${entry.pr.repo}: ${entry.pr.path}`}
                    onClick={() => void pickSynced(entry)}
                  >
                    <span className="w-full truncate font-semibold">{busy === entry.identity ? `Opening ${fileNameOf(entry.pr.path)}…` : fileNameOf(entry.pr.path)}
                      {entry.identity === openNow && <span className="ml-2 text-xs font-normal text-muted">Open now</span>}
                    </span>
                    <span className="w-full truncate text-xs text-muted">
                      #{entry.pr.number} {entry.pr.title} · {entry.pr.owner}/{entry.pr.repo}
                    </span>
                  </button>
                  {onRemoveSynced && (
                    <button
                      className="shrink-0 rounded-xl border-0 bg-transparent px-2.5 text-muted hover:bg-wash hover:text-warn"
                      aria-label={`Remove ${fileNameOf(entry.pr.path)} from sync`}
                      title="Remove from sync…"
                      disabled={busy !== null || removing !== null}
                      onClick={() => setRemoving({ identity: entry.identity })}
                    >
                      <Trash2 size={15} strokeWidth={1.75} aria-hidden />
                    </button>
                  )}
                </div>
                {removing?.identity === entry.identity && (
                  <div className="mt-1 grid gap-2 rounded-xl bg-wash px-3 py-2.5" role="alert">
                    <p className="m-0 leading-normal">
                      Remove {fileNameOf(entry.pr.path)} from sync? Its copy on your server is deleted. Each computer keeps the file and everything Stet said about it, and stops syncing it.
                    </p>
                    <span className="flex gap-1.5">
                      <button className="text-warn" disabled={removing.busy} onClick={() => void removeSynced(entry)}>
                        {removing.busy ? 'Removing…' : 'Remove from sync'}
                      </button>
                      <button className="border-transparent bg-transparent text-muted hover:border-line" disabled={removing.busy} onClick={() => setRemoving(null)}>
                        Keep
                      </button>
                    </span>
                  </div>
                )}
              </li>
            ))}
          </ul>
          <p className="mt-4 mb-1 font-semibold">Or another pull request</p>
        </div>
      )}
      <Muted>
        Stet pulls one Markdown file from the PR's branch and commits your edits back to that branch, through your own <code className={code}>gh</code> login.
        Nothing is cloned.
      </Muted>
      {installed === false ? (
        <p className="mb-3.5 leading-normal text-caution">
          <code className={code}>gh</code> is not on your PATH. Install the GitHub CLI and run <code className={code}>gh auth login</code> once from a terminal.{' '}
          <a className="text-accent" href="https://cli.github.com" target="_blank" rel="noreferrer">
            How to install
          </a>
        </p>
      ) : (
        <form
          className="field"
          onSubmit={(e) => {
            e.preventDefault()
            void find()
          }}
        >
          <span>Pull request</span>
          <input
            type="text"
            value={url}
            onChange={(e) => setUrl(e.currentTarget.value)}
            placeholder="https://github.com/owner/repo/pull/123"
            aria-label="Pull request link"
            spellCheck={false}
            autoFocus
          />
          <button className={primary} type="submit" disabled={busy !== null || url.trim() === ''}>
            {busy === 'find' ? 'Finding…' : 'Find files'}
          </button>
        </form>
      )}
      {error && <ErrorText>{error}</ErrorText>}
      {pr && (
        <>
          <p className="mt-4 mb-1 font-semibold">
            #{pr.number} {pr.title}
          </p>
          <Muted className="mb-2">
            on <code className={code}>{pr.branch}</code> in {pr.owner}/{pr.repo}
          </Muted>
          {files}
        </>
      )}
      <Footer>
        <button onClick={onClose}>Cancel</button>
      </Footer>
    </Dialog>
  )
}

/** Commit the working copy back to the PR's branch. `onCommit` resolves to the commit's page on GitHub. */
export function CommitDialog({ file, onCommit, onClose }: { file: PrFile; onCommit: (message: string) => Promise<string>; onClose: () => void }) {
  const [message, setMessage] = useState(`Edit ${fileNameOf(file.path)}`)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [committed, setCommitted] = useState<string | null>(null)

  async function commit() {
    setBusy(true)
    setError('')
    try {
      setCommitted(await onCommit(message.trim()))
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  if (committed) {
    return (
      <Dialog id="commit" title="Committed" onClose={onClose}>
        <Muted>
          {fileNameOf(file.path)} is on <code className={code}>{file.branch}</code>, in pull request #{file.number}.
        </Muted>
        <Footer>
          <button onClick={() => void platform.openURL(committed)}>View on GitHub</button>
          <button className={primary} onClick={onClose}>
            Done
          </button>
        </Footer>
      </Dialog>
    )
  }

  return (
    <Dialog id="commit" title="Commit to the pull request" onClose={onClose}>
      <Muted>
        Saves, then commits <code className={code}>{file.path}</code> to <code className={code}>{file.branch}</code> in {file.owner}/{file.repo}.
      </Muted>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void commit()
        }}
      >
        <label className="field">
          <span>Message</span>
          <input type="text" value={message} onChange={(e) => setMessage(e.currentTarget.value)} autoFocus />
        </label>
        {error && <ErrorText>{error}</ErrorText>}
        <Footer>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className={primary} type="submit" disabled={busy || message.trim() === ''}>
            {busy ? 'Committing…' : 'Commit'}
          </button>
        </Footer>
      </form>
    </Dialog>
  )
}
