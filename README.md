# Stet

A writing tool where AI critiques and questions but never writes.

Stet is a desktop Markdown editor with an editor built in. It reads your draft against what you said the piece is for, tells you what a reader would run into, and asks you to fix it. Every word in the draft gets there through your keyboard: there is no button, menu, or setting that puts the model's words in your document.

*Stet* is the proofreader's mark for "let it stand."

## Why not ask a chatbot?

You can paste a draft into a chat and ask for feedback. Two things go wrong. Tell a chat not to rewrite, and a long session forgets; the worst rewrite is the one you don't notice, because it reads almost like you. Stet can't rewrite: there is no code path from the model to your draft, so the rule doesn't depend on a prompt holding. And a chat answers every question in the same shape, a long reply. Stet shapes feedback by the work at hand. The big picture (why the piece exists, who it's for, whether the order carries them) comes as a letter you work through point by point, with a score that goes up as you do. Sentence-level problems come as comments pinned to the lines they're about, and they stay on those lines as you edit.

## How it reads

1. **Shape.** Stet reads the whole piece and writes a short letter: who it read the piece as being for, a score out of five, what works, and up to four points in the order to work them. Where the draft leaves its purpose or reader unclear and the feedback depends on it, the letter asks you first; your answer becomes the brief it reads against. Open a point and Stet marks the passage. Change it, and Stet says what the change did and what's left, then marks the point done and scores the piece again. When every point is done, it says what still keeps the score where it is.
2. **Line.** Notes on clarity and copy appear as pins beside the lines they're about. Edit a line and Stet follows up on its note.

You can also paste someone else's review. Stet splits it into their points, in their order, and you work them the same way. It doesn't judge their feedback or add its own.

When feedback asks for a different piece rather than fixes, start a new draft. The last one stays beside you, read only, while you rewrite; then Stet reads the new draft against the old one and the feedback: what it answered, what it lost, and what's new.

Stet reads only when you ask. It uses the `claude` or `codex` CLI you're already logged into, so it runs on your Claude or ChatGPT plan and never stores a token.

## Where your draft goes

Your draft goes to Anthropic or OpenAI through the CLI you picked, under that CLI's own terms, and nowhere else. Stet has no server, no account, and no telemetry. Notes, briefs and conversations stay on your computer. Stet itself goes online only to check GitHub for a newer release, and through your `gh` login when you open a pull request or add a GitHub repo as a research source.

## Install

Download the latest installer for macOS, Windows, or Linux from [Releases](https://github.com/joelhans/stet/releases). The macOS app is signed and notarized. The Windows installer isn't signed yet, so the first time, SmartScreen may say it protected your PC: click **More info**, then **Run anyway**.

Then install and log into [Claude Code](https://code.claude.com/docs/en/overview) or [Codex](https://developers.openai.com/codex/cli) from a terminal.

## Develop

Needs Node 26, pnpm, and [Rust](https://rustup.rs).

    pnpm install
    pnpm --filter @stet/app desktop   # the app
    pnpm dev                          # browser build for UI work; no CLI providers
    pnpm --filter @stet/site dev      # the website (apps/site)
    pnpm test
    pnpm check

`AGENTS.md` describes how the app is put together.

## Feedback

Stet got a note wrong? [Tell us which one](https://github.com/joelhans/stet/issues/new?template=wrong-note.yml); those reports tune the reader. Bugs, ideas, and pull requests are in [CONTRIBUTING](CONTRIBUTING.md).

## License

Stet is under the [MIT License](LICENSE).

Stet bundles [Manrope](https://github.com/sharanda/manrope) and [iA Writer Duo](https://github.com/iaolo/iA-Fonts), both under the [SIL Open Font License](https://openfontlicense.org); their licenses are in `apps/app/public/fonts/`. Icons are [Lucide](https://lucide.dev) (ISC).
