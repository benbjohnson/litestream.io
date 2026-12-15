---
title : "Command: monitor"
date: 2026-12-14T00:00:00Z
layout: docs
menu:
  docs:
    parent: "reference"
weight: 545
---

{{< since version="0.5.21" >}} The `monitor` command streams real-time
replication status events from a running Litestream daemon.

The `monitor` command communicates with a running `litestream replicate` process
over the IPC control socket (`GET /monitor`). The daemon must already be running
with the control socket enabled. The socket is disabled by default; enable it by
setting `enabled: true` in the [`socket` block]({{< ref "config#control-socket" >}})
of the configuration file.


## Usage

```
litestream monitor [arguments]
```


## Arguments

```
-socket PATH
    Path to the control socket.
    Defaults to /var/run/litestream.sock

-db PATH
    Filter events to a specific database path.

-json
    Output raw NDJSON without formatting.
```


## Event Stream Behavior

When `litestream monitor` connects to the daemon:

1. The daemon immediately emits one `full` snapshot event for each managed
   database.
2. As replication runs, the daemon emits a `sync` event each time L0 LTX files
   or gap-repair snapshots are uploaded during replica sync. Routine compactions
   and scheduled snapshots do not emit `sync` events.
3. The stream stays open until interrupted or closed by the daemon. If a slow
   client overflows its bounded subscriber queue (64 events), the daemon emits a
   terminal `overflow` event and closes the stream, causing `litestream monitor`
   to exit with an error so callers can resubscribe.


## Output

By default, the `monitor` command displays a connection header, the initial
status of each database, and live sync events in a human-readable format:

```
$ litestream monitor
[2026-12-14T10:30:00Z] Connected
  /var/lib/app.db [ok] local:0000000000000004 replica:0000000000000004
[2026-12-14T10:30:05Z] SYNC /var/lib/app.db -> txid:0000000000000005
```

For `full` snapshot events, `local:`, `replica:`, and `lag:` are included only
when available or non-zero. If a database is stopped (`enabled` is `false`), its
status is displayed as `[disabled]`.

With the `-json` flag, `monitor` streams raw newline-delimited JSON (NDJSON),
with one JSON object per line:

| Field | Type | Description |
|-------|------|-------------|
| `type` | string | Event type: `full`, `sync`, or `overflow` |
| `timestamp` | string | Event timestamp in RFC 3339 format |
| `database` | object | Database status payload (present on `full` and `sync` events) |
| `error` | string | Error message (present on `overflow` events) |

Each `database` object contains:

| Field | Type | Description |
|-------|------|-------------|
| `path` | string | Absolute path to the SQLite database file |
| `enabled` | boolean | Whether replication is enabled for the database in the daemon |
| `local_txid` | string | Latest local LTX transaction ID (omitted when unavailable) |
| `replica_txid` | string | Latest transaction ID uploaded to the replica (omitted when unavailable) |
| `last_sync_at` | string | Last successful replica sync time in RFC 3339 format (omitted if never synced) |
| `status` | string | Database status: `ok`, `disabled`, `error`, or `initializing` |
| `sync_lag` | number | Difference between local and replica transaction IDs (omitted when zero) |
| `replica_type` | string | Replica client type, such as `s3` or `file` (omitted when unavailable) |
| `db_size_bytes` | number | SQLite database file size in bytes (omitted when unavailable) |
| `wal_size_bytes` | number | SQLite WAL file size in bytes (omitted when unavailable) |


## Database Status Values

| Status | Description |
|--------|-------------|
| `ok` | Database is open and has synced local LTX state |
| `initializing` | Database is open but has not yet created its first local LTX file |
| `disabled` | Database is registered in the daemon but replication is stopped |
| `error` | Failed to read local LTX state for the database |


## Examples

### Monitor all databases

```
$ litestream monitor
[2026-12-14T10:30:00Z] Connected
  /var/lib/app.db [ok] local:0000000000000004 replica:0000000000000004
[2026-12-14T10:30:05Z] SYNC /var/lib/app.db -> txid:0000000000000005
```

### Monitor a specific database

```
$ litestream monitor -db /var/lib/app.db
```

### Stream raw NDJSON

```
$ litestream monitor -json
{"type":"full","timestamp":"2026-12-14T10:30:00Z","database":{"path":"/var/lib/app.db","enabled":true,"local_txid":"0000000000000004","replica_txid":"0000000000000004","last_sync_at":"2026-12-14T10:29:55Z","status":"ok","replica_type":"s3","db_size_bytes":4096,"wal_size_bytes":4120}}
{"type":"sync","timestamp":"2026-12-14T10:30:05Z","database":{"path":"/var/lib/app.db","enabled":true,"replica_txid":"0000000000000005","status":"ok"}}
```

Pipe to `jq` to process events in scripts:

```bash
litestream monitor -json | jq .
```

### Custom socket path

```
$ litestream monitor -socket /tmp/litestream.sock
```


## See Also

- [JSON Output Reference](/reference/json-output#monitor--json) — Schema for `-json` NDJSON output
- [IPC Endpoints](/reference/ipc#get-monitor) — Unix socket endpoint `GET /monitor`
- [Command: list](/reference/list) — List all managed databases
- [Command: info](/reference/info) — Show daemon information
- [Command: replicate](/reference/replicate) — Start the replication daemon
