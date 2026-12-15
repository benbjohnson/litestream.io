---
title : "MCP Server"
date: 2025-12-04T00:00:00Z
layout: docs
menu:
  docs:
    parent: "reference"
weight: 525
---

Litestream includes a built-in [Model Context Protocol](https://modelcontextprotocol.io)
(MCP) server, allowing AI assistants like Claude, Copilot, Cursor, and others to
interact with Litestream databases, replicas, and running daemons.

You can run the MCP server in two ways:

- **Standalone command (`litestream mcp`)** {{< since version="0.5.21" >}} — Runs
  over standard I/O (`stdio`, default) for direct integration with local AI
  clients, or over stateless Streamable HTTP when `-addr` is set.
- **Embedded in [`litestream replicate`](/reference/replicate)**
  {{< since version="0.5.0" >}} — Starts a Streamable HTTP MCP server alongside
  replication when `mcp-addr` is configured in your configuration file.

## Overview

{{< since version="0.5.0" >}} The Model Context Protocol (MCP) is an open standard
that enables AI applications to connect with external systems. Litestream's MCP
server exposes tools that allow AI assistants to:

- View database, replica, and daemon status
- Monitor replication health and sync state
- List available transaction log (LTX) files
- Preview restore plans without modifying local files
- Restore databases to specific points in time with optional integrity checks
- Reset local replication state
- Control a running `litestream replicate` daemon over its Unix control socket
- Print version information

{{< since version="0.5.21" >}} The MCP server is built on the official
`github.com/modelcontextprotocol/go-sdk` and executes all tools in-process with
no `PATH` dependency on external `litestream` binaries. Every tool returns typed
structured JSON (`StructuredContent` with `OutputSchema`) alongside
human-readable text.

## Standalone Command (`litestream mcp`)

{{< since version="0.5.21" >}} The `mcp` subcommand runs a standalone Litestream
MCP server. By default it uses the `stdio` transport and writes all logs and
diagnostics to `stderr` so `stdout` remains clean for JSON-RPC framing.

### Usage

```
litestream mcp [arguments]
```

### Arguments

```
-config PATH
    Specifies the configuration file.
    Defaults to /etc/litestream.yml

-no-expand-env
    Disables environment variable expansion in configuration file.

-addr ADDR
    Serve MCP over Streamable HTTP at ADDR instead of stdio.

-auth-token TOKEN
    Require Bearer token authentication on HTTP requests (HTTP mode only).

-allow-unauthenticated-remote
    Allow binding -addr to a non-loopback address without -auth-token
    (for trusted reverse-proxy deployments only).

-allow-offline-reset
    Allow litestream_reset in standalone mode (disabled by default to avoid
    mutating local state owned by a separate running daemon).

-socket PATH
    Pin a Unix control socket path to enable daemon control MCP tools.

-allow-daemon-mutations
    Enable mutating daemon control tools (sync, start, stop, register,
    unregister). Defaults to read-only list and daemon_info only.
```

Explicit CLI flags take precedence over the corresponding settings in the YAML
configuration file.

{{< alert icon="⚠️" text="<code>litestream mcp</code> does not support reading configuration from standard input (<code>-config -</code>), and rejects HTTP-only flags (<code>-auth-token</code> and <code>-allow-unauthenticated-remote</code>) when running in stdio mode without <code>-addr</code>." >}}

## Embedded Configuration (`litestream replicate`)

To run the MCP server alongside [`litestream replicate`](/reference/replicate),
set `mcp-addr` in your configuration file:

```yaml
mcp-addr: "127.0.0.1:3001"
```

{{< since version="0.5.21" >}} Additional YAML configuration options control
authentication, remote binding, restore output confinement, and daemon mutations:

```yaml
mcp-addr: "0.0.0.0:3001"
mcp-auth-token: "${LITESTREAM_MCP_TOKEN}"
mcp-allowed-restore-dir: "/var/lib/litestream/restores"
mcp-allow-daemon-mutations: false
```

| Option | Default | Description |
|--------|---------|-------------|
| `mcp-addr` | disabled | HTTP listen address for the embedded MCP server |
| `mcp-auth-token` | empty | {{< since version="0.5.21" >}} Bearer token required on HTTP requests. If the key is present in YAML, the value must be non-empty and contain no whitespace or control characters |
| `mcp-allow-unauthenticated-remote` | `false` | {{< since version="0.5.21" >}} Permit binding `mcp-addr` to a non-loopback address without `mcp-auth-token` (trusted reverse-proxy deployments only) |
| `mcp-allowed-restore-dir` | empty | {{< since version="0.5.21" >}} Restrict `litestream_restore` output paths to this directory tree (required when config is pinned) |
| `mcp-allow-daemon-mutations` | `false` | {{< since version="0.5.21" >}} Enable mutating daemon control tools over the Unix control socket |

See the [Configuration File reference](/reference/config#mcp-model-context-protocol)
for full details.

## Security Considerations

The MCP server provides access to database metadata, restore capabilities, and
(when configured) daemon control.

### Loopback Binding & Non-Loopback Guard

{{< since version="0.5.21" >}} For local HTTP access, bind to a loopback address:

```yaml
mcp-addr: "127.0.0.1:3001"
```

Litestream refuses to bind the MCP HTTP server to a non-loopback address (such
as `:3001` or `0.0.0.0:3001`) unless you configure `mcp-auth-token` (or
`-auth-token`) or explicitly opt in with `mcp-allow-unauthenticated-remote: true`
(or `-allow-unauthenticated-remote`) for trusted reverse-proxy deployments.

### Built-in Bearer Token Authentication

{{< since version="0.5.21" >}} Set `mcp-auth-token` in your configuration file
or pass `-auth-token` to `litestream mcp -addr ...` to require
`Authorization: Bearer <token>` on every HTTP request. Tokens are verified using
constant-time SHA-256 digest comparison and must not be empty or contain
whitespace or control characters. Multiple `Authorization` headers are rejected
with `401 Unauthorized`.

### Cross-Origin Protection

{{< since version="0.5.21" >}} The MCP HTTP server enforces cross-origin
protection on all HTTP methods whenever an `Origin` header is present. Requests
with multiple `Origin` headers, invalid origins (including `null`), or origins
that do not match the request host are rejected with `403 Forbidden`.

### Config Pinning & Restore Confinement

{{< since version="0.5.21" >}} Whenever `mcp-auth-token`,
`mcp-allow-unauthenticated-remote`, or a non-loopback HTTP bind address is used,
Litestream automatically pins the MCP server configuration:

- Tool callers cannot override the `config` parameter per request.
- Arbitrary replica URLs are rejected in `litestream_ltx`,
  `litestream_restore_plan`, and `litestream_restore`.
- `litestream_restore` is blocked unless `mcp-allowed-restore-dir` is configured,
  confining all restored files to that directory tree.
- `litestream_reset` only permits databases defined in the pinned configuration.
- `litestream_daemon_register` is not registered.

### Active Database & File Safety Guards

{{< since version="0.5.21" >}} Litestream protects running databases and local
files from accidental corruption:

- **Managed databases (embedded mode):** `litestream_restore` and
  `litestream_reset` refuse to overwrite or reset any database actively managed
  by the running `litestream replicate` process.
- **Offline reset guard (standalone mode):** `litestream_reset` is disabled by
  default in `litestream mcp` so a standalone session cannot mutate local state
  owned by a separate daemon. Pass `-allow-offline-reset` to opt in.
- **Existing files & sidecars:** `litestream_restore` refuses to overwrite
  existing non-empty output files or existing SQLite sidecar files (`-wal`,
  `-shm`, `-journal`).

### Remote Access Best Practices

Even with bearer token authentication enabled, do not expose the MCP server
directly over unencrypted HTTP on the public internet. For remote access, pair
authentication with:

- TLS termination via a reverse proxy (Caddy, Nginx, Traefik)
- SSH tunneling or a VPN / private network
- Platform-specific proxies like Fly.io's `flyctl mcp proxy`

## Available Tools

All tools execute in-process and return both human-readable text and structured
JSON (`StructuredContent`).

### litestream_info

Returns a comprehensive summary of Litestream's current status including version,
resolved configuration path, configured databases, and level-0 LTX file counts
(bounded to 1,000 files per database).

**Parameters:**

| Parameter | Required | Description |
|-----------|----------|-------------|
| `config` | No | Path to configuration file |

**Example output:**

```
=== Litestream Status Report ===

Version Information:
{{< version >}}

Current Config Path:
/etc/litestream.yml

Databases:
  /var/lib/myapp.db (s3): 2 LTX files
```

### litestream_databases

Lists all configured databases and their replica backend type.

**Parameters:**

| Parameter | Required | Description |
|-----------|----------|-------------|
| `config` | No | Path to configuration file |

**Example output:**

```
path               replica
/var/lib/myapp.db  s3
/var/lib/other.db  file
```

### litestream_status

{{< since version="0.5.7" >}} Returns on-disk replication health information for
configured databases.

**Parameters:**

| Parameter | Required | Description |
|-----------|----------|-------------|
| `config` | No | Path to configuration file |
| `path` | No | Filter output to a specific database path |

**Example output:**

```
database           status  local txid        wal size
/var/lib/myapp.db  ok      0000000000000005  21 kB
/var/lib/other.db  ok      0000000000000003  4.1 kB
```

### litestream_ltx

Lists available level-0 LTX (Litestream Transaction Log) files for a database or
replica URL (bounded to 1,000 files). Use this to inspect available restore
points.

**Parameters:**

| Parameter | Required | Description |
|-----------|----------|-------------|
| `path` | Yes | Database file path or replica URL |
| `config` | No | Path to configuration file (ignored for replica URLs) |

**Example output:**

```
min_txid          max_txid          size  created
0000000000000001  0000000000000001  657   2025-01-15T10:00:00Z
0000000000000002  0000000000000002  209   2025-01-15T10:15:00Z
0000000000000003  0000000000000003  663   2025-01-15T10:30:00Z
```

### litestream_restore_plan

{{< since version="0.5.21" >}} Read-only preview tool that calculates the LTX
files a restore would fetch without writing or modifying any local files.
Returns a structured `RestorePlan` (`source`, `target_path`, `replica`,
`min_txid`, `max_txid`, and `files`) alongside a summary line.

**Parameters:**

| Parameter | Required | Description |
|-----------|----------|-------------|
| `path` | Yes | Source database path or replica URL |
| `output` | No | Target output path (required for replica URLs; defaults to the database path for configured databases) |
| `config` | No | Path to configuration file |
| `txid` | No | Preview restore up to a specific hex-encoded transaction ID |
| `timestamp` | No | Preview restore to a specific point-in-time (RFC3339 format) |

**Example output:**

```
Restore plan for /var/lib/myapp.db -> /tmp/restored.db (s3): 2 file(s), txid 0000000000000001-0000000000000002
```

{{< alert icon="💡" text="When <code>txid</code> is omitted on a mixed replica that contains legacy v0.3 generations, <code>litestream_restore_plan</code> returns an error rather than emitting an incomplete LTX-only preview. Specify an explicit <code>txid</code> to preview LTX files on such replicas." >}}

### litestream_restore

Restores a database to a specific point in time.

**Parameters:**

| Parameter | Required | Description |
|-----------|----------|-------------|
| `path` | Yes | Source database path or replica URL |
| `output` | No | {{< since version="0.5.21" >}} Output file path (required for replica URLs; defaults to the database path for configured databases) |
| `o` | No | Deprecated alias for `output` |
| `config` | No | Path to configuration file |
| `txid` | No | Restore up to specific hex-encoded transaction ID |
| `timestamp` | No | Restore to specific point-in-time (RFC3339 format) |
| `integrity_check` | No | {{< since version="0.5.21" >}} Post-restore SQLite integrity check mode: `none` (default), `quick`, or `full` |
| `parallelism` | No | Deprecated; accepted for compatibility but has no effect in 0.5.x |
| `if_db_not_exists` | No | Skip if database already exists |
| `if_replica_exists` | No | Skip if no backups found |

**Example:** To restore to a specific timestamp with a quick SQLite integrity
check, call the tool with:

```json
{
  "path": "/var/lib/myapp.db",
  "output": "/tmp/restored.db",
  "timestamp": "2025-01-15T10:00:00Z",
  "integrity_check": "quick"
}
```

### litestream_version

Prints the Litestream version.

**Parameters:** None.

**Example output:**

```
{{< version >}}
```

### litestream_reset

{{< since version="0.5.7" >}} Clears local Litestream replication state for a
database, forcing a fresh snapshot on the next sync. The database file itself is
not modified.

In embedded mode, `litestream_reset` refuses to reset databases actively managed
by the running daemon. In standalone `litestream mcp` mode
{{< since version="0.5.21" >}}, this tool is disabled by default unless
`-allow-offline-reset` is passed.

**Parameters:**

| Parameter | Required | Description |
|-----------|----------|-------------|
| `path` | Yes | Database file path |
| `config` | No | Path to configuration file |

### Daemon Control Tools

{{< since version="0.5.21" >}} When a Unix control socket path is configured
(`socket.enabled: true` in YAML config, or `-socket PATH` in standalone
`litestream mcp` mode), the MCP server registers tools to inspect and control
the running `litestream replicate` daemon over its
[IPC control socket](/reference/ipc). Daemon control tools are not available on
Windows.

#### Read-Only Daemon Tools

Registered automatically whenever a control socket path is configured:

- **`litestream_daemon_list`** — Lists databases managed by the running daemon
  and their current status. No parameters.
- **`litestream_daemon_info`** — Returns the daemon's version, PID, uptime in
  seconds, and managed database count. No parameters.

#### Mutating Daemon Tools

Gated behind opt-in `mcp-allow-daemon-mutations: true` (YAML) or
`-allow-daemon-mutations` (CLI). Disabled (`false`) by default. All timeout
parameters are in seconds (default `30`, maximum `300`).

| Tool | Parameters | Description |
|------|------------|-------------|
| `litestream_daemon_sync` | `path` (required), `wait` (bool), `timeout` (int) | Trigger an immediate WAL-to-LTX sync for a managed database; set `wait: true` to wait for remote replication |
| `litestream_daemon_start` | `path` (required), `timeout` (int) | Resume replication for a stopped database |
| `litestream_daemon_stop` | `path` (required), `timeout` (int) | Pause replication for a managed database |
| `litestream_daemon_register` | `path` (required), `replica_url` (required) | Dynamically register a database and replica URL with the daemon (not registered when MCP config is pinned) |
| `litestream_daemon_unregister` | `path` (required), `timeout` (int) | Remove a database from the running daemon |

## AI Client Configuration

MCP is an open standard supported by many AI assistants and development tools.

### Local Stdio Configuration (Recommended)

{{< since version="0.5.21" >}} For local development, running `litestream mcp`
over `stdio` avoids opening a network port and requires no HTTP authentication.

#### Claude Desktop

[Claude Desktop](https://claude.ai/download) uses a JSON configuration file:

| Platform | Path |
|----------|------|
| macOS | `~/Library/Application Support/Claude/claude_desktop_config.json` |
| Windows | `%APPDATA%\Claude\claude_desktop_config.json` |

Add the standalone `litestream mcp` command:

```json
{
  "mcpServers": {
    "litestream": {
      "command": "litestream",
      "args": ["mcp", "-config", "/etc/litestream.yml"]
    }
  }
}
```

Restart Claude Desktop to load the new configuration.

#### Claude Code (CLI)

[Claude Code](https://docs.anthropic.com/en/docs/claude-code) supports adding
stdio MCP servers directly:

```bash
claude mcp add litestream -- litestream mcp -config /etc/litestream.yml
```

To verify the server was added:

```bash
claude mcp list
```

#### VS Code / GitHub Copilot

Using the command line:

```bash
code --add-mcp '{"name":"litestream","type":"stdio","command":"litestream","args":["mcp","-config","/etc/litestream.yml"]}' --profile default
```

#### Cursor

1. Open Cursor Settings
2. Navigate to **Features** → **MCP Servers**
3. Click **Add Server**
4. Configure:
   - Name: `litestream`
   - Type: `command` (stdio)
   - Command: `litestream mcp -config /etc/litestream.yml`

### Local HTTP Configuration

When connecting to an embedded MCP server (`mcp-addr: "127.0.0.1:3001"`) or a
standalone HTTP server (`litestream mcp -addr 127.0.0.1:3001`):

#### Claude Desktop (HTTP)

```json
{
  "mcpServers": {
    "litestream": {
      "url": "http://127.0.0.1:3001"
    }
  }
}
```

#### Claude Code (HTTP)

```bash
claude mcp add litestream --transport http --url http://127.0.0.1:3001
```

If `mcp-auth-token` is configured, include the `Authorization` header:

```bash
claude mcp add litestream --transport http --url http://127.0.0.1:3001 \
  --header "Authorization: Bearer $LITESTREAM_MCP_TOKEN"
```

#### VS Code / GitHub Copilot (HTTP)

```bash
code --add-mcp '{"name":"litestream","type":"http","url":"http://127.0.0.1:3001"}' --profile default
```

#### Codex (ChatGPT)

OpenAI's [Codex CLI](https://github.com/openai/codex) supports MCP servers:

```bash
codex mcp add litestream --url http://127.0.0.1:3001
```

### Remote Configuration with Fly.io

When Litestream runs on a remote server like [Fly.io](https://fly.io), use a
secure proxy to avoid exposing the MCP server publicly.

**1. Configure Litestream** with `mcp-addr` and either `mcp-auth-token` or
`mcp-allow-unauthenticated-remote: true` (required in v0.5.21+ when binding a
non-loopback address inside a container behind a trusted proxy):

```yaml
mcp-addr: ":3001"
mcp-allow-unauthenticated-remote: true
```

And expose the internal port in `fly.toml`:

```toml
[http_service]
  internal_port = 3001
```

**2. Configure your AI client** to use the Fly.io proxy.

For Claude Desktop:

```json
{
  "mcpServers": {
    "litestream": {
      "command": "flyctl",
      "args": [
        "mcp",
        "proxy",
        "--app",
        "your-app-name",
        "--stream"
      ]
    }
  }
}
```

Replace `your-app-name` with your actual Fly.io app name.

### Other AI Clients

MCP is an open standard with growing support. For clients not listed above:

- **Stdio transport:** Run `litestream mcp -config /path/to/litestream.yml`
- **Streamable HTTP transport:** Connect to `http://127.0.0.1:3001` (local) or
  your TLS-terminated remote URL, passing `Authorization: Bearer <token>` when
  `mcp-auth-token` is configured

Refer to [modelcontextprotocol.io](https://modelcontextprotocol.io) for setup
instructions with other compatible clients.

## Example Use Cases

### Checking Replication Status

Ask your AI assistant:

> "What's the replication status of my databases?"

The assistant uses `litestream_databases`, `litestream_status`, or
`litestream_daemon_list` to retrieve and summarize the current state of your
replicas.

### Investigating Backup History & Previewing a Restore

> "Show me what files would be downloaded to restore myapp.db to yesterday at 2pm."

The assistant uses `litestream_ltx` and `litestream_restore_plan` to preview the
exact LTX files and TXID range without touching local files.

### Performing a Restore

> "Restore myapp.db to /tmp/restored.db at yesterday 2pm and run a quick integrity check."

The assistant uses `litestream_restore` with `output`, `timestamp`, and
`integrity_check: "quick"`.

### Troubleshooting Replication

> "Why might my S3 replica be behind? What should I check?"

The assistant combines information from `litestream_info`, `litestream_status`,
and `litestream_daemon_info` with its knowledge of Litestream to provide
troubleshooting guidance.

## Troubleshooting

### Refusing to Bind Non-Loopback Address

If startup fails with:

```
refusing to bind MCP HTTP server to non-loopback address ":3001" without mcp-auth-token
```

Bind to a loopback address (`mcp-addr: "127.0.0.1:3001"`), configure
`mcp-auth-token` (or `-auth-token`), or set
`mcp-allow-unauthenticated-remote: true` if running behind a trusted reverse
proxy.

### Connection Refused

If your AI client cannot connect to the HTTP MCP server:

1. Verify Litestream is running with MCP enabled:

   ```
   $ litestream replicate -config litestream.yml
   INFO litestream version={{< version >}}
   INFO Starting MCP Streamable HTTP server addr=127.0.0.1:3001
   ```

2. Ensure the host and port match your configuration.

3. Check that the MCP server is listening on the expected address.

### Tools Not Appearing

If tools don't appear in your AI client:

1. Completely restart the AI client application.
2. Verify the configuration file syntax is valid.
3. Check client-specific logs or developer tools for error messages.
4. For daemon control tools, verify `socket.enabled: true` in YAML config (or
   `-socket PATH` in standalone mode) and that the control socket exists.
   Mutating daemon tools additionally require `mcp-allow-daemon-mutations: true`
   (or `-allow-daemon-mutations`).

### `litestream_reset` Disabled in Standalone Mode

In standalone `litestream mcp` mode, `litestream_reset` is disabled by default
to prevent mutating local state owned by a separate running daemon. Pass
`-allow-offline-reset` only when no `litestream replicate` daemon owns the
database.

## API Reference

The HTTP MCP server implements the
[Model Context Protocol](https://modelcontextprotocol.io) over **stateless
Streamable HTTP** using JSON-RPC 2.0 at the root endpoint (`/`), powered by the
official `github.com/modelcontextprotocol/go-sdk`.

**Request workflow:**

1. Send a `POST` request to `/` with:
   - `Content-Type: application/json`
   - `Accept: application/json, text/event-stream`
   - `Authorization: Bearer <token>` (when `mcp-auth-token` / `-auth-token` is
     configured)
2. Initialize with `{"jsonrpc": "2.0", "id": 1, "method": "initialize", ...}`
   (stateless mode does not issue or require an `Mcp-Session-Id` header)
3. List tools with `{"jsonrpc": "2.0", "id": 2, "method": "tools/list"}`
4. Call tools with `{"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "tool_name", "arguments": {...}}}`

Protocol version negotiation is handled automatically by the official MCP Go
SDK during `initialize`. For complete protocol details, see the
[MCP specification](https://modelcontextprotocol.io/specification).
