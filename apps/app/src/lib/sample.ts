import type { Brief } from '@stet/core'
import { platform } from '../platform/index.js'

/**
 * The draft "Try the sample" opens: a short post with the problems a first
 * read should find (the point arrives late, a number with nothing behind it,
 * a sentence that runs on, a typo, "standup" spelled two ways, an ending that
 * stops), and a brief already filled in so the reader has something to judge
 * against. On desktop it is an ordinary file in the app's data folder, so it
 * keeps its notes and passes like any other.
 */
export const SAMPLE_NAME = 'stet-sample.md'

export const SAMPLE_TEXT = `---
title: "We stopped doing standups"
---

# We stopped doing standups

Every morning at 9:30 for three years, the six of us got on a call and said what we did yesterday, what we would do today, and whether anything was in our way. It took fifteen minutes on a good day. On a bad day it took forty.

Standups come from Scrum, which comes from a 1986 paper about Japanese manufacturing. The idea was that a team that talks every day catches problems early. Big companies adopted the practice in the 2000s, and small teams copied the big companies, because that is what small teams do.

We were a small team. We copied them.

In March we replaced the daily stand-up with a written update in a shared channel, posted whenever each person started their day, and a single thirty-minute call on Thursdays for anything that needed a conversation, which turned out to be less than we expected but more than zero, and the Thursday call has never once ended early.

Productivity went up 40%.

The written updates were better than the spoken ones. People wrote what they were actually stuck on, because they had time to think about it. Nobody had to recieve a status report they didn't need at the exact moment it was given. And the people in other time zones finally got to read what the rest of us were doing, instead of hearing about it secondhand.

Some things got worse. Two new hires said they felt disconnected in their first month, and one of them almost quit. We had not noticed how much the daily call did to make a new person feel like part of the team.

If you run a small team, try it for a month.
`

export const SAMPLE_BRIEF: Brief = {
  purpose: 'Small teams copy big-company rituals like the daily standup without asking what the ritual is for.',
  audience: 'Engineering managers of teams of three to ten people, who run a standup because they always have.',
  promise: 'Decide whether their standup earns its fifteen minutes, and know what to try instead and what it costs.',
  flow: ['What our standup was', 'Where the ritual came from', 'What we replaced it with', 'What got better', 'What got worse', 'How to decide for your team'],
  updatedAt: new Date(0).toISOString(),
}

/** The sample is not the writer's own work: it never joins Open Recent, so the welcome screen keeps coming back until a real draft has been opened or saved. */
export const isSample = (path: string): boolean => /[\\/]sample[\\/]/.test(path) && path.endsWith(SAMPLE_NAME)

/**
 * Where the sample lives on desktop, written the first time it is asked for.
 * A sample the writer has already worked on is left as it is. Null in the
 * browser build, which opens it as an unsaved draft.
 */
export async function samplePath(): Promise<string | null> {
  const files = platform.files
  if (!files) return null
  const dir = `${(await files.dataDir()).replace(/[\\/]$/, '')}/sample`
  const path = `${dir}/${SAMPLE_NAME}`
  if (!(await files.exists(path))) {
    await files.mkdir(dir)
    await files.write(path, SAMPLE_TEXT)
  }
  return path
}
