---
title : "JSON Output Reference"
date: 2026-05-28T00:00:00Z
layout: docs
menu:
  docs:
    parent: "reference"
weight: 560
---

Litestream commands that accept `-json` write a JSON document to stdout. This
reference documents the stable output schemas and shared conventions for CLI
consumers.


## Shared Conventions

### Stable Contract

The fields documented on this page are the stable output contract for CLI
consumers. New fields may be added in future releases, so **consumers must
ignore unknown fields**. Existing fields will not be removed or change type
within a major version.


### Empty Arrays

{{< since version="0.5.12" >}} Commands that return an array (`databases`,
`status`, `ltx`) emit `[]` for an empty result, not `null`. This simplifies
scripted parsing since consumers can rely on array iteration without null checks.


### Idempotent Status Values

Runtime commands use `status` values that name the completed state. When a
command is already in its requested state, the status uses `already_<state>`:

| Command | Normal Status | Already-in-State Status |
|---------|---------------|------------------------|
| `register` | `registered` | `already_registered` |
| `unregister` | `unregistered` | `already_unregistered` |
| `start` | `started` | `already_running` |
| `stop` | `stopped` | `already_stopped` |

These idempotent commands exit 0 in both cases, making them safe for repeated
execution in automation scripts.


### Errors and Exit Codes

{{< since version="0.5.12" >}} Top-level CLI user errors are written to
**stderr** as plain text with optional hints, not slog-framed stdout records:

```
Error: database path required
Try: litestream register -replica s3://bucket/prefix /path/to/db
```

This keeps stdout clean for JSON parsing. The `Try:` hint appears for commands
that require arguments and suggests correct usage.

Explicit `-help` requests exit 0 with usage written to stdout. Commands that
fail due to missing arguments or validation errors exit non-zero.


## Command Schemas

### databases -json

{{< since version="0.5.12" >}} Outputs an array of databases loaded from the
configuration file.

```json
[
  {
    "path": "/var/lib/app.db",
    "replica": "s3"
  }
]
```

| Field | Type | Description |
|-------|------|-------------|
| `path` | string | SQLite database path |
| `replica` | string | Replica client type configured for the database |

When no databases are configured, the command emits an empty array (`[]`).

See also: [Command: databases](/reference/databases)


### doctor -json

{{< since version="0.5.21" >}} Outputs a diagnostic report object for the
inspected configuration file.

```json
{
  "config_path": "/etc/litestream.yml",
  "findings": [
    {
      "db_path": "/var/lib/app.db",
      "replica_type": "s3",
      "bucket": "mybucket",
      "status": "ok",
      "effective_region": "us-west-2",
      "region_source": "replica",
      "bucket_region": "us-west-2",
      "list_access": "ok"
    }
  ]
}
```

| Field | Type | Description |
|-------|------|-------------|
| `config_path` | string | Resolved configuration file path (or `-` for stdin) |
| `findings` | array | Diagnostic finding objects (`[]` when no findings are reported) |
| `fixed` | boolean | `true` when `-fix` updated the configuration file; omitted otherwise |
| `findings[].db_path` | string | Database `path` or `dir`; omitted for general config/environment findings |
| `findings[].replica_type` | string | Replica client type (for example, `s3` or `file`); omitted for general findings |
| `findings[].bucket` | string | S3 bucket name; omitted for non-S3 or general findings |
| `findings[].status` | string | Finding severity: `ok`, `warn`, or `error` |
| `findings[].effective_region` | string | Effective S3 region resolved for the replica; omitted when unresolved or non-S3 |
| `findings[].region_source` | string | Region source: `replica`, `global`, `url`, `custom-endpoint-default`, `AWS_REGION`, `AWS_DEFAULT_REGION`, `aws-profile:<name>`, or `bucket-discovery` |
| `findings[].bucket_region` | string | Actual bucket region returned by S3 under `-check-s3`; omitted otherwise |
| `findings[].list_access` | string | `ListObjectsV2` check result under `-check-s3`: `ok`, `error`, or `skipped`; omitted without `-check-s3` |
| `findings[].message` | string | Human-readable diagnostic message; omitted when none |
| `findings[].suggestion` | string | Suggested remediation; omitted when none |
| `findings[].fixed` | boolean | `true` when `-fix` pinned this replica's region; omitted otherwise |

See also: [Command: doctor](/reference/doctor)


### info -json

