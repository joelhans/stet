import { useEffect, useState } from 'react'
import { fetchPullRequest, isPrUrl, type PrFile, type PullRequest } from './github.js'
import { fileNameOf } from './recentStore.js'
import { platform } from '../platform/index.js'
import { Dialog, ErrorText, Footer, Muted, code, primary } from './Dialog.js'

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

/**
 * Paste a pull request's link, pick one of its Markdown files, and Stet pulls it from the PR's branch.
 * With `moving`, the open file is gone from its branch: the dialog lists that PR's files at once, and
 * the one picked is where its work moves.
 */
export function OpenPrDialog({ onOpen, onClose, moving }: { onOpen: (pr: PullRequest, path: string) => Promise<void>; onClose: () => void; moving?: PrFile }) {
  const gh = platform.commands!
  const [url, setUrl] = useState(moving?.url ?? '')
  const [pr, setPr] = useState<PullRequest | null>(null)
  /** 'find' while looking up the PR, a file's path while pulling it. */
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [installed, setInstalled] = useState<boolean | undefined>(undefined)
  useEffect(() => {
    void gh.detect('gh').then((v) => setInstalled(v !== null))
    if (moving) void find()
  }, [])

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
      const files = moving ? found.files.filter((f) => f !== moving.path) : found.files
      setPr({ ...found, files })
      setBusy(null)
      // Moving work is the writer's call, even with one file to pick.
      if (files.length === 1 && !moving) await pick(found, files[0]!)
    } catch (e) {
      setError(errorText(e))
      setBusy(null)
    }
  }

  return (
    <Dialog id="open-pr" title={moving ? `Which file did ${fileNameOf(moving.path)} become?` : 'Open from a pull request'} onClose={onClose}>
      {moving ? (
        <Muted>
          Stet moves this file's drafts, passes, notes, and conversations to the file you pick, with your text as it is here, and brings in that file's
          version from the branch. Anything Stet kept for the file you pick is replaced.
        </Muted>
      ) : (
        <Muted>
          Stet pulls one Markdown file from the PR's branch and commits your edits back to that branch, through your own <code className={code}>gh</code>{' '}
          login. Nothing is cloned.
        </Muted>
      )}
      {moving ? (
        busy === 'find' && <Muted>Finding the pull request's files…</Muted>
      ) : installed === false ? (
        <p className="mb-3.5 leading-normal text-caution">
          <code className={code}>gh</code> is not on your PATH. Install the GitHub CLI and run <code className={code}>gh auth login</code> once from a
          terminal.{' '}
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
          {pr.files.length === 0 ? (
            <Muted>This pull request adds or changes no Markdown files.</Muted>
          ) : (
            <ul className="grid gap-1">
              {pr.files.map((path) => (
                <li key={path}>
                  <button
                    className="flex w-full min-w-0 flex-col items-start rounded-lg px-2.5 py-1.5 text-left"
                    disabled={busy !== null}
                    title={path}
                    onClick={() => void pick(pr, path)}
                  >
                    <span className="w-full truncate font-semibold">{busy === path ? `${moving ? 'Moving to' : 'Pulling'} ${fileNameOf(path)}…` : fileNameOf(path)}</span>
                    <span className="w-full truncate font-mono text-[11px] text-muted">{path.slice(0, path.length - fileNameOf(path).length - 1)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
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
