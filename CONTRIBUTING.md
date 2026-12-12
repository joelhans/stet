# Contributing to Stet

Stet is young, and the most useful thing you can send is a report from your own writing.

## Reports

- **A note that was wrong or useless.** Use the [wrong note](https://github.com/joelhans/stet/issues/new?template=wrong-note.yml) form. Each one goes into `docs/wrong-notes.md`, and prompt changes are checked against that log, so these reports make the reader better for everyone.
- **Something broken.** Use the [bug](https://github.com/joelhans/stet/issues/new?template=bug.yml) form, with the Stet version from About Stet (in the Stet menu on macOS, in Help on Windows and Linux).
- **An idea.** Use the [idea](https://github.com/joelhans/stet/issues/new?template=idea.yml) form, and start from the writing you were doing.

Issues are public. Paste only as much of a draft as you're comfortable sharing.

## Pull requests

Fixes for bugs are welcome. For anything bigger, such as a feature, a new setting, or a change in how the reader judges a draft, open an issue first. What Stet does is a product call, and it's easier to agree on before you write the code.

A few things won't change, whatever the pull request:

- **The model never writes in the draft.** No insert, copy, or apply control on anything it says. Wording reaches the page only through the writer's keyboard.
- **No server, no accounts, no API keys.** Stet reads with the `claude` or `codex` CLI the writer is already logged into.
- **The desktop app spawns only `claude`, `codex`, `gh`, and `git`.**

`AGENTS.md` describes how the app is put together and the rest of its rules. Read the parts your change touches.

## Working on it

Needs Node 26, pnpm, and [Rust](https://rustup.rs).

    pnpm install
    pnpm --filter @stet/app desktop   # the app
    pnpm dev                          # browser build for UI work; no model
    pnpm test
    pnpm check

Before you open a pull request, run `pnpm check` and `pnpm test`. For a change you can see, include a screenshot.

By contributing, you agree that your work is released under the [MIT License](LICENSE).