{{< since version="0.5.12" >}} Outputs daemon process information from the
control socket.

```json
{
  "version": "v{{< version >}}",
  "pid": 12345,
  "uptime_seconds": 5400,
  "started_at": "2026-05-28T10:00:00Z",
  "database_count": 3
}
```

| Field | Type | Description |
|-------|------|-------------|
| `version` | string | Litestream version reported by the daemon |
| `pid` | number | Daemon process ID |
| `uptime_seconds` | number | Daemon uptime in seconds |
| `started_at` | string | Daemon start time in RFC 3339 format |
| `database_count` | number | Number of databases currently managed by the daemon |

See also: [Command: info](/reference/info)


### list -json

{{< since version="0.5.12" >}} Outputs databases managed by the running daemon.

```json
{
  "databases": [
    {
      "path": "/var/lib/app.db",
      "status": "replicating",
      "last_sync_at": "2026-05-28T10:30:00Z"
    }
  ]
}
```

| Field | Type | Description |
|-------|------|-------------|
| `databases` | array | Managed database summaries |
| `databases[].path` | string | SQLite database path |
| `databases[].status` | string | Current daemon state: `replicating`, `open`, or `stopped` |
| `databases[].last_sync_at` | string | Last successful replica sync time in RFC 3339 format; omitted if never synced |

When no databases are managed, `databases` is an empty array.

See also: [Command: list](/reference/list)


### ltx -json

Outputs LTX file metadata for the selected database or replica URL.

```json
[
  {
    "level": 0,
    "min_txid": "0000000000000001",
    "max_txid": "0000000000000004",
    "size": 8192,
    "timestamp": "2026-04-24T12:00:00Z"
  }
]
```

| Field | Type | Description |
|-------|------|-------------|
| `level` | number | LTX compaction level (0-9) |
| `min_txid` | string | Minimum transaction ID in the LTX file |
| `max_txid` | string | Maximum transaction ID in the LTX file |
| `size` | number | LTX file size in bytes |
| `timestamp` | string | LTX file creation time in RFC 3339 format |

{{< since version="0.5.12" >}} When no LTX files are found, the command emits
an empty array (`[]`).

See also: [Command: ltx](/reference/ltx)


### monitor -json

{{< since version="0.5.21" >}} Streams replication events from the control
socket as newline-delimited JSON (NDJSON). Each line is one JSON object; this
command does not write a single JSON document. The stream continues until the
client disconnects.

`full` events are the initial snapshot (one per managed database on connect).
`sync` events are emitted when L0 LTX files or gap-repair snapshots are uploaded
during replica sync (routine compactions and scheduled snapshots do not emit
`sync` events). If a slow subscriber overflows its bounded queue (64 events),
the daemon emits a terminal `overflow` event and closes the stream; the CLI
exits with an error so callers can resubscribe.

```ndjson
{"type":"full","timestamp":"2026-12-14T10:30:00Z","database":{"path":"/var/lib/app.db","enabled":true,"local_txid":"0000000000000004","replica_txid":"0000000000000004","last_sync_at":"2026-12-14T10:29:55Z","status":"ok","replica_type":"s3","db_size_bytes":4096,"wal_size_bytes":4120}}
{"type":"sync","timestamp":"2026-12-14T10:30:05Z","database":{"path":"/var/lib/app.db","enabled":true,"replica_txid":"0000000000000005","status":"ok"}}
```

| Field | Type | Description |
|-------|------|-------------|
| `type` | string | Event type: `full`, `sync`, or `overflow` |
| `timestamp` | string | Event timestamp in RFC 3339 format |
| `database` | object | Database status payload (present on `full` and `sync` events) |
| `error` | string | Error message (present on `overflow` events) |
| `database.path` | string | SQLite database path |
| `database.enabled` | boolean | Whether replication is enabled for the database in the daemon |
| `database.local_txid` | string | Latest local LTX transaction ID, when available |
| `database.replica_txid` | string | Latest transaction ID uploaded to the replica, when available |
| `database.last_sync_at` | string | Last successful replica sync time in RFC 3339 format, when available |
| `database.status` | string | Current database status: `ok`, `disabled`, `error`, or `initializing` |
| `database.sync_lag` | number | Difference between local and replica transaction IDs, when non-zero |
| `database.replica_type` | string | Replica client type, when configured |
| `database.db_size_bytes` | number | SQLite database file size in bytes, when available |
| `database.wal_size_bytes` | number | SQLite WAL file size in bytes, when available |

