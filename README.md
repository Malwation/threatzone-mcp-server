# Threat.Zone MCP Server

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

https://github.com/user-attachments/assets/ebcbba37-e8a8-4108-8d33-a89cc581fa67

<p align="center"><a href="https://www.youtube.com/watch?v=TXloMmiu1Sk">▶ Watch the demo on YouTube</a></p>

Official [Threat.Zone](https://threat.zone) Model Context Protocol server. Wraps the Threat.Zone malware-analysis platform — submission, reporting, and IOCs — and adds VNC computer-use against the live sandbox VM, so an agent can drive a detonation interactively while the analysis is running.

<use_case>
Use this MCP server when an agent needs to:
- Submit files or URLs to Threat.Zone for static, sandbox, CDR, URL, or open-in-browser analysis
- Read submission levels, indicators, IoCs, network traffic, MITRE ATT&CK mappings, dropped artifacts, YARA hits, or signatures
- Drive the live sandbox VM (screenshot, mouse, keyboard) during dynamic analysis
- Download original samples, PCAPs, generated YARA rules, HTML reports, or dropped-file artifacts
</use_case>

<important_notes>
1. **`THREATZONE_API_TOKEN` is required** for every `tz_*` tool. Issue one from your workspace's API Keys page in the Threat.Zone UI. Set it on the server, or pass `api_token` per call.
2. **Submit tools consume plan quota.** Each `tz_submit_*` call counts against your workspace's daily submission quota — call them intentionally.
3. **Sandbox VMs are short-lived.** A run lives only for the configured `timeout` (default 120 s, max 300 s). Connect VNC and finish interaction inside that window — sessions tear down with the analysis. `tz_dynamic_session_extend` adds time to a running analysis. `tz_dynamic_session` shows the seconds left.
4. **Default to private submissions** when handling user-supplied samples (`private: true`), unless the user explicitly opts into public sharing.
5. **Polling is the caller's job.** Submit tools return the UUID immediately. Poll `tz_submission_get` until `finalized` is true. Never inline-poll inside another tool.
6. **No tool auto-paginates.** Every list tool returns `{ items, total, page, pageSize, next }`. Pass `page` (or `skip` for `tz_network_*`) to read the next page. Some lists have one page: `next` is null.
</important_notes>

---

## Features

- **61 API tools** wrapping the full [Threat.Zone Public API](https://app.threat.zone/public-api/guide) — full read + write surface
- **11 VNC computer-use tools** — screenshot, keyboard, mouse, all driving the live sandbox VM during dynamic analysis
- **Submission connect** — pass a sandbox `submission_uuid`; the server gets the live-view link from the Public API (`GET /submissions/{uuid}/dynamic/session`) and connects over VNC websockify
- **Multi-backend VNC** — auto-selects RFB (None / VNC-Auth), RSA-AES (RA2/RA2ne), or VeNCrypt/TLS based on server security type
- **Streamable HTTP transport** by default — one process serves multiple agents concurrently; flip to `stdio` for single-shot CLI debugging

---

## Connecting to MCP clients

The server defaults to **Streamable HTTP** at `https://app.threat.zone/mcp`. Any MCP-compliant client that speaks Streamable HTTP can connect; the snippets below cover the common ones.

### Claude Code (CLI)

```bash
claude mcp add threatzone --transport http https://app.threat.zone/mcp
```

Restart your Claude Code session. `/mcp` should list the server with all tools available.

### Claude Desktop

Edit `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS) or `%APPDATA%\Claude\claude_desktop_config.json` (Windows). Stdio is simplest for desktop:

```json
{
  "mcpServers": {
    "threatzone": {
      "command": "node",
      "args": ["/absolute/path/to/threatzone-mcp-server/dist/index.js"],
      "env": {
        "MCP_TRANSPORT": "stdio",
        "THREATZONE_API_TOKEN": "tz_..."
      }
    }
  }
}
```

### Codex / Cursor / Cline / Windsurf / generic Streamable HTTP

Any client that supports the Streamable HTTP MCP transport can point at the same `/mcp` URL. The exact config field name varies by client; the URL to use is:

```
https://app.threat.zone/mcp
```

For clients that prefer stdio, run with `MCP_TRANSPORT=stdio` and let the client spawn `node dist/index.js`.

### Health check

```bash
curl -s https://app.threat.zone/mcp/healthz   # → 200 OK
```

---

## Tools

The server exposes two tool families: **`tz_*`** (Public API) and **unprefixed** (VNC computer-use). All tools are listed below; see the per-tool description in `tools/list` for full schemas.

### VNC: connection & session control

<use_case>
Use these to attach to (and detach from) a live sandbox VM. Pass the sandbox submission UUID to `connect` as `submission_uuid`. The server gets the live-view link from the Public API and connects. Only the submitter or a workspace admin gets a link. After a submit you have ~120–300 s before the VM tears down; spend that budget wisely.
</use_case>

| Tool | Description |
|---|---|
| `connect` | Connect by `submission_uuid` (link from the Public API session route). stdio mode also accepts a raw ws/wss URL |
| `disconnect` | Disconnect a session |

<important_notes>
In HTTP mode (the default, and the hosted server), each live view is a separate session:

1. `connect` takes only `submission_uuid` (and `api_token`). The result holds a `session_id`.
2. Pass that `session_id` to every session tool (`screenshot`, `mouse_*`, `send_key`, `type_text`, `scroll`, `wait_for_screen_change`, `get_screen_size`, `disconnect`). The argument is required. There is no default session.
3. The server makes the `session_id` from the live-view link. You cannot choose it. A `connect` call for the same run returns the same `session_id` and uses the open connection.
4. The connection closes after 5 minutes with no tool call, or when the network drops. The session stays: the next tool call reconnects to the same live view and then runs. A long call (for example `wait_for_screen_change`) keeps its session open.
5. When the sandbox run ends, the reconnect fails. The tool call returns a "live view ended" error with the gateway close code, and the session is removed. If the run is still in progress, call `connect` with `submission_uuid` again.
6. If the connection closes while a call runs, that call dials the live view again at once. A failed dial returns the "live view ended" error. After a successful dial, `screenshot`, `get_screen_size` and `wait_for_screen_change` run again (the wait keeps its first deadline). Calls that send input return a "connection closed during this call" error instead, because part of the input can have reached the VM: take a screenshot, then call again if needed.
7. A tool call with an unknown or removed `session_id` returns "Session not found or ended".
8. One call must end before the proxy timeout of the hosted server. `wait_for_screen_change` takes `timeout_ms` up to 60000, and `type_text` (characters × `delay_ms`) and `mouse_drag` (`steps` × `delay_ms`) must fit in 60 s. For a longer wait or text, make more calls. stdio mode has no such limit.

In stdio mode, `session_id` is optional, tools use the last connected session by default, and `connect` also accepts the raw URL inputs below. Reconnect works the same way in stdio mode. A call without `session_id` reconnects the default session. It never moves to another session, and only `disconnect` changes the default. For a session opened with `url` or `ws_url`, the "live view ended" error tells you to call `connect` again. Both modes remove a closed session after 30 minutes with no tool call.
</important_notes>

### VNC: screen

| Tool | Description |
|---|---|
| `screenshot` | PNG/JPEG capture, optional region cropping and JPEG quality |
| `get_screen_size` | Current screen dimensions |
| `wait_for_screen_change` | Wait until the screen changes or `timeout_ms` ends. The timeout covers the whole call. The result names the changed area |

### VNC: keyboard & mouse

<important_notes>
- `send_key` accepts key names (`Return`, `F1`, `a`), hex keysyms (`0xff0d`), and modifiers (`ctrl`, `alt`, `shift`, `super`, `meta`). On macOS sandbox VMs, **Cmd is `super`** — `meta` aliases to it.
- `type_text` assumes a US keyboard layout (Threat.Zone Windows sandboxes use ENG US). It presses `Shift_L` around every shifted character: `A-Z` and `` ~!@#$%^&*()_+{}|:"<>? ``. `\n` (or `\r\n`) presses Return and `\t` presses Tab.
- Windows sandbox live views come from QEMU's VNC server. QEMU maps keys through a US keymap and drops every other character, so `type_text` accepts only ASCII there: text with other characters returns an error and types nothing.
- `mouse_click`, `mouse_move`, `scroll` and the `mouse_drag` start and end points must be on the screen (x from 0 to width - 1, y from 0 to height - 1). Other points return an error.
- `mouse_drag` supports bezier control points for curved paths.
</important_notes>

| Tool | Description |
|---|---|
| `send_key` | Send one key with optional modifiers |
| `type_text` | Type a string character by character |
| `mouse_click` | Single or double click, left/middle/right |
| `mouse_move` | Move cursor without clicking |
| `mouse_drag` | Drag from start to end with optional bezier curve |
| `scroll` | Wheel scroll up/down/left/right at coordinates |

### VNC: files

The live view has no clipboard and no file path into or out of the sandbox VM: only keyboard and mouse input reach it during the run.

- To put a file in the VM, submit it with `tz_submit_sandbox` before the run. For more than one file, submit an archive and set `entrypoint`.
- To get files that the run writes, wait for the run to end, list them with `tz_submission_artifacts`, and download them with `tz_download_artifact`.

---

### API: account & config

<use_case>
Call these to discover what the workspace can do *before* picking a sandbox environment, network config, or metafield set. `tz_me` exposes the plan and enabled modules; `tz_quota` exposes the monthly and per-minute usage of each request group; `tz_config_environments` lists the OS keys you can pass to `tz_submit_sandbox`.
</use_case>

| Tool | Description |
|---|---|
| `tz_me` | Account, workspace, plan limits, enabled modules. `apiRequestCount` and `apiLimit` are deprecated (sunset 2027-06-30): use `tz_quota` |
| `tz_quota` | Usage and limits of each API request group: monthly limit, used, remaining, per-minute limit, reset time |
| `tz_config_environments` | Available sandbox OS environments (Windows / Linux / macOS / Android) |
| `tz_config_metafields` | All metafield options across all submission types |
| `tz_config_metafields_sandbox` | Sandbox-specific metafield options |
| `tz_config_metafields_static` | Static analysis metafield options |
| `tz_config_metafields_cdr` | CDR metafield options |
| `tz_config_metafields_url` | URL analysis metafield options |
| `tz_config_metafields_open_in_browser` | Open-in-browser metafield options |
| `tz_network_configs_list` | Workspace network configs (proxy/VPN profiles for `configurations.networkConfig`) |

### API: submission browse

<use_case>
Use `tz_submissions_list` to scan a workspace's recent submissions with filters (level, family, type, date range, tags). Use `tz_submission_get` once you have a UUID, and `tz_submission_search_sha256` when the user gives you a hash and you need to know whether it's been seen before.
</use_case>

| Tool | Description |
|---|---|
| `tz_submissions_list` | Paginated list with filters (level, family, configExtracted, scope, reportType, reportStatus, aiReportStatus (enum values of the API), environment, search, minScore, maxScore, type, sha256, filename (sent as `search`), tags, dates). Uses `page`/`limit`; returns the list envelope. |
| `tz_submissions_metrics` | Count submissions that match the list filters (`total` and per-level counts) |
| `tz_submission_get` | Get a single submission by UUID — level, families, hashes, per-module status, `finalized`, retention `availability` |
| `tz_submission_search_sha256` | Find submissions by exact SHA256 (across your workspace + public). Paginated with `page`/`limit` (default 20). |

### API: analysis reports

<use_case>
Once you have a UUID, `tz_submission_summary` gives the rollup. Drill in with `tz_submission_indicators` (heuristic signals), `tz_submission_iocs` (atomic IoCs), `tz_submission_artifacts` (dropped files / memory dumps / PCAP refs), `tz_submission_yara_rules` (YARA hits), `tz_submission_mitre` (ATT&CK mappings), `tz_submission_extracted_configs` (parsed C2/family config).
</use_case>

| Tool | Description |
|---|---|
| `tz_submission_summary` | Counts, score and level of the submission, with `levelReasons` and `finalized` |
| `tz_submission_indicators` | Paginated behavioural indicators (filterable by level, category, PID, ATT&CK code; `format=markdown` sends the structured markdown text in `description`) |
| `tz_submission_iocs` | Paginated IoCs (domains, IPs, URLs, files and hashes, registry keys, paths, mutexes). `type` takes one value or a list of the 19 document types. Filters: `artifacts`, `pid`, `search`, `tier` and `group` (`tier=all&group=value` lists every stored value) |
| `tz_submission_yara_rules` | Paginated YARA rule matches (filter by `level`) |
| `tz_submission_artifacts` | Artifact list; all artifacts without `page`, one page with `page`/`limit`; filter by `type` and `analysisStatus` (one value or a list of document values) |
| `tz_submission_artifact_get` | One artifact by id |
| `tz_submission_mitre` | MITRE ATT&CK technique mappings |
| `tz_submission_extracted_configs` | Extracted malware configuration data |
| `tz_submission_eml_analysis` | EML analysis of the `.eml` artifacts; other submissions return an empty list |

### API: dynamic analysis

| Tool | Description |
|---|---|
| `tz_submission_processes` | Process list captured during dynamic analysis |
| `tz_submission_process_tree` | Process spawn tree (parent–child relationships) |
| `tz_submission_behaviours` | Paginated behaviour events (file/registry/network/process/mutex), filterable by `pids`, `operations`, `types`, `processNameContains` |
| `tz_submission_syscalls` | Paginated syscall trace (default `limit=500`) |
| `tz_dynamic_session` | Live session state of a dynamic run (`link` without the live-view token) |

### API: network sub-reports

<important_notes>
Network sub-reports use **`limit`/`skip`** offset pagination — *not* `page`/`limit`. Pass `skip: N` to advance. Mixing the two pagination styles is the most common integration bug. The response is the list envelope; `next` holds the path of the next page.
</important_notes>

| Tool | Description |
|---|---|
| `tz_network_summary` | Network counts and threat rollup; read `countsAvailable` before you trust a 0 |
| `tz_network_dns` | DNS query/response records |
| `tz_network_http` | HTTP request/response records |
| `tz_network_tcp` | TCP connection records |
| `tz_network_udp` | UDP connection records |
| `tz_network_threats` | Suricata-style network threat detections |
| `tz_network_typed_credentials` | Fake-identity credentials that a page sent to another site (Human Simulation) |

### API: specialised reports

| Tool | Description |
|---|---|
| `tz_submission_static_scan` | Static analysis scan results per artifact (PE info, strings, sections, imports/exports) |
| `tz_submission_signature_check` | Code-signing signature verification per artifact |
| `tz_submission_cdr` | CDR analysis metadata (use `tz_download_cdr` for the sanitized file itself) |
| `tz_submission_url_analysis` | Full URL analysis report (URL submissions only) |
| `tz_submission_url_similar` | Other URL analyses with similar pages (max 50) |
| `tz_submission_media_list` | List media files (screenshots, video) of a sandbox run or a URL analysis |

### API: downloads

<important_notes>
Binary downloads return base64 inline up to **25 MB**. Original samples come down as a password-protected ZIP. The password is `infected` (industry standard for malware sandboxing).

The arguments for a larger file depend on the transport (`MCP_TRANSPORT`):

- **HTTP mode** (the default, and the hosted server at `https://app.threat.zone/mcp`): the download tools have no `save_to` argument, and the server never writes to its own disk. For a file over 25 MB, the tool does not read the file. It returns the Public API download URL (method `GET`, built from `THREATZONE_API_BASE_URL`) and a ready `curl` command. Fetch the URL with the same Threat.Zone API token that you use for this MCP server, as `Authorization: Bearer <your API token>`. The `curl` command holds a `<YOUR_API_TOKEN>` placeholder, never a real token. `tz_download_screenshot` returns the PNG as an MCP image block.
- **stdio mode**: pass `save_to: "/absolute/path"` for a larger file. The server writes the file to that path, and the response holds only `{ saved, path, size, mimetype }`.
</important_notes>

| Tool | Description |
|---|---|
| `tz_download_sample` | Original sample as password-protected ZIP (password: `infected`) |
| `tz_download_artifact` | Specific artifact by ID (get IDs from `tz_submission_artifacts`) |
| `tz_download_pcap` | Network capture (PCAP) |
| `tz_download_yara_rule` | Generated YARA rule file (a 202 answer while the rule is in generation returns as text with `retryAfter`) |
| `tz_download_html_report` | Full HTML analysis report |
| `tz_download_cdr` | CDR-sanitized output file |
| `tz_download_screenshot` | URL-analysis screenshot (PNG; URL submissions only) |
| `tz_download_archive` | Raw dynamic report files in one ZIP: `parts` takes `raw-report`, `raw-eve`, `raw-network` (needs `downloadReport`) |
| `tz_download_media` | Media file (screenshot, video or session recording) by its `id` from `tz_submission_media_list` |

### Write tools

| Tool | Description |
|---|---|
| `tz_submission_tag_add` | Add a user tag to a submission. |
| `tz_submission_tag_remove` | Remove a user tag from a submission. |
| `tz_submission_private_set` | Set the private flag of a submission. |
| `tz_submission_delete` | Delete a submission. A submission under legal hold is not deleted. |
| `tz_dynamic_session_extend` | Extend the running dynamic analysis. |
| `tz_dynamic_session_stop` | Stop the running dynamic analysis. |
| `tz_url_session_extend` | Extend the running interactive URL-analysis session. |

These tools change data. MCP clients that read tool annotations ask the user before they call a tool with `destructiveHint: true`.

### Expired and unavailable data

A retention policy of the platform can remove report details and files after some time. The verdict and the score stay. Any `tz_*` tool can then return one of these errors. Each error ends with a `Hint:` line that tells the model if a retry helps.

| Error | Meaning | Retry |
|---|---|---|
| `RETENTION_EXPIRED` (410) | The data expired. `Details` gives the category, the expiry time and the reason. | No |
| `RETENTION_UNRESOLVED` (503) | The platform cannot tell now if the data is available. | One time, after the wait in the hint |
| `RETENTION_NOT_PRODUCED` (404) | The analysis did not produce the data. | No |
| `RETENTION_CONFLICT` (409) | The retention state changed during the request. | One time |
| `RETENTION_HANDLER_BLOCKED` (409) | The platform is not ready to return the data. | No |
| `RETENTION_HELD` (409) | The submission is under legal hold and was not deleted. | No |
| `STORAGE_PRESSURE` (503) | The storage is almost full. The routes that start an analysis can raise it, and the analysis was not started. On-premise, the ten routes that start an analysis send it while an administrator turned on the intake pause and a disk is at the critical level. | Only after the wait in the hint |
| `STORAGE_UNAVAILABLE` (503) | The storage is temporarily unavailable: the sample store is busy, or stored report data cannot be read. A submit tool that returns it made no submission. | One time, after the wait in the hint |

`tz_submission_get` returns `availability`, the state of each data category. `null` or no field means that the state is not known. It does not mean that the data expired.

### API: submit

<use_case>
Use these to create new analyses. `tz_submit_sandbox` is the heaviest (full static + dynamic, consumes one daily slot); `tz_submit_static` is fast and skips the VM; `tz_submit_cdr` produces a sanitized version of an Office/PDF document; `tz_submit_url` scrapes and screenshots a URL; `tz_submit_open_in_browser` opens the URL inside a sandboxed browser session you can drive over VNC.
</use_case>

<important_notes>
1. **Pass `private: true`** unless the user has explicitly authorised public sharing.
2. **Submit tools return the UUID and exit.** Each submit sends an `Idempotency-Key`. If a submit fails, the error shows the key; call the tool again with `idempotency_key` set to it, so a retry never creates a second submission. After a 500 error the API frees the key. Then look for the submission with tz_submissions_list before you submit again.
3. **`file_base64` is the entire file** as a single base64 string. For archive submissions, pass `entrypoint` to point at the file inside. In HTTP mode, `file_base64` (with `filename`) is the only way to send a file. In stdio mode, you can pass `file_path` instead, and the server reads the file from its local disk.
4. **`tz_submit_sandbox`, `tz_submit_static` and `tz_submit_cdr` accept `metafields`** to override defaults (for example `{"timeout": 300}` on the sandbox for the maximum 5-minute window). Discover the keys with `tz_config_metafields_sandbox`, `tz_config_metafields_static` or `tz_config_metafields_cdr`.
</important_notes>

| Tool | Description |
|---|---|
| `tz_submit_sandbox` | Full sandbox analysis (static + dynamic). Returns UUID; poll `tz_submission_get` until `finalized` is true. |
| `tz_submit_static` | Static-only analysis (faster, no VM) |
| `tz_submit_cdr` | Content Disarm & Reconstruction — produces sanitized output |
| `tz_submit_url` | URL analysis (crawler + cert + redirect chain + threat lists) |
| `tz_submit_open_in_browser` | Open URL inside a sandboxed browser session |

---

## Connection inputs

`connect` takes exactly one of the inputs below. HTTP mode accepts only `submission_uuid`. The raw URL inputs (`url`, `ws_url`, `ws_cookie`) and a custom `session_id` are available in stdio mode only.

### Sandbox submission UUID (recommended)

```
connect(submission_uuid: "9a6f8a57-b9d8-4372-b600-f4d196f5da43")
```

The server calls `GET /submissions/{uuid}/dynamic/session` with your API token (`api_token` arg or `THREATZONE_API_TOKEN`) and dials the returned link. Errors:

- The run has not started or has ended: the live view is not running.
- You are not the submitter or a workspace admin: no link is returned.
- URL-analysis submissions: not supported by `connect` yet.

### ws:// or wss:// URL (stdio mode only)

```
connect(url: "wss://host/path?token=...")
```

The scheme is kept as given. A bare UUID or a submission page URL in `url` returns an error that tells you to use `submission_uuid`.

### Raw websockify URL with cookie (`ws_url` arg, stdio mode only)

```
connect(ws_url: "wss://host/?token=...", ws_cookie: "sessionid=...")
```

Tool output never includes the `?token=` query of the URL.

---

## Architecture

```
src/
├── index.ts              # Orchestrator: picks transport, wires registerVncTools + registerApiTools
├── shared/               # RemoteSession interface + McpToolError base
├── api/                  # Public API tools (61: 49 read-only + 7 write + 5 submit)
└── vnc/                  # VNC computer-use (11 tools, auto-detected backend)
    └── protocol/         # rfb2, RSA-AES, VeNCrypt backends
```

The VNC client auto-detects the right backend by probing the server's supported security types:

- **RFB** — None (1) and VNC-Auth (2) via `rfb2`
- **RSA-AES** — RA2 / RA2ne (5, 6, 13, 129, 133)
- **VeNCrypt** — TLS-wrapped authentication (19)

For the deeper architectural spec (session model, landmines, transport quirks), read `CLAUDE.md`.

---

## Development

| Command | Description |
|---|---|
| `yarn run build` | Compile TypeScript to `dist/` |
| `yarn run start` | Run compiled server |
| `yarn run start:dev` | Run from source via ts-node (no watch — restart manually) |
| `yarn run check` | Lint and format check (Biome) |
| `yarn run check:write` | Lint and auto-fix |
| `yarn test` | Jest (no tests yet — passes vacuously) |

See `CONTRIBUTING.md` for the full contributor workflow.

---

## License

[MIT](LICENSE)
