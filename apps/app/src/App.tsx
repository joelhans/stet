import { Activity, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { EditorView } from '@codemirror/view'
import { EditorSelection, type StateEffect } from '@codemirror/state'
import { openSearchPanel } from '@codemirror/search'
import { AlertCircle, CircleArrowUp, Cloud, CloudOff, CloudUpload, Columns2, Settings as SettingsIcon } from 'lucide-react'
import {
  composeCritics,
  answerBrief,
  briefSaid,
  emptyBrief,
  heuristicCritic,
  isClosed,
  proseOf,
  lengthGoal,
  lengthTarget,
  type Brief,
  type Critic,
  type Depth,
  type Note,
  type Point,
  anchorSpots,
  locatePoint,
  pointsFromLetter,
  findQuote,
  withLetter,
} from '@stet/core'
import {
  aiCritic,
  createClaudeCliClient,
  createCodexCliClient,
  checkLogin,
  loginWarning,
  PROVIDERS,
  failureLabel,
  clonePath,
  hasResearchSources,
  nextDiscussionTurn,
  pointTurn,
  rescore,
  scorePass,
  talkTurn,
  proposePlan,
  type Plan,
  splitFeedback,
  compareDrafts,
  type Yardstick,
  type Rewrite,
  type PointWhy,
  providerPreset,
  research,
  syncRepo,
  revisitNotes,
  type DiscussionMessage,
  type ModelClient,
  recordingClient,
  recordingRunner,
} from '@stet/ai'
import { copied, createRecorder, isRecording, moveRecording, setRecording, type Recorder } from './lib/recorder.js'
import { Editor } from './lib/Editor.js'
import { LineReader, places, Reader, type Place } from './lib/Reader.js'
import { BriefLetter } from './lib/BriefLetter.js'
import { type AskAbout, ShapeCard } from './lib/ShapeCard.js'
import { NoteMargin, type LineBubble } from './lib/NoteBubble.js'
import { CARD_DEFAULT, loadCardWidth, loadDraftWidth, loadMarginOpen, saveCardWidth, saveDraftWidth, saveMarginOpen } from './lib/marginStore.js'
import { CLOSE_LANDS_MS, type NoteContext } from './lib/NoteCard.js'
import { ModelNotice } from './lib/ModelNotice.js'
import { SettingsPage } from './lib/SettingsPage.js'
import { ReplayPage } from './lib/ReplayPage.js'
import { Welcome } from './lib/Welcome.js'
import { WriteChorus } from './lib/WriteChorus.js'
import { isSample, SAMPLE_BRIEF, SAMPLE_NAME, SAMPLE_TEXT, samplePath } from './lib/sample.js'
import { startCritiqueLoop, type CritiqueLoop, type CritiqueStatus } from './lib/critique.js'
import { draftFontFamily, lineWidthCh, loadSettings, readGuide, saveSettings, type Settings } from './lib/settings.js'
import { applyTheme } from './lib/theme.js'
import { loadBrief, moveBrief, saveBrief } from './lib/briefStore.js'
import { draftsOf, MOVED_WORDS, startDraft as setDraftAside, wordCount, wordsChanged, type Draft } from './lib/drafts.js'
import { preambleEnd } from './editor/preamble.js'
import { DraftPane } from './lib/DraftPane.js'
import { briefKey, currentPoint, DEFAULT_DEPTH, fileKey, loadSession, newPass, passTarget, readKey, reanchor, saveSession, TALK_KEY, moveSession, type ShapePass } from './lib/sessionStore.js'
import { fileNameOf, forgetRecent, loadRecent, rememberRecent, shortDir, type RecentFile } from './lib/recentStore.js'
import { commitFile, fetchFile, findRename, type PrFile, type PullRequest } from './lib/github.js'
import { forgetPrFile, loadPrFile, savePrFile, workingCopyPath } from './lib/prStore.js'
import { BranchMenu, CommitDialog, OpenPrDialog, type BranchStatus } from './lib/PullRequestDialogs.js'
import { Dialog, Footer, Muted, primary } from './lib/Dialog.js'
import { Wordmark } from './lib/Wordmark.js'
import { DockIcon } from './lib/DockIcon.js'
import {
  isEdited,
  notesByLine,
  notesField,
  setNotes,
  setNotesDepth,
  setNotesPass,
  setNoteStatus,
  setSelectedNote,
  shownNotes,
  type NotesState,
} from './editor/notes.js'
import { hereOf, passagesOf, setHere, setReading as setReadingRanges } from './editor/reading.js'
import { replaceDoc } from './editor/reload.js'
import { identityOf, indexFile, listSynced, openSync, peekSynced, removeSynced, reviveSynced, stampMessages, type OpenedSync, type SyncedEntry, type SyncedState } from './lib/sync.js'
import { RemovedFromSync, type SyncStatus } from '@stet/sync'
import { hasConflictMarks, merge3 } from './lib/merge.js'
import { platform, type AppUpdate, type MenuActions } from './platform/index.js'

// The offline critic answers fast; a paid model waits for a real pause.
const IDLE_MS_OFFLINE = 1500
const IDLE_MS_AI = 4000
/** Words of prose before the model reads: under this there is no piece yet to say what it is for. */
const READ_MIN_WORDS = 150

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** The earlier draft's pane is never narrower than this. */
const PANE_MIN = 320
/** What the working draft itself needs: 56ch and its padding. */
const DRAFT_MIN = 590
/** The Shape card's width, as the writer drags it, within these. */
const CARD_MIN = 340
const CARD_MAX = 760
/** Room the card's strip takes past the card: its margin on the right and a gap before the draft. */
const CARD_GAP = 40
/** The line between the drafts. */
const DIVIDER = 6

/** What the Shape card shows: a pass's letter, one of its points, the talk that plans the passes, or the plan it ended in. */
type CardFace = 'letter' | 'point' | 'talk' | 'plan'

export function App() {
  const view = useRef<EditorView | null>(null)
  const loop = useRef<CritiqueLoop | null>(null)

  const [fileName, setFileName] = useState('untitled.md')
  /** The header's word count: prose in the draft, and in the selection while there is one. */
  const [words, setWords] = useState({ all: 0, selected: 0 })
  const fileHandle = useRef<unknown>(null)
  /** The open file's path on desktop; null in the browser build or for an unsaved document. */
  const [filePath, setFilePath] = useState<string | null>(null)
  /** What this file's brief and session are stored under. */
  const file = fileKey(filePath, fileName)
  const [recent, setRecent] = useState<RecentFile[]>([])
  const [dirty, setDirty] = useState(false)
  /** What the open file held when it was last read or written here; a different text on disk is another tool's work. */
  const diskText = useRef<string | null>(null)
  /** Text on disk that differs from unsaved edits here, until the writer picks one. */
  const [onDisk, setOnDisk] = useState<string | null>(null)
  const [loginNotice, setLoginNotice] = useState<string | null>(null)
  const [seenLoginNotice, setSeenLoginNotice] = useState<string | null>(null)
  const fileMenu = useRef<HTMLDivElement>(null)
  const [updateState, setUpdateState] = useState<
    { kind: 'checking' } | { kind: 'ready'; update: AppUpdate } | { kind: 'latest' } | { kind: 'failed'; error: string } | null
  >(null)
  const [initialDoc, setInitialDoc] = useState('')
  /** What the open file was pulled from, when it is the working copy of a file in a pull request. */
  const [prFile, setPrFile] = useState<PrFile | null>(null)
  /** The working copy differs from what the PR's branch had when it was pulled or last committed. */
  const [uncommitted, setUncommitted] = useState(false)
  /**
   * A newer version on the PR's branch that changed some of the same passages
   * the writer changed here (`conflicts` of them); the writer picks how to bring it in.
   */
  const [prNewer, setPrNewer] = useState<{ text: string; sha: string; conflicts: number } | null>(null)
  /** The branch's newer version was merged into the edits here; `conflicts` places are marked in the draft. */
  const [prMerged, setPrMerged] = useState<{ conflicts: number } | null>(null)
  const [prSync, setPrSync] = useState<BranchStatus>(null)
  const branchMenu = useRef<HTMLDivElement>(null)
  const [showOpenPr, setShowOpenPr] = useState(false)
  const [showCommit, setShowCommit] = useState(false)
  const [editorKey, setEditorKey] = useState(0)

  const [notesState, setNotesState] = useState<NotesState>({ notes: [], selectedId: null, depth: DEFAULT_DEPTH, pass: null, lost: {} })
  /** How closely the reader is looking at the open file. Notes deeper than this wait out of sight. */
  const [depth, setDepth] = useState<Depth>(DEFAULT_DEPTH)
  /** Every Shape pass for the open file (focus, letter), and the one on screen. */
  const [passes, setPasses] = useState<ShapePass[]>(() => [newPass()])
  const [activePass, setActivePass] = useState(() => passes[0]!.id)
  /** Which steps the model has read, and against which brief (`Session.read`). */
  const [read, setRead] = useState<Record<string, string>>({})
  /** The file's earlier drafts, the working draft's number and what it answers, and the pane that shows an earlier one beside it. */
  const [drafting, setDrafting] = useState(() => draftsOf({}))
  /** Which earlier draft the pane shows; null for the last one. */
  const [paneDraft, setPaneDraft] = useState<number | null>(null)
  /** A passage of an earlier draft the writer picked to ask Stet about; it waits over the piece conversation's box. */
  const [askAbout, setAskAbout] = useState<AskAbout | null>(null)
  /** Where the pane opens the first time after a draft is set aside: where the writer was in it. */
  const paneStart = useRef<number | null>(null)
  /** The working draft has moved on from the last one, far enough to compare them. Once true it stays, for this draft. */
  const [moved, setMoved] = useState(false)
  const movedRef = useRef(false)
  /** The draft is too short to read for anything yet (`READ_MIN_WORDS`): the model waits, so a read is never thrown away once there is a piece. */
  const [thin, setThin] = useState(true)
  const thinRef = useRef(true)
  function checkMoved() {
    const last = latest.current.drafting.drafts.at(-1)
    const text = view.current?.state.doc.toString() ?? ''
    const isThin = !!view.current && wordCount(proseOf(text)) < READ_MIN_WORDS
    if (isThin !== thinRef.current) {
      thinRef.current = isThin
      setThin(isThin)
    }
    // A blank draft differs from the last one at once; it has moved on only once it has prose of its own.
    const now = !!last && !!view.current && wordsChanged(last.text, text) > MOVED_WORDS && wordCount(proseOf(text)) > MOVED_WORDS
    if (now !== movedRef.current) {
      movedRef.current = now
      setMoved(now)
    }
  }
  /** Stet reading the working draft against the last one; what went wrong when it failed. */
  const [comparing, setComparing] = useState(false)
  const [compareError, setCompareError] = useState<string | null>(null)
  /** The earlier draft's passage the point on screen recalls, marked "was" in the pane. */
  const [paneWas, setPaneWas] = useState<string | null>(null)
  /** Too narrow for both drafts: the pane is a tab at the left edge, and overlays the working draft while it is in use. */
  const [mainWidth, setMainWidth] = useState(0)
  const [paneOver, setPaneOver] = useState(false)
  const [status, setStatus] = useState<CritiqueStatus>('idle')
  const [statusError, setStatusError] = useState<{ label: string; text: string } | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  /** Every note as a bubble in the margin (true), or only the one whose pin was clicked. */
  const [marginOpen, setMarginOpen] = useState(false)
  /** Bumped when editor lines move on screen, so the open pin card can follow its line. */
  const [layoutTick, setLayoutTick] = useState(0)

  /** The draft conversation and threads for individual notes and points. */
  const [discussions, setDiscussionsState] = useState<Record<string, DiscussionMessage[]>>({})
  // Every message gets an id and a time as it joins a thread, so threads synced from two machines merge in order.
  const setDiscussions = useCallback(
    (u: React.SetStateAction<Record<string, DiscussionMessage[]>>) => setDiscussionsState((d) => stampMessages(typeof u === 'function' ? u(d) : u)),
    [],
  )
  const [discussBusy, setDiscussBusy] = useState<string | null>(null)
  /** Notes the reader is looking at again because their text changed. */
  const [revisiting, setRevisiting] = useState<Set<string>>(new Set())
  const [discussErrors, setDiscussErrors] = useState<Record<string, string>>({})
  const discussAbort = useRef<AbortController | null>(null)
  /** The thread a lookup is running in. Its own abort, so a reply elsewhere does not cancel a slow lookup. */
  const [researchKey, setResearchKey] = useState<string | null>(null)
  const researchAbort = useRef<AbortController | null>(null)
  /** The same thread, for the async turns that decide whether a lookup can run now. */
  const lookingUp = useRef<string | null>(null)
  /** Notes saved for the open file, applied when its editor mounts. */
  const savedNotes = useRef<Note[] | null>(null)
  /** False while a file is being swapped in, so the old file's notes are not written under the new name. */
  const sessionLoaded = useRef(false)
  const sessionSave = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [settings, setSettings] = useState<Settings | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  /** File ▸ Replay Session…: the open file's recording played back, or a session file someone exported. */
  const [showReplay, setShowReplay] = useState(false)
  /** The first-run screen: on a first launch only (nothing opened before, never closed). */
  const [showWelcome, setShowWelcome] = useState(false)
  /** Another draft is about to replace one with unsaved edits: the writer saves, drops them, or stays. */
  /** The next editor to mount takes the cursor: a new draft is for writing in. */
  const focusDraft = useRef(false)
  /** The window is asking about unsaved edits before it closes. */
  const asking = useRef(false)
  const [leaving, setLeaving] = useState<{ name: string; answer: (choice: 'save' | 'discard' | 'cancel') => void } | null>(null)
  /** Program of the chosen CLI provider when it is not on PATH; the app then runs offline instead of failing every critique. */
  const [missingProgram, setMissingProgram] = useState<string | null>(null)

  const [brief, setBrief] = useState<Brief>(emptyBrief())
  /** The brief is the dock's body until the writer says Done. It is not a step, and nothing waits on it. */
  const [briefOpen, setBriefOpen] = useState(false)
  /** The Shape card is out (it shows only at Shape), and which face it shows: the letter, or the point the pass is on. */
  const [cardOpen, setCardOpen] = useState(false)
  const [awake, setAwake] = useState(false)
  useEffect(() => setAwake(false), [cardOpen, editorKey, drafting.draft])
  function toggleChorus() {
    if (cardOpen || showWelcome || showSettings || showOpenPr || showCommit || leaving) return
    if (awake) view.current?.focus()
    setAwake(!awake)
  }
  const [cardFace, setCardFace] = useState<CardFace>('letter')
  const planning = cardFace === 'talk' || cardFace === 'plan'
  const place: Place = !cardOpen ? 'Write' : briefOpen || depth === 'shape' ? 'Shape' : 'Line'
  const editingPass = place === 'Shape' && !planning && !briefOpen
  const editingStep = editingPass || place === 'Line'
  /** The writer has said something in the brief; otherwise the reader takes all of it from the draft. */
  const hasBrief = briefSaid(brief)

  /** The open file is being recorded (Settings ▸ This file), so File ▸ Export Session… has something to export. */
  const [recording, setRecordingOn] = useState(false)
  const recorder = useRef<Recorder>(null!)
  recorder.current ??= createRecorder(platform.files, {
    doc: () => ({ text: view.current?.state.doc.toString() ?? '', draft: latest.current.drafting.draft }),
    where: () => ({ depth: latest.current.depth, pass: latest.current.activePass }),
    header: () => ({ app: import.meta.env.STET_VERSION, provider: latest.current.settings?.provider, model: latest.current.settings?.model || 'default' }),
    mirror: (line) => sync.current?.record(line),
  })
  const rec = recorder.current
  const replaySource = useMemo(() => (recording ? { name: fileName, read: () => rec.read() } : null), [recording, fileName, rec])
  // What the writer copies or cuts in Stet goes into the recording too, so a replay can say where a paste came from.
  // Capturing, so a cut is read before it takes the text away.
  useEffect(() => {
    const onCopy = (e: Event) => {
      if (!rec.on) return
      const c = copied(e.target, view.current)
      rec.copy(c.from, c.text)
    }
    document.addEventListener('copy', onCopy, true)
    document.addEventListener('cut', onCopy, true)
    return () => {
      document.removeEventListener('copy', onCopy, true)
      document.removeEventListener('cut', onCopy, true)
    }
  }, [rec])

  /** A client exists only when a provider is fully configured. Everything AI hangs off this. */
  const client = useMemo<ModelClient | null>(() => {
    if (!settings) return null
    const model = settings.model ? { model: settings.model } : {}
    // Every model call goes through here, so a recording sees them all; it records nothing unless the file is being recorded.
    const recorded = (cli: ModelClient) => recordingClient(cli, () => rec.begin())
    switch (settings.provider) {
      case 'claude-cli':
        return platform.commands && !missingProgram ? recorded(createClaudeCliClient(platform.commands, model)) : null
      case 'codex-cli':
        return platform.commands && !missingProgram ? recorded(createCodexCliClient(platform.commands, model)) : null
    }
  }, [settings?.provider, settings?.model, missingProgram, rec])
  /** The model critic, kept across runs so it remembers the sections it has read. */
  const modelCritic = useMemo<Critic | null>(() => (client ? composeCritics([heuristicCritic, aiCritic(client)]) : null), [client])
  const critic: Critic = modelCritic ?? heuristicCritic
  /** A model is set up and waits for the draft to have a few paragraphs. */
  const waitingForDraft = modelCritic !== null && thin
  const criticLabel = (() => {
    if (missingProgram) return `${missingProgram} not installed · offline checks only`
    if (!client) return 'offline checks only'
    const p = providerPreset(settings!.provider)
    return settings!.model ? `${p.label} · ${settings!.model}` : p.label
  })()

  // The critique loop and async conversation turns read through this ref so they
  // always see the current render's values, never a stale closure.
  const notes = notesState.notes
  const latest = useRef({ critic, modelCritic, brief, hasBrief, client, fileName, file, settings, discussions, notes, dirty, depth, cardOpen, passes, activePass, prFile, read, drafting, briefOpen, recording })
  latest.current = { critic, modelCritic, brief, hasBrief, client, fileName, file, settings, discussions, notes, dirty, depth, cardOpen, passes, activePass, prFile, read, drafting, briefOpen, recording }

  /** The open PR file's sync (lib/sync.ts), while Settings ▸ Sync is on. */
  const sync = useRef<OpenedSync | null>(null)
  /** The file (`fileKey`) whose sync is starting or open. */
  const syncKey = useRef<string | null>(null)
  /** Bumped by every start and close, so an open that another one overtook (the same file opened twice at once) steps aside. */
  const syncRun = useRef(0)
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null)
  /** Another machine's changes are being brought into the app's state; nothing is written back until they are in. */
  const adopting = useRef(false)
  /** Changes from another machine that came in before the file had finished opening. */
  const pendingRemote = useRef<{ key: string; state: SyncedState; text: string | null } | null>(null)
  const syncTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  /** What syncs of the open file, as the app holds it now. */
  function syncedNow(): SyncedState {
    const { brief, prFile, recording } = latest.current
    return { session: currentSession(), brief, pr: prFile, record: recording }
  }

  /**
   * A synced PR file saves itself: sync holds every edit, so the working copy
   * on disk only follows it, and there is nothing for Save to decide. A file
   * that does not sync keeps Save, since the disk is its only copy.
   */
  function writeWorkingCopy(text: string): Promise<void> {
    const files = platform.files
    if (!files || text === diskText.current) return Promise.resolve()
    // Remembered first, so the folder watcher takes this write for Stet's own.
    diskText.current = text
    setOnDisk(null)
    return files.write(latest.current.file, text).catch((e) => console.error('autosave', e))
  }

  /** Send what changed here a moment after it settles, text and all, and keep the working copy up with it. */
  function syncSoon() {
    if (!sync.current) return
    if (syncTimer.current) clearTimeout(syncTimer.current)
    syncTimer.current = setTimeout(() => {
      syncTimer.current = null
      const text = view.current?.state.doc.toString() ?? null
      if (!sync.current || !sessionLoaded.current || adopting.current) return
      sync.current.write(syncedNow(), text)
      if (text !== null) void writeWorkingCopy(text)
      setDirty(false)
    }, 700)
  }

  /** Write what is pending and stop syncing the open file. */
  function closeSync(): Promise<void> {
    const s = sync.current
    syncKey.current = null
    syncRun.current++
    if (!s) return Promise.resolve()
    sync.current = null
    pendingRemote.current = null
    if (syncTimer.current) clearTimeout(syncTimer.current)
    syncTimer.current = null
    const text = view.current?.state.doc.toString() ?? null
    const kept = sessionLoaded.current && !adopting.current
    if (kept) s.write(syncedNow(), text)
    setSyncStatus(null)
    setDirty(false)
    return Promise.all([kept && text !== null ? writeWorkingCopy(text) : null, s.close().catch((e) => console.error('sync close', e))]).then(() => {})
  }

  /**
   * The open file was removed from sync, here or on another machine: it
   * goes on as an ordinary PR file, saved to disk as it stands, with Save
   * back, and the footer offers to sync it again.
   */
  function stopRemoved() {
    const s = sync.current
    sync.current = null
    pendingRemote.current = null
    if (syncTimer.current) clearTimeout(syncTimer.current)
    syncTimer.current = null
    const text = view.current?.state.doc.toString()
    if (text !== undefined) void writeWorkingCopy(text)
    setDirty(false)
    setSyncStatus({ state: 'removed' })
    void s?.close()
  }

  /** Stops and starts the open PR file's sync again, after Settings ▸ Sync changed or a removed file is synced again. */
  async function restartSync() {
    const pr = latest.current.prFile
    const v = view.current
    if (!pr || !v) return
    await flushSession()
    await closeSync()
    const key = latest.current.file
    const text = await startSync(key, pr, v.state.doc.toString())
    if (text !== null) {
      const [session, brief, record, kept] = await Promise.all([loadSession(key, briefKey(latest.current.brief)), loadBrief(key), isRecording(key), loadPrFile(key)])
      await adoptRemote(key, { session, brief, pr: kept, record }, text)
    }
  }

  /** Footer ▸ Sync again: a file removed from sync joins it again, as the first machine to sync it. */
  async function syncAgain() {
    const setup = latest.current.settings?.sync
    const pr = latest.current.prFile
    if (!setup || !pr) return
    try {
      await reviveSynced(setup, identityOf(pr))
    } catch (e) {
      return setSyncStatus({ state: 'offline', error: errorText(e) })
    }
    await restartSync()
  }

  /**
   * Starts syncing a PR file (`key`) whose working copy reads `text`, when
   * sync is on, and stores what other machines did so the file opens with
   * it. Resolves to the text to open, or null when the file does not sync.
   */
  async function startSync(key: string, pr: PrFile, text: string): Promise<string | null> {
    const setup = (await loadSettings()).sync
    if (!setup || !platform.files) return null
    syncKey.current = key
    const run = ++syncRun.current
    const brief = await loadBrief(key)
    const local: SyncedState & { pr: PrFile } = { session: await loadSession(key, briefKey(brief ?? emptyBrief())), brief, pr, record: await isRecording(key) }
    let opened: OpenedSync | null
    try {
      opened = await openSync(setup, local, text, {
        current: () =>
          latest.current.file !== key || !sessionLoaded.current || !view.current
            ? { state: null, text: null }
            : { state: adopting.current ? null : syncedNow(), text: view.current.state.doc.toString() },
        remote: (state, remoteText) => void adoptRef.current(key, state, remoteText),
        onStatus: (s) => {
          if (syncKey.current !== key) return
          if (s.state === 'removed') return void stopRemoved()
          setSyncStatus(s)
        },
      })
    } catch (e) {
      if (syncRun.current !== run) return null
      if (e instanceof RemovedFromSync) setSyncStatus({ state: 'removed' })
      else {
        console.error('sync', e)
        setSyncStatus({ state: 'offline', error: errorText(e) })
      }
      return null
    }
    if (!opened) return null
    if (syncRun.current !== run) {
      void opened.close()
      return null
    }
    const s = opened.state
    if (s.session) await saveSession(key, s.session)
    if (s.brief) await saveBrief(key, s.brief)
    if (s.pr) await savePrFile(key, s.pr)
    await setRecording(key, s.record)
    sync.current = opened
    setSyncStatus(opened.status())
    return opened.text
  }

  /** Another machine changed the open file: its text, brief, PR record and session become the app's. */
  async function adoptRemote(key: string, state: SyncedState, text: string | null) {
    if (syncKey.current !== key) return
    const v = view.current
    // Still opening: brought in once the editor holds this file.
    if (latest.current.file !== key || !sessionLoaded.current || !v) return void (pendingRemote.current = { key, state, text })
    adopting.current = true
    if (syncTimer.current) clearTimeout(syncTimer.current)
    syncTimer.current = null
    try {
      if (text !== null && text !== v.state.doc.toString()) replaceDoc(v, text, undefined, 'sync')
      if (text !== null) await writeWorkingCopy(text)
      setDirty(false)
      if (state.pr && JSON.stringify(state.pr) !== JSON.stringify(latest.current.prFile)) {
        await savePrFile(key, state.pr)
        setPrFile(state.pr)
        latest.current.prFile = state.pr
      }
      syncUncommitted()
      const brief = state.brief ?? latest.current.brief
      if (state.brief && JSON.stringify(state.brief) !== JSON.stringify(latest.current.brief)) {
        await saveBrief(key, state.brief)
        setBrief(state.brief)
        latest.current.brief = state.brief
        latest.current.hasBrief = briefSaid(state.brief)
      }
      if (state.record !== latest.current.recording) {
        await setRecording(key, state.record)
        setRecordingOn(state.record)
        rec.open(state.record ? key : null, state.record)
        if (state.record) rec.draft()
      }
      if (!state.session) return
      await saveSession(key, state.session)
      const s = await loadSession(key, briefKey(brief))
      const now = view.current
      if (!s || !now || latest.current.file !== key) return
      setDepth(s.depth)
      if (s.cardOpen !== undefined) setCardOpen(s.cardOpen)
      setPasses(s.passes)
      setActivePass(s.activePass)
      setRead(s.read)
      const drafts = draftsOf(s)
      setDrafting(drafts)
      latest.current.drafting = drafts
      setDiscussions(s.discussions)
      now.dispatch({ effects: setNotes.of(reanchor(now.state.doc.toString(), s.notes)) })
    } finally {
      adopting.current = false
    }
  }
  const adoptRef = useRef(adoptRemote)
  adoptRef.current = adoptRemote

  async function checkProgram(s: Settings): Promise<void> {
    const program = providerPreset(s.provider).program
    if (!platform.commands) {
      setMissingProgram(null)
      return
    }
    setMissingProgram((await platform.commands.detect(program)) === null ? program : null)
  }

  // The draft's font: the editor and the quotes in notes read --font-prose, the editor its size and column from --draft-size and --draft-width.
  const draftFont = settings?.draftFont
  useEffect(() => {
    if (!draftFont) return
    const root = document.documentElement.style
    root.setProperty('--font-prose', draftFontFamily(draftFont))
    root.setProperty('--draft-size', `${draftFont.size}px`)
    root.setProperty('--draft-width', `${lineWidthCh(draftFont.width)}ch`)
  }, [draftFont])
  const theme = settings?.theme
  const palette = settings?.palette
  useEffect(() => {
    if (theme && palette) applyTheme(theme, palette)
  }, [theme, palette])

  const [booted, setBooted] = useState(false)
  useEffect(() => {
    void (async () => {
      const s = await loadSettings()
      setSettings(s)
      await checkProgram(s)
      const recents = await loadRecent()
      setRecent(recents)
      setMarginOpen(await loadMarginOpen())
      setCardChosen(await loadCardWidth())
      setDraftChosen(await loadDraftWidth())
      if (!(recents[0] && (await openPath(recents[0].path)))) setBrief((await loadBrief(latest.current.file)) ?? emptyBrief())
      // The welcome screen comes back on every launch until the writer has opened or saved a draft of their own.
      if (!recents.some((r) => !isSample(r.path))) setShowWelcome(true)
      setBooted(true)
    })()
    return () => {
      loop.current?.stop()
      discussAbort.current?.abort()
      for (const controller of opening.current.values()) controller.abort()
      researchAbort.current?.abort()
    }
  }, [])


  /**
   * Another tool wrote the open file (an agent, an editor, git). With nothing
   * unsaved here the editor just follows the disk; otherwise the writer is
   * asked which version to keep. A file read back as what was last saved or
   * loaded here is not a change.
   */
  async function checkDisk(path: string) {
    const v = view.current
    if (!v || !platform.files || latest.current.file !== path) return
    let text: string
    try {
      if (!(await platform.files.exists(path))) return
      text = await platform.files.read(path)
    } catch (e) {
      console.error(e)
      return
    }
    if (text === diskText.current || latest.current.file !== path) return
    diskText.current = text
    if (text === v.state.doc.toString()) {
      setOnDisk(null)
    } else if (latest.current.dirty) {
      setOnDisk(text)
    } else {
      replaceDoc(v, text)
      setOnDisk(null)
      syncUncommitted()
      if (latest.current.cardOpen) loop.current?.touch()
    }
  }
  useEffect(() => {
    if (!filePath || !platform.watchFile) return
    const path = filePath
    let stop: (() => void) | null = null
    let stopped = false
    void platform
      .watchFile(path, () => void checkDisk(path))
      .then((unwatch) => (stopped ? unwatch() : (stop = unwatch)))
      .catch((e) => console.error('watch failed', e))
    // A missed event (sleep, a watcher that failed) is caught up on when the window comes back,
    // and so is a push to the PR's branch made somewhere else.
    const onFocus = () => {
      void checkDisk(path)
      const pr = latest.current.prFile
      if (pr) void checkPr(path, pr)
    }
    window.addEventListener('focus', onFocus)
    return () => {
      stopped = true
      stop?.()
      window.removeEventListener('focus', onFocus)
    }
  }, [filePath])

  /** Take the version on disk over the unsaved edits here. */
  function reloadFromDisk() {
    const v = view.current
    if (!v || onDisk === null) return
    replaceDoc(v, onDisk)
    setDirty(false)
    setOnDisk(null)
    syncUncommitted()
    if (latest.current.cardOpen) loop.current?.touch()
  }

  function syncUncommitted() {
    const pr = latest.current.prFile
    setUncommitted(pr !== null && view.current?.state.doc.toString() !== pr.base)
  }

  /** Pull a file from a pull request into its working copy and open it. */
  async function openPr(pr: PullRequest, path: string) {
    const files = platform.files!
    const local = await workingCopyPath({ ...pr, path })
    // Already open: nothing to pull over it, only the branch to check.
    if (local === latest.current.file && latest.current.prFile) {
      setShowOpenPr(false)
      if (showWelcome) closeWelcome()
      void checkPr(local, latest.current.prFile)
      return
    }
    const saved = await loadPrFile(local)
    // A working copy with edits not yet committed is the writer's; it opens as it is, and the check below offers the branch's version.
    const hasWork = saved !== null && (await files.exists(local)) && (await files.read(local)) !== saved.base
    const remote = hasWork ? null : await fetchFile(platform.commands!, { ...pr, path })
    // The writer can keep typing while GitHub answers. Ask about those edits too.
    if (latest.current.file !== file) return
    if (!(await leaveDraft())) {
      setShowOpenPr(false)
      return
    }
    if (remote) {
      await files.mkdir(local.slice(0, local.length - fileNameOf(local).length))
      await files.write(local, remote.text)
      const { url, number, title, owner, repo, branch } = pr
      await savePrFile(local, { url, number, title, owner, repo, branch, path, sha: remote.sha, base: remote.text })
    }
    if (!(await openPath(local))) throw new Error(`Could not open the working copy at ${local}.`)
    setShowOpenPr(false)
    if (showWelcome) closeWelcome()
  }

  /**
   * Open a file another machine syncs. A machine that never had it makes its
   * working copy from what sync holds (the text with uncommitted edits, and
   * the PR record), so it is a PR file from the start; opening then joins
   * its sync like any PR file's.
   */
  async function openSynced(entry: SyncedEntry) {
    const setup = latest.current.settings?.sync
    const files = platform.files
    if (!setup || !files) return
    const local = await workingCopyPath(entry.pr)
    if (local === latest.current.file && latest.current.prFile) return setShowOpenPr(false)
    const from = latest.current.file
    const have = (await loadPrFile(local)) !== null && (await files.exists(local))
    let made: { text: string; pr: PrFile } | null = null
    if (!have) {
      const held = await peekSynced(setup, entry.identity)
      // A file whose text never reached sync comes from the branch, as Open PR does.
      const remote = held.pr && held.text !== null ? null : await fetchFile(platform.commands!, entry.pr)
      const pr: PrFile = held.pr ?? { ...entry.pr, sha: remote!.sha, base: remote!.text }
      made = { text: held.text ?? remote?.text ?? pr.base, pr }
    }
    if (latest.current.file !== from) return
    if (!(await leaveDraft())) return setShowOpenPr(false)
    if (made) {
      await files.mkdir(local.slice(0, local.length - fileNameOf(local).length))
      await files.write(local, made.text)
      await savePrFile(local, made.pr)
    }
    if (!(await openPath(local))) throw new Error(`Could not open the working copy at ${local}.`)
    setShowOpenPr(false)
  }

  /**
   * Has the PR's branch moved on since the working copy was pulled? Without
   * edits here the working copy just takes the branch's version; with them,
   * the writer picks.
   */
  async function checkPr(path: string, pr: PrFile, asked = false) {
    if (asked) {
      branchMenu.current?.showPopover()
      setPrSync({ checking: true })
    }
    let remote: { text: string; sha: string }
    try {
      remote = await fetchFile(platform.commands!, pr)
    } catch (e) {
      // A check that cannot reach the branch must say so: otherwise a draft behind the branch looks up to date.
      if (latest.current.file !== path) return
      const gone = /404|Not Found/i.test(errorText(e))
      if (!gone) return setPrSync({ failed: errorText(e).replace(/\s*\(https?:[^)]*\)/g, '') })
      setPrSync({ gone: true })
      const to = await findRename(platform.commands!, pr).catch(() => null)
      if (to && latest.current.file === path) setPrSync((s) => (s && 'gone' in s ? { ...s, movedTo: to } : s))
      return
    }
    const v = view.current
    // A commit made here while this looked is not someone else's change.
    const now = latest.current.prFile
    if (!v || !now || latest.current.file !== path) return
    if (remote.sha === now.sha) return setPrSync(asked ? { current: true } : null)
    if (!latest.current.dirty && v.state.doc.toString() === now.base) {
      await takeBranchVersion(remote)
      return setPrSync(asked ? { current: false } : null)
    }
    setPrSync(null)
    if (asked) branchMenu.current?.hidePopover()
    // Edits on both sides: what only one side changed merges on its own; the writer decides only where both changed the same passage.
    const { conflicts } = merge3(now.base, v.state.doc.toString(), remote.text, now.branch)
    if (conflicts === 0) mergeBranchVersion(remote)
    else setPrNewer({ ...remote, conflicts })
  }

  /**
   * The file was moved or renamed on the branch: everything Stet keeps for it
   * (drafts, passes, notes, conversations, the brief, a recording) moves to the
   * new path with the text as it is here, and the file opens there. The record
   * still names the version these edits started from, so the check on opening
   * merges them into the branch's text at the new path like any newer version.
   */
  async function moveWork(path: string) {
    const pr = latest.current.prFile
    const v = view.current
    const files = platform.files
    if (!pr || !v || !files) return
    const from = latest.current.file
    const next: PrFile = { ...pr, path }
    const to = await workingCopyPath(next)
    if (to === from) return
    if (await loadPrFile(to)) throw new Error('Stet already has a working copy there. Open it separately to keep both files’ work.')
    await flushSession()
    await rec.flush()
    if (latest.current.file !== from) return
    await files.mkdir(to.slice(0, to.length - fileNameOf(to).length))
    const text = v.state.doc.toString()
    await files.write(to, text)
    await savePrFile(to, next)
    await moveSession(from, to)
    await moveBrief(from, to)
    await moveRecording(files, from, to)
    await forgetPrFile(from)
    // The synced file list names the new path, not the old one.
    void indexFile(latest.current.settings?.sync, next, pr)
    setRecent(await forgetRecent(from))
    const draft = v.state.doc.toString()
    await show(fileNameOf(to), to, draft)
    if (draft !== text) setDirty(true)
  }

  /**
   * Bring the branch's newer version into the edits here: its changes and the
   * writer's both land, and a passage both changed is marked in the draft
   * with both versions for the writer to settle. Undo takes it back, base and all.
   */
  function mergeBranchVersion(remote: { text: string; sha: string }) {
    const v = view.current
    const pr = latest.current.prFile
    if (!v || !pr) return
    const merged = merge3(pr.base, v.state.doc.toString(), remote.text, pr.branch)
    const changed = merged.text !== v.state.doc.toString()
    const next = { ...pr, sha: remote.sha, base: remote.text }
    replaceDoc(v, merged.text, { before: pr, after: next })
    void savePrFile(latest.current.file, next)
    setPrFile(next)
    latest.current.prFile = next
    // A synced file saves itself once the new record syncs (the effect on prFile).
    if (changed && !sync.current) setDirty(true)
    setPrNewer(null)
    setPrMerged({ conflicts: merged.conflicts })
    syncUncommitted()
    if (changed && latest.current.cardOpen) loop.current?.touch()
  }

  /** Replace the working copy with the branch's version, dropping edits here. */
  async function takeBranchVersion(remote: { text: string; sha: string }) {
    const v = view.current
    const pr = latest.current.prFile
    const path = latest.current.file
    if (!v || !pr) return
    const next = { ...pr, sha: remote.sha, base: remote.text }
    replaceDoc(v, remote.text, { before: pr, after: next })
    diskText.current = remote.text
    await platform.files!.write(path, remote.text)
    await savePrFile(path, next)
    setPrFile(next)
    latest.current.prFile = next
    setDirty(false)
    setUncommitted(false)
    setPrNewer(null)
    setPrMerged(null)
    if (latest.current.cardOpen) loop.current?.touch()
  }

  /**
   * ⌘Z took back a merge (or Take theirs), or redo brought it again: the base
   * moves with the text, so a commit never overwrites what the writer undid.
   */
  function onPrBase(pr: PrFile) {
    if (!latest.current.prFile) return
    void savePrFile(latest.current.file, pr)
    setPrFile(pr)
    latest.current.prFile = pr
    setPrMerged(null)
  }

  /** Keep the edits here; the next commit replaces the branch's newer version. */
  async function keepMine() {
    const pr = latest.current.prFile
    if (!pr || !prNewer) return
    const next = { ...pr, sha: prNewer.sha, base: prNewer.text }
    await savePrFile(latest.current.file, next)
    setPrFile(next)
    latest.current.prFile = next
    setPrNewer(null)
    setPrMerged(null)
    syncUncommitted()
  }

  /** Save, then commit the working copy to the PR's branch. Resolves to the commit's page. */
  async function commitPr(message: string): Promise<string> {
    const v = view.current
    const pr = latest.current.prFile
    const path = latest.current.file
    if (!v || !pr) throw new Error('No pull request file is open.')
    if (hasConflictMarks(v.state.doc.toString()))
      throw new Error(`The draft still shows both versions where you and ${pr.branch} changed the same passage. Pick yours, theirs, or both in each, then commit.`)
    await save()
    const text = v.state.doc.toString()
    const remote = await fetchFile(platform.commands!, pr)
    if (remote.sha !== pr.sha) {
      const { conflicts } = merge3(pr.base, text, remote.text, pr.branch)
      if (conflicts === 0) {
        mergeBranchVersion(remote)
        throw new Error(`${pr.path} changed on ${pr.branch} since you pulled it. Stet merged its changes into yours; look them over, then commit again.`)
      }
      setPrNewer({ ...remote, conflicts })
      throw new Error(`${pr.path} changed on ${pr.branch} since you pulled it. Choose how to bring it in from the bar above the draft, then commit again.`)
    }
    const done = await commitFile(platform.commands!, pr, text, message)
    const next = { ...pr, sha: done.sha, base: text }
    await savePrFile(path, next)
    setPrFile(next)
    latest.current.prFile = next
    syncUncommitted()
    return done.commitUrl
  }

  const onReady = useCallback((v: EditorView) => {
    view.current = v
    if (focusDraft.current) {
      focusDraft.current = false
      // A frame later, so the Shape card's question, which focuses itself as it appears, does not take the cursor back;
      // and the view current then, since a StrictMode remount in dev replaces this one.
      requestAnimationFrame(() => view.current?.focus())
    }
    setEditorView(v)
    loop.current?.stop()
    loop.current = startCritiqueLoop({
      view: v,
      // A step (each Shape pass, and Line) is read by the model once. After that a pause brings only
      // the offline checks and the revisits; new concerns wait for Read again or a new pass. A brief
      // answered since does not read again on its own: the letter says it was read against an earlier one.
      critic: (asked) => {
        const l = latest.current
        // A first pass the writer has not yet said anything about waits for them to.
        // A person's pass is their feedback, not a read: the model never reads for it. Nor for a first pass not yet asked.
        const on = l.passes.find((p) => p.id === l.activePass)
        if (l.depth === 'shape' && (on?.unasked || on?.source || on?.compare || on?.plan)) return heuristicCritic
        // Nothing to read for yet: a few paragraphs first.
        if (thinRef.current) return heuristicCritic
        const c = l.critic
        if (asked || c !== l.modelCritic) return c
        return l.read[readKey(l.depth, l.activePass)] !== undefined ? heuristicCritic : c
      },
      onRead: (c, d, pass) => {
        if (c !== latest.current.modelCritic) return
        const next = { ...latest.current.read, [readKey(d, pass)]: briefKey(latest.current.brief) }
        latest.current.read = next
        setRead(next)
      },
      brief: () => (latest.current.hasBrief ? latest.current.brief : null),
      depth: () => latest.current.depth,
      pass: () => latest.current.activePass,
      focus: () => latest.current.passes.find((p) => p.id === latest.current.activePass)?.focus ?? '',
      target: () => {
        const on = latest.current.passes.find((p) => p.id === latest.current.activePass)
        return on && passTarget(on)
      },
      guide: () => readGuide(latest.current.settings?.guide ?? null),
      idleMs: () => (latest.current.client ? IDLE_MS_AI : IDLE_MS_OFFLINE),
      replies: (n) => latest.current.discussions[n.id] ?? [],
      onStatus: (s, err) => {
        setStatus(s)
        setStatusError(err ? { label: failureLabel(err), text: errorText(err) } : null)
        if (err) console.error(err)
      },
      // Every pass's points, so a new letter does not raise one again.
      points: () => latest.current.passes.flatMap((p) => p.points.map(({ text, status }) => ({ text, status }))),
      // The pass on screen's reading, else the latest letter's: Line's notes read for the same reader the letters did.
      readingFor: () => {
        const l = latest.current
        return l.passes.find((p) => p.id === l.activePass)?.impression?.readingFor ?? [...l.passes].reverse().find((p) => p.impression?.readingFor)?.impression?.readingFor
      },
      // The letter's points join the pass in its order, their passages found in the draft as it is now.
      onImpression: (i, pass) => {
        // A new letter turns the card to it, unless the writer is in the talk or its plan: a read finishing never takes them away.
        if (pass === latest.current.activePass) setCardFace((f) => (f === 'talk' || f === 'plan' ? f : 'letter'))
        setPasses((all) =>
          all.map((p) => (p.id === pass ? { ...p, impression: i, label: p.label ?? i.label, points: anchorSpots(v.state.doc.toString(), withLetter(p.points, i.points)) } : p)),
        )
      },
      onReading: (r) => v.dispatch({ effects: setReadingRanges.of(r.filter((x) => !x.whole)) }),
      revisit: (doc, notes, signal) => {
        const c = latest.current.client
        if (!c) return Promise.resolve([])
        return revisitNotes(c, { doc, notes, brief: latest.current.hasBrief ? latest.current.brief : null, signal })
      },
      onRevisiting: (ids) => setRevisiting(new Set(ids)),
      onVerdict: (note, verdict) => {
        if (note.status === 'resolved' && verdict.resolved) rec.stet('note.resolved', { note: note.id })
        setDiscussions((d) => ({
          ...d,
          [note.id]: [...(d[note.id] ?? []), { role: 'reader', text: verdict.reply, ...(note.status === 'resolved' && verdict.resolved ? { resolved: true } : {}) }],
        }))
      },
    })
    // Notes saved for this file show before the critic has read it again. They
    // stay in the ref: a remount of the same file (StrictMode in dev) starts
    // from them too, and show() replaces them for the next file.
    // The view is also told how to draw them here, not only by the effects
    // below: a StrictMode remount in dev creates a second view those effects
    // never see.
    const effects: StateEffect<unknown>[] = [setNotesDepth.of(latest.current.depth), setNotesPass.of(latest.current.activePass)]
    if (savedNotes.current) effects.push(setNotes.of(savedNotes.current))
    v.dispatch({ effects })
    sessionLoaded.current = true
    const pending = pendingRemote.current
    pendingRemote.current = null
    if (pending) requestAnimationFrame(() => void adoptRef.current(pending.key, pending.state, pending.text))
    movedRef.current = false
    checkMoved()
    if (latest.current.cardOpen) void loop.current.runNow()
  }, [])

  function currentSession() {
    const { notes, discussions, depth, cardOpen, passes, activePass, read, drafting } = latest.current
    return { notes, discussions, depth, cardOpen, passes, activePass, read, ...drafting }
  }

  // Notes, dismissals and conversations are written a moment after they change,
  // so a critic run or a reply survives closing the app.
  useEffect(() => {
    // An unsaved document has no file to keep notes for.
    if (!sessionLoaded.current || fileHandle.current === null) return
    if (sessionSave.current) clearTimeout(sessionSave.current)
    const session = currentSession()
    sessionSave.current = setTimeout(() => {
      sessionSave.current = null
      void saveSession(file, session)
    }, 500)
  }, [notesState.notes, discussions, depth, cardOpen, passes, activePass, read, drafting, file])

  // The same changes, and the brief, the PR record and the recording switch, go to the other machines.
  useEffect(() => {
    if (sessionLoaded.current) syncSoon()
  }, [notesState.notes, discussions, depth, cardOpen, passes, activePass, read, drafting, brief, prFile, recording])

  /** Write a pending session now; resolves once it is stored. */
  function flushSession(): Promise<void> | undefined {
    if (!sessionSave.current) return
    clearTimeout(sessionSave.current)
    sessionSave.current = null
    return saveSession(latest.current.file, currentSession())
  }

  // The view follows the step, the Shape pass, and the selected note.
  useEffect(() => {
    const v = view.current
    if (v && v.state.field(notesField).depth !== depth) v.dispatch({ effects: setNotesDepth.of(depth) })
  }, [depth, editorKey])
  useEffect(() => {
    const v = view.current
    if (v && v.state.field(notesField).pass !== activePass) v.dispatch({ effects: setNotesPass.of(activePass) })
  }, [activePass, editorKey])

  function selectPass(id: string) {
    setActivePass(id)
    latest.current.activePass = id
    setSelectedId(null)
    setCardFace('letter')
  }

  /** A planned pass already has its points. Its first score comes from opening one. */
  function goToPass(pass: ShapePass) {
    selectPass(pass.id)
    const next = pass.plan && currentPoint(pass)
    if (next && next.status === 'open') openPoint(next.id)
  }

  /** Change one point of the pass on screen, at once in `latest` too, so a model call that follows reads it. */
  function updatePoint(id: string, change: (point: Point) => Point) {
    const pass = latest.current.activePass
    const all = latest.current.passes.map((p) => (p.id === pass ? { ...p, points: p.points.map((x) => (x.id === id ? change(x) : x)) } : p))
    setPasses(all)
    latest.current.passes = all
  }
  const pointById = (id: string) => latest.current.passes.find((p) => p.id === latest.current.activePass)?.points.find((x) => x.id === id)

  /** The words now at the marked passage, which become the spot's quote, so the writer's edits travel with it. */
  const hereText = () => {
    const v = view.current
    const at = v && hereOf(v.state)
    return v && at ? v.state.sliceDoc(at.from, at.to) : null
  }
  /** What the marked passage said when Stet last read it; a pause reads it again only once it says something else. */
  const checkedText = useRef<string | null>(null)
  /** The draft when Stet last read the point, so Stet may quote back what a change has since cut. */
  const checkedDoc = useRef('')
  function markChecked() {
    checkedText.current = hereText()
    checkedDoc.current = proseOf(view.current?.state.doc.toString() ?? '')
  }

  /** What holds the score becomes the pass's next point, about the piece as a whole, and the card turns to it. */
  function addPoint(text: string) {
    const id = Math.random().toString(36).slice(2, 10)
    const pass = latest.current.activePass
    const all = latest.current.passes.map((p) => (p.id === pass ? { ...p, points: [...p.points, { id, text, reader: p.impression?.heldReader, status: 'open' as const, spots: [] }] } : p))
    setPasses(all)
    latest.current.passes = all
    openPoint(id)
  }

  /** Turn the card to a point of the pass on screen and bring its passage into view. Stet opens a point nothing has been said about yet. */
  function openPoint(id: string) {
    const pass = latest.current.activePass
    const all = latest.current.passes.map((p) => (p.id === pass ? { ...p, current: id } : p))
    setPasses(all)
    latest.current.passes = all
    setCardFace('point')
    markHere(id, 'all')
    const was = pointById(id)?.was?.[0] ?? null
    setPaneWas(was)
    if (was && !latest.current.drafting.pane.open) setDrafting((d) => ({ ...d, pane: { ...d.pane, open: true } }))
    if (pointById(id)?.status === 'open') void openTurn(pass, id)
  }

  /**
   * Stet's opening message on a point, written ahead in the background: the
   * point the writer will see next and the one after it, so a point already
   * has its message when the writer gets there. One call per point; a point
   * that already has a thread, or whose opening is still at the model, is left.
   */
  const opening = useRef(new Map<string, AbortController>())
  const [openingIds, setOpeningIds] = useState<string[]>([])
  const openedAhead = useRef(new Set<string>())
  function stopOpening() {
    for (const controller of opening.current.values()) controller.abort()
    opening.current.clear()
    openedAhead.current.clear()
    setOpeningIds([])
  }
  async function openTurn(passId: string, id: string) {
    const c = latest.current.client
    const pass = latest.current.passes.find((p) => p.id === passId)
    const point = pass?.points.find((x) => x.id === id)
    if (!c || !pass || !point || opening.current.has(id) || (latest.current.discussions[id] ?? []).length) return
    const controller = new AbortController()
    opening.current.set(id, controller)
    setOpeningIds([...opening.current.keys()])
    setDiscussErrors((e) => ({ ...e, [id]: '' }))
    try {
      const reply = await pointTurn(c, {
        point: subjectOf(locatePoint(view.current?.state.doc.toString() ?? '', point), pass.source),
        why: 'open',
        transcript: [],
        doc: proseOf(view.current?.state.doc.toString() ?? ''),
        brief: latest.current.hasBrief ? latest.current.brief : null,
        signal: controller.signal,
      })
      if (controller.signal.aborted || (latest.current.discussions[id] ?? []).length) return
      setDiscussions((d) => ({ ...d, [id]: [reply] }))
      latest.current.discussions = { ...latest.current.discussions, [id]: [reply] }
    } catch (e) {
      if (!controller.signal.aborted) setDiscussErrors((errs) => ({ ...errs, [id]: errorText(e) }))
    } finally {
      if (opening.current.get(id) === controller) {
        opening.current.delete(id)
        setOpeningIds([...opening.current.keys()])
      }
    }
  }
  useEffect(() => {
    const pass = passes.find((p) => p.id === activePass)
    if (!cardOpen || depth !== 'shape' || !client || !pass || pass.unasked) return
    const next = currentPoint(pass)
    if (!next) return
    const rest = pass.points.slice(pass.points.indexOf(next) + 1).concat(pass.points.slice(0, pass.points.indexOf(next)))
    const after = rest.find((x) => x.status === 'open')
    for (const point of [next, after]) {
      if (!point || point.status !== 'open' || openedAhead.current.has(point.id) || (discussions[point.id] ?? []).length) continue
      openedAhead.current.add(point.id)
      void openTurn(pass.id, point.id)
    }
  }, [passes, activePass, discussions, client, depth, cardOpen])

  /** The editor and the reader must agree on which numbered passage is in hand. */
  function markHere(id: string, scroll?: 'all' | 'active') {
    const v = view.current
    const point = pointById(id)
    if (!v || !point) return
    const located = locatePoint(v.state.doc.toString(), point)
    const { spots, at = 0 } = located
    updatePoint(id, () => located)
    const anchor = spots[at]?.anchor
    const effects: StateEffect<unknown>[] = [setHere.of({ spots, at })]
    if (anchor && scroll) {
      const anchors = spots.flatMap((s) => s.anchor ?? [])
      const start = Math.min(...anchors.map((a) => a.from))
      const end = Math.max(...anchors.map((a) => a.to))
      const fits = v.lineBlockAt(end).bottom - v.lineBlockAt(start).top < v.scrollDOM.clientHeight - 80
      const target = scroll === 'all' && fits ? EditorSelection.range(end, start) : anchor.from
      effects.push(EditorView.scrollIntoView(target, { y: 'center' }))
    }
    v.dispatch({ effects })
    markChecked()
  }

  /** The writer marked a point done, or opened it again. Stet hears about a point the writer closed, says once what remains, and accepts it. */
  function setPointStatus(id: string, status: Point['status']) {
    rec.writer(status === 'done' ? 'point.done' : `point.${status}`, { pass: latest.current.activePass, point: id })
    updatePoint(id, (x) => ({ ...x, status }))
    if (status === 'done' && latest.current.client) {
      void talkPoint(id, 'overrule')
      void rescorePass(latest.current.activePass)
    }
  }

  /**
   * A point closed: Stet scores the draft as it is now (`rescore`), and the
   * letter takes the new score and sentence; what works and the points stay.
   * A later close cancels an earlier one still at the model, so the last
   * score heard is against every point closed so far.
   */
  const rescoreAbort = useRef<AbortController | null>(null)
  /** The pass whose score is at the model; the card says so instead of showing a reason that no longer holds. */
  const [rescoring, setRescoring] = useState<string | null>(null)
  async function rescorePass(passId: string) {
    const c = latest.current.client
    const pass = latest.current.passes.find((p) => p.id === passId)
    if (!c || !pass?.impression) return
    rescoreAbort.current?.abort()
    const controller = new AbortController()
    rescoreAbort.current = controller
    // What held the old score may be the very point just closed; it is not shown again.
    const cleared = latest.current.passes.map((p) => (p.id === passId && p.impression ? { ...p, impression: { ...p.impression, held: undefined, heldReader: undefined } } : p))
    setPasses(cleared)
    latest.current.passes = cleared
    setRescoring(passId)
    try {
      const common = {
        doc: proseOf(view.current?.state.doc.toString() ?? ''),
        brief: latest.current.hasBrief ? latest.current.brief : null,
        points: pass.points.map(({ text, status }) => ({ text, status })),
        focus: pass.focus,
        target: passTarget(pass),
        signal: controller.signal,
      }
      // A planned pass is scored on its own focus only; the rest of the plan is the other passes' to answer.
      const next = pass.plan
        ? await scorePass(c, { ...common, others: othersOf(pass) })
        : await rescore(c, { ...common, impression: pass.impression })
      if (controller.signal.aborted) return
      rec.stet('score', { pass: passId, from: pass.impression.score, to: next.score })
      setPasses((all) => all.map((p) => (p.id === passId && p.impression ? { ...p, impression: { ...p.impression, ...next } } : p)))
    } catch (e) {
      if (!controller.signal.aborted) console.error(e)
    } finally {
      if (rescoreAbort.current === controller) setRescoring(null)
    }
  }

  /** Go to the passage Stet offered: a spot of the point's, or a new one where the same thing recurs. */
  function jumpToSpot(id: string, target: string | number) {
    const v = view.current
    const point = pointById(id)
    if (!v || !point) return
    if (typeof target === 'number') {
      if (target === point.at) return showWhere()
      updatePoint(id, (x) => ({ ...x, at: target }))
      markHere(id, 'active')
      return
    }
    const doc = v.state.doc.toString()
    const at = findQuote(doc, target)
    if (!at) return
    const known = point.spots.findIndex(({ anchor }) => anchor && anchor.from < at.to && at.from < anchor.to)
    updatePoint(id, (x) => (known >= 0 ? { ...x, at: known } : { ...x, spots: [...x.spots, { quote: target, anchor: at }], at: x.spots.length }))
    markHere(id, 'active')
  }

  /** Scroll the marked passage back into view. */
  function showWhere() {
    const v = view.current
    const at = v && hereOf(v.state)
    if (at) v.dispatch({ effects: EditorView.scrollIntoView(at.from, { y: 'center' }) })
  }

  /** The point as Stet hears it: its move, its passages, the one in hand, and whose feedback it came from. */
  const subjectOf = (point: Point, source: ShapePass['source']) => ({
    ...(point.was?.length ? { was: { draft: latest.current.drafting.drafts.at(-1)?.n ?? latest.current.drafting.draft - 1, quotes: point.was } } : {}),
    text: point.text,
    spots: point.spots.map((s) => s.quote),
    at: point.at ?? 0,
    ...(source ? { from: { name: source.name, said: source.feedback } } : {}),
    ...(point.brief ? { brief: point.brief } : {}),
  })

  /** Stet reading the passage in hand: after a pause in it, or Check now. */
  const [checking, setChecking] = useState<string | null>(null)

  /** One turn of Stet working a point with the writer (pointTurn): opening it, checking the passage, answering, or hearing it was marked done. */
  async function talkPoint(id: string, why: PointWhy, text?: string) {
    const c = latest.current.client
    const point = pointById(id)
    if (!c || !point) return
    if (why === 'reply' || why === 'check') rec.writer(why === 'reply' ? 'reply' : 'check', { thread: `point:${id}`, ...(text ? { text } : {}) })
    const source = latest.current.passes.find((p) => p.id === latest.current.activePass)?.source
    // The writer spoke before Stet's opening came back: their turn goes first, and the opening is dropped.
    opening.current.get(id)?.abort()
    discussAbort.current?.abort()
    const controller = new AbortController()
    discussAbort.current = controller
    // A check is the writer's turn too: their edit, as the passage reads now, so the thread keeps its back-and-forth.
    const edited = why === 'check' ? hereText()?.trim() : undefined
    const said = text ? [{ role: 'writer' as const, text }] : edited ? [{ role: 'writer' as const, text: edited, edit: true }] : []
    const sent = [...(latest.current.discussions[id] ?? []), ...said]
    setDiscussions((d) => ({ ...d, [id]: sent }))
    latest.current.discussions = { ...latest.current.discussions, [id]: sent }
    setDiscussErrors((e) => ({ ...e, [id]: '' }))
    if (why === 'check') setChecking(id)
    else setDiscussBusy(id)
    // The point's passages and the draft as Stet last read them: Stet may quote what the writer just cut.
    const earlier = [...point.spots.map((s) => s.quote), checkedDoc.current]
    markChecked()
    try {
      const reply = await pointTurn(c, {
        point: subjectOf(point, source),
        why,
        transcript: sent,
        doc: proseOf(view.current?.state.doc.toString() ?? ''),
        brief: latest.current.hasBrief ? latest.current.brief : null,
        earlier,
        canLookUp: canLookUp(),
        signal: controller.signal,
      })
      if (controller.signal.aborted) return
      const thread = [...(latest.current.discussions[id] ?? sent), reply]
      setDiscussions((d) => ({ ...d, [id]: thread }))
      latest.current.discussions = { ...latest.current.discussions, [id]: thread }
      if (reply.suggestLookup) void lookUp(id, null, reply.suggestLookup, point.text)
      if (reply.resolved && why !== 'overrule') {
        // The writer's answer to a question about the brief, settled, is that part of the brief, word for word. A check or Mark done saves nothing.
        if (point.brief && why === 'reply' && text?.trim()) void onBriefChange(answerBrief(latest.current.brief, point.brief, text))
        rec.stet('point.done', { pass: latest.current.activePass, point: id })
        updatePoint(id, (x) => ({ ...x, status: 'done' }))
        void rescorePass(latest.current.activePass)
      }
    } catch (e) {
      if (!controller.signal.aborted) setDiscussErrors((errs) => ({ ...errs, [id]: errorText(e) }))
    } finally {
      if (discussAbort.current === controller) {
        setDiscussBusy(null)
        setChecking(null)
      }
    }
  }

  /** After a pause in typing, Stet reads the passage in hand once, if the writer changed it. */
  const checkTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  function touchPoint() {
    if (checkTimer.current) clearTimeout(checkTimer.current)
    const id = hereOn.current ? latest.current.passes.find((p) => p.id === latest.current.activePass)?.current : undefined
    if (!id || !latest.current.client) return
    checkTimer.current = setTimeout(() => {
      const now = hereText()
      const point = pointById(id)
      if (!hereOn.current || !point || point.status !== 'open' || now === null || now === checkedText.current) return
      if (latest.current.passes.find((p) => p.id === latest.current.activePass)?.current !== id) return
      void talkPoint(id, 'check')
    }, IDLE_MS_AI)
  }

  /** The word count a request for a length asks to reach, counted from the draft as it stands now. */
  function asTarget(focus: string): { target?: number } {
    const goal = lengthGoal(focus)
    return goal ? { target: lengthTarget(goal, wordCount(proseOf(view.current?.state.doc.toString() ?? ''))) } : {}
  }

  /** Start a Shape pass for what the writer asks now, and read for it. The first pass, until asked, takes the request itself. */
  function startPass(focus: string) {
    rec.writer('pass.new', { focus: focus.trim() })
    // A typed request can come back after the writer has moved to Line. Keep
    // the new pass for their return without interrupting Line's read.
    const readNow = latest.current.depth === 'shape'
    const waiting = latest.current.passes.find((p) => p.id === latest.current.activePass)
    if (waiting?.unasked) {
      const asked: ShapePass = { id: waiting.id, focus: focus.trim(), createdAt: waiting.createdAt, points: waiting.points, ...asTarget(focus) }
      const all = latest.current.passes.map((p) => (p.id === waiting.id ? asked : p))
      setPasses(all)
      latest.current.passes = all
      if (readNow) void loop.current?.runNow()
      return
    }
    const pass = { ...newPass(focus), ...asTarget(focus) }
    setPasses((all) => [...all, pass])
    latest.current.passes = [...latest.current.passes, pass]
    selectPass(pass.id)
    view.current?.dispatch({ effects: setNotesPass.of(pass.id) })
    if (readNow) void loop.current?.runNow()
  }

  /**
   * Talk the draft through with Stet before any pass (`talkTurn`), or have
   * it plan the passes the talk calls for (`proposePlan`): the writer's
   * message joins the talk, and a plan turns the card to it. A message sent
   * from the plan asks for the plan again, changed.
   */
  async function talk(text: string, mode: 'talk' | 'plan', about?: AskAbout) {
    const c = latest.current.client
    if (!c) return
    if (about) setAskAbout(null)
    rec.writer(mode === 'plan' ? 'plan' : 'reply', { thread: TALK_KEY, ...(text.trim() ? { text: text.trim() } : {}), ...(about ? { about } : {}) })
    discussAbort.current?.abort()
    const controller = new AbortController()
    discussAbort.current = controller
    const sent = [...(latest.current.discussions[TALK_KEY] ?? [])]
    if (text.trim()) sent.push({ role: 'writer', text: text.trim(), ...(about ? { about } : {}) })
    setDiscussions((d) => ({ ...d, [TALK_KEY]: sent }))
    latest.current.discussions = { ...latest.current.discussions, [TALK_KEY]: sent }
    setDiscussErrors((e) => ({ ...e, [TALK_KEY]: '' }))
    setDiscussBusy(TALK_KEY)
    try {
      const opts = {
        transcript: sent,
        doc: proseOf(view.current?.state.doc.toString() ?? ''),
        brief: latest.current.hasBrief ? latest.current.brief : null,
        impression: latest.current.passes.find((p) => p.id === latest.current.activePass)?.impression ?? null,
        rewrite: rewriteOf(TALK_KEY),
        signal: controller.signal,
      }
      const reply = mode === 'plan' ? await proposePlan(c, opts) : await talkTurn(c, { ...opts, canLookUp: canLookUp() })
      if (controller.signal.aborted) return
      const thread = [...(latest.current.discussions[TALK_KEY] ?? sent), reply]
      setDiscussions((d) => ({ ...d, [TALK_KEY]: thread }))
      latest.current.discussions = { ...latest.current.discussions, [TALK_KEY]: thread }
      if (reply.plan) setCardFace((face) => face === 'talk' || face === 'letter' ? 'plan' : face)
      if (reply.read && text.trim()) {
        startPass(text.trim())
        setCardFace('letter')
      }
      if (reply.suggestLookup) void lookUp(TALK_KEY, null, reply.suggestLookup)
    } catch (e) {
      if (!controller.signal.aborted) setDiscussErrors((errs) => ({ ...errs, [TALK_KEY]: errorText(e) }))
    } finally {
      if (discussAbort.current === controller) setDiscussBusy(null)
    }
  }

  /** A plan's passes, their points fixed and found in the draft as it is now. */
  function passesOf(plan: Plan, doc: string): ShapePass[] {
    return plan.passes.map((x) => ({ ...newPass(x.focus), label: x.label, plan: plan.id, points: anchorSpots(doc, pointsFromLetter(x.points)) }))
  }

  /**
   * Make a plan's passes and open the first one's first point. They replace
   * a first pass not yet asked, and another plan's passes with no point done
   * yet; everything else stays. A plan already made opens where it stands.
   */
  function acceptPlan(plan: Plan) {
    rec.writer('plan.accept', { plan: plan.id })
    const made = latest.current.passes.filter((p) => p.plan === plan.id)
    if (made.length) {
      const at = made.find((p) => p.points.some((x) => x.status === 'open')) ?? made[0]!
      goToPass(at)
      return
    }
    const fresh = passesOf(plan, view.current?.state.doc.toString() ?? '')
    const kept = latest.current.passes.filter((p) => !(p.unasked && !p.points.length) && !(p.plan && p.points.every((x) => x.status === 'open')))
    const all = [...kept, ...fresh]
    setPasses(all)
    latest.current.passes = all
    goToPass(fresh[0]!)
    view.current?.dispatch({ effects: setNotesPass.of(fresh[0]!.id) })
  }

  /**
   * A planned pass gets no read, so Stet scores the draft against it
   * (`scorePass`) the first time the writer opens one of its points: one
   * small call that fills the dots. Points closing re-score it as usual.
   */
  const scoredPlanned = useRef(new Set<string>())
  /** What the other passes of a planned pass's plan read for, which its score leaves out. */
  const othersOf = (pass: ShapePass) => latest.current.passes.filter((p) => p.plan === pass.plan && p.id !== pass.id).map((p) => `${p.label ?? p.focus}: ${p.focus}`)
  async function scorePlanned(passId: string) {
    const c = latest.current.client
    const pass = latest.current.passes.find((p) => p.id === passId)
    if (!c || !pass || pass.impression) return
    setRescoring(passId)
    try {
      const next = await scorePass(c, {
        doc: proseOf(view.current?.state.doc.toString() ?? ''),
        brief: latest.current.hasBrief ? latest.current.brief : null,
        focus: pass.focus,
        points: pass.points.map(({ text, status }) => ({ text, status })),
        others: othersOf(pass),
        target: passTarget(pass),
      })
      const impression = { depth: 'shape' as const, works: [], points: pass.points.map((x) => ({ text: x.text, reader: x.reader, quotes: x.spots.map((y) => y.quote) })), ...next }
      setPasses((all) => all.map((p) => (p.id === passId && !p.impression ? { ...p, impression } : p)))
      latest.current.passes = latest.current.passes.map((p) => (p.id === passId && !p.impression ? { ...p, impression } : p))
    } catch (e) {
      scoredPlanned.current.delete(passId)
      console.error(e)
    } finally {
      setRescoring((r) => (r === passId ? null : r))
    }
  }

  /**
   * A pass from what another person said: Stet splits it into points in
   * their order and finds where each lands, and the card turns to it. No
   * read and no score. A first pass not yet asked becomes this pass.
   */
  async function startReview(name: string, feedback: string) {
    const c = latest.current.client
    if (!c) return
    rec.writer('review', { name, feedback })
    discussAbort.current?.abort()
    const controller = new AbortController()
    discussAbort.current = controller
    const doc = view.current?.state.doc.toString() ?? ''
    setDiscussErrors((e) => ({ ...e, [TALK_KEY]: '' }))
    setDiscussBusy(TALK_KEY)
    try {
      const { points: split, rewrite } = await splitFeedback(c, { name, feedback, doc: proseOf(doc), brief: latest.current.hasBrief ? latest.current.brief : null, signal: controller.signal })
      if (controller.signal.aborted) return
      const waiting = latest.current.passes.find((p) => p.id === latest.current.activePass)
      const base = waiting?.unasked ? { id: waiting.id, createdAt: waiting.createdAt } : newPass('')
      const pass: ShapePass = { id: base.id, createdAt: base.createdAt, focus: '', source: { name, feedback, ...(rewrite ? { rewrite } : {}) }, points: anchorSpots(view.current?.state.doc.toString() ?? doc, pointsFromLetter(split)) }
      const all = waiting?.unasked ? latest.current.passes.map((p) => (p.id === pass.id ? pass : p)) : [...latest.current.passes, pass]
      setPasses(all)
      latest.current.passes = all
      selectPass(pass.id)
      view.current?.dispatch({ effects: setNotesPass.of(pass.id) })
    } catch (e) {
      if (!controller.signal.aborted) setDiscussErrors((errs) => ({ ...errs, [TALK_KEY]: errorText(e) }))
    } finally {
      if (discussAbort.current === controller) setDiscussBusy(null)
    }
  }

  /**
   * Read the working draft against the last one and the passes it answers
   * (`compareDrafts`): one call, whose letter becomes a pass of this draft
   * (`ShapePass.compare`), its points worked like any other. A first pass
   * not yet asked becomes this pass. The model never reads for it again.
   */
  /** The feedback the working draft answers, from the last draft's passes (`Session.answers`). */
  function answersOf(): Yardstick[] {
    const d = latest.current.drafting
    const last = d.drafts.at(-1)
    // A draft started from a rewrite plan answers that plan: it was agreed in the last draft's talk.
    const planId = latest.current.passes.find((p) => p.plan)?.plan
    const plan = planId ? (last?.discussions[TALK_KEY] ?? []).find((m) => m.plan?.id === planId)?.plan : undefined
    const planned: Yardstick[] = plan?.rewrite ? [{ kind: 'plan', why: plan.rewrite, passes: plan.passes.map((x) => ({ label: x.label, points: x.points.map((y) => y.text) })) }] : []
    return [
      ...planned,
      ...(last?.passes ?? [])
        .filter((p) => d.answers.includes(p.id))
        .flatMap((p): Yardstick[] =>
          p.source
            ? [{ kind: 'person', name: p.source.name, said: p.source.feedback }]
            : p.impression
              ? [{ kind: 'stet', score: p.impression.score, summary: p.impression.summary, works: p.impression.works, points: p.points.map(({ text, status }) => ({ text, status })) }]
              : [],
        ),
    ]
  }

  /** A conversation about the whole piece in a later draft sees the draft set aside and the feedback the new one answers. */
  function rewriteOf(key: string): Rewrite | undefined {
    const d = latest.current.drafting
    const last = d.drafts.at(-1)
    if (!last || key !== TALK_KEY) return undefined
    return { before: proseOf(last.text), beforeN: last.n, afterN: d.draft, answers: answersOf() }
  }

  /** Quote a selected passage (of an earlier draft or this one) over the conversation about the piece, which sits under the letter at Shape. */
  function askAboutPassage(draft: number, quote: string) {
    setAskAbout({ draft, quote })
    setCardFace('letter')
    changeDepth('shape')
  }

  async function compareNow() {
    rec.writer('compare')
    const c = latest.current.client
    const v = view.current
    const d = latest.current.drafting
    const last = d.drafts.at(-1)
    if (!c || !v || !last || comparing) return
    setComparing(true)
    setCompareError(null)
    try {
      const doc = v.state.doc.toString()
      const answered = last.passes.filter((p) => d.answers.includes(p.id))
      const answers = answersOf()
      const result = await compareDrafts(c, {
        before: proseOf(last.text),
        after: proseOf(doc),
        beforeN: last.n,
        afterN: d.draft,
        answers,
        brief: latest.current.hasBrief ? latest.current.brief : null,
        guide: await readGuide(latest.current.settings?.guide ?? null),
      })
      // The score then: of the Stet pass the draft answers, else its last scored pass.
      const scored = [...answered, ...last.passes].filter((p) => p.impression && !p.source)
      const before = scored[0]?.impression?.score ?? null
      const points = anchorSpots(doc, pointsFromLetter(result.points)).map((x, i) => (result.points[i]!.was.length ? { ...x, was: result.points[i]!.was } : x))
      const waiting = latest.current.passes.find((p) => p.id === latest.current.activePass)
      const base = waiting?.unasked ? { id: waiting.id, createdAt: waiting.createdAt } : newPass('')
      const pass: ShapePass = {
        id: base.id,
        createdAt: base.createdAt,
        focus: '',
        impression: { depth: 'shape', score: result.score as 1 | 2 | 3 | 4 | 5, summary: result.summary, works: [], points: result.points.map(({ text, quotes, reader }) => ({ text, quotes, reader })) },
        points,
        compare: { against: last.n, before, answered: result.answered, lost: result.lost, added: result.added },
      }
      const all = waiting?.unasked ? latest.current.passes.map((p) => (p.id === pass.id ? pass : p)) : [...latest.current.passes, pass]
      setPasses(all)
      latest.current.passes = all
      selectPass(pass.id)
      v.dispatch({ effects: setNotesPass.of(pass.id) })
    } catch (e) {
      setCompareError(errorText(e))
    } finally {
      setComparing(false)
    }
  }

  /**
   * Forget everything the reader has said about this file (notes, scores,
   * conversations) and read it again from the top at Shape. The brief is the
   * writer's and stays.
   */
  function startOver(everything = false) {
    rec.writer(everything ? 'reset' : 'start-over')
    discussAbort.current?.abort()
    researchAbort.current?.abort()
    stopOpening()
    setDiscussions({})
    setDiscussErrors({})
    setDiscussBusy(null)
    // A fresh first pass: like a new file's, it asks what to read for before the model reads.
    const first = newPass()
    setPasses([first])
    latest.current.passes = [first]
    setRead({})
    latest.current.read = {}
    setPaneWas(null)
    setCompareError(null)
    // Reset this file (Settings) also forgets every earlier draft: the file is Draft 1 again, as its text stands now.
    if (everything) {
      const fresh = { ...draftsOf({}), pane: latest.current.drafting.pane }
      setDrafting(fresh)
      latest.current.drafting = fresh
      setPaneDraft(null)
      movedRef.current = false
      setMoved(false)
    }
    selectPass(first.id)
    setDepth(DEFAULT_DEPTH)
    latest.current.depth = DEFAULT_DEPTH
    view.current?.dispatch({ effects: [setNotes.of([]), setNotesDepth.of(DEFAULT_DEPTH), setNotesPass.of(first.id)] })
    void loop.current?.reread()
  }

  /**
   * Set the working draft aside as it stands and start the next one, against
   * the passes it answers. The text stays (the writer rewrites from their own
   * words); the reader starts over on it, and the draft just kept opens
   * beside it, at the place the writer was.
   */
  function startDraft(answers: string[], blank = false, plan?: Plan) {
    const v = view.current
    if (!v) return
    rec.writer('draft.new', { answers, blank, ...(plan ? { plan: plan.id } : {}) })
    discussAbort.current?.abort()
    researchAbort.current?.abort()
    stopOpening()
    setDiscussErrors({})
    setDiscussBusy(null)
    const l = latest.current
    const first = newPass()
    const next = setDraftAside(
      { notes: l.notes, discussions: l.discussions, depth: l.depth, passes: l.passes, activePass: l.activePass, read: l.read, ...l.drafting },
      { text: v.state.doc.toString(), answers, first, at: new Date().toISOString() },
    )
    paneStart.current = v.lineBlockAtHeight(v.scrollDOM.scrollTop).from
    // A draft started from a rewrite plan carries the talk that made it, and the plan's passes are its passes.
    const talked: Record<string, DiscussionMessage[]> = plan ? { [TALK_KEY]: l.discussions[TALK_KEY] ?? [] } : {}
    setDiscussions(talked)
    latest.current.discussions = talked
    setRead({})
    latest.current.read = {}
    setDrafting(draftsOf(next))
    latest.current.drafting = draftsOf(next)
    setPaneDraft(null)
    setPaneWas(null)
    movedRef.current = false
    setMoved(false)
    setCompareError(null)
    // A blank draft keeps the frontmatter and imports and clears the prose; Draft 1 is beside it to copy from. Undo brings the text back.
    if (blank) {
      const end = preambleEnd(v.state.doc)
      const keep = end ? '\n\n' : ''
      v.dispatch({ changes: { from: end, to: v.state.doc.length, insert: keep }, selection: { anchor: end + keep.length }, scrollIntoView: true })
      v.focus()
    }
    const passes = plan ? passesOf(plan, v.state.doc.toString()) : next.passes
    setPasses(passes)
    latest.current.passes = passes
    const on = passes[0]!.id
    selectPass(on)
    // The plan stays on the card while the writer rewrites; Start Pass 1 begins the coaching.
    if (plan) setCardFace('plan')
    setDepth(DEFAULT_DEPTH)
    latest.current.depth = DEFAULT_DEPTH
    setSelectedId(null)
    v.dispatch({ effects: [setNotes.of([]), setNotesDepth.of(DEFAULT_DEPTH), setNotesPass.of(on)] })
  }

  function visit(next: Place) {
    if (next === 'Write') {
      rec.writer('step', { to: 'write' })
      loop.current?.cancelPending()
      toggleBrief(false)
      setCardOpen(false)
      view.current?.focus()
    } else {
      changeDepth(next === 'Shape' ? 'shape' : 'line')
    }
  }

  function changeDepth(next: Depth) {
    rec.writer('step', { to: next })
    setCardOpen(true)
    toggleBrief(false)
    if (next === depth && cardOpen && !briefOpen) return
    setDepth(next)
    latest.current.depth = next
    setSelectedId(null)
    if (next === 'shape' && planning) {
      loop.current?.cancelPending()
      return
    }
    void loop.current?.runNow()
  }
  useEffect(() => {
    const v = view.current
    if (v && v.state.field(notesField).selectedId !== selectedId) v.dispatch({ effects: setSelectedNote.of(selectedId) })
  }, [selectedId, editorKey])

  /** The box the editor fills; bubbles are placed relative to it. */
  const editorBox = useRef<HTMLDivElement>(null)
  /**
   * The Shape card takes the room right of the draft, less a gap for the
   * point's mark: 340 px at least, 520 at most, so it widens on a wide screen.
   */
  /** The row the drafts share: the earlier one on the left, the working one on the right. */
  const mainBox = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const box = mainBox.current
    if (!box) return
    const watch = new ResizeObserver(() => setMainWidth(box.getBoundingClientRect().width))
    watch.observe(box)
    return () => watch.disconnect()
  }, [booted])
  /** The width the writer dragged the Shape card to, kept across files. */
  const [cardChosen, setCardChosen] = useState(CARD_DEFAULT)
  const paneShown = !!(drafting.drafts.length && drafting.pane.open)
  /** The widest the card may be and still leave the draft its room (and an open earlier draft its least). */
  const cardRoom = mainWidth - DRAFT_MIN - CARD_GAP - (paneShown ? PANE_MIN + DIVIDER : 0)
  const cardWidth = Math.round(Math.max(CARD_MIN, Math.min(cardChosen, CARD_MAX, cardRoom)))
  /** The strip the draft's scroller leaves on the right for the card (and Line's bubbles); the draft centers in what is left. */
  const strip = cardOpen ? cardWidth + CARD_GAP : 0
  const WORKING_MIN = DRAFT_MIN + strip
  /** Drag the card's left edge; the width is kept for every file. */
  function dragCard(e: React.PointerEvent<HTMLDivElement>) {
    e.preventDefault()
    const right = (editorBox.current?.getBoundingClientRect().right ?? 0) - 12
    let width = cardWidth
    const move = (m: PointerEvent) => {
      width = Math.round(Math.max(CARD_MIN, Math.min(right - m.clientX, CARD_MAX, cardRoom)))
      setCardChosen(width)
    }
    const up = () => {
      document.removeEventListener('pointermove', move)
      document.removeEventListener('pointerup', up)
      void saveCardWidth(width)
    }
    document.addEventListener('pointermove', move)
    document.addEventListener('pointerup', up)
  }
  /** The draft column's width as the writer dragged it (px), or null for the line width in Settings; kept for every file. */
  const [draftChosen, setDraftChosen] = useState<number | null>(null)
  const [editorView, setEditorView] = useState<EditorView | null>(null)
  /** Where the draft column's edges sit in the editor box, for the handles that drag them: the text's left, and past the pins on its right. */
  const [edges, setEdges] = useState<{ left: number; right: number } | null>(null)
  useEffect(() => {
    const box = editorBox.current
    const content = editorView?.contentDOM
    if (!box || !content) return
    const fit = () => {
      const b = box.getBoundingClientRect()
      const c = content.getBoundingClientRect()
      const pins = editorView.dom.querySelector('.mn-pins')?.getBoundingClientRect()
      setEdges({ left: c.left - b.left, right: Math.max(c.right, pins?.right ?? 0) - b.left })
    }
    fit()
    const watch = new ResizeObserver(fit)
    watch.observe(box)
    watch.observe(content)
    return () => watch.disconnect()
    // The strip moves the column without resizing it.
  }, [editorView, strip])
  /**
   * Drag either edge of the draft column: it widens or narrows on both sides,
   * so it stays centered, from 56ch to what the room allows. A double click
   * puts it back to the line width in Settings.
   */
  function dragDraft(e: React.PointerEvent<HTMLDivElement>, side: 'left' | 'right') {
    e.preventDefault()
    const content = view.current?.contentDOM
    const box = editorBox.current
    if (!content || !box) return
    const start = content.getBoundingClientRect().width
    const most = box.getBoundingClientRect().width - strip - 48
    const x0 = e.clientX
    let width = start
    const move = (m: PointerEvent) => {
      const dx = (m.clientX - x0) * (side === 'right' ? 2 : -2)
      width = Math.round(Math.max(DRAFT_MIN, Math.min(start + dx, most)))
      setDraftChosen(width)
    }
    const up = () => {
      document.removeEventListener('pointermove', move)
      document.removeEventListener('pointerup', up)
      void saveDraftWidth(width)
    }
    document.addEventListener('pointermove', move)
    document.addEventListener('pointerup', up)
  }
  function resetDraftWidth() {
    setDraftChosen(null)
    void saveDraftWidth(null)
  }
  /** The earlier draft the pane shows: the one picked, else the last. */
  const shownDraft: Draft | undefined = drafting.drafts.find((d) => d.n === paneDraft) ?? drafting.drafts[drafting.drafts.length - 1]
  /**
   * The pane takes a third of the room left of the card strip, 320 px at
   * least, or the width the writer dragged it to; the working draft keeps
   * room for 56ch and the strip. When both do not fit, the pane is a tab.
   */
  const paneWidth = Math.round(Math.max(PANE_MIN, Math.min(drafting.pane.width ?? (mainWidth - strip) * 0.34, mainWidth - WORKING_MIN)))
  const paneNarrow = mainWidth > 0 && mainWidth - PANE_MIN < WORKING_MIN
  const paneOverlay = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!paneOver) return
    const away = (e: PointerEvent) => {
      if (!paneOverlay.current?.contains(e.target as Node)) setPaneOver(false)
    }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [paneOver])
  useEffect(() => {
    if (!paneNarrow) setPaneOver(false)
  }, [paneNarrow])
  /** Drag the line between the drafts; the width is kept with the file. */
  function dragPane(e: React.PointerEvent<HTMLDivElement>) {
    e.preventDefault()
    const left = mainBox.current?.getBoundingClientRect().left ?? 0
    const move = (m: PointerEvent) => {
      const width = Math.round(Math.max(PANE_MIN, Math.min(m.clientX - left, mainWidth - WORKING_MIN)))
      setDrafting((d) => ({ ...d, pane: { ...d.pane, width } }))
    }
    const up = () => {
      document.removeEventListener('pointermove', move)
      document.removeEventListener('pointerup', up)
    }
    document.addEventListener('pointermove', move)
    document.addEventListener('pointerup', up)
  }
  const pane = shownDraft && (
    <DraftPane
      key={`${editorKey}:${shownDraft.n}`}
      liveMarkdown={settings?.liveMarkdown ?? true}
      draft={shownDraft}
      drafts={drafting.drafts}
      onPick={setPaneDraft}
      onClose={togglePane}
      was={shownDraft.n === drafting.drafts.at(-1)?.n ? paneWas : null}
      onAsk={client ? (quote) => askAboutPassage(shownDraft.n, quote) : null}
      takeStart={() => {
        const at = paneStart.current
        paneStart.current = null
        return at
      }}
    />
  )

  /** Every line's notes as a bubble in the editor's margin, level with the line and right after its pin. */
  const margin = useMemo<{ lines: LineBubble[]; left: number } | null>(() => {
    const v = view.current
    const box = editorBox.current?.getBoundingClientRect()
    const gutter = v?.dom.querySelector('.mn-pins')?.getBoundingClientRect()
    if (!v || !box || !gutter) return null
    const lines = notesByLine(notesState, v.state.doc)
      .filter((g) => marginOpen || g.notes.some((n) => n.id === selectedId))
      .map((g) => ({ notes: g.notes, top: v.documentTop + v.lineBlockAt(g.line).top - box.top }))
    return lines.length ? { lines, left: gutter.right - box.left + 6 } : null
    // layoutTick is the signal that lines moved; it is not read directly.
  }, [notesState, layoutTick, marginOpen, selectedId])
  /** Notes whose quoted text the writer has changed since the reader saw it. Mapped anchors change on every edit, so this follows notesState. */
  const editedIds = useMemo(() => {
    const v = view.current
    return new Set(v ? notesState.notes.filter((n) => isEdited(n, v.state.doc)).map((n) => n.id) : [])
  }, [notesState])
  /** Layout ticks matter only while bubbles are showing, since they follow their lines. */
  const bubblesOn = useRef(false)
  bubblesOn.current = margin !== null

  /** The pass on screen, and the point its card is turned to (none on the letter, at another step, or with the card away). */
  const shownPass = passes.find((p) => p.id === activePass) ?? passes[0]!
  const workingPoint = editingPass && cardFace === 'point' ? (shownPass.points.find((x) => x.id === shownPass.current) ?? undefined) : undefined
  // The draft marks the point's passage with the reading brace, labeled "here"; it follows edits on its own from then on.
  useEffect(() => {
    if (workingPoint) markHere(workingPoint.id)
    else view.current?.dispatch({ effects: setHere.of(null) })
    // Only when the point in hand changes, not on every edit: the mark is mapped through edits.
  }, [workingPoint?.id, editorKey])
  // A planned pass is scored once the writer opens one of its points.
  useEffect(() => {
    if (!workingPoint || !client || !shownPass.plan || shownPass.impression || scoredPlanned.current.has(shownPass.id)) return
    scoredPlanned.current.add(shownPass.id)
    void scorePlanned(shownPass.id)
  }, [workingPoint?.id, shownPass.id, shownPass.impression, client])
  /** Layout ticks matter while a point's passage is marked, to know whether it is in sight. */
  const hereOn = useRef(false)
  hereOn.current = workingPoint !== undefined
  /** The marked passage is on screen (or nothing is marked); otherwise the card offers Show me where. */
  const hereInSight = useMemo(() => {
    const v = view.current
    const at = v && hereOf(v.state)
    if (!v || !at) return true
    const box = v.scrollDOM.getBoundingClientRect()
    const top = v.documentTop + v.lineBlockAt(at.from).top
    const bottom = v.documentTop + v.lineBlockAt(at.to).bottom
    // The pill covers the foot of the box.
    return bottom > box.top + 10 && top < box.bottom - 12
    // layoutTick is the signal that lines moved; it is not read directly.
  }, [layoutTick, workingPoint?.id, workingPoint?.at])
  /** What a note card needs from here, the same in the list and in a bubble. */
  const noteCtx: NoteContext = {
    editedIds,
    revisitingIds: revisiting,
    discussions,
    busyKey: discussBusy,
    errors: discussErrors,
    canDiscuss: client !== null,
    onDiscuss: (key, note, text) => void discuss(key, note, text),
    researchKey,
    onStopLookup: () => researchAbort.current?.abort(),
    onDone: (note) => {
      setNoteStatusTo(note, 'dismissed')
      // The writer is through with this line: its bubble closes, unless another note on it is still open. It waits a
      // moment so the check lands in the card first (`stet-close-land`), and stays if the writer opened another meanwhile.
      const v = view.current
      const line = v && notesByLine(v.state.field(notesField), v.state.doc).find((g) => g.notes.some((n) => n.id === note.id))
      if (!line || line.notes.every(isClosed)) {
        const ids = line?.notes.map((n) => n.id) ?? [note.id]
        setTimeout(() => setSelectedId((id) => (id && ids.includes(id) ? null : id)), CLOSE_LANDS_MS)
      }
    },
    onReopen: (note) => setNoteStatusTo(note, 'open'),
  }

  function toggleMargin() {
    const next = !marginOpen
    setMarginOpen(next)
    void saveMarginOpen(next)
  }
  const toggleMarginRef = useRef(toggleMargin)
  toggleMarginRef.current = toggleMargin

  /** The earlier draft beside the working one: out or away (⌘⇧D, the header's button, the pane's X). */
  function togglePane() {
    if (!latest.current.drafting.drafts.length) return
    setDrafting((d) => ({ ...d, pane: { ...d.pane, open: !d.pane.open } }))
    setPaneOver(false)
  }
  const togglePaneRef = useRef(togglePane)
  togglePaneRef.current = togglePane

  function toggleCard() {
    if (cardOpen) visit('Write')
    else changeDepth(depth)
  }
  const toggleCardRef = useRef(toggleCard)
  toggleCardRef.current = toggleCard

  /** A pin click opens its line's notes without moving the cursor; a second click closes them. */
  function togglePin(noteIds: string[]) {
    setSelectedId((id) => (id && noteIds.includes(id) ? null : (noteIds[0] ?? null)))
  }

  /** Done or reopened: the note stays where it is, closed notes kept as history. */
  function setNoteStatusTo(note: Note, status: Note['status'], by: 'writer' | 'stet' = 'writer') {
    rec[by](`note.${status}`, { note: note.id })
    view.current?.dispatch({ effects: setNoteStatus.of({ id: note.id, status }) })
  }

  function closeWelcome() {
    setShowWelcome(false)
    // The writer may have installed a CLI while the screen was up.
    if (latest.current.settings) void checkProgram(latest.current.settings)
  }

  /** The sample draft with its brief, ready for a first Shape read. It keeps its notes and passes like any file. */
  /**
   * Before another draft replaces this one: true when it may go (nothing
   * unsaved, saved now, or the writer let the edits go), false when the
   * writer stays, or cancelled the save.
   */
  async function leaveDraft(): Promise<boolean> {
    if (!latest.current.dirty) return true
    const choice = await new Promise<'save' | 'discard' | 'cancel'>((answer) => setLeaving({ name: latest.current.fileName, answer }))
    setLeaving(null)
    if (choice === 'cancel') return false
    return choice === 'discard' || (await save())
  }

  const leaveRef = useRef(leaveDraft)
  leaveRef.current = leaveDraft
  const closeSyncRef = useRef(closeSync)
  closeSyncRef.current = closeSync
  // Closing the window or quitting asks about unsaved edits like opening another draft does, and writes the session first.
  useEffect(() => {
    platform.onWindowClose?.(async () => {
      // A second Quit while the question is up waits for the first answer.
      if (asking.current) return false
      asking.current = true
      try {
        const go = await leaveRef.current()
        if (go) await flushSession()
        if (go) await closeSyncRef.current()
        return go
      } finally {
        asking.current = false
      }
    })
  }, [])

  // Check the CLI login without a model call. Opening the menu clears the
  // indicator, but keeps the command handy until the writer signs in again.
  const provider = settings?.provider
  useEffect(() => {
    const program = PROVIDERS.find((p) => p.id === provider)?.program
    const commands = platform.commands
    if (!program || !commands) return setLoginNotice(null)
    let last = 0
    const run = () => {
      if (Date.now() - last < 60_000) return
      last = Date.now()
      void checkLogin(commands, program).then(
        (login) => {
          const notice = login.version ? loginWarning(program, login, new Date()) : null
          setLoginNotice(notice)
          if (!notice) setSeenLoginNotice(null)
        },
        () => {},
      )
    }
    run()
    const again = setInterval(run, 6 * 60 * 60 * 1000)
    window.addEventListener('focus', run)
    return () => {
      clearInterval(again)
      window.removeEventListener('focus', run)
    }
  }, [provider])
  const unreadLogin = loginNotice !== null && loginNotice !== seenLoginNotice

  // A newer Stet is looked for quietly a few seconds after launch and twice a
  // day after that; a check that fails (offline, no release yet) says nothing.
  useEffect(() => {
    const look = platform.checkForUpdate
    if (!look) return
    const run = () => void look().then((update) => update && setUpdateState({ kind: 'ready', update }), () => {})
    const first = setTimeout(run, 5000)
    const again = setInterval(run, 12 * 60 * 60 * 1000)
    return () => {
      clearTimeout(first)
      clearInterval(again)
    }
  }, [])

  /** Check for updates… in the menu: unlike the quiet check, it says how it went. */
  async function checkForUpdateNow() {
    if (!platform.checkForUpdate) return
    fileMenu.current?.showPopover()
    if (updateState?.kind === 'ready' || updateState?.kind === 'checking') return
    setUpdateState({ kind: 'checking' })
    try {
      const update = await platform.checkForUpdate()
      setUpdateState(update ? { kind: 'ready', update } : { kind: 'latest' })
    } catch (e) {
      setUpdateState({ kind: 'failed', error: errorText(e) })
    }
  }

  /** Restart asks about unsaved edits like Quit does, and writes the session, before the update replaces the app. */
  async function installUpdate(update: AppUpdate) {
    fileMenu.current?.hidePopover()
    if (!(await leaveDraft())) return
    await flushSession()
    try {
      await update.install()
    } catch (e) {
      setUpdateState({ kind: 'failed', error: errorText(e) })
      fileMenu.current?.showPopover()
    }
  }

  async function openSample() {
    if (!(await leaveDraft())) return
    closeWelcome()
    const path = await samplePath()
    const key = fileKey(path, SAMPLE_NAME)
    if (!(await loadBrief(key))) await saveBrief(key, SAMPLE_BRIEF)
    await show(SAMPLE_NAME, path, path && platform.files ? await platform.files.read(path) : SAMPLE_TEXT)
  }

  /** A blank, unsaved draft with an empty brief, like the one Stet starts with. Save gives it a name and a place. */
  async function newDraft() {
    if (!(await leaveDraft())) return
    closeWelcome()
    await show('untitled.md', null, '')
    // An unsaved draft's brief is kept under its name, so an earlier untitled draft's brief would come back.
    setBrief(emptyBrief())
  }

  /** True once a file is open; false when the writer cancelled the dialog. */
  async function open(): Promise<boolean> {
    if (!(await leaveDraft())) return false
    const file = await platform.openFile()
    if (!file) return false
    await show(file.name, file.handle, file.text)
    return true
  }

  /** Open a file by path: a recent one, or the last one open when the app starts. Desktop only. */
  async function openPath(path: string): Promise<boolean> {
    if (!platform.files) return false
    try {
      if (!(await platform.files.exists(path))) return false
      const text = await platform.files.read(path)
      const name = fileNameOf(path)
      await show(name, path, text)
      return true
    } catch (e) {
      console.error(e)
      return false
    }
  }

  async function show(name: string, handle: unknown, text: string) {
    await flushSession()
    void closeSync()
    sessionLoaded.current = false
    setFileName(name)
    fileHandle.current = handle
    const path = typeof handle === 'string' ? handle : null
    setFilePath(path)
    if (path && !isSample(path)) setRecent(await rememberRecent(path, name))
    const key = fileKey(handle, name)
    // A PR file opens as the other machines left it, uncommitted edits and all, when sync is on.
    let disk = text
    const found = path ? await loadPrFile(path) : null
    const synced = found ? await startSync(key, found, text) : null
    if (synced !== null) {
      text = synced
      // The working copy takes what sync holds, so the file opens saved.
      if (synced !== disk) await platform.files!.write(path!, synced)
      disk = synced
    }
    const pr = found && synced !== null ? ((await loadPrFile(key)) ?? found) : found
    setPrFile(pr)
    latest.current.prFile = pr
    setUncommitted(pr !== null && text !== pr.base)
    setPrNewer(null)
    setPrMerged(null)
    setPrSync(null)
    const recordOn = path !== null && (await isRecording(key))
    setDirty(text !== disk)
    setInitialDoc(text)
    diskText.current = path ? disk : null
    setOnDisk(null)
    setBriefOpen(false)
    const fileBrief = (await loadBrief(key, name)) ?? emptyBrief()
    setBrief(fileBrief)
    const session = handle === null && !text ? null : await loadSession(key, briefKey(fileBrief))
    savedNotes.current = session ? reanchor(text, session.notes) : null
    setDepth(session?.depth ?? DEFAULT_DEPTH)
    const filePasses = session?.passes ?? [newPass()]
    setPasses(filePasses)
    setActivePass(session?.activePass ?? filePasses[0]!.id)
    setRead(session?.read ?? {})
    setDrafting(session ? draftsOf(session) : draftsOf({}))
    setPaneDraft(null)
    setPaneWas(null)
    setCompareError(null)
    discussAbort.current?.abort()
    researchAbort.current?.abort()
    stopOpening()
    setDiscussions(session?.discussions ?? {})
    setDiscussErrors({})
    setDiscussBusy(null)
    setSelectedId(null)
    setCardOpen(session?.cardOpen ?? false)
    focusDraft.current = !session?.cardOpen
    setCardFace('letter')
    setEditorKey((k) => k + 1) // remount the editor with the new document
    // Opened after the session, so the header follows what it was read against and the first draft line is this text.
    setRecordingOn(recordOn)
    latest.current.drafting = session ? draftsOf(session) : draftsOf({})
    rec.open(path ? key : null, recordOn)
    rec.draft(text)
  }

  // Compare against the newly mounted editor, never the file we just left.
  useEffect(() => {
    if (filePath && prFile) void checkPr(filePath, prFile)
  }, [editorKey])

  /** Settings ▸ This file: record this file's session from now on, or stop. What was recorded stays, through a reset too. */
  async function setRecordingFor(on: boolean) {
    const key = latest.current.file
    await setRecording(key, on)
    setRecordingOn(on)
    rec.open(on ? key : null, on)
    if (on) rec.draft()
  }

  /** File ▸ Export Session…: the recording so far, with the session as it stands on the last line. */
  async function exportSession() {
    if (!platform.exportFile) return
    rec.draft()
    await rec.flush()
    // A synced file's recording holds every machine's sittings; this machine's own file holds only its own.
    const recorded = (sync.current && (await sync.current.recording().catch(() => null))) || (await rec.read())
    if (!recorded) return
    const name = latest.current.fileName
    const session = currentSession()
    const last = JSON.stringify({ type: 'session', at: new Date().toISOString(), brief: latest.current.brief, session })
    await platform.exportFile(`${name.replace(/\.[^.]+$/, '')}.stet-session.jsonl`, recorded + last + '\n')
  }

  /** True once the draft is on disk; false when the writer cancelled the save dialog. */
  async function save(): Promise<boolean> {
    const v = view.current
    if (!v) return false
    const name = latest.current.fileName
    const text = v.state.doc.toString()
    const saved = await platform.saveFile(fileHandle.current, name, text)
    if (!saved) return false
    diskText.current = text
    setOnDisk(null)
    const key = fileKey(saved.handle, saved.name)
    if (key !== latest.current.file) await saveBrief(key, latest.current.brief)
    setFileName(saved.name)
    fileHandle.current = saved.handle
    if (typeof saved.handle === 'string') {
      setFilePath(saved.handle)
      setRecent(await rememberRecent(saved.handle, saved.name))
    }
    setDirty(false)
    if (key !== latest.current.file) {
      // Saved under a new name: whether to record is that file's setting.
      const on = await isRecording(key)
      setRecordingOn(on)
      rec.open(key, on)
    }
    rec.draft(text)
    rec.writer('save')
    return true
  }
  const saveRef = useRef(save)
  saveRef.current = save

  async function onSaveSettings(next: Settings) {
    const resync = JSON.stringify(settings?.sync) !== JSON.stringify(next.sync)
    setSettings(next)
    await saveSettings(next)
    // Sync turned on, off, or to another server: the open PR file follows at once.
    if (resync) await restartSync()
    await checkProgram(next)
    setShowSettings(false)
    if (editingStep && (settings?.provider !== next.provider || settings.model !== next.model || settings.guide !== next.guide || missingProgram)) {
      void loop.current?.runNow()
    }
  }

  async function onBriefChange(next: Brief) {
    setBrief(next)
    latest.current.brief = next
    latest.current.hasBrief = briefSaid(next)
    await saveBrief(latest.current.file, next)
  }

  async function discuss(key: string, note: Note | null, text: string) {
    const c = latest.current.client
    if (!c) return
    discussAbort.current?.abort()
    const controller = new AbortController()
    discussAbort.current = controller
    rec.writer('reply', { thread: key, text })
    const sent: DiscussionMessage[] = [...(discussions[key] ?? []), { role: 'writer', text }]
    setDiscussions((d) => ({ ...d, [key]: sent }))
    setDiscussErrors((e) => ({ ...e, [key]: '' }))
    setDiscussBusy(key)
    try {
      const doc = proseOf(view.current?.state.doc.toString() ?? '')
      const reply = await nextDiscussionTurn(c, {
        transcript: sent,
        doc,
        brief: latest.current.hasBrief ? latest.current.brief : null,
        note,
        rewrite: rewriteOf(key),
        impression: latest.current.passes.find((p) => p.id === latest.current.activePass)?.impression ?? null,
        canLookUp: canLookUp(),
        signal: controller.signal,
      })
      if (controller.signal.aborted) return
      // The reader called the note settled: close it, as a met revisit does. Only an open note; one the writer closed stays as they left it.
      const current = note && reply.resolved ? view.current?.state.field(notesField).notes.find((n) => n.id === note.id) : undefined
      if (current?.status === 'open') setNoteStatusTo(current, 'resolved', 'stet')
      else delete reply.resolved
      const thread = [...sent, reply]
      setDiscussions((d) => ({ ...d, [key]: thread }))
      latest.current.discussions = { ...latest.current.discussions, [key]: thread }
      if (reply.suggestLookup) void lookUp(key, note, reply.suggestLookup)
    } catch (e) {
      if (!controller.signal.aborted) setDiscussErrors((errs) => ({ ...errs, [key]: errorText(e) }))
    } finally {
      if (discussAbort.current === controller) setDiscussBusy(null)
    }
  }

  /** A lookup can run now: on desktop, with the Claude Code login, some sources, and none running. Replies are told, so they never promise one that cannot. */
  function canLookUp(): boolean {
    const s = latest.current.settings
    return !!platform.commands && s?.provider === 'claude-cli' && latest.current.client !== null && hasResearchSources(s.research) && lookingUp.current === null
  }

  /**
   * Stet looks up what its reply in a thread said it would check, right
   * after that reply: research runs only in answer to something the writer
   * sent. The answer joins the thread's conversation, so later replies can
   * build on the facts.
   */
  async function lookUp(key: string, note: Note | null, question: string, point?: string) {
    const s = latest.current.settings
    if (!platform.commands || !s || s.provider !== 'claude-cli' || !hasResearchSources(s.research)) return
    researchAbort.current?.abort()
    const controller = new AbortController()
    researchAbort.current = controller
    const sent: DiscussionMessage[] = latest.current.discussions[key] ?? []
    const rewrite = rewriteOf(key)
    setDiscussErrors((e) => ({ ...e, [key]: '' }))
    setResearchKey(key)
    lookingUp.current = key
    try {
      const clones = await syncClones(s.research.repos, controller.signal)
      if (controller.signal.aborted) return
      rec.stet('lookup', { thread: key, question })
      const answer = await research(recordingRunner(platform.commands, () => rec.begin()), {
        question,
        transcript: sent,
        doc: proseOf(view.current?.state.doc.toString() ?? ''),
        brief: latest.current.hasBrief ? latest.current.brief : null,
        note,
        ...(point ? { point } : {}),
        ...(rewrite ? { rewrite } : {}),
        impression: latest.current.passes.find((p) => p.id === latest.current.activePass)?.impression ?? null,
        sources: s.research,
        clones,
        ...(s.model ? { model: s.model } : {}),
        signal: controller.signal,
      })
      if (controller.signal.aborted) return
      // Other turns may have landed in this thread while the lookup ran; the answer goes on the end.
      setDiscussions((d) => ({ ...d, [key]: [...(d[key] ?? sent), answer] }))
    } catch (e) {
      if (!controller.signal.aborted) setDiscussErrors((errs) => ({ ...errs, [key]: errorText(e) }))
    } finally {
      if (researchAbort.current === controller) {
        setResearchKey(null)
        lookingUp.current = null
      }
    }
  }

  /**
   * Bring Stet's own clone of each research repo to the tip of its default
   * branch: a shallow `gh repo clone` the first time, `git fetch` and `reset`
   * after. A clone that cannot be updated (offline) is read as it is; a repo
   * that cannot be cloned at all fails the lookup with gh's own words.
   */
  async function syncClones(repos: string[], signal: AbortSignal): Promise<Record<string, string>> {
    if (!repos.length || !platform.commands || !platform.files) return {}
    const dataDir = await platform.files.dataDir()
    const out: Record<string, string> = {}
    await Promise.all(
      repos.map(async (slug) => {
        const dir = clonePath(dataDir, slug)
        // The clone folder, not its .git: the fs scope's wildcards never match a dot-named part, so asking about .git is refused.
        const exists = await platform.files!.exists(dir)
        try {
          await syncRepo(platform.commands!, { slug, dir, exists, signal })
        } catch (e) {
          if (!exists) throw new Error(`Could not clone ${slug}: ${errorText(e)}`)
          console.warn(`${slug} not updated; reading the clone as it is`, e)
        }
        out[slug] = dir
      }),
    )
    return out
  }

  /** The pill's Read again and the View menu's: read everything from scratch. */
  function rereadNow() {
    setCardOpen(true)
    toggleBrief(false)
    if (planning && depth === 'shape') setCardFace('letter')
    void loop.current?.reread()
  }

  /** View ▸ Brief, ⌘⇧B, the card's menu, or "Reading for": the brief is the dock's body until Done, or until it is toggled away. */
  function toggleBrief(open = !latest.current.briefOpen) {
    latest.current.briefOpen = open
    setBriefOpen(open)
    if (open) {
      loop.current?.cancelPending()
      setCardOpen(true)
    }
  }

  /** ⌘F from the menu: search whichever draft has focus, the working one otherwise. */
  function findInDraft() {
    const box = document.activeElement?.closest<HTMLElement>('.cm-editor')
    const v = (box && EditorView.findFromDOM(box)) ?? view.current
    if (v) openSearchPanel(v)
  }

  const menuActions = useRef<MenuActions>(null!)
  menuActions.current = {
    newDraft: () => void newDraft(),
    open: () => void open(),
    openPr: () => platform.commands && platform.files && setShowOpenPr(true),
    // A file that is gone drops off the list when picked.
    openRecent: (path) =>
      void (async () => {
        if (!(await leaveDraft())) return
        if (!(await openPath(path))) setRecent(await forgetRecent(path))
      })(),
    save: () => void save(),
    commit: () => prFile && uncommitted && setShowCommit(true),
    pullPr: () => prFile && void checkPr(latest.current.file, prFile, true),
    openPrOnGitHub: () => prFile && void platform.openURL(prFile.url),
    settings: () => setShowSettings(true),
    find: findInDraft,
    brief: () => toggleBrief(),
    chorus: toggleChorus,
    card: toggleCard,
    margin: toggleMargin,
    pane: togglePane,
    reread: rereadNow,
    welcome: () => setShowWelcome(true),
    checkForUpdate: () => void checkForUpdateNow(),
    exportSession: () => void exportSession(),
    replay: () => setShowReplay(true),
  }
  useEffect(() => {
    void platform.menu?.install(() => menuActions.current)
  }, [])
  useEffect(() => {
    void platform.menu?.update({
      pr: prFile !== null,
      uncommitted,
      drafts: drafting.drafts.length > 0,
      recording,
      recent: recent
        .filter((f) => f.path !== filePath)
        .map((f) => ({ path: f.path, label: shortDir(f.path) ? `${f.name} — ${shortDir(f.path)}` : f.name })),
    })
  }, [prFile, uncommitted, drafting.drafts.length, recording, recent, filePath])

  // The desktop's shortcuts are the menu's; these are for the browser build, which has none.
  useEffect(() => {
    if (platform.menu) return
    function onKeydown(e: KeyboardEvent) {
      const mod = e.metaKey || e.ctrlKey
      if (mod && e.key === 's') {
        e.preventDefault()
        void saveRef.current()
      } else if (mod && e.shiftKey && e.key.toLowerCase() === 'm') {
        e.preventDefault()
        toggleMarginRef.current()
      } else if (mod && e.shiftKey && e.key.toLowerCase() === 'b') {
        e.preventDefault()
        toggleBrief()
      } else if (mod && e.shiftKey && e.key.toLowerCase() === 'l') {
        e.preventDefault()
        toggleCardRef.current()
      } else if (mod && e.shiftKey && e.key.toLowerCase() === 'd') {
        e.preventDefault()
        togglePaneRef.current()
      }
    }
    window.addEventListener('keydown', onKeydown)
    return () => window.removeEventListener('keydown', onKeydown)
  }, [])


  const busy = status === 'thinking' || comparing || !!discussBusy || !!researchKey || !!checking || !!rescoring || openingIds.length > 0 || revisiting.size > 0
  const lineOwner = notesState.notes.find(n => n.id === (discussBusy ?? selectedId)) ?? notesState.notes.find(n => revisiting.has(n.id))
  const active = place === 'Line' ? lineOwner?.reader : briefOpen ? undefined : workingPoint?.reader
  const reader = settings && { busy, active, quartet: settings.quartet, reading: status === 'thinking', error: status === 'error' ? statusError : null, waitingForDraft, onReread: rereadNow }
  return (
    <div className="canvas grid h-full grid-rows-[auto_minmax(0,1fr)_auto]" data-place={place} data-awake={awake}>
      {settings && place === 'Write' && (
        <Activity mode={showWelcome || showSettings || showOpenPr || showCommit || leaving ? 'hidden' : 'visible'}>
          <WriteChorus
            key={`${editorKey}:${drafting.draft}`}
            awake={awake}
            onToggle={toggleChorus}
            quartet={settings.quartet}
            messages={discussions[TALK_KEY] ?? []}
            busy={discussBusy === TALK_KEY}
            researching={researchKey === TALK_KEY}
            onStopLookup={noteCtx.onStopLookup}
            canSend={client !== null}
            error={discussErrors[TALK_KEY] || null}
            onSend={(text) => void discuss(TALK_KEY, null, text)}
          />
        </Activity>
      )}
      {platform.setDockIcon && settings && <DockIcon reader={settings.quartet.find(r => r.name === settings.dockReader)} />}
      <header className="flex items-center justify-between px-[3vw] pt-5 pb-3">
        <button popoverTarget="file-actions" className="quiet-action" aria-label={`File and settings${unreadLogin ? ', login notice' : ''}${updateState?.kind === 'ready' ? ', update ready' : ''}`} title={`${fileName}${dirty ? ' · Unsaved' : ''}`}>
          <Wordmark reading={busy && (place !== 'Write' || awake)} asleep={place === 'Write' && !awake} />
          {dirty && <span className="size-1.5 self-start rounded-full bg-accent" aria-label="Unsaved" />}
          {unreadLogin && <AlertCircle className="text-caution" size={16} aria-hidden />}
          {updateState?.kind === 'ready' && <CircleArrowUp className="text-done" size={16} aria-hidden />}
        </button>
        <div ref={fileMenu} popover="auto" id="file-actions" onToggle={(e) => { if (e.newState === 'open') setSeenLoginNotice(loginNotice) }} className="fixed top-19 left-[3vw] m-0 max-h-[calc(100dvh-5rem)] w-64 overflow-y-auto rounded-2xl border border-line bg-panel p-3 text-sm text-fg shadow-lg">
          <p className="truncate px-2 font-semibold" title={prFile?.path ?? filePath ?? fileName}>{fileName}</p>
          <p className="mb-2 px-2 text-xs text-muted">{dirty ? 'Unsaved · ' : ''}{criticLabel}</p>
          {loginNotice && <ModelNotice text={loginNotice} className="mx-2 mb-2" />}
          <div className="grid" onClick={(e) => e.currentTarget.parentElement?.hidePopover()}>
            <button onClick={() => void newDraft()}>New draft</button>
            <button onClick={() => void open()}>Open…</button>
            {platform.commands && platform.files && <button onClick={() => setShowOpenPr(true)}>Open PR…</button>}
            <button onClick={() => void save()}>Save</button>
            <button onClick={() => setShowSettings(true)}>Settings…</button>
          </div>
          {platform.checkForUpdate && (
            <div className="mt-2 grid border-t border-line pt-2" role="status">
              {updateState?.kind === 'ready' ? (
                <>
                  <button className="flex items-center gap-2 font-bold text-done" onClick={() => void installUpdate(updateState.update)}>
                    <CircleArrowUp size={16} aria-hidden /> Restart for Stet {updateState.update.version}
                  </button>
                  <button onClick={() => void platform.openURL(`https://github.com/joelhans/stet/releases/tag/v${updateState.update.version}`)}>What’s new?</button>
                </>
              ) : (
                <>
                  {updateState?.kind === 'failed' && <p className="px-2 text-xs break-words text-warn">Could not update Stet: {updateState.error}</p>}
                  {updateState?.kind === 'latest' && <p className="px-2 text-xs text-done">You have the newest Stet.</p>}
                  <button disabled={updateState?.kind === 'checking'} onClick={() => void checkForUpdateNow()}>
                    {updateState?.kind === 'checking' ? 'Checking for updates…' : 'Check for updates…'}
                  </button>
                </>
              )}
            </div>
          )}
        </div>
        {reader && place === 'Line' && (
          <LineReader {...reader} notes={shownNotes(notesState)} marginOpen={marginOpen} onToggleMargin={toggleMargin} lineRead={read.line === briefKey(brief)} />
        )}
        <nav aria-label="Writing environment" className="flex items-center gap-[1vw]">
          {places.map((name) => (
            <button key={name} className="quiet-action" aria-pressed={place === name} onClick={() => visit(name)}>{name}</button>
          ))}
        </nav>
      </header>
      <footer className="row-start-3 flex min-w-0 items-center gap-3 overflow-hidden px-[3vw] py-3 text-xs font-medium whitespace-nowrap text-muted">
        <button className="quiet-action min-w-0" popoverTarget="file-actions" title={filePath ?? fileName}>
          <span className="truncate">{fileName}{dirty ? ' •' : ''}</span>
        </button>
        {drafting.drafts.length > 0 && (
          <span className="inline-flex shrink-0 items-center gap-2">
            Draft {drafting.draft}
            <button
              className="quiet-action aria-pressed:text-accent-deep"
              onClick={togglePane}
              aria-pressed={drafting.pane.open}
              aria-label={`Draft ${shownDraft?.n} beside this one`}
              title={`${drafting.pane.open ? 'Put away' : 'Bring out'} Draft ${shownDraft?.n} beside this one (⌘⇧D)`}
            >
              <Columns2 size={13} strokeWidth={1.75} aria-hidden /> {paneShown ? 'Hide' : 'Show'} Draft {shownDraft?.n}
            </button>
          </span>
        )}
        <span className="shrink-0 text-muted tabular-nums" title="Words of prose; frontmatter, imports and tags do not count">
          {words.selected > 0 && `${words.selected.toLocaleString()} of `}
          {words.all.toLocaleString()} {words.all === 1 ? 'word' : 'words'}
        </span>
        <span className="min-w-0 flex-1" />
        {prFile && (
          <BranchMenu key={file} ref={branchMenu} file={prFile} status={prSync} onPull={() => void checkPr(file, prFile, true)} onOpen={openPr} onMove={moveWork} />
        )}
        {prFile && syncStatus && <SyncMark status={syncStatus} onSyncAgain={() => void syncAgain()} />}
        {prFile && uncommitted && (
          <button
            className="shrink-0 border-accent bg-accent text-white hover:border-accent-deep hover:bg-accent-deep"
            onClick={() => setShowCommit(true)}
            title={`Commit to ${prFile.branch} (⌘⇧C)`}
          >
            Commit
          </button>
        )}
        {settings && (
          <button className="quiet-action" aria-pressed={settings.liveMarkdown} title="Switch between live Markdown and source" onClick={() => {
            const next = { ...settings, liveMarkdown: !settings.liveMarkdown }
            setSettings(next)
            void saveSettings(next)
          }}>{settings.liveMarkdown ? 'Live Markdown' : 'Source'}</button>
        )}
        <button className="quiet-action" onClick={() => setShowSettings(true)} aria-label="Settings" title={`Settings · ${criticLabel}`}>
          <SettingsIcon size={16} strokeWidth={1.75} aria-hidden />
        </button>
      </footer>

      <main className="row-start-2 grid min-h-0">
        <div className="grid min-h-0 grid-rows-[auto_1fr]">
          {(prNewer !== null || prMerged !== null || onDisk !== null) && (
            <div>
              {prNewer !== null && (
                <div
                  className="flex items-center gap-2.5 border-b border-line bg-accent-soft px-3.5 py-1.5 text-[13px]"
                  role="status"
                >
                  <span className="min-w-0 flex-1 truncate">
                    <strong>{fileName}</strong> changed on {prFile?.branch}, and you both changed{' '}
                    {prNewer.conflicts === 1 ? 'one passage' : `${prNewer.conflicts} passages`}.
                  </span>
                  <button
                    className="border-accent bg-accent text-white hover:opacity-90"
                    onClick={() => mergeBranchVersion(prNewer)}
                    title="Bring in the branch's changes and keep yours; where you both changed a passage, the draft shows both versions for you to pick from"
                  >
                    Merge
                  </button>
                  <button onClick={() => void takeBranchVersion(prNewer)} title="Replace the text here with the branch's version">
                    Take theirs
                  </button>
                  <button onClick={() => void keepMine()} title="Keep the text here; the next commit replaces the branch's version">
                    Keep mine
                  </button>
                </div>
              )}
              {prMerged !== null && (
                <div
                  className="flex items-center gap-2.5 border-b border-line bg-accent-soft px-3.5 py-1.5 text-[13px]"
                  role="status"
                >
                  <span className="min-w-0 flex-1">
                    Merged the newer version from {prFile?.branch} into your edits.
                    {prMerged.conflicts > 0 &&
                      ` ${prMerged.conflicts === 1 ? 'One passage you both changed shows' : `${prMerged.conflicts} passages you both changed show`} both versions in the draft: keep yours, theirs, or both.`}
                    {' '}⌘Z undoes it.
                  </span>
                  <button onClick={() => setPrMerged(null)}>OK</button>
                </div>
              )}
              {onDisk !== null && (
                <div
                  className="flex items-center gap-2.5 border-b border-line bg-accent-soft px-3.5 py-1.5 text-[13px]"
                  role="status"
                >
                  <span className="min-w-0 flex-1 truncate">
                    <strong>{fileName}</strong> changed on disk while you have unsaved edits here.
                  </span>
                  <button onClick={reloadFromDisk} title="Replace the text here with the version on disk">
                    Reload
                  </button>
                  <button onClick={() => setOnDisk(null)} title="Keep the text here; the next Save overwrites the disk">
                    Keep mine
                  </button>
                </div>
              )}
            </div>
          )}
          {/* Always the second row: with no bar above it, it would land in the auto row and shrink to a short draft's height. */}
          <div className="relative row-start-2 flex min-h-0" ref={mainBox}>
          {shownDraft && drafting.pane.open && (paneNarrow ? (
            <>
              <button
                className="flex h-full w-10 shrink-0 items-start justify-center rounded-none border-0 border-r border-line bg-panel pt-3 text-muted hover:border-0 hover:border-r hover:text-fg"
                onClick={() => setPaneOver(true)}
                title={`Draft ${shownDraft.n} (⌘⇧D puts it away)`}
                aria-label={`Show Draft ${shownDraft.n}`}
              >
                <Columns2 size={15} strokeWidth={1.75} aria-hidden />
              </button>
              {paneOver && (
                <div className="absolute inset-y-0 left-0 z-[4] w-1/2 border-r border-line shadow-lg" ref={paneOverlay}>
                  {pane}
                </div>
              )}
            </>
          ) : (
            <>
              <div className="h-full shrink-0" style={{ width: paneWidth }}>
                {pane}
              </div>
              <div
                className="w-1.5 shrink-0 cursor-col-resize border-x border-line bg-panel hover:bg-line"
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize the earlier draft"
                onPointerDown={dragPane}
              />
            </>
          ))}
          <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden" style={{ '--stet-strip': `${strip}px`, ...(draftChosen ? { '--stet-measure': `${draftChosen}px` } : {}) } as React.CSSProperties} ref={editorBox}>
            {/* Not until the last file has reopened, so an empty draft never flashes up before it. */}
            {booted && <Editor
              key={editorKey}
              liveMarkdown={settings?.liveMarkdown ?? true}
              doc={initialDoc}
              onReady={onReady}
              onAsk={client && editingPass ? (quote) => askAboutPassage(drafting.draft, quote) : null}
              onDocChange={() => {
                // A synced PR file is saved as it syncs (writeWorkingCopy).
                if (!sync.current) setDirty(true)
                const marks = view.current && passagesOf(view.current.state)
                if (workingPoint && marks?.spots.length) updatePoint(workingPoint.id, (x) => ({ ...x, spots: marks.spots, at: marks.at }))
                if (latest.current.prFile) syncUncommitted()
                syncSoon()
                if (editingStep) loop.current?.touch()
                touchPoint()
                checkMoved()
              }}
              onEdit={(tr, from) => rec.edit(tr, from)}
              onPrBase={onPrBase}
              onWords={(all, selected) => setWords((w) => (w.all === all && w.selected === selected ? w : { all, selected }))}
              onNotesChange={setNotesState}
              onPinClick={togglePin}
              onLayout={() => {
                if (bubblesOn.current || hereOn.current) setLayoutTick((t) => t + 1)
              }}
            />}
            {edges &&
              (['left', 'right'] as const).map((side) => (
                <div
                  key={side}
                  className="group absolute inset-y-0 z-[2] flex w-3 -translate-x-1/2 cursor-col-resize justify-center"
                  style={{ left: side === 'left' ? edges.left : edges.right }}
                  role="separator"
                  aria-orientation="vertical"
                  aria-label={`Resize the draft (${side} edge)`}
                  title="Drag to widen the draft; double-click for the default"
                  onPointerDown={(e) => dragDraft(e, side)}
                  onDoubleClick={resetDraftWidth}
                >
                  <span className="w-px bg-transparent group-hover:bg-line-strong" />
                </div>
              ))}
            {place === 'Line' && margin && (
              <NoteMargin lines={margin.lines} left={margin.left} selectedId={selectedId} ctx={noteCtx} onOpen={togglePin} onClose={() => setSelectedId(null)} />
            )}
            {reader && <Activity mode={cardOpen && place !== 'Line' ? 'visible' : 'hidden'}>
            <Reader
              {...reader}
              editingPass={editingPass}
              comparing={comparing || paneShown}
              pass={shownPass}
              passes={passes}
              width={cardWidth}
              onResize={dragCard}
            >
              {briefOpen && (
                <div className="stet-scroll min-h-0">
                  <BriefLetter brief={brief} onBriefChange={(b) => void onBriefChange(b)} onDone={() => toggleBrief(false)} />
                </div>
              )}
              <Activity mode={briefOpen ? 'hidden' : 'visible'}>
                  <ShapeCard
                    key={`${editorKey}:${drafting.draft}`}
                    passes={passes}
                    activePass={activePass}
                    face={cardFace}
                    reading={status === 'thinking'}
                    error={status === 'error' ? statusError : null}
                    waitingForDraft={waitingForDraft}
                    onOpenBrief={() => toggleBrief(true)}
                    briefChanged={(() => {
                      const at = read[readKey('shape', activePass)]
                      return at !== undefined && at !== briefKey(brief) && !!shownPass.impression
                    })()}
                    onReread={rereadNow}
                    hereInSight={hereInSight}
                    onShowWhere={showWhere}
                    onOpenLetter={() => setCardFace('letter')}
                    onOpenPoint={openPoint}
                    onPointStatus={setPointStatus}
                    ctx={noteCtx}
                    checking={checking !== null && checking === shownPass.current}
                    opening={openingIds}
                    onSend={(id, text) => void talkPoint(id, 'reply', text)}
                    onCheck={(id) => void talkPoint(id, 'check')}
                    onJump={jumpToSpot}
                    onSelectPass={goToPass}
                    onNewPass={startPass}
                    onNewReview={startReview}
                    onStartOver={() => startOver()}
                    draft={drafting.draft}
                    earlier={drafting.drafts}
                    onStartDraft={startDraft}
                    answers={drafting.answers}
                    compareWith={drafting.drafts.length ? drafting.drafts.at(-1)!.n : null}
                    moved={moved}
                    comparing={comparing}
                    compareError={compareError}
                    onCompare={() => void compareNow()}
                    onStepToLine={() => changeDepth('line')}
                    onAddPoint={addPoint}
                    onTalk={() => {
                      loop.current?.cancelPending()
                      setCardFace('talk')
                    }}
                    onPlanFace={() => setCardFace('plan')}
                    onTalkSend={talk}
                    onAcceptPlan={acceptPlan}
                    onStartPlanDraft={(plan, blank) => startDraft([], blank, plan)}
                    rescoring={rescoring === activePass}
                    about={askAbout}
                    onClearAbout={() => setAskAbout(null)}
                  />
              </Activity>
            </Reader>
            </Activity>}
          </div>
          </div>
        </div>
      </main>

      {showOpenPr && (
        <OpenPrDialog
          onOpen={openPr}
          onClose={() => setShowOpenPr(false)}
          listSynced={settings?.sync ? () => listSynced(settings.sync!) : null}
          onOpenSynced={openSynced}
          onRemoveSynced={(entry) => removeSynced(settings!.sync!, entry.identity)}
          openNow={prFile ? identityOf(prFile) : undefined}
        />
      )}
      {showCommit && prFile && <CommitDialog file={prFile} onCommit={commitPr} onClose={() => setShowCommit(false)} />}
      {showWelcome && settings && (
        <div inert={showOpenPr} className={showOpenPr ? 'relative z-0' : undefined}>
          <Welcome
            quartet={settings.quartet}
            provider={settings.provider}
            onPick={(provider) => void onSaveSettings({ ...settings, provider, model: providerPreset(provider).defaultModel })}
            onSample={() => void openSample()}
            // Cancelling either dialog leaves the welcome screen up, to pick another way in.
            onOpen={() => void open().then((opened) => opened && closeWelcome())}
            onOpenPr={platform.commands && platform.files ? () => setShowOpenPr(true) : undefined}
            onClose={closeWelcome}
            onBlank={() => void newDraft()}
          />
        </div>
      )}
      {showSettings && settings && (
        <SettingsPage
          settings={settings}
          onSave={(s) => void onSaveSettings(s)}
          onClose={() => setShowSettings(false)}
          fileName={fileHandle.current === null ? null : fileName}
          recording={platform.files ? recording : null}
          onRecording={(on) => void setRecordingFor(on)}
          onReplay={() => {
            setShowSettings(false)
            setShowReplay(true)
          }}
          onResetFile={() => {
            startOver(true)
            setShowSettings(false)
          }}
        />
      )}
      {showReplay && (
        <ReplayPage
          current={replaySource}
          openSession={() => platform.openSession()}
          onClose={() => setShowReplay(false)}
        />
      )}
      {leaving && (
        <Dialog title={`Save changes to ${leaving.name}?`} id="leaving" onClose={() => leaving.answer('cancel')}>
          <div onKeyDown={(e) => e.key === 'Escape' && leaving.answer('cancel')}>
            <Muted>Your edits since the last save are lost if you don't save them.</Muted>
            <Footer>
              <button className="mr-auto" onClick={() => leaving.answer('discard')}>
                Don't save
              </button>
              <button onClick={() => leaving.answer('cancel')}>Cancel</button>
              <button className={primary} autoFocus onClick={() => leaving.answer('save')}>
                Save
              </button>
            </Footer>
          </div>
        </Dialog>
      )}
    </div>
  )
}

/** Whether the open PR file's changes have reached the sync server, in the footer beside its branch. */
function SyncMark({ status, onSyncAgain }: { status: SyncStatus; onSyncAgain: () => void }) {
  if (status.state === 'removed')
    return (
      <button className="quiet-action flex shrink-0 items-center gap-1 text-muted" title="This file was removed from sync, so it is saved only on this computer. Sync it again to your server." onClick={onSyncAgain}>
        <CloudOff size={14} strokeWidth={1.75} aria-hidden /> Not synced · Sync again
      </button>
    )
  const [Icon, label, title, tone] =
    status.state === 'synced'
      ? [Cloud, 'Synced', 'Everything here has reached your sync server.', 'text-muted']
      : status.state === 'pending'
        ? [CloudUpload, 'Syncing', 'Sending changes to your sync server…', 'text-muted']
        : [CloudOff, 'Not synced', `${status.error} Changes are kept here and sent once it answers.`, 'text-caution']
  return (
    <span className={`flex shrink-0 items-center gap-1 ${tone}`} title={title} role="status">
      <Icon size={14} strokeWidth={1.75} aria-hidden /> {label}
    </span>
  )
}