See also: [Command: monitor](/reference/monitor)


### restore -json

{{< since version="0.5.12" >}} Outputs a final summary object after a restore
completes. Restore logs are written to stderr so stdout remains parseable JSON.

```json
{
  "db_path": "/tmp/my.db",
  "replica": "s3",
  "txid": "0000000000000004",
  "duration_ms": 125,
  "integrity_check": "none"
}
```

| Field | Type | Description |
|-------|------|-------------|
| `db_path` | string | Restored database path |
| `replica` | string | Replica client type used for the restore |
| `txid` | string | Restored transaction ID, when available |
| `duration_ms` | number | Restore duration in milliseconds |
| `integrity_check` | string | Integrity check mode: `none`, `quick`, or `full` |


### restore -dry-run -json

{{< since version="0.5.12" >}} When `-dry-run` is combined with `-json`,
`restore` outputs the restore plan instead of the final restore summary.

```json
{
  "source": "s3://mybkt/my.db",
  "target_path": "/tmp/my.db",
  "replica": "s3",
  "min_txid": "0000000000000001",
  "max_txid": "0000000000000004",
  "files": [
    {
      "level": 9,
      "name": "0000000000000001-0000000000000004.ltx",
      "min_txid": "0000000000000001",
      "max_txid": "0000000000000004",
      "size": 8192,
      "timestamp": "2026-04-24T12:00:00Z"
    }
  ]
}
```

| Field | Type | Description |
|-------|------|-------------|
| `source` | string | Database path or replica URL passed to `restore` |
| `target_path` | string | Database path that would be written by a restore |
| `replica` | string | Replica client type used to build the plan |
| `min_txid` | string | Minimum transaction ID included in the plan |
| `max_txid` | string | Maximum transaction ID included in the plan |
| `files` | array | LTX files that would be fetched |
| `files[].level` | number | LTX compaction level |
| `files[].name` | string | LTX file name |
| `files[].min_txid` | string | Minimum transaction ID in the file |
| `files[].max_txid` | string | Maximum transaction ID in the file |
| `files[].size` | number | File size in bytes |
| `files[].timestamp` | string | File creation time in RFC 3339 format |

See also: [Command: restore](/reference/restore)


### status -json

{{< since version="0.5.12" >}} Outputs replication status for configured
databases.

```json
[
  {
    "database": "/var/lib/app.db",
    "status": "ok",
    "local_txid": "0000000000000004",
    "wal_size": "32 kB"
  }
]
```

| Field | Type | Description |
|-------|------|-------------|
| `database` | string | SQLite database path |
| `status` | string | Current local replication status: `ok`, `not initialized`, `no database`, or `error` |
| `local_txid` | string | Latest local transaction ID, or `-` if unavailable |
| `wal_size` | string | Current WAL file size as human-readable text, or `-` if unavailable |

When no databases are configured, the command emits an empty array (`[]`).

See also: [Command: status](/reference/status)


### sync -json

{{< since version="0.5.12" >}} Outputs a summary object after forcing an
immediate sync through the daemon control socket.

```json
{
  "db_path": "/var/lib/app.db",
  "txid": 42,
  "duration_ms": 2
}
```

With `-wait`, the output additionally includes `replica_txid`:

```json
{
  "db_path": "/var/lib/app.db",
  "txid": 42,
  "replica_txid": 42,
  "duration_ms": 150
}
```

| Field | Type | Description |
|-------|------|-------------|
| `db_path` | string | SQLite database path |
| `txid` | number | Current local transaction ID |
| `replica_txid` | number | Transaction ID confirmed replicated to remote storage; only present with `-wait` |
| `duration_ms` | number | Sync duration in milliseconds |

See also: [Command: sync](/reference/sync)


## See Also

- [Command: databases](/reference/databases) — List databases from config file
- [Command: doctor](/reference/doctor) — Diagnose S3 region, YAML key, and credential env var issues
- [Command: info](/reference/info) — Show daemon information
- [Command: list](/reference/list) — List databases managed by the daemon
- [Command: ltx](/reference/ltx) — List LTX files for a database
- [Command: monitor](/reference/monitor) — Stream real-time replication status
- [Command: restore](/reference/restore) — Recover database from a replica
- [Command: status](/reference/status) — Report local replication status
- [Command: sync](/reference/sync) — Force an immediate WAL-to-LTX sync for a database
