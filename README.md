# Stet

A writing tool where AI critiques and questions but never writes.

Stet is a desktop Markdown editor with an editor built in. It reads your draft against what you said the piece is for, tells you what a reader would run into, and asks you to fix it. Every word in the draft gets there through your keyboard: there is no button, menu, or setting that puts the model's words in your document.

*Stet* is the proofreader's mark for "let it stand."

## How it reads

1. **Brief.** Say why the piece exists, who it's for, and what they'll take away. Stet asks about the brief before it reads the draft, then judges everything against it.
2. **Shape.** Stet reads the whole piece and writes a short letter: a score out of five, what works, and up to four points in the order to work them. Open a point and Stet marks the passage. Change it, and Stet says what the change did and what's left, then marks the point done and scores the piece again. When every point is done, it says what still keeps the score where it is.
3. **Line.** Notes on clarity and copy appear as pins beside the lines they're about. Edit a line and Stet follows up on its note.

You can also paste someone else's review. Stet splits it into their points, in their order, and you work them the same way. It doesn't judge their feedback or add its own.

When feedback asks for a different piece rather than fixes, start a new draft. The last one stays beside you, read only, while you rewrite; then Stet reads the new draft against the old one and the feedback: what it answered, what it lost, and what's new.

Stet reads only when you ask. It uses the `claude` or `codex` CLI you're already logged into, so it runs on your Claude or ChatGPT plan and never stores a token. An OpenAI-compatible API key works too.

## Install

Download the latest installer for macOS, Windows, or Linux from [Releases](https://github.com/joelhans/stet/releases). The builds are unsigned; on macOS, run `xattr -dr com.apple.quarantine /Applications/Stet.app` once after installing.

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

## License

Stet is under the [MIT License](LICENSE).

Stet bundles [Manrope](https://github.com/sharanda/manrope) and [iA Writer Duo](https://github.com/iaolo/iA-Fonts), both under the [SIL Open Font License](https://openfontlicense.org); their licenses are in `apps/app/public/fonts/`. Icons are [Lucide](https://lucide.dev) (ISC).
