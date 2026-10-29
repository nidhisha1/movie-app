# Live Architecture Diagrams

Listens to a meeting transcript, asks Claude to turn the architecture discussion into a Mermaid diagram every 30–60 seconds, and pushes each update to a mobile-friendly web viewer.

**Status:** Phase 1 (core loop, offline-testable). Transcript sources today: *replay* of recorded transcripts. Local microphone (Phase 2) and Webex (Phase 3) are not built yet. See [Roadmap](#roadmap).

```mermaid
flowchart LR
  src["Transcript source<br/>(replay today; mic, Webex later)"] --> buf["Transcript buffer<br/>45 s or N words"]
  buf --> red["Redactor<br/>(no-op by default)"]
  red --> eng["Diagram engine<br/>Claude + Mermaid validation"]
  eng --> store["Diagram store<br/>version history"]
  store --> hub["SSE hub"]
  hub --> web["Web viewer<br/>pan/zoom, history, export"]
```

## Quick start

Requires Node 20+ (developed on 22).

```bash
npm install
cp .env.example .env          # then set ANTHROPIC_API_KEY
npm run dev                   # server on :8080, web dev server on :5173
```

Open <http://localhost:5173>, pick a transcript and a speed, and press **Start session**. The viewer opens on `/s/<session id>`; share that URL with anyone who should watch.

No API key? Run with the built-in deterministic fake model to see the UI work:

```bash
LLM_PROVIDER=fake npm run dev
```

Production-style (single process serving the built web app):

```bash
npm run build
PROJECT_ROOT=$PWD node server/dist/index.js     # http://localhost:8080
```

Docker: `cp .env.example .env && docker compose up --build`. (The image has not been built in CI yet; see Known gaps.)

## Configuration

Non-secret settings live in [`config.yaml`](config.yaml). A few can be overridden by environment variables. **Secrets are only ever read from the environment** and never from `config.yaml`.

| Setting | Default | Meaning |
|---|---|---|
| `buffer.intervalMs` | 45000 | Trigger a diagram update this often… |
| `buffer.maxNewWords` | 150 | …or when this many new words accumulate, whichever comes first |
| `buffer.minIntervalMs` | 20000 | Never update more often than this (prevents churn) |
| `buffer.minMeaningfulWords` | 12 | Skip the update if there are fewer real words than this (filler words don't count) |
| `llm.provider` | `anthropic` | `anthropic`, `bedrock`, or `fake` (demo/e2e only) |
| `llm.model` | `claude-sonnet-5-5` | For Bedrock use `anthropic.claude-sonnet-5-5` |
| `llm.baseUrl` | `null` | Enterprise gateway/proxy for `provider: anthropic` |
| `llm.awsRegion` | `null` | Required for `provider: bedrock` |
| `llm.effort` | `medium` | `low` is faster/cheaper, `high` is more thorough |
| `llm.maxTokens` | 8000 | Output cap per call |
| `llm.refusalFallback` | `true` | Direct API only: let the API retry a safety refusal on a fallback model |
| `diagram.promptFile` | `prompts/diagram-system.md` | The editable system prompt |
| `diagram.conventionsFile` | `null` | Optional team conventions appended to the prompt (see `prompts/conventions.example.md`) |
| `retention.transcriptAfterEndMs` | 0 | Transcript is purged from memory this long after the session ends |
| `retention.diagramAfterEndMs` | 24 h | Diagram history is kept this long after the session ends |
| `server.frameAncestors` | `['self']` | Who may embed the viewer in an iframe (add Webex origins for an Embedded App) |
| `server.maxConcurrentSessions` | 3 | |

Environment variables: `ANTHROPIC_API_KEY`, standard AWS credentials (Bedrock), `ADMIN_TOKEN` (if set, creating/stopping sessions needs `Authorization: Bearer <token>`), `LOG_LEVEL`, and overrides `PORT`, `PUBLIC_BASE_URL`, `LLM_PROVIDER`, `LLM_MODEL`, `LLM_BASE_URL`, `AWS_REGION`, `LLM_EFFORT`, `BUFFER_INTERVAL_MS`, `BUFFER_MIN_INTERVAL_MS`, `BUFFER_MAX_NEW_WORDS`, `BUFFER_MIN_MEANINGFUL_WORDS`, `MAX_CONCURRENT_SESSIONS`.

### Using Bedrock or an enterprise gateway

```yaml
llm:
  provider: bedrock
  model: anthropic.claude-sonnet-5-5
  awsRegion: eu-west-1
```

Credentials come from the standard AWS chain (role, profile, env). Or keep `provider: anthropic` and point `llm.baseUrl` at the approved gateway. Everything outbound (LLM, later transcription) is configuration, so it can be pointed at bank-approved endpoints.

### Editing the prompt

`prompts/diagram-system.md` is read when a session starts, so edit and start a new session. Put house style (C4 levels, naming, notation) in a conventions file and set `diagram.conventionsFile`.

## How an update works

1. Final transcript segments enter the **buffer**. It flushes on the interval or word count, never faster than `minIntervalMs`, skipping filler-only content. A failed (retryable) update keeps its lines for the next attempt.
2. Lines pass the **redactor** (a pluggable hook; no-op by default) and go to the **engine** with the current diagram and a short rolling summary, so context stays bounded on long calls.
3. Claude returns structured output: the full updated Mermaid, a change note, the new summary and a `changed` flag. The diagram must keep existing node IDs and only change what the conversation changed.
4. The engine **validates** the Mermaid (parsed with Mermaid itself). On a parse error it retries once, feeding the error back; if it fails again the previous diagram stays and the failure is logged.
5. A new version is stored and pushed over **SSE**. If the LLM or source fails, the viewer keeps the last good diagram and shows a status message; the session keeps retrying.

## API

| | |
|---|---|
| `POST /api/sessions` | `{ "source": { "type": "replay", "file": "transcripts/mobile-banking.json", "speed": 4 } }` → `201 { id, viewerUrl }` |
| `POST /api/sessions/:id/stop` | Stop a session (final update first) |
| `GET /api/sessions/:id` | Status, version count, token usage |
| `GET /api/sessions/:id/versions[/:n]` | Version history / one version |
| `GET /api/sessions/:id/events` | SSE: `snapshot`, `diagram`, `status`, `transcript`, `ended` |
| `GET /api/fixtures` | Replayable transcripts |
| `GET /healthz` | |

Session IDs are 128-bit random values (22 chars), so viewer URLs are unguessable. Viewer auth is a hook (`server/src/auth/viewerAuth.ts`) that allows everyone by default and is ready for SSO.

## Testing

```bash
npm test            # unit + integration (no network, ~5 s)
npm run lint        # type-check server and web
npm run e2e         # Playwright: desktop, iPhone 13 and Pixel 7 emulation (builds the web app, uses the fake model)
npm run test:llm    # runs both fixtures through the REAL model; costs tokens; needs ANTHROPIC_API_KEY
```

- `fixtures/transcripts/*.json` are generated by `node scripts/gen-fixtures.mjs`. Each carries an `expected` block (components that must appear, connections that must exist, and things that corrections must have removed). Edge direction is ignored because pub/sub can be drawn either way, and `a|b` lists alternative names.
- `test:llm` feeds each fixture to the engine in batches (simulating the buffer interval), then checks the expectations, node-ID stability across updates (≥ 80%), no failed updates, and per-call latency < 60 s. It runs each fixture twice (`LLM_TEST_RUNS`) and prints token usage.
- In this repo's Playwright config, Chromium is taken from `/opt/pw-browsers/chromium` if present (override with `PW_CHROMIUM_PATH`); elsewhere run `npx playwright install chromium`.
- Manual checks that automation can't cover: real iOS Safari and Android Chrome (pinch/pan, exports), a live Webex call, and a real-key run of `test:llm`.

### Mermaid validation

The server validates diagrams by running Mermaid's parser under jsdom (`server/src/diagram/mermaidValidator.ts`), so no browser is needed. Before parsing it applies cheap guards: must start with `flowchart`/`graph`/C4, ≤ 50 KB, no `click` directives or `<script>`. The viewer renders with `securityLevel: 'strict'` and without HTML labels (so PNG export works).

## Security and privacy

- No audio is handled in Phase 1. Transcripts are held in memory only and purged when the session ends (`retention`).
- Secrets come from environment variables; `.env` is git-ignored. Logs are structured per session and contain no transcript text.
- The viewer sets a CSP and uses `frame-ancestors` (not `X-Frame-Options`) so it can be embedded where you allow.
- A pluggable redaction step runs before text reaches the LLM (no-op now; a regex redactor is planned for Phase 4).

## Roadmap

1. **Phase 1, core loop (this repo):** replay → buffer → Claude → live viewer.
2. **Phase 2, local live:** `LocalMicSource` with Whisper (faster-whisper sidecar).
3. **Phase 3, Webex live:** a meeting-bot source, the viewer link and a consent notice posted in the meeting chat. Recall.ai is the quickest pilot route; a self-hosted bot is likely the right long-term choice for a bank (it keeps meeting audio inside your infrastructure). Needs an InfoSec decision first.
4. **Phase 4, hardening:** OIDC viewer auth, regex PII redaction, persistent store, Webex Embedded App, Bedrock self-test.

## Known gaps

- The Docker image has not been built (no Docker daemon in the authoring environment). The runtime install and start were exercised by hand.
- `test:llm` has not been run against a real model yet.
- Only the in-memory store exists; restarting the server drops sessions.
