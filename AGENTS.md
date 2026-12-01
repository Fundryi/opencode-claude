# Project rules

Maintained fork of `openchamber/opencode-claude` (MIT; upstream archived at 1.7.0). It runs Claude Code in OpenCode and OpenChamber through the Claude Agent SDK, with the user's own Claude Code setup (settings, `CLAUDE.md`, hooks, plugins).

## Names

- npm package: `@fundryi/opencode-claude`.
- Keep the provider id `claude-code` and the picker label "Claude Code". User configs and routing rules reference them.

## Build and test

- `bun install`, `bun run compile`, `bun test/run.ts`.
- Run tests without the `OPENCHAMBER_*` variables a shell inside OpenChamber inherits: `OPENCHAMBER_RUNTIME` renames the tool bridge and breaks tests. On Windows, `smoke.ts`, `cli-probes`, `config-dirs` and `setup-order` fail on Unix-path assumptions from upstream.
- The built plugin updates the Claude Agent SDK by itself at every start (`src/sdk-update.ts`), so `package.json` and `bun.lock` can change without anyone editing them. Commit those bumps with the next change.
- `dist/` is committed, so `opencode plugin add github:Fundryi/opencode-claude` installs without a build step. Run `bun run compile` before every commit; a commit with stale `dist/` ships old code. Never add a `build`, `prepare`, `prepack`, `install`, `preinstall` or `postinstall` script: npm then "prepares" a GitHub install, and OpenCode's installer fails at that step ("git dep preparation failed").
- The repo is also an OpenChamber extension: the `openchamber` block in `package.json` hands the `plugin/` folder (a re-export of `dist/`) to OpenChamber's OpenCode. OpenChamber copies the repo without `node_modules` and offers an update only when `version` goes up, so raise it with every release. Check the package with `openchamber-guest-check` (in openchamber-sync's `node_modules/.bin`).
- A copy without `node_modules` installs its own packages at the first start (`src/sdk-update.ts`: Bun, else npm). Keep every external import in `src/` dynamic and going through `importDependency()` in `src/query.ts`: the plugin must load before its packages exist, and the runtime caches a failed bare import, so after the install the fallback imports the package by file URL.
- Build and release locally. No GitHub Actions or any other CI; do not add workflow files.
- Prefer a real check (a live OpenCode turn, title, compaction) over new test code. If a test is needed, extend an existing one.

## Code

- Plugin code (`src/`) uses Node APIs only, never `Bun.*`: OpenChamber's bundled OpenCode server loads plugins in Node, where `Bun` is undefined. The proxy serves through `node:http`, which Bun runs too. `tsconfig.json` lists only Node types, so a `Bun` global in `src/` fails the build; `test/node-runtime-regression.ts` builds the plugin and drives the proxy in real Node. Tests and scripts may still use Bun.
- No new code comments. Only a one-line comment for a critical constraint no name or test can express. Leave upstream's existing comments unless asked to remove them.
- Meta requests (title, summary, generate) start Claude Code with `settingSources: []`, so Claude Code does not read `settings.json` itself. Its `env` block (endpoint, token) is passed in through `settingsEnv()` in `src/auth-env.ts`. The models probe in `src/query.ts` must not get it: a user's `ANTHROPIC_DEFAULT_*_MODEL` would hide models from the list. With a non-Anthropic `ANTHROPIC_BASE_URL`, the probe runs twice (plain login, then only endpoint, token and `CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY=1` from `gatewayProbeEnv()`) and merges both lists: the gateway list alone misses models it names differently. Both probes get the rest of that `env` block through `probeSettingsEnv()` (so flags like `CLAUDE_CODE_DISABLE_FAST_MODE` apply), minus endpoint, credential and model-override keys. Hooks and plugins stay off for the probe (`settingSources: []`): it runs every 10 minutes with no chat behind it.

## Writing

- English only. No model version numbers in docs or rules.
- Keep the README's trademark note.

## Git

- Public repo: no private data (names, emails, local paths, tokens, real exports) in commits.
- Commit author: the GitHub noreply address.
- The owner reviews every diff before a commit or push.
