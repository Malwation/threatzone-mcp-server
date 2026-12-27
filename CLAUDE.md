# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

The official Threat.Zone MCP (Model Context Protocol) server. Provides VNC computer-use capabilities (screenshots, keyboard/mouse control) for the live view of a sandbox run. It has no clipboard or file-transfer tools: a running sandbox VM has no clipboard or file path, only key and mouse input. Defaults to **Streamable HTTP transport** for on-prem hosting; `MCP_TRANSPORT=stdio` flips it back to stdio for local CLI debugging. Structured as a multi-domain server where each feature domain (VNC, APIs) is self-contained; VNC tool handlers consume the shared `RemoteSession` interface.

## Commands

- `yarn build` — compile TypeScript to `dist/`
- `yarn start` — run the compiled server (`node dist/index.js`)
- `yarn start:dev` — run from source via ts-node (no watch mode, restart manually)
- `yarn check` — lint/format with Biome
- `yarn check:write` — lint/format and auto-fix
- `yarn test` — compile with `tsconfig.test.json` into `dist-test/` and run the `node:test` files in `test/`

**Note:** `yarn check` (without `run`) invokes yarn's built-in integrity check, not Biome. Always use `yarn run check` or `yarn run check:write`.

## Architecture

`src/index.ts` is a thin orchestrator: loads `.env` via `dotenv/config`, then branches on `MCP_TRANSPORT`. In HTTP mode it serves the Express app from `src/http-app.ts` (`createHttpApp`): one `/mcp` route plus `/healthz`, a fresh `McpServer` + `StreamableHTTPServerTransport` per MCP session (keyed by the `mcp-session-id` header), bound to `MCP_HTTP_HOST:MCP_HTTP_PORT` (defaults `127.0.0.1:7860`). In stdio mode it falls back to the original single-server `StdioServerTransport` boot. Both paths call `registerVncTools(server, ctx, sessionManager)` and `registerApiTools(server, ctx)`. On SIGINT/SIGTERM, `installShutdownHandlers` (`src/shutdown.ts`) calls `sessionManager.disconnectAll()` and exits with 130/143.

**Transport mode and the server disk.** `index.ts` parses `MCP_TRANSPORT` once (`parseTransportMode` in `src/shared/tool-context.ts`) and passes a `ToolContext` to `registerApiTools(server, ctx)`. Tools read the mode from that context, never from `process.env`. In HTTP mode no tool reads or writes a path on the server disk: the `tz_download_*` schemas have no `save_to`, and `tz_submit_sandbox` / `tz_submit_static` / `tz_submit_cdr` have no `file_path` (only `file_base64` + `filename`). A download over 25 MB returns the Public API URL and a `curl` command with a `<YOUR_API_TOKEN>` placeholder, and the server does not read the body. stdio mode keeps `save_to` and `file_path`. Keep this rule for every new tool.

Each feature domain lives in its own directory under `src/` and exports a `registerXxxTools(server)` function. To add a new domain, create the directory and add one call inside `startStdio` and `startHttp` in `index.ts` (the per-session McpServer setup).

**Session model.** `index.ts` creates one `SessionManager` per process (`SessionManager.forTransport(mode)`). Every HTTP MCP client gets its own transport + `McpServer`, but all of them share that manager. In HTTP mode:

- `connect` takes only `submission_uuid` (+ `api_token`). The session ID is `sha256(<token query value of the live-view link>)` as 64 hex chars (`liveViewSessionId` in `tools/connect.ts`). The caller cannot choose it. The raw token and the link query never appear in output.
- A second `connect` for the same link returns the same ID and reuses the connected client (`connectOrReuse`, one dial even for concurrent calls). A closed entry with that ID is dialed again.
- Every session tool requires `session_id`. There is no default session, so `getSession(undefined)` throws. An unknown or removed ID returns "Session not found or ended".

**Reconnect (both modes).** An entry keeps its dial config (link, plus cookie in stdio). When its socket closes (`RemoteSession.onClose`) or the HTTP idle timeout (`SESSION_IDLE_TIMEOUT_MS`, 5 minutes) fires, the entry stays and is marked closed. The stdio default does not move. Every session tool runs inside `sessionManager.run(id, fn)` (`withSession` in `register.ts`):

