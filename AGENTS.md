# AGENTS.md

## Landmines

- **`rfb2` types are hand-crafted**: `src/vnc/protocol/rfb2.d.ts` was written by inspecting runtime objects — the npm package has no published types. If you upgrade `rfb2`, verify the augmented properties (`redShift`, `greenShift`, `blueShift`, `bpp`, `depth`, etc.) still exist at runtime by connecting to a test VNC server.
- **`skipLibCheck: true` is load-bearing**: Removing it breaks the build because `rfb2` has no proper type exports. Don't remove it thinking it's a shortcut.
- **Stdout is the MCP transport**: This server uses `StdioServerTransport`. Any `console.log()` corrupts the MCP protocol stream. Use `console.error()` for debug logging only.
- **Framebuffer assumes little-endian**: `src/vnc/protocol/framebuffer.ts` pixel conversion uses bit shifts without checking `isBigEndian`. Will produce garbled screenshots on big-endian VNC servers.

## Non-discoverable commands

- **Lint/format**: `yarn check` (without `run`) invokes yarn's built-in integrity check, not Biome. Always use `yarn run check` or `yarn run check:write`.
- **Dev run**: `yarn start:dev` uses `ts-node` directly (no watch mode). Restart manually after changes.

## Environment variables (not documented elsewhere)

| Variable | Used in | Default |
|---|---|---|
| `REDIS_URL` | `src/index.ts` | `null` (disables token-based connect) |
| `VNC_CONNECT_TIMEOUT` | `src/vnc/protocol/vnc-client.ts` | `10000` ms |
| `VNC_SCREENSHOT_TIMEOUT` | `src/vnc/protocol/vnc-client.ts` | `5000` ms |
| `VNC_DEFAULT_PORT` | `src/vnc/redis/token-resolver.ts` | `5901` |

## Retention errors

- `src/api/retention-hints.ts` adds one `Hint:` line to a retention or storage error. The hint tells the model if a retry helps. A `410 RETENTION_EXPIRED` is final: never add a retry for it.
- `test/fixtures/retention/` is a verbatim copy of the platform contract fixtures. Copy the files again when the platform changes them.

## Public API contract

The `tz_*` tools and `connect` call the ThreatZone public API (`https://app.threat.zone/public-api`).
These rules come from the Threat.Zone public API contract (PAC-31 to PAC-35).
Apply them to every change in `src/api/` and `src/vnc/tools/connect.ts`.

- PAC-31: Treat an enum value that the code does not know (a new `level`, a new session `state`) as
  final, not as pending. Never wait or loop on an unknown value.
- PAC-32: Add a new API value to a tool input enum only after the API accepts it.
- PAC-33: Tool inputs use the names and enums of the current OpenAPI document (`<base>/docs-json`).
  Tool results pass the API body through unchanged; do not rename or drop response fields.
  Exceptions: `tz_dynamic_session` removes the query of `link`; a download returns a 202 body as
  text; `tz_submission_delete` prints a confirmation.
- PAC-34: The MCP release ships on the same day as the API release that it follows. After an API
  contract change, regenerate `test/fixtures/public-api-operations.json` with
  `scripts/extract-public-api-operations.mjs`, then run
  `yarn biome format --write test/fixtures/public-api-operations.json` and `yarn test`.
- PAC-35: Keep safe defaults: TLS verification stays on, the API token never appears in output or
  logs, and HTTP mode never reads the server disk.