- A closed entry is dialed again before the call. Concurrent calls share one dial (`entry.redial`).
- A failed redial removes the entry and throws `LiveViewEndedError` with the redacted dial error (it holds the gateway close code, for example `code 4401`).
- If the socket closes while `fn` runs and `fn` throws, `run` dials once more in the same call (a run that ended gives `LiveViewEndedError` there, not "not connected"). After a successful dial, tools registered with `retry: true` (`screenshot`, `get_screen_size`, `wait_for_screen_change`) run again; the others throw `ConnectionLostError` (`CONNECTION_LOST`), because their input can have reached the VM in part. Calls still running on an entry that a failed redial removed get the same `LiveViewEndedError` (`entry.ended`).
- HTTP mode: `HTTP_CALL_LIMIT_MS` (60 s, `register.ts`) caps `wait_for_screen_change.timeout_ms` and the `delay_ms` arguments in the schema, and `durationMs` rejects `type_text` and `mouse_drag` calls whose delays add up to more. With a reconnect and a reference frame, one call stays under 90 s, below the hosted proxy timeout.
- `run` counts calls in flight. The idle timer never closes a busy entry, and it restarts when the call ends.
- An entry is removed on a failed redial, on `disconnect`, on shutdown, and after `SESSION_STALE_TIMEOUT_MS` (30 minutes) closed and unused. Timers are `unref()`ed.

stdio mode keeps `url` / `ws_url` / `ws_cookie`, a caller-chosen `session_id` and the default session, with no idle timeout. Only `disconnect` moves the default to another entry. In both modes, `register()` with an existing ID disconnects the old client.

**Fail fast on a refused dial.** `vencrypt-client.ts` rejects pending reads when the socket closes or fails, so a gateway that accepts the WebSocket and then closes it (4401) fails `connect()` at once, not after the 10 s handshake timeout. `ws-transport.ts` queues frames that arrive before the reader attaches.

### Shared (`src/shared/`)

- **`remote-session.ts`** — `RemoteSession` interface implemented by `VncClient`. Tool handlers consume sessions via this interface, so the tests can inject a fake client.
- **`errors.ts`** — `McpToolError` base class.

### VNC domain (`src/vnc/`)

- **`register.ts`** — `registerVncTools(server, ctx, sessionManager)` registers all 11 MCP tools with their Zod schemas. The schemas depend on `ctx.transportMode` (see Session model).
- **`tools/`** — One handler file per MCP tool (connect, disconnect, screenshot, send-key, type-text, mouse-click, mouse-move, mouse-drag, scroll, get-screen-size, wait-for-screen-change).
- **`protocol/`** — VNC protocol layer:
  - Three connection backends selected by probing security types: `rfb-backend.ts` (None/VNC-Auth), `ra2ne-client.ts` (RSA-AES), `vencrypt-client.ts` (VeNCrypt/TLS). All implement `RfbBackend`.
  - `vnc-client.ts` orchestrates backend selection, manages the `Framebuffer` for screenshots.
  - `session-manager.ts` holds named sessions: default session (stdio only), reuse by ID, close and idle cleanup.
  - `ws-transport.ts` provides WebSocket transport for websockify proxies.
  - `text-input.ts` turns text into keysyms on a US layout: Shift around every shifted character (QEMU never adds Shift), Return for `\n`, Tab for `\t`. On QEMU (Windows sandboxes; ServerInit name `QEMU (<vm name>)`) non-ASCII returns an error before any key is sent, because QEMU drops keysyms that its US keymap lacks.
- **`errors.ts`** — `VncError` (extends `McpToolError` from `src/shared/errors.ts`) plus domain-specific error subclasses.
- **`tools/connect.ts`** — central dispatch. Accepted inputs: `submission_uuid` calls the Public API `GET /submissions/{uuid}/dynamic/session` (via `src/api/client.ts`, with `api_token` or `THREATZONE_API_TOKEN`) and dials the returned VNC link. stdio mode only: `url` takes a raw `ws://`/`wss://` URL and keeps its scheme, and `ws_url` (+ optional `ws_cookie`) takes a pre-built websockify URL. Bare UUIDs and submission page URLs in `url` are rejected. Output strips the URL query so the live-view token is never printed.

### API domain (`src/api/`)

- **`src/api/register.ts`** — `registerApiTools(server, ctx)` wires the read tool groups (account, config, submission browse/analysis/threat/dynamic/scan/network/url, downloads), the write tools (`submission-actions.ts`) and the submit tools (POST endpoints; consume plan quota). `ctx` is the `ToolContext` with the transport mode.
- **`src/api/client.ts`** — `apiRequest(opts)` typed fetch wrapper. Overloaded: `binary: true` returns `BinaryResponse` (`{ status, buffer, contentType, contentDisposition }`; a 202 answer of a download is returned as text, not as a file), otherwise returns parsed JSON. With `binary: true` and `maxBytes`, a body over the limit is not kept in memory (declared `Content-Length` over the limit: no body read; streamed body past the limit: stream cancelled), and the result is an `OversizeBinaryResponse` (`{ oversize, url, size, ... }`). Status→error class mapping for 400/401/403/404/409/410/422/429/5xx. `body instanceof FormData` passes through verbatim (no JSON-stringify, no manual `Content-Type`). Token resolved via `getApiToken(opts.apiToken)` — per-call arg overrides env var.
- **`src/api/errors.ts`** — `ApiError extends McpToolError` plus 9 subclasses keyed off the canonical error `code` enum (UNAUTHORIZED, NOT_FOUND, RATE_LIMIT_EXCEEDED, etc.). `apiErrorResult(err)` formats CallToolResult with `Error [<code>]: <message>`, a `Details: <json>` line when the API sends `details`, a `Hint:` line for a retention or storage error (`retention-hints.ts`), and `isError: true`.
- **`src/api/config.ts`** — env helpers: `getApiBaseUrl()` (default `https://app.threat.zone/public-api`, strips trailing slash), `getApiToken(override?)`.
- **`src/api/path.ts`** — `apiPath` tagged template builds every request path. It encodes each path parameter with `encodeURIComponent`. It rejects an empty value and a dot segment (`.` or `..`, also encoded) with `INVALID_PATH_PARAMETER`.
- **`src/api/tools/`** — one file per logical endpoint group: `account.ts`, `config.ts`, `submission-browse.ts`, `submission-analysis.ts`, `submission-threat.ts`, `submission-dynamic.ts`, `submission-scan.ts`, `submission-network.ts`, `submission-url.ts`, `downloads.ts`, `submit.ts`. All tool names are `tz_*` prefixed (collision-free with VNC tool names).
- **`src/api/tools/submission-actions.ts`** — write tools: tags add and remove, the private flag, delete, dynamic session extend, dynamic session stop and URL session extend. Each tool sets an annotation from `annotations.ts`.
- **`src/api/tools/annotations.ts`** — tool annotation presets: `READ_ONLY`, `NON_DESTRUCTIVE_WRITE`, `DESTRUCTIVE_WRITE`. Write tools use `NON_DESTRUCTIVE_WRITE` or `DESTRUCTIVE_WRITE`.
- **`src/api/tools/submission-filters.ts`** — shared filter schema (`SUBMISSION_FILTERS`) and the query builder `submissionFilterQuery`.
- **`src/api/tools/levels.ts`** — `SUBMISSION_LEVELS`, the threat level values for filters.
- **`src/api/tools/list-envelope.ts`** — shared description text for list results and paging (`LIST_ENVELOPE`, `PAGE_PAGING`, `OFFSET_PAGING`, `NETWORK_BACKGROUND_NOTE`).
- **`src/api/tools/one-or-many.ts`** — `oneOrMany(values)` builds a "one value or a list" enum schema without a `$ref`; `toList` turns the value into a list for the query.

## Landmines

- **`rfb2` has no published types.** `src/vnc/protocol/rfb2.d.ts` is hand-written from runtime inspection. If upgrading `rfb2`, verify augmented properties (`redShift`, `greenShift`, `blueShift`, `bpp`, `depth`) at runtime.
- **`skipLibCheck: true` is load-bearing** — removing it breaks the build due to `rfb2` lacking proper type exports.
- **Stdout is the MCP transport when `MCP_TRANSPORT=stdio`.** Any `console.log()` corrupts the protocol stream in stdio mode. The codebase uses `console.error()` for debug output everywhere — keep doing that, since the server can be flipped back to stdio at any time and a stray `console.log` would only surface then.
- **Framebuffer assumes little-endian** pixel layout. Big-endian VNC servers will produce garbled screenshots.
- **The container cannot write to `/app`.** The image runs as uid 10001 and `/app` stays owned by root. Do not add code that writes next to the app files.

## Public API contract

Read the "Public API contract" section of `AGENTS.md` before you change a `tz_*` tool or `connect`.

## Environment variables

Loaded from `.env` via `dotenv/config` at startup. See `.env.example` for the canonical template.

| Variable | Default | Purpose |
|---|---|---|
| `MCP_TRANSPORT` | `http` | `http` (Streamable HTTP) or `stdio` (local CLI) |
| `MCP_HTTP_HOST` | `127.0.0.1` | HTTP listener bind address; flip to `0.0.0.0` only behind a reverse proxy |
| `MCP_HTTP_PORT` | `7860` | HTTP listener port (route is always `/mcp`, plus `/healthz`) |
| `VNC_CONNECT_TIMEOUT` | `10000` ms | Connection timeout |
| `VNC_SCREENSHOT_TIMEOUT` | `5000` ms | Framebuffer update timeout |
| `THREATZONE_API_TOKEN` | — | API token for Public API (required when any API tool is invoked). Per-tool `api_token` arg overrides. |
| `THREATZONE_API_BASE_URL` | `https://app.threat.zone/public-api` | API base URL. |