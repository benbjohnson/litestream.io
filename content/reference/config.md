---
title : "Configuration File"
date: 2021-02-01T00:00:00Z
layout: docs
menu:
  docs:
    parent: "reference"
weight: 500
---

The YAML configuration file provides a way to list databases and replicas that
Litestream should manage. In addition, there are global variables that can be
applied to all replicas.

The default path for the configuration file is `/etc/litestream.yml`.

### Reading from standard input

{{< since version="0.5.19" >}} Pass `-config -` (or set `LITESTREAM_CONFIG=-`)
to read YAML configuration from standard input instead of a file on disk. This
is useful in containers, CI/CD pipelines, and scripts where configuration is
generated dynamically without writing a temporary file.

Reading configuration from standard input is supported across all CLI
subcommands that accept `-config`: [`replicate`]({{< ref "replicate" >}}),
[`restore`]({{< ref "restore" >}}), [`databases`]({{< ref "databases" >}}),
[`ltx`]({{< ref "ltx" >}}), [`status`]({{< ref "status" >}}), and
[`reset`]({{< ref "reset" >}}).

```bash
# Pipe an existing or generated configuration into Litestream
cat /path/to/litestream.yml | litestream databases -config -

# Pass inline YAML with a quoted heredoc
litestream replicate -config - <<'EOF'
dbs:
  - path: /var/lib/mydb.db
    replica:
      url: s3://mybucket/mydb
EOF
```

Environment variable expansion still runs by default when reading from standard
input. Pass `-no-expand-env` to disable it. Quote the heredoc delimiter
(`<<'EOF'`) so the shell passes `$VAR` and `$PID` references through to
Litestream; with an unquoted delimiter, the shell expands them first and
`-no-expand-env` has no effect.

Litestream reads standard input until EOF, and an empty input parses as an
empty configuration without an error—in shell pipelines, enable
`set -o pipefail` so config-generation failures are not silently ignored. When
using the [MCP server]({{< ref "mcp" >}}), MCP tools re-read the configured file
path on demand and cannot reuse a configuration passed over standard input (and
`litestream mcp` rejects `-config -` at startup).

### Variable expansion

By default, Litestream will perform environment variable expansion within the
config file before reading it. Any references to `$VAR` or `${VAR}` formatted
variables will be replaced with their environment variable values. If no value
is set then it will be replaced with an empty string.

{{< since version="0.5.20" >}} You can also provide a fallback value using the
POSIX-style `${VAR:-default}` syntax. When `VAR` is unset or empty, Litestream
substitutes the literal `default` value (which may contain colons, such as URLs
or `host:port` addresses):

```yaml
addr: ${LITESTREAM_ADDR:-127.0.0.1:9090}

dbs:
  - path: /var/lib/db
    replica:
      type: s3
      bucket: ${LITESTREAM_BUCKET:-my-dev-bucket}
      endpoint: ${LITESTREAM_ENDPOINT:-http://localhost:9000}
```

Expansion is single-pass and ends at the first closing brace (`}`). Nested
expressions (such as `${A:-${B}}`) and other shell operators (`${VAR-default}`,
`${VAR:+alt}`) are not supported and do not produce an error: `${VAR-default}`
and `${VAR:+alt}` silently expand to an empty string, and `${A:-${B}}` stops at
the first `}`, leaving a literal `${B}` or trailing `}`.

This can cause issues if you have a value in a configuration file which has a
dollar sign followed by characters—for example, a password. In this case, you
can set the `-no-expand-env` flag on any `litestream` command to disable
expansion.

{{< since version="0.5.7" >}} Litestream automatically sets `$PID` during config
file parsing, expanding to the current process ID. This is useful for creating
unique replica paths when running multiple Litestream instances for separate
databases on the same host:

```yaml
dbs:
  - path: /data/myapp.db
    replica:
      url: file:///tmp/replicas/$PID/myapp
```

### Environment Variables

Litestream supports environment variables for configuring authentication credentials.
There are two types:

1. **Auto-read variables** — Automatically read and applied by Litestream
2. **Expansion-only variables** — Must be explicitly referenced in config using `${VAR}` syntax

This distinction avoids the need to embed sensitive data in configuration files, which is
especially useful in containerized environments, Kubernetes, and secret management systems.

#### Auto-read Environment Variables

Litestream automatically reads and applies these variables without config changes:

| Variable | Purpose | Notes |
|----------|---------|-------|
| `AWS_ACCESS_KEY_ID` | AWS S3 access key | Standard AWS SDK variable |
| `AWS_SECRET_ACCESS_KEY` | AWS S3 secret key | Standard AWS SDK variable |
| `AWS_SESSION_TOKEN` | AWS S3 temporary session token | Standard AWS SDK variable for temporary STS/assumed-role credentials; no `LITESTREAM_SESSION_TOKEN` alias |
| `AWS_REGION` | AWS S3 region | {{< since version="0.5.21" >}} Used for AWS S3 replicas when no replica/global YAML `region:` or URL `?region=` is set |
| `AWS_DEFAULT_REGION` | AWS S3 fallback region | {{< since version="0.5.21" >}} Used when `AWS_REGION` and explicit Litestream region settings are unset |
| `LITESTREAM_ACCESS_KEY_ID` | AWS S3 access key | Sets `AWS_ACCESS_KEY_ID` if unset; config file takes precedence |
| `LITESTREAM_SECRET_ACCESS_KEY` | AWS S3 secret key | Sets `AWS_SECRET_ACCESS_KEY` if unset; config file takes precedence |
| `LITESTREAM_AZURE_ACCOUNT_KEY` | Azure Blob Storage key | Read by ABS replica if not specified in config |
| `LITESTREAM_CONFIG` | Config file path | Overrides default `/etc/litestream.yml`; use `-` to read from stdin |

**AWS Credential Precedence (highest to lowest):**

1. Credentials in config file (replica-level or global)
2. `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` environment variables (with optional `AWS_SESSION_TOKEN`)
3. `LITESTREAM_ACCESS_KEY_ID` / `LITESTREAM_SECRET_ACCESS_KEY` environment variables
4. AWS SDK default credential chain (shared credentials/config files, IAM roles)

For temporary AWS STS or assumed-role credentials, Litestream passes `AWS_SESSION_TOKEN` through the AWS SDK default credential chain whenever `access-key-id` and `secret-access-key` are omitted from the configuration file. There is no `LITESTREAM_SESSION_TOKEN` alias and no YAML config field for session tokens — do not expand temporary keys into `access-key-id` or `secret-access-key` with `${...}`, because config-file credentials do not attach `AWS_SESSION_TOKEN`. {{< since version="0.5.19" >}} Replica URLs registered with `litestream register` (IPC) or opened by the VFS extension also read `AWS_SESSION_TOKEN` alongside `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`.

#### Expansion-only Variables (must use `${VAR}` syntax)

These variables are **not** automatically read. To use them, explicitly reference them
in your config file using `${VAR}` syntax. Litestream will expand them before parsing
the configuration:

**Examples:**

```yaml
dbs:
  - path: /var/lib/mydb.db
    replica:
      type: nats
      url: nats://nats.example.com:4222/my-bucket
      username: litestream
      password: ${NATS_PASSWORD}

  - path: /var/lib/mydb2.db
    replica:
      type: sftp
      host: backup.example.com:22
      user: backup
      password: ${SFTP_PASSWORD}
      path: /backups/mydb2

  - path: /var/lib/mydb3.db
    replica:
      url: s3://mybucket/mydb3
      access-key-id: ${AWS_ACCESS_KEY_ID}
      secret-access-key: ${AWS_SECRET_ACCESS_KEY}
```

Set the variables before running Litestream:

```bash
export NATS_PASSWORD=your-nats-password
export SFTP_PASSWORD=your-sftp-password
export AWS_ACCESS_KEY_ID=your-key-id
export AWS_SECRET_ACCESS_KEY=your-secret-key
litestream replicate
```

#### Google Cloud Storage Authentication

GCS authentication uses Google's [Application Default Credentials (ADC)](https://cloud.google.com/docs/authentication/application-default-credentials) chain.
The `GOOGLE_APPLICATION_CREDENTIALS` environment variable is **optional** — use it only when explicitly providing a service account key file.

ADC automatically supports:

- GKE workload identity (recommended for Kubernetes)
- Metadata server (for Google Compute Engine instances)
- `gcloud auth application-default login` (local development)
- Service account key file (via `GOOGLE_APPLICATION_CREDENTIALS`)


### Configuration validation warnings

During configuration parsing, Litestream logs non-fatal `WARN` messages for
common misconfigurations. These warnings do not block startup:

- **Unrecognized or duplicate YAML keys** {{< since version="0.5.19" >}} —
  After loading the configuration, Litestream runs a strict YAML pass to detect
  unknown or duplicate mapping keys (for example, a misspelled field name or a
  stray `retention:` under `replica:` or `levels:`). Each finding is logged as:

  ```text
  level=WARN msg="configuration contains unrecognized or duplicate key" detail="line 6: field retention not found in type main.ReplicaConfig"
  ```

  Unrecognized keys still have no effect; for duplicate keys, the last value
  wins.

- **Snapshot retention shorter than snapshot or compaction intervals** —
  {{< since version="0.5.18" >}} When the effective `snapshot.retention`
  (including the `24h` default) is shorter than `snapshot.interval` (also `24h`
  by default), Litestream logs `snapshot retention is shorter than snapshot
  interval` with `field`, `retention`, and `interval`. For example, setting
  `snapshot.retention` under `24h` without changing `snapshot.interval`, or
  setting `snapshot.interval` above `24h` with no `snapshot.retention` set,
  triggers this warning. {{< since version="0.5.19" >}} Litestream also compares
  the effective `snapshot.retention` against each compaction level (the default
  `30s`/`5m`/`1h` levels when `levels:` is omitted) and logs a warning for each
  level whose `interval` is longer than `snapshot.retention`:

  ```text
  level=WARN msg="snapshot retention is shorter than compaction level interval" field=snapshot.retention retention=2h0m0s ltx_level=3 interval=3h0m0s
  ```

  When no top-level `snapshot.retention` is set, a per-database value is
  promoted to the global setting, so Litestream logs both
  `field=snapshot.retention` and `field=dbs[<path-or-dir>].snapshot.retention`
  for the same condition.


## Global settings

### Retention

{{< since version="0.5.8" >}} The `retention` block controls whether Litestream
actively deletes old files from remote storage during retention enforcement.
When `enabled` is set to `false`, Litestream will not delete old LTX or snapshot
files from your remote storage. Instead, you can rely on cloud provider lifecycle
policies (S3 lifecycle rules, GCS object lifecycle, Azure lifecycle management,
etc.) to handle file retention.

```yaml
retention:
  enabled: false
```

Local file cleanup continues normally regardless of this setting. On startup,
Litestream logs a warning about idle databases that may lose backup coverage
when retention is disabled.

**Security benefit:** With retention disabled, your IAM credentials no longer
need `DeleteObject` permissions. This limits the blast radius if credentials
are compromised — an attacker with leaked credentials cannot delete your backups.

**Restore granularity:** Because nothing is removed from remote storage, the
fine-grained restore endpoints that L0 files provide do not degrade over time
unless a provider lifecycle policy removes the files. See
[Restore granularity](/how-it-works#restore-granularity).

### Global replica defaults

{{< since version="0.5.3" >}} Global replica defaults allow you to set default
settings at the top level of your configuration file. These defaults are
automatically inherited by all replicas while still allowing per-replica
overrides. This eliminates configuration duplication across multiple databases.

See the [Global Replica Defaults Guide]({{< ref "global-defaults" >}}) for
detailed usage examples and best practices.

**Timing settings** (apply to all replica types):

```yaml
sync-interval: 1s
```

Note: Snapshot, retention, and validation settings are configured separately
under their own sections, not as global replica defaults.

**S3 and S3-compatible settings:**

```yaml
access-key-id: AKIAxxxxxxxxxxxxxxxx
secret-access-key: xxxxxxxxxxxxxxxxxxxxxxxxxxxxxx/xxxxxxxxx
region: us-west-2
endpoint: https://custom.endpoint.com
bucket: default-bucket
force-path-style: false
skip-verify: false
# ca-file: /etc/ssl/certs/custom-ca.pem
```

**Azure Blob Storage settings:**

```yaml
account-name: myazureaccount
account-key: ${AZURE_ACCOUNT_KEY}
```

**SFTP settings:**

```yaml
host: backup.example.com:22
user: backupuser
password: ${SFTP_PASSWORD}
key-path: /etc/litestream/sftp_key
concurrent-writes: true
```

**NATS JetStream settings:**

```yaml
username: litestream
password: ${NATS_PASSWORD}
tls: true
root-cas:
  - /etc/ssl/certs/nats-ca.crt
max-reconnects: -1
reconnect-wait: 2s
timeout: 10s
```

Per-replica settings always override global defaults:

```yaml
# Global defaults
region: us-west-2
sync-interval: 30s

dbs:
  - path: /db1.sqlite
    replica:
      type: s3
      bucket: bucket1
      # Uses global region and sync-interval

  - path: /db2.sqlite
    replica:
      type: s3
      bucket: bucket2
      region: us-east-1  # Overrides global region
```

### AWS credentials

If you are using AWS S3 replication, it can be useful to specify your
credentials in one place instead of for each replica:

```yaml
access-key-id:     AKIAxxxxxxxxxxxxxxxx
secret-access-key: xxxxxxxxxxxxxxxxxxxxxxxxxxxxxx/xxxxxxxxx
```


### Metrics

Litestream produces a continuous stream of metrics that are exported as a
[Prometheus](https://prometheus.io/) endpoint. These are disabled by default
as it requires an HTTP server to start. You can enable it by setting a bind
address in the config:

```yaml
addr: ":9090"
```

When you start Litestream with this setting enabled, you'll see metrics at
[http://localhost:9090/metrics](http://localhost:9090/metrics)


### MCP (Model Context Protocol)

{{< since version="0.5.0" >}} Litestream includes built-in support for the Model Context Protocol (MCP),
allowing AI assistants to interact with your databases and replicas. Enable the
embedded MCP server alongside `litestream replicate` by setting a bind address:

```yaml
mcp-addr: "127.0.0.1:3001"
```

{{< since version="0.5.21" >}} Litestream refuses to bind `mcp-addr` to a
non-loopback address (such as `:3001` or `0.0.0.0:3001`) unless `mcp-auth-token`
is configured or `mcp-allow-unauthenticated-remote: true` is explicitly set for
trusted reverse-proxy deployments. Additional MCP configuration options:

```yaml
mcp-addr: "0.0.0.0:3001"
mcp-auth-token: "${LITESTREAM_MCP_TOKEN}"
mcp-allow-unauthenticated-remote: false
mcp-allowed-restore-dir: "/var/lib/litestream/restores"
mcp-allow-daemon-mutations: false
```

- `mcp-auth-token` {{< since version="0.5.21" >}} — Bearer token required on
  HTTP requests (`Authorization: Bearer <token>`). If this key is present in
  YAML, it must be non-empty and contain no whitespace or control characters.
- `mcp-allow-unauthenticated-remote` {{< since version="0.5.21" >}} — Set to
  `true` to allow binding a non-loopback `mcp-addr` without `mcp-auth-token`
  (only when behind a trusted authenticating reverse proxy). Defaults to `false`.
- `mcp-allowed-restore-dir` {{< since version="0.5.21" >}} — Confines
  `litestream_restore` output paths to the specified directory tree. Required for
  `litestream_restore` whenever MCP config is pinned (such as when
  `mcp-auth-token`, `mcp-allow-unauthenticated-remote`, or a non-loopback bind
  address is used).
- `mcp-allow-daemon-mutations` {{< since version="0.5.21" >}} — Set to `true` to
  enable mutating daemon control tools (`sync`, `start`, `stop`, `register`,
  `unregister`) over the Unix control socket. Defaults to `false` (read-only
  `litestream_daemon_list` and `litestream_daemon_info` only).

You can also run a standalone MCP server over stdio or HTTP with
[`litestream mcp`]({{< ref "mcp" >}}). See the
[MCP Server reference]({{< ref "mcp" >}}) for available tools, security guards,
and client setup.


### Logging

{{< since version="0.3.12" >}} Log `type` can be set to "text" or "json".
{{< since version="0.5.11" >}} A `pretty` type is also available, which produces
human-readable output that is colorized when written to a terminal. Logging
`level` can be set to "debug", "info", "warn" or "error". By setting `stderr` to
`true` logs will be written to stderr instead of stdout.

{{< since version="0.5.11" >}} Setting `source` to `true` adds the source file
and line number to each log record.

{{< since version="0.5.19" >}} Compaction, retention, and restore structured
log records report the LTX level under `ltx_level` (and the startup record
reports the configured log level under `log_level`) rather than `level`,
avoiding key collisions with `slog`'s severity `level` attribute. Replica-client
debug records for deleted LTX files nest the level under the client type (for
example, `file.level` or `s3.level`).

The defaults are shown below:

```yaml
logging:
  level: info
  type: text
  stderr: false
  source: false
```


### Compaction levels

Litestream compacts LTX files through a series of levels. Each level merges the
files produced by the level below it. The defaults use progressively longer
intervals, so recent transactions stay fine-grained while older data is
consolidated into fewer, larger files.

The `levels:` block configures them. The values below are the defaults, applied
when `levels:` is omitted entirely:

```yaml
levels:
  - interval: 30s
  - interval: 5m
  - interval: 1h
```

`interval` is the only key an entry accepts. Unrecognized keys have no effect
and do not reject the configuration—{{< since version="0.5.19" >}} Litestream
logs a `WARN` (`configuration contains unrecognized or duplicate key`) for stray
keys such as a `retention:` under a level entry. See
[Configuration validation warnings](#configuration-validation-warnings).
Litestream does not require intervals to grow with the level; each one only has
to be greater than zero.

**Position in the list sets the level number.** The first entry configures L1,
the second L2, the third L3, and so on. There is no `level:` key — a level's
number comes entirely from its position. The default config above therefore
gives you L1, L2, and L3 as the configurable levels; L9 is separate and covered
below. To reach L4 you must supply a fourth entry; you cannot skip the levels
below it.

**L0 is implicit and cannot be configured here.** L0 is the raw stream of LTX
files Litestream writes from committed WAL changes on each replication sync, so
a single file can cover several transactions. It has no compaction interval of
its own and never appears in `levels:`. [L0 retention](#l0-retention) below
controls how long its files are kept.

**L8 is the highest configurable level.** The `levels:` list accepts at most
eight entries. A ninth entry fails at startup with:

```
Error: cannot open store: compaction level cannot exceed 8
```

**L9 is the snapshot level and is configured by `snapshot.interval`.** It holds
full snapshots rather than incremental compactions, so it is not part of
`levels:` and cannot be added as a ninth entry. Its interval comes from the
global [`snapshot.interval`](#snapshots) setting, which
defaults to `24h`. Litestream starts a level 9 monitor whenever background
compaction monitoring is enabled, which is the default for `litestream
replicate`. That is why startup logs show a level 9 even though no entry in
`levels:` produced it.

#### Compaction scheduling

Compaction is scheduled on an absolute time grid. Each level targets the next
boundary of its interval, so a `5m` level aims at `:00`, `:05`, `:10`, and so on
no matter when the daemon started.

Two consequences follow:

- Each level also makes one immediate compaction attempt at startup, before its
  first grid boundary. It only logs a completed compaction if the level below it
  has something to merge.
- The first run on the grid is due at the next boundary, not a full interval
  later. A daemon started at `14:54:36` with a `5m` level reaches its first
  boundary at `14:55:00`, 24 seconds in.

A daemon started at `09:16:48` with `30s` and `1m` levels produces the sequence
below, abridged to the timestamp and LTX level:

```
09:16:50 compaction complete ltx_level=1     # immediate attempt at startup
09:17:00 compaction complete ltx_level=2     # next 1m boundary
09:17:00 compaction complete ltx_level=1     # next 30s boundary
09:17:30 compaction complete ltx_level=1
09:18:00 compaction complete ltx_level=2
09:18:00 compaction complete ltx_level=1
```

Because the interval is truncated against absolute time, the grid is anchored to
UTC rather than to local time. In a timezone offset by a half hour, an hourly
level is due at `:30` past each local hour.

Boundaries are targets rather than exact firing times. The delay until the next
attempt is computed *before* each pass runs, and the timer only starts once the
pass finishes. Every attempt therefore lands a little after its boundary, by
roughly the duration of the previous pass. That lag is normally milliseconds,
but a slow pass makes it larger. Each iteration recomputes its target from the
grid, so the lag does not accumulate.


### Snapshots

A snapshot is a full copy of the database, stored at compaction level 9. The
other levels hold incremental compactions; see
[Compaction levels](#compaction-levels). The global `snapshot` block controls
how often Litestream takes a snapshot and how long it keeps one.

The defaults are shown below:

```yaml
snapshot:
  interval: 24h
  retention: 24h
```

- `interval`—How often Litestream takes a full snapshot. Defaults to `24h`.
- `retention`—How long Litestream keeps snapshots and their associated LTX files
  before retention enforcement removes them. Defaults to `24h`.

Snapshot settings are global and apply to every database in the configuration.
{{< since version="0.5.12" >}} You can also set them on an individual database,
but those values are promoted to the global configuration rather than applied
per-database. See [Per-database snapshot
settings](#per-database-snapshot-settings) for the promotion and conflict rules.

**Retention interval warnings:** Litestream warns at startup if the effective
`snapshot.retention` is shorter than `snapshot.interval` {{< since version="0.5.18" >}}
or any compaction level's `interval` {{< since version="0.5.19" >}} (including
default values). See
[Configuration validation warnings](#configuration-validation-warnings).

**Intermediate retention cutoff clamping:** {{< since version="0.5.19" >}}
During snapshot retention enforcement, Litestream preserves LTX files at
intermediate compaction levels (levels above L0 that compact into a higher
non-snapshot level) until the next compaction level has consumed them. When the
retention cutoff derived from snapshot retention (`min_snapshot_txid`, the max
TXID of the newest snapshot removed by retention) is clamped down to
`next_level_max_txid + 1` to avoid deleting unconsumed LTX files, Litestream
logs a `DEBUG` record:

```text
level=DEBUG msg="intermediate retention cutoff clamped" system=store db=db.sqlite ltx_level=1 next_level=2 min_snapshot_txid=000000000000001e next_level_max_txid=000000000000000a min_txid=000000000000000b
```

Set `logging.level: debug` to observe these clamps when diagnosing why
intermediate-level LTX files remain in storage longer than `snapshot.retention`.


### L0 Retention

{{< since version="0.5.3" >}} L0 retention controls how long L0 (level 0) files
are kept after being compacted into L1 files. This setting is important when
using VFS (Virtual File System) read replicas, as it prevents race conditions
where L0 files could be deleted before VFS has time to fetch newly created L1
files.

**Background**: Litestream uses a tiered compaction system where transaction
data flows from L0 to higher levels. L0 files contain the most recent
transactions and are periodically compacted into L1 files. Without retention,
L0 files would be deleted immediately after compaction, which can cause issues
for VFS clients that haven't yet discovered the new L1 files.

The defaults are shown below:

```yaml
l0-retention: 5m
l0-retention-check-interval: 15s
```

**Configuration options:**

- `l0-retention`—Minimum time to retain L0 files after they have been compacted
  into L1. The file must meet both criteria before deletion: it must be
  compacted into L1 AND the retention period must have elapsed. Defaults to `5m`.
  Must be greater than zero. Setting `l0-retention: 0` is rejected at startup
  with `Error: l0-retention: l0 retention must be greater than 0 (got 0s)`, so
  there is no way to retain L0 indefinitely. Pick a duration that covers however
  long you need fine-grained restore points. `8760h` is one year, after which
  those L0 files become eligible for deletion again.

- `l0-retention-check-interval`—How frequently Litestream checks for expired L0
  files. This should be more frequent than the L1 compaction interval to ensure
  timely cleanup. Defaults to `15s`.

**When to adjust these values:**

| Scenario | Recommendation |
|----------|----------------|
| High-latency VFS clients | Increase `l0-retention` to allow more time for L1 discovery |
| Storage-constrained environments | Use default or slightly lower retention if VFS latency is low |
| Frequent database writes | Default values typically sufficient |
| Infrequent writes with VFS | Consider increasing retention to ensure L1 file availability |
| Fine-grained point-in-time restore | Increase `l0-retention` to keep per-sync restore endpoints available longer |

L0 retention also determines how long fine-grained restore points survive. While
an L0 file exists, its boundary is a valid restore target; once it is deleted the
finest surviving endpoints are L1 boundaries. See
[Restore granularity](/how-it-works#restore-granularity).

**Example configuration:**

```yaml
# Extended retention for high-latency VFS environments
l0-retention: 10m
l0-retention-check-interval: 30s

dbs:
  - path: /var/lib/app.db
    replica:
      url: s3://mybucket/app
```

**Monitoring**: When L0 retention is enforced, Litestream logs debug messages.
Enable debug logging to monitor retention behavior:

```yaml
logging:
  level: debug

l0-retention: 5m
l0-retention-check-interval: 15s
```


### Compaction verification

{{< since version="0.5.7" >}} The `verify-compaction` option checks TXID
consistency at the destination level after each compaction. When enabled,
Litestream logs a warning if it detects gaps or overlaps in the transaction
ranges. This is primarily a diagnostic aid and is disabled by default.

```yaml
verify-compaction: true
```

- `verify-compaction`—Verify TXID consistency after each compaction and log
  warnings on gaps or overlaps. Defaults to `false`.


### Heartbeat monitoring

{{< since version="0.5.6" >}} Litestream can send periodic heartbeat pings to an
external URL as a dead-man's switch for backup-health monitoring services such as
[Healthchecks.io](https://healthchecks.io/) or Better Stack. A ping is an HTTP
`GET` request and is considered delivered when the endpoint returns a `2xx`
status code.

The heartbeat is health-gated, not a plain process-uptime signal: Litestream
sends a ping only when **all** enabled databases have completed a successful sync
within the heartbeat interval. If there are no enabled databases, or any database
has fallen behind, no ping is sent — so a missed heartbeat means replication is
unhealthy (or the daemon has stopped), not merely that the process exited.

```yaml
heartbeat-url: https://hc-ping.com/your-uuid-here
heartbeat-interval: 1m
```

- `heartbeat-url`—URL to ping on each heartbeat interval. Heartbeats are disabled
  when this is empty. Defaults to empty (disabled).
- `heartbeat-interval`—How often to ping the heartbeat URL while all databases are
  healthy. Must be at least `1m`; smaller values are rejected and Litestream fails
  to start. Defaults to `5m`.


### Shutdown sync

{{< since version="0.5.6" >}} When Litestream receives a shutdown signal, it
attempts a final sync of each database to its replica before exiting. These
settings bound how long that final sync is allowed to take.

```yaml
shutdown-sync-timeout: 30s
shutdown-sync-interval: 500ms
```

- `shutdown-sync-timeout`—Maximum time to wait for the final sync to complete
  during shutdown. Defaults to `30s`.
- `shutdown-sync-interval`—How frequently to retry the final sync while waiting
  for it to succeed during shutdown. Defaults to `500ms`.


### Control socket

{{< since version="0.5.7" >}} The `socket` block configures the Unix domain
socket used by the daemon control commands ([`stop`]({{< ref "stop" >}}),
[`register`]({{< ref "register" >}}), and others) and the local
[IPC endpoints]({{< ref "ipc" >}}). The socket is disabled by default and must be
enabled explicitly.

```yaml
socket:
  enabled: true
  path: /var/run/litestream.sock
  permissions: 0600
```

- `enabled`—Enables the control socket. When `false`, the daemon does not create
  a socket and control commands cannot connect. Defaults to `false`.
- `path`—Filesystem path for the Unix socket. Defaults to
  `/var/run/litestream.sock`.
- `permissions`—Octal file permissions for the socket. Defaults to `0600`
  (owner read/write only).


## Database settings

Litestream can monitor one or more database files that are specified in the
configuration file. Database files are also referenced in `litestream` commands
by their absolute path.

Each database configuration includes the database path and replica configuration.
{{< since version="0.5.0" >}} Database configuration has been simplified to use a single
`replica` field instead of the deprecated `replicas` array.

```yaml
dbs:
  - path: /var/lib/db1
    replica:
      url: s3://mybkt.litestream.io/db1

  - path: /var/lib/db2
    replica:
      url: nats://nats.example.com:4222/my-bucket
      username: litestream
      password: ${NATS_PASSWORD}
```

### Database configuration options

Each database supports the following configuration options:

- `path`—Absolute path to the SQLite database file. {{< since version="0.5.0" >}}
  Litestream automatically strips `sqlite://` and `sqlite3://` prefixes, allowing
  you to use the same `DATABASE_URL` with Litestream and other SQLite tools. See
  [SQLite Connection String Prefixes](#sqlite-connection-string-prefixes) below.
- `meta-path`—Path to store Litestream metadata (defaults to a hidden `.<filename>-litestream` directory next to the database file, e.g. `/var/lib/db` → `/var/lib/.db-litestream`)
- `meta-dir`—{{< since version="0.5.13" >}} Root directory for per-database
  metadata when using [directory replication](#directory-replication). Only
  valid with `dir:`, not a single `path:`. See
  [Metadata directory](#metadata-directory) below.
- `monitor-interval`—How often to check for changes (default: `1s`)
- `checkpoint-interval`—How often to perform WAL checkpoints using PASSIVE mode (default: `1m`, non-blocking)
- `busy-timeout`—SQLite busy timeout (default: `1s`)
- `min-checkpoint-page-count`—Minimum pages before PASSIVE checkpoint (default: `1000`, ~4MB, non-blocking)
- `truncate-page-n`—{{< since version="0.5.3" >}} Emergency threshold for the TRUNCATE checkpoint (default: `121359`, ~500MB). {{< since version="0.5.15" >}} When the WAL crosses this threshold Litestream first attempts a non-blocking PASSIVE checkpoint and only forces a blocking TRUNCATE (which blocks both readers and writers) when that passive checkpoint does not bring the WAL back below the threshold. This setting therefore bounds WAL *growth*: after a passive restart the physical `-wal` file may keep its high-water size on disk rather than shrinking. Set to `0` to disable. See the [WAL Truncate Threshold Guide](/guides/wal-truncate-threshold) for details.
- `max-sync-wal-bytes`—{{< since version="0.5.15" >}} Soft limit on the number of WAL bytes Litestream processes in a single incremental sync pass (default: `67108864`, 64 MiB). When the pending WAL is larger than this limit, Litestream splits the catch-up across successive passes instead of buffering the whole WAL at once. The limit is only evaluated at transaction (commit) boundaries, so a single transaction larger than this value is still processed in full, and it is not applied while taking an initial or recovery snapshot. Set to `0` to process the entire pending WAL in a single pass.
- `restore-if-db-not-exists`—{{< since version="0.5.6" >}} When `true`, Litestream restores the database from its replica on startup if the local file does not exist. Defaults to `false`. This is also available as the `-restore-if-db-not-exists` flag on the [`replicate`]({{< ref "replicate" >}}) command.
- `snapshot`—{{< since version="0.5.12" >}} Per-database `interval` and `retention` for snapshots. See [Per-database snapshot settings](#per-database-snapshot-settings) below for the promotion semantics.
- `replica`—Single replica configuration (replaces deprecated `replicas` array)

{{< alert icon="⚠️" text="The max-checkpoint-page-count field has been removed in v0.5.0 due to safety concerns with RESTART checkpoints. Use truncate-page-n instead." >}}

### Per-database snapshot settings

{{< since version="0.5.12" >}} A `snapshot` block can be set on an individual
database, but snapshot settings are ultimately applied globally. The per-database
block is a convenience for expressing the global snapshot configuration from the
database level:

```yaml
dbs:
  - path: /var/lib/app.db
    snapshot:
      interval: 1h
      retention: 24h
    replica:
      url: s3://mybucket/app
```

The promotion and conflict rules are:

- A database-level `snapshot.interval` or `snapshot.retention` is promoted to the
  global [`snapshot`](#snapshots) configuration **unless** the
  global `snapshot` block explicitly sets that field.
- An explicit global value always wins over a database-level value.
- If two databases set **different** values for the same field, Litestream fails
  to start with an error such as `conflicting database snapshot intervals: …`.

Because the effective snapshot schedule is global, all databases share the same
snapshot interval and retention. Use per-database blocks only to keep related
settings next to the database they describe, not to give each database a distinct
snapshot schedule.

### Directory replication

{{< since version="0.5.0" >}} Instead of specifying a single database `path`, you can
configure Litestream to replicate all databases in a directory using the `dir` field:

```yaml
dbs:
  - dir: /var/lib/app/tenants
    pattern: "*.db"
    replica:
      url: s3://mybucket/tenants
```

Directory configuration options:

- `dir`—Directory path to scan for databases
- `pattern`—Glob pattern for matching database files (e.g., `*.db`, `*.sqlite`)
- `recursive`—Scan subdirectories recursively (default: `false`)
- `watch`—Enable real-time directory monitoring (default: `false`)
- `meta-dir`—{{< since version="0.5.13" >}} Root directory for per-database
  metadata. See [Metadata directory](#metadata-directory) below.

When `watch` is enabled, Litestream monitors the directory for new databases and
automatically starts replication within seconds. Deleted databases are cleanly
removed from replication. This is useful for multi-tenant applications with
dynamic database provisioning.

```yaml
dbs:
  - dir: /var/lib/app/tenants
    pattern: "*.db"
    recursive: true
    watch: true
    replica:
      url: s3://mybucket/tenants
```

Replica paths are automatically namespaced by the database's relative path within
the directory. For example, `/var/lib/app/tenants/acme/data.db` would replicate to
`s3://mybucket/tenants/acme/data.db/`.

See the [Directory Watcher Guide]({{< ref "directory-watcher" >}}) for detailed
configuration examples and use cases.

#### Metadata directory

{{< since version="0.5.13" >}} Litestream stores a small amount of local
metadata for each database (transaction tracking state) in a hidden directory
named `.<filename>-litestream`, placed next to the database file by default.
With directory replication you can instead collect every database's metadata
under a single root using the `meta-dir` field:

```yaml
dbs:
  - dir: /var/lib/tenants
    pattern: "*.db"
    recursive: true
    meta-dir: /var/lib/litestream-meta
    replica:
      url: s3://mybucket/tenants
```

Each discovered database is assigned a unique metadata directory of
`<meta-dir>/<relative-path>-litestream`, preserving the source directory
structure:

| Local database path | Metadata directory |
|---------------------|--------------------|
| `/var/lib/tenants/tenant1.db` | `/var/lib/litestream-meta/tenant1.db-litestream` |
| `/var/lib/tenants/team-a/db2.db` | `/var/lib/litestream-meta/team-a/db2.db-litestream` |

This is useful when you want all replication metadata gathered in one place, or
kept out of the database directory—for example on separate storage, or to avoid
scattering per-database metadata directories through your data directory. Note
that Litestream still writes SQLite's `-wal` and `-shm` files next to each
database, so the database directory itself must remain writable.

The `meta-dir` field is valid only with `dir:` and cannot be combined with
`meta-path`:

- Using `meta-dir` with a single `path:` database fails with
  `'meta-dir' can only be used with a directory`.
- Setting both `meta-path` and `meta-dir` fails with
  `cannot specify both 'meta-path' and 'meta-dir'`.

Example with database-level options:

```yaml
dbs:
  - path: /var/lib/myapp.db
    meta-path: /var/lib/myapp-litestream
    monitor-interval: 500ms
    checkpoint-interval: 30s
    busy-timeout: 5s
    min-checkpoint-page-count: 500
    truncate-page-n: 50000  # ~200MB emergency truncation
    replica:
      url: s3://mybucket/myapp
      sync-interval: 1s
```

### SQLite Connection String Prefixes

{{< since version="0.5.3" >}} Litestream automatically strips `sqlite://` and
`sqlite3://` prefixes from database paths. This allows you to use a single
`DATABASE_URL` environment variable across Litestream and other SQLite tools
that require the protocol prefix.

```yaml
# All of these path values are equivalent:
#   /data/app.db
#   sqlite:///data/app.db
#   sqlite3:///data/app.db

dbs:
  - path: sqlite3:///data/app.db
```

This is particularly useful when working with tools like Django, Prisma, or
other ORMs that expect connection string URLs:

```sh
# Set once, use everywhere
export DATABASE_URL=sqlite3:///data/app.db

# Works with Litestream
litestream replicate $DATABASE_URL s3://backup-bucket/db

# Also works with other tools expecting the prefix
python manage.py migrate  # Django
prisma migrate deploy     # Prisma
```


### Directory configuration

{{< since version="0.5.3" >}} Litestream can replicate all SQLite databases in a
directory using the `dir` field instead of `path`. This is useful for
multi-tenant applications where each tenant has their own database.

```yaml
dbs:
  - dir: /var/lib/tenants
    pattern: "*.db"
    recursive: true
    replica:
      type: s3
      bucket: backups
      path: tenants
```

Directory configurations support the following options:

- `dir`—Absolute path to the directory containing databases
- `pattern`—Glob pattern to match database files (required)
- `recursive`—Scan subdirectories when `true` (default: `false`)
- `watch`—Enable real-time monitoring for new databases (default: `false`).
  See [Directory Watcher](/guides/directory-watcher) for details.
- `meta-dir`—{{< since version="0.5.13" >}} Root directory for per-database
  metadata (`<meta-dir>/<relative-path>-litestream`). Cannot be combined with
  `meta-path`. See [Metadata directory](#metadata-directory).

Each discovered database gets a unique replica path by appending its relative
path from the directory root:

| Local database path | Replica path |
|---------------------|--------------|
| `/var/lib/tenants/tenant1.db` | `backups/tenants/tenant1.db/ltx/...` |
| `/var/lib/tenants/team-a/db2.db` | `backups/tenants/team-a/db2.db/ltx/...` |

Litestream validates the SQLite header of each matched file to ensure only
actual SQLite databases are replicated.

See the [Directory Replication Guide]({{< ref "directory" >}}) for detailed
usage examples.


## Replica settings

Litestream supports seven types of replicas:

- `"abs"` replicates a database to an Azure Blob Storage container.
- `"file"` replicates a database to another local file path.
- `"gs"` replicates a database to a Google Cloud Storage bucket.
- `"nats"` replicates a database to a NATS JetStream Object Store.
- `"oss"` replicates a database to an Alibaba Cloud OSS bucket.
- `"s3"` replicates a database to an S3-compatible bucket.
- `"sftp"` replicates a database to a remote server via SFTP.
- `"webdav"` replicates a database to a WebDAV server.

{{< since version="0.5.0" >}} Each database now supports only a single replica. The `name` field
is deprecated legacy from v0.3.x where multiple replicas were supported.

The following replica settings are available for all replica types:

- `url`—Short-hand form of specifying a replica location. Setting this field
  will apply changes to multiples fields including `bucket`, `path`, `region`, etc.

- `sync-interval`—Frequency in which frames are pushed to the replica. Defaults
  to `1s`. Decreasing this value (increasing sync frequency) can significantly
  increase cloud storage costs due to more frequent PUT requests. See the
  [Cost Considerations](#cost-considerations) section below for details.

- `validation-interval`—Deprecated. Use the `validation:` global config block instead. See [Validation](#validation) below.

- `auto-recover`—{{< since version="0.5.7" >}} When set to `true`, Litestream
  automatically resets local state when LTX errors are detected during
  replication. This triggers the same recovery as running
  [`litestream reset`]({{< ref "reset" >}}) manually. Defaults to `false`.

- `max-sync-ltx-files`—{{< since version="0.5.15" >}} Maximum number of L0 LTX files uploaded in a single
  background monitor sync run (default: `256`). When more than this many files are pending, the monitor loop
  uploads them across successive runs. This cap applies only to the periodic
  monitor loop; a manual [`litestream sync`]({{< ref "sync" >}}) and the final
  sync performed on shutdown always upload all pending files regardless of this
  value. Set to `0` to upload all pending L0 files in one run. This is a global
  replica setting, so it can be set at the top level of the configuration to
  apply to every replica or overridden per-replica. See
  [Global Replica Defaults](/guides/global-defaults) for inheritance rules.

### Auto-recover

{{< since version="0.5.7" >}} The `auto-recover` option provides automatic
recovery from LTX replication errors. When enabled, Litestream detects errors
such as non-contiguous transaction files or nonsequential page numbers and
automatically clears local tracking state, forcing a fresh snapshot on the
next sync.

```yaml
dbs:
  - path: /var/lib/db
    replica:
      url: s3://mybucket/db
      auto-recover: true
```

{{< alert icon="⚠️" text="Auto-recover is disabled by default to prevent silent data loss. When enabled, Litestream will automatically discard local tracking state on LTX errors, which means you lose the ability to do point-in-time recovery to timestamps before the reset. Enable this only if uninterrupted replication is more important than preserving full recovery history." >}}

**When to enable `auto-recover`:**

- Environments where uptime is critical and manual intervention is impractical
- Headless or unattended deployments (IoT, edge devices)
- Databases where point-in-time recovery to old timestamps is not needed

**When to use manual [`litestream reset`]({{< ref "reset" >}}) instead:**

- You want to investigate the root cause before resetting
- Point-in-time recovery history is important
- You need to verify database integrity before resuming replication


### S3 replica

The easiest way to configure an S3 replica is to use the `url` field:

```yaml
dbs:
  - path: /var/lib/db
    replica:
      url: s3://mybkt.litestream.io/db
```

{{< since version="0.5.3" >}} You can also use S3 access point ARNs for VPC-only
configurations and simplified access control:

```yaml
dbs:
  - path: /var/lib/db
    replica:
      url: s3://arn:aws:s3:us-east-2:123456789012:accesspoint/my-access-point/database-backups
```

When using access point ARNs, the region is automatically extracted from the
ARN. You can override it with an explicit `region` setting if needed. See the
[S3 Access Points guide]({{< ref "s3#using-s3-access-points" >}}) for detailed
configuration and IAM policy examples.

You can break this out into separate fields as well:

```yaml
dbs:
  - path: /var/lib/db
    replica:
      type: s3
      bucket: mybkt.litestream.io
      path: db
```

In addition, you can specify the region and AWS credentials:

```yaml
dbs:
  - path: /var/lib/db
    replica:
      url: s3://mybkt.litestream.io/db
      region: us-east-1
      access-key-id: AKIAxxxxxxxxxxxxxxxx
      secret-access-key: xxxxxxxxxxxxxxxxxxxxxxxxxxxxxx/xxxxxxxxx
```

The following settings are specific to S3 replicas:

- `access-key-id`—Replica-specific authentication key. If not specified, the
  global key or the `LITESTREAM_ACCESS_KEY_ID` environment variable will be used
  instead. The `AWS_ACCESS_KEY_ID` variable can also be used.

- `secret-access-key`—Replica-specific secret key. If not specified, the global
  secret or the `LITESTREAM_SECRET_ACCESS_KEY` environment variable will be used
  instead. The `AWS_SECRET_ACCESS_KEY` variable can also be used.

  For temporary AWS STS or assumed-role credentials, omit `access-key-id` and
  `secret-access-key` from the configuration file (do not expand temporary keys
  with `${...}`) and set `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, and
  `AWS_SESSION_TOKEN` in the environment, or use an IAM role. See
  [Auto-read Environment Variables](#auto-read-environment-variables).

- `bucket`—Specifies the name of the remote bucket to replicate to.

- `path`—Specifies the path to use within the bucket. {{< since version="0.5.19" >}}
  When omitted (or using a bare bucket URL such as `s3://mybucket`), buckets
  with no existing root LTX files store LTX files under clean root keys
  (`0000/...`) instead of leading-slash or `./` keys. Existing replicas using
  legacy `./` or `/` root layouts are detected and preserved with a warning so
  upgrades do not orphan backup history; if multiple root layouts exist in the
  same bucket, Litestream returns an error. Set `path: "."` explicitly if an IAM
  policy restricts access to `./*`.

- `region`—Specifies the bucket's region (for example, `us-east-1` or
  `eu-west-1`). {{< since version="0.5.21" >}} For AWS S3 replicas (without a
  custom Litestream `endpoint:`), Litestream resolves the region in this order:
  explicit replica `region:` (or inherited global YAML `region:`) or URL
  `?region=` (YAML `region:` overrides URL `?region=`) > `AWS_REGION` >
  `AWS_DEFAULT_REGION` > active AWS profile (including `[default]` in
  `~/.aws/config`) > `GetBucketLocation` fallback (called only when no region
  is configured; an empty location defaults to `us-east-1`). S3-compatible
  providers with a custom `endpoint:` keep their existing default (`us-east-1`
  when `region` is omitted). When a bucket is in a different region than your
  ambient AWS environment or profile, pin `region:` explicitly to avoid
  `IncorrectEndpoint` errors (or audit/fix with `litestream doctor -check-s3` /
  `-fix`). See [Region Resolution]({{< ref "s3#region-resolution" >}}) for
  details.

- `endpoint`—Specifies the endpoint URL of the S3-compatible service. Only
  required for non-AWS services.

- `force-path-style`—Uses the path style which is required by non-AWS services.
  This is automatically enabled if `endpoint` is set.

- `skip-verify`—Disables TLS verification. This is useful when testing against
  a local node such as MinIO and you are using self-signed certificates. For
  production environments with self-signed or private CA certificates, use
  `ca-file` instead.

- `ca-file`—{{< since version="0.5.19" >}} Path to a PEM-encoded CA certificate
  bundle used to verify the S3 endpoint's TLS certificate. Certificates in this
  file are appended to the system trust store. Supports `~` expansion. Preferred
  over `skip-verify` for self-signed or private CA certificates in production.
  If `skip-verify` is also `true`, certificate verification remains disabled,
  though `ca-file` must still be a readable PEM file. The custom TLS
  configuration applies only to S3 requests; AWS credential providers (STS,
  IMDS, SSO) continue using default system TLS verification.

- `part-size`—{{< since version="0.5.3" >}} Size of each part in multipart uploads. Accepts
  human-readable sizes like `5MB`, `10MB`, or `1GB`. Default is 5 MiB. Minimum
  is 5 MiB (S3 requirement), maximum is 5 GiB. See the
  [S3 Advanced Configuration Guide]({{< ref "s3-advanced" >}}) for tuning recommendations.

- `concurrency`—{{< since version="0.5.3" >}} Number of parts to upload in parallel during
  multipart uploads. Default is 5. Higher values improve throughput on fast
  networks but use more memory. See the
  [S3 Advanced Configuration Guide]({{< ref "s3-advanced" >}}) for tuning recommendations.

- `sign-payload`—{{< since version="0.5.3" >}} Signs the request payload.
  {{< since version="0.5.5" >}} Defaults to `true` for compatibility with AWS S3
  and most S3-compatible providers. Previously defaulted to `false`, which caused
  `SignatureDoesNotMatch` errors with some configurations. Set to `false` only if
  your specific provider requires unsigned payloads.

- `require-content-md5`—{{< since version="0.5.3" >}} Adds Content-MD5 header to
  requests. Some S3-compatible providers don't support this header on certain
  operations. Automatically disabled for Tigris endpoints. Defaults to `true`.

- `storage-class`—{{< since version="0.5.14" >}} Storage class applied to
  objects uploaded to S3 (e.g. `STANDARD_IA`, `GLACIER_IR`). If not set, the
  provider's default storage class is used. See the
  [S3 Advanced Configuration Guide]({{< ref "s3-advanced#storage-classes" >}})
  for cost trade-offs and retrieval caveats.

- `sse-customer-algorithm`—{{< since version="0.5.6" >}} SSE-C encryption
  algorithm. Only `AES256` is supported. Defaults to `AES256` when an SSE-C
  key is provided, so it can usually be omitted.

- `sse-customer-key`—{{< since version="0.5.6" >}} Base64-encoded 256-bit
  encryption key for SSE-C. The key's MD5 digest is computed automatically.
  Mutually exclusive with `sse-kms-key-id`.

- `sse-customer-key-path`—{{< since version="0.5.6" >}} Path to a file
  containing the base64-encoded SSE-C encryption key. Takes precedence over
  `sse-customer-key`. Supports `~` expansion.

- `sse-kms-key-id`—{{< since version="0.5.6" >}} AWS KMS key ID or ARN for
  SSE-KMS encryption. Mutually exclusive with the SSE-C settings.

These options can also be set via URL query parameters. {{< since version="0.5.8" >}}
Both camelCase and hyphenated forms are accepted:

```
s3://bucket/path?sign-payload=true&require-content-md5=false
s3://bucket/path?signPayload=true&requireContentMD5=false
```

**S3 URL query parameter reference:**

| Parameter | Alias | Default | Description |
|-----------|-------|---------|-------------|
| `region` | — | See `region` above | AWS S3 or provider region |
| `force-path-style` | `forcePathStyle` | `false` | Use path-style URLs |
| `skip-verify` | `skipVerify` | `false` | Disable TLS verification |
| `ca-file` | `caFile` | — | Path to PEM-encoded CA certificate bundle |
| `concurrency` | — | `5` | Parallel upload parts |
| `part-size` | `partSize` | `5MB` | Size of each upload part |
| `sign-payload` | `signPayload` | `true` | Sign request payload |
| `require-content-md5` | `requireContentMD5` | `true` | Add Content-MD5 header |
| `storage-class` | `storageClass` | — | S3 storage class |
| `sse-customer-algorithm` | `sseCustomerAlgorithm` | — | SSE-C algorithm |
| `sse-customer-key` | `sseCustomerKey` | — | SSE-C key (base64) |
| `sse-customer-key-md5` | `sseCustomerKeyMD5` | — | SSE-C key MD5 digest |
| `sse-kms-key-id` | `sseKmsKeyId` | — | SSE-KMS key ID |

{{< alert icon="⚠️" text="The SSE query parameters (<code>sse-customer-*</code> and <code>sse-kms-key-id</code>) are <strong>silently ignored</strong> in a configuration file's <code>url:</code> field — use the equivalent YAML settings described above instead. Configuration file URLs apply <code>endpoint</code>, <code>region</code>, <code>forcePathStyle</code> (<code>force-path-style</code>), <code>skipVerify</code>, <code>ca-file</code> (<code>caFile</code>), <code>part-size</code> (<code>partSize</code>), <code>concurrency</code>, <code>sign-payload</code>, <code>require-content-md5</code>, and <code>storage-class</code>." >}}

#### S3-Compatible Provider Requirements

Different S3-compatible storage providers have varying requirements for payload
signing and Content-MD5 headers. The table below shows the recommended settings
for popular providers:

| Provider | sign-payload | require-content-md5 | Notes |
|----------|--------------|---------------------|-------|
| AWS S3 | `true` | `true` | Defaults work |
| Backblaze B2 | `true` | `true` | Defaults work |
| Tigris (Fly.io) | `true` | `false` | Requires signed payloads |
| OCI Object Storage | `true` | `true` | Requires Content-MD5 |
| Filebase | `true` | `true` | Defaults work |
| MinIO | `true` | `true` | Defaults work |
| DigitalOcean Spaces | `true` | `true` | Defaults work |


### Tigris (Fly.io) Configuration

{{< since version="0.5.3" >}} [Tigris](https://www.tigrisdata.com/) is Fly.io's
globally distributed S3-compatible object storage. Litestream automatically
detects Tigris endpoints and applies required configuration settings.

```yaml
dbs:
  - path: /var/lib/db
    replica:
      type: s3
      bucket: mybucket
      path:   db
      endpoint: fly.storage.tigris.dev
      region: auto
```

When using the `fly.storage.tigris.dev` endpoint, Litestream automatically
configures:

- `sign-payload: true` — Required by Tigris for request authentication
- `require-content-md5: false` — Tigris doesn't support Content-MD5 on DELETE

See the [Tigris Guide]({{< ref "tigris" >}}) for detailed setup instructions.


### MinIO Configuration

MinIO is an S3-compatible object storage service. The main difference from AWS S3
is that MinIO requires specifying an `endpoint` parameter pointing to your MinIO
server. Additionally, when using MinIO, you must create access keys in the MinIO
console before configuring Litestream.

#### Local MinIO (Docker)

For local testing with MinIO running on your machine via Docker, you can use
command-line environment variables:

```yaml
access-key-id:     minioadmin
secret-access-key: minioadmin
```

Command-line replication to local MinIO:

```sh
export LITESTREAM_ACCESS_KEY_ID=minioadmin
export LITESTREAM_SECRET_ACCESS_KEY=minioadmin
litestream replicate mydb.db s3://mybkt.localhost:9000/mydb.db
```

#### Remote MinIO Server

For remote MinIO servers, you **must** use a configuration file and specify the
`endpoint` parameter. Config file values take precedence over environment variables,
so credentials specified in the config file will override any `AWS_*` or `LITESTREAM_*`
environment variables.

Configuration file example with remote MinIO:

```yaml
dbs:
  - path: /var/lib/mydb.db
    replica:
      type: s3
      bucket: mybkt
      path: mydb.db
      endpoint: https://minio.example.com:9000
      region: us-east-1
      access-key-id: myaccesskey
      secret-access-key: mysecretkey
```

Or using the URL shorthand form:

```yaml
dbs:
  - path: /var/lib/mydb.db
    replica:
      url: s3://mybkt/mydb.db
      endpoint: https://minio.example.com:9000
      region: us-east-1
      access-key-id: myaccesskey
      secret-access-key: mysecretkey
```

#### Key Points for MinIO Configuration

1. **Endpoint**: Required for non-AWS S3 services. Should be the full URL to your
   MinIO server (e.g., `https://minio.example.com:9000` or
   `http://minio.local:9000`).

2. **Region**: While MinIO ignores the region parameter, Litestream still requires
   it. You can use any value such as `us-east-1`.

3. **Access Keys**: These must be created in the MinIO console before use. The
   default MinIO installation uses `minioadmin` / `minioadmin` but you should
   change these credentials in production.

4. **TLS Certificate**: If using a private CA or self-signed certificates, set
   `ca-file` to your PEM-encoded CA certificate bundle. For local testing only,
   you can add `skip-verify: true` (not recommended for production).

5. **Environment Variables**: Config file values take precedence over environment
   variables. If you specify credentials in the config file (like `access-key-id`),
   they will override any `LITESTREAM_*` or `AWS_*` environment variables. To use
   environment variables instead, leave the config fields empty.


### File replica

File replicas can be configured using the `"path"` field:

```yaml
dbs:
  - path: /var/lib/db
    replica:
      path: /backup/db
```

If no `"type"` field is specified and a `"url"` is not used then `"file"` is
assumed.


### Google Cloud Storage (GCS) replica

GCS replicas can be configured using the `url` field:

```yaml
dbs:
  - path: /var/lib/db
    replica:
      url: gs://mybucket.example.com/db
```

Or by specifying individual fields:

```yaml
dbs:
  - path: /var/lib/db
    replica:
      type: gs
      bucket: mybucket.example.com
      path: db
```

GCS authentication uses Google Application Default Credentials (ADC). Set the
`GOOGLE_APPLICATION_CREDENTIALS` environment variable to point to your service
account key file, or use workload identity in GKE environments.


### Azure Blob Storage (ABS) replica

{{< since version="0.5.0" >}} Updated to use Azure SDK v2 with support for Managed Identity and service principal authentication. See the [Azure SDK v2 Migration Guide](/docs/migration/#azure-sdk-v2-migration) for details.

ABS replicas can be configured using the `url` field:

```yaml
dbs:
  - path: /var/lib/db
    replica:
      url: abs://account@myaccount.blob.core.windows.net/container/db
```

Or by specifying individual fields:

```yaml
dbs:
  - path: /var/lib/db
    replica:
      type: abs
      account-name: myaccount
      account-key: ${AZURE_ACCOUNT_KEY}
      bucket: container
      path: db
      endpoint: https://myaccount.blob.core.windows.net/
```

The following settings are specific to ABS replicas:

- `account-name`—Azure storage account name
- `account-key`—Azure storage account key. Can be set via `LITESTREAM_AZURE_ACCOUNT_KEY` environment variable or injected via `${VAR}` syntax in config
- `sas-token`—{{< since version="0.5.7" >}} Shared Access Signature (SAS) token for authentication, as an alternative to `account-key`
- `bucket`—Container name within the storage account
- `path`—Path within the container
- `endpoint`—Custom endpoint URL (optional)


### SFTP replica

SFTP replicas allow replication to remote servers via SSH File Transfer Protocol:

```yaml
dbs:
  - path: /var/lib/db
    replica:
      url: sftp://user:password@example.com:22/backup/db
```

Or with individual fields:

```yaml
dbs:
  - path: /var/lib/db
    replica:
      type: sftp
      host: example.com:22
      user: backup-user
      password: ${SFTP_PASSWORD}
      key-path: /etc/litestream/sftp_key
      path: /backup/db
```

The following settings are specific to SFTP replicas:

- `host`—SFTP server hostname and port
- `user`—Username for authentication
- `password`—Password for authentication (not recommended for production)
- `key-path`—Path to SSH private key file for key-based authentication
- `host-key`—{{< since version="0.5.3" >}} Expected SSH host public key in `authorized_keys` format (e.g. `ssh-ed25519 AAAA…`), used to verify the server's identity. When set, Litestream rejects connections whose host key does not match. When empty, the host key is not verified
- `path`—Remote path where replica files will be stored
- `concurrent-writes`—Enables concurrent writes for improved throughput (defaults
  to `true`). When enabled, failed uploads must restart from the beginning. Set
  to `false` to allow resuming failed transfers from the last successful chunk.
  See the [SFTP Guide]({{< ref "sftp" >}}) for guidance on when to disable.


### NATS JetStream Object Store replica

{{< since version="0.5.0" >}} NATS JetStream Object Store provides distributed storage.

NATS replicas can be configured using the `url` field:

```yaml
dbs:
  - path: /var/lib/db
    replica:
      url: nats://nats.example.com:4222/my-bucket
      username: litestream
      password: ${NATS_PASSWORD}
```

Or with individual fields:

```yaml
dbs:
  - path: /var/lib/db
    replica:
      type: nats
      bucket: my-bucket
      username: litestream
      password: ${NATS_PASSWORD}

      # TLS configuration (auto-enables TLS when specified)
      root-cas:
        - /etc/ssl/certs/nats-ca.crt
      client-cert: /etc/ssl/certs/nats-client.crt
      client-key: /etc/ssl/private/nats-client.key

      # Connection tuning
      max-reconnects: -1
      reconnect-wait: 2s
      timeout: 10s
```

The following settings are specific to NATS replicas:

**Connection Settings:**

- `bucket`—NATS JetStream Object Store bucket name (must be pre-created)
- `max-reconnects`—Maximum reconnection attempts (-1 for unlimited)
- `reconnect-wait`—Wait time between reconnection attempts
- `timeout`—Connection timeout

**Authentication Options (choose one):**

- `username` & `password`—Basic username/password authentication
- `jwt` & `seed`—JWT token and seed for NATS 2.0 authentication
- `creds`—Path to NATS credentials file
- `nkey`—NKey for signature-based authentication
- `token`—Simple token authentication

**TLS Options:**

TLS is automatically enabled when `client-cert`/`client-key` or `root-cas` are
configured. All certificate files must be in PEM format.

- `root-cas`—List of CA certificate file paths for server verification
- `client-cert`—Client certificate file path for mutual TLS authentication
- `client-key`—Client private key file path for mutual TLS authentication
  (must be specified with `client-cert`)

See the [NATS Integration Guide]({{< ref "nats" >}}) for detailed TLS setup instructions.


### Alibaba Cloud OSS replica

{{< since version="0.5.3" >}} Native Alibaba Cloud OSS support using the official SDK.

OSS replicas can be configured using the `url` field:

```yaml
dbs:
  - path: /var/lib/db
    replica:
      url: oss://mybucket.oss-cn-hangzhou.aliyuncs.com/db
```

Or by specifying individual fields:

```yaml
dbs:
  - path: /var/lib/db
    replica:
      type: oss
      bucket: mybucket
      region: cn-hangzhou
      path: db
```

The following settings are specific to OSS replicas:

- `access-key-id`—Alibaba Cloud AccessKey ID. Can also use `OSS_ACCESS_KEY_ID` environment variable.
- `secret-access-key`—Alibaba Cloud AccessKey Secret. Can also use `OSS_ACCESS_KEY_SECRET` environment variable.
- `bucket`—OSS bucket name
- `region`—OSS region (e.g., cn-hangzhou, us-west-1)
- `path`—Path within the bucket. {{< since version="0.5.19" >}} When omitted (or
  using a bare bucket URL such as `oss://mybucket`), buckets with no existing
  root LTX files store LTX files under clean root keys (`0000/...`) while
  existing legacy `./` or `/` root layouts are detected and preserved with a
  warning. If multiple root layouts exist in the same bucket, Litestream returns
  an error. Set `path: "."` explicitly if an access policy restricts access to
  `./*`.
- `part-size`—Part size for multipart uploads (default: 5MB)
- `concurrency`—Number of parallel upload workers (default: 3)

See the [Alibaba Cloud OSS Guide]({{< ref "alibaba-oss" >}}) for detailed setup instructions.


### WebDAV replica

{{< since version="0.5.3" >}} WebDAV replicas allow replication to any RFC 4918 compliant WebDAV server,
including Nextcloud, ownCloud, and Apache mod_dav.

WebDAV replicas can be configured using the `url` field:

```yaml
dbs:
  - path: /var/lib/db
    replica:
      url: webdavs://user:password@example.com/backup/db
```

Or with individual fields:

```yaml
dbs:
  - path: /var/lib/db
    replica:
      type: webdav
      webdav-url: https://example.com/webdav
      webdav-username: ${WEBDAV_USERNAME}
      webdav-password: ${WEBDAV_PASSWORD}
      path: /litestream/backups
```

The following settings are specific to WebDAV replicas:

- `webdav-url`—WebDAV server URL (use `https://` for production)
- `webdav-username`—Username for HTTP Basic authentication
- `webdav-password`—Password for HTTP Basic authentication
- `path`—Remote path where replica files will be stored
- `timeout`—{{< since version="0.5.21" >}} HTTP client timeout for WebDAV
  requests (default: `30s`). Increase this for larger LTX uploads or downloads
  over slow links. Configuration file only (not supported as a URL query
  parameter)

**URL Schemes:**

- `webdav://`—HTTP (not recommended for production)
- `webdavs://`—HTTPS (recommended for production)

**Environment Variables:**

You can use environment variables with standard Litestream substitution:

- `${WEBDAV_USERNAME}` or `${LITESTREAM_WEBDAV_USERNAME}`
- `${WEBDAV_PASSWORD}` or `${LITESTREAM_WEBDAV_PASSWORD}`

See the [WebDAV Guide]({{< ref "webdav" >}}) for detailed setup instructions.


### Legacy Multiple Replicas

{{< alert icon="⚠️" text="Multiple replicas per database are deprecated. Use a single replica configuration instead." >}}

Previous versions supported multiple replicas per database using the `replicas` array.
This has been simplified to use a single `replica` field:

**Deprecated (v0.3.x and earlier):**

```yaml
dbs:
  - path: /local/path/to/db
    replicas:
      - name: my_aws_replica
        url: s3://myawsbucket/db
      - name: my_do_replica
        url: s3://mybkt.nyc3.digitaloceanspaces.com/db
```

**Current (v0.5.0+):**

```yaml
dbs:
  - path: /local/path/to/db
    replica:
      url: s3://myawsbucket/db
```

{{< alert icon="⚠️" text="Only <strong>one</strong> Litestream instance should replicate a given live SQLite database at a time—even when each instance uses a separate <code>meta-path</code> and replica destination." >}}

Running multiple Litestream processes against the same live SQLite database is
**not supported** and can compromise WAL checkpointing and backup continuity:

- **Blocked checkpoints, WAL growth, and writer stalls:** Each Litestream
  instance holds a long-running SQLite read transaction to prevent other
  processes from checkpointing WAL frames before they are replicated. When one
  instance releases its read lock to checkpoint, the second instance's open read
  transaction still pins the WAL, preventing `PASSIVE` checkpoints from
  advancing, causing forced `TRUNCATE` checkpoints to contend or fail with
  `SQLITE_BUSY`, and stalling application writes under load.
- **Forced snapshot fallbacks:** Isolating `meta-path` only separates
  Litestream's local metadata directory—not the shared SQLite `-wal` file or its
  lock state. If one instance checkpoints or resets the WAL while another is
  between read locks, the other instance observes a changed WAL salt/offset and
  falls back to taking a full snapshot instead of incremental WAL replication.

If you need multiple backup destinations (for example, both a local NAS and
S3-compatible object storage), run a single Litestream instance for the
database and mirror the replica storage downstream—using your storage
provider's cross-region replication or a periodic sync tool (such as `rclone`
or `aws s3 sync`) from the primary replica destination to the secondary
destination.


### Retention period

Replicas maintain a snapshot of the database as well as a contiguous sequence of
LTX page updates. These updates take up space so new snapshots are created and
old LTX files are dropped through a process called "retention".

Retention is controlled globally via the `snapshot.retention` field in the root
configuration, not per-replica. It defaults to `24h`. See the
[Snapshots](#snapshots) section for the full set of snapshot settings.

{{< since version="0.5.12" >}} You can also set `snapshot.interval` and
`snapshot.retention` on an individual database, but these values are promoted to
the global snapshot configuration rather than applied per-database. See
[Per-database snapshot settings](#per-database-snapshot-settings) for the exact
promotion and conflict rules.

Duration values can be specified using second (`s`), minute (`m`), or hour (`h`)
but days, weeks, & years are not supported.


### Validation

{{< since version="0.5.7" >}} Litestream periodically validates replica integrity
by checking LTX files for sort order and contiguity. The background validation
monitor runs at the configured interval and reports gaps, overlaps, or unsorted
files.

Configure validation using the `validation:` block in your config file:

```yaml
validation:
  interval: 5m
```

- `interval`—How frequently to run validation checks. Defaults to disabled.

Validation checks each compaction level (except snapshot level 9) for:

- **Sort order** — LTX files are in the correct sequence
- **Contiguity** — No missing transaction ranges between files
- **Gap detection** — Identifies holes in the transaction log
- **Overlap detection** — Identifies duplicate transaction ranges

{{< since version="0.5.18" >}} When [Prometheus metrics]({{< ref "metrics" >}})
are enabled, validation results are exported as
[Validation Metrics]({{< ref "metrics#validation-metrics" >}})
(`litestream_validation_checks_total`, `litestream_last_validation_success`,
and `litestream_last_validation_success_timestamp_seconds`).

### Encryption

{{< alert icon="⛔️" text="**Age client-side encryption is unsupported in v0.5.x.** Since v0.5.1, a replica configuration whose `age:` block sets `identities` or `recipients` causes Litestream to exit at startup with the error `age encryption is not currently supported`. (v0.5.0 accepted age settings but silently ignored them.) Server-side encryption for S3 replicas via SSE-C / SSE-KMS is unaffected." >}}

Age client-side encryption was removed during the LTX storage-layer refactor.
Starting with **v0.5.1**, any `age:` block that specifies `identities` or
`recipients` is **hard-rejected** — the daemon refuses to start and prints
`age encryption is not currently supported`. (An empty `age:` mapping is
accepted but has no effect, and v0.5.0 accepted age settings without applying
them.) Client-side encryption is expected to be re-implemented directly in LTX
to support per-page encryption, which is more efficient for cloud storage.

This affects only client-side `age` encryption. Server-side encryption remains
available for S3 replicas: the S3 SSE-C options (`sse-customer-algorithm`,
`sse-customer-key-md5`) are documented in the S3 replica settings above, and the
S3 backend also supports SSE-KMS.

If you are upgrading from v0.3.x with age encryption enabled, review the
[migration guide](/docs/migration/#age-encryption-migration) before upgrading.

#### Age encryption (v0.3.x only)

The configuration in this section applies **only to Litestream v0.3.x** and is
retained for historical reference. It does not work on v0.5.1 or later, where a
non-empty `age:` block is rejected as described above.

{{< since version="0.3.10" >}} On v0.3.x, client-side encryption could be enabled
per replica by adding an `age` section to the replica configuration with
corresponding `identities` and `recipients` fields.

{{< alert icon="❗️" text="When enabling encryption restoring requires matching age identity to restore from the replica." >}}

```yaml
dbs:
  - path: /var/lib/db
    replica:
      url: s3://mybkt.litestream.io/db
      age:
        identities:
          - AGE-SECRET-KEY-XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX
        recipients:
          - age1xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

To generate keys, refer to the
age [README](https://github.com/FiloSottile/age/blob/main/README.md)
how to install and use the command line tools.

On v0.3.x, identities must be a superset of recipients but key rotation can be
achieved by adding a new identity while changing the recipient list to only have
a key for it.

Note that enabling encryption after replication has already been done can
confuse Litestream so it is recommended the replica is empty when doing so.
Restoring from a replica that has mixed encrypted and non-encrypted files will
fail.

On v0.3.x you can also reference identity files instead of embedding keys
directly:

```yaml
dbs:
  - path: /var/lib/db
    replica:
      url: s3://mybkt.litestream.io/db
      age:
        identities:
          - /etc/litestream/age-identity.txt
        recipients:
          - age1xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

## Cost Considerations

Understanding the cost implications of Litestream configuration is important for
managing cloud storage expenses. The primary cost drivers vary by configuration:

### Sync Interval Costs

The `sync-interval` setting primarily affects **PUT request costs**, not storage costs.
Litestream only uploads frames when the database changes, but frequent intervals
mean more frequent requests when changes occur.

**PUT Request Cost Examples (AWS S3 pricing: $0.000005 per request):**

- `sync-interval: 1s` with constant writes: ~2,592,000 requests/month = **$12.96/month**
- `sync-interval: 10s` with constant writes: ~259,200 requests/month = **$1.30/month**  
- `sync-interval: 1m` with constant writes: ~43,200 requests/month = **$0.22/month**

*Note: Actual costs depend on your database write patterns. Litestream batches
writes by time interval, so costs scale with write frequency.*

### Storage vs Request Costs

**Request Costs (Primary Driver):**

- PUT operations for uploading frames and snapshots
- GET operations for restores and validation
- LIST operations for cleanup and maintenance

**Storage Costs (Usually Minimal):**

- LTX files (containing SQLite page updates and metadata)
- Snapshot files (full database copies)
- Typically much lower than request costs for active databases

**Transfer Costs:**

- Ingress: Often free (AWS S3, Google Cloud)
- Egress: Charged for restores and validation
- Varies significantly by cloud provider

### Retention Impact

The `retention` setting affects storage costs by controlling:

- How long LTX frames are kept (affects storage volume)
- When new snapshots are created (affects PUT requests)
- Storage cleanup frequency (affects LIST requests)

Shorter retention periods reduce storage costs but may increase snapshot creation
frequency. Longer retention periods increase storage but reduce snapshot overhead.

### Provider-Specific Considerations

Different S3-compatible providers have varying pricing models:

- **AWS S3**: Charges for PUT requests, ingress typically free
- **Backblaze B2**: Lower storage costs, different request pricing
- **DigitalOcean Spaces**: Includes egress allowance
- **MinIO/Self-hosted**: Only infrastructure costs

Always consult your provider's current pricing documentation for accurate estimates.

## Configuration defaults

Every option below is optional. The tables collect the effective defaults for the
most commonly set options; see each option's own section for the full
description.

**Global settings:**

| Option | Default | Section |
|--------|---------|---------|
| `addr` | disabled | [Metrics](#metrics) |
| `mcp-addr` | disabled | [MCP](#mcp-model-context-protocol) |
| `mcp-auth-token` | empty | [MCP](#mcp-model-context-protocol) |
| `mcp-allow-unauthenticated-remote` | `false` | [MCP](#mcp-model-context-protocol) |
| `mcp-allowed-restore-dir` | empty | [MCP](#mcp-model-context-protocol) |
| `mcp-allow-daemon-mutations` | `false` | [MCP](#mcp-model-context-protocol) |
| `levels` | `30s`, `5m`, `1h` (L1–L3) | [Compaction levels](#compaction-levels) |
| `snapshot.interval` | `24h` | [Snapshots](#snapshots) |
| `snapshot.retention` | `24h` | [Snapshots](#snapshots) |
| `retention.enabled` | `true` | [Retention](#retention) |
| `validation.interval` | disabled | [Validation](#validation) |
| `l0-retention` | `5m` | [L0 Retention](#l0-retention) |
| `l0-retention-check-interval` | `15s` | [L0 Retention](#l0-retention) |
| `verify-compaction` | `false` | [Compaction verification](#compaction-verification) |
| `heartbeat-url` | empty (disabled) | [Heartbeat monitoring](#heartbeat-monitoring) |
| `heartbeat-interval` | `5m` | [Heartbeat monitoring](#heartbeat-monitoring) |
| `shutdown-sync-timeout` | `30s` | [Shutdown sync](#shutdown-sync) |
| `shutdown-sync-interval` | `500ms` | [Shutdown sync](#shutdown-sync) |
| `socket.enabled` | `false` | [Control socket](#control-socket) |
| `socket.path` | `/var/run/litestream.sock` | [Control socket](#control-socket) |
| `socket.permissions` | `0600` | [Control socket](#control-socket) |
| `logging.level` | `info` | [Logging](#logging) |
| `logging.type` | `text` | [Logging](#logging) |
| `logging.stderr` | `false` | [Logging](#logging) |
| `logging.source` | `false` | [Logging](#logging) |

**Per-database settings** (see [Database configuration
options](#database-configuration-options)):

| Option | Default |
|--------|---------|
| `monitor-interval` | `1s` |
| `checkpoint-interval` | `1m` |
| `busy-timeout` | `1s` |
| `min-checkpoint-page-count` | `1000` |
| `truncate-page-n` | `121359` (~500MB) |
| `max-sync-wal-bytes` | `67108864` (64 MiB) |
| `restore-if-db-not-exists` | `false` |

**Replica settings** (see [Replica settings](#replica-settings)):

| Option | Default |
|--------|---------|
| `sync-interval` | `1s` |
| `auto-recover` | `false` |
| `max-sync-ltx-files` | `256` |

## Complete Configuration Example

The example below shows a broad range of options together in one file. Several
options are deliberately set to non-default values to show what an override
looks like, so read it as a tour of the syntax rather than a defaults reference.
Where the example differs from the default, the comment says so, and
[Configuration defaults](#configuration-defaults) above collects them in one
place.

```yaml
# Global settings
access-key-id: ${AWS_ACCESS_KEY_ID}
secret-access-key: ${AWS_SECRET_ACCESS_KEY}

# Disable remote file deletion (use cloud lifecycle policies instead)
# retention:
#   enabled: false

# Metrics endpoint — disabled by default
addr: ":9090"

# MCP server for AI integration — disabled by default
mcp-addr: "127.0.0.1:3001"

# Subcommand to execute — no default; omit to run Litestream alone
exec: "myapp -config /etc/myapp.conf"

# Logging configuration — all shown at their defaults
logging:
  level: info
  type: text
  stderr: false

# Compaction levels (position sets the level: L1, L2, L3)
# Overridden here; defaults are 30s (L1), 5m (L2), 1h (L3)
levels:
  - interval: 5m
  - interval: 1h
  - interval: 24h

# Global snapshot settings — interval overridden here; default is 24h
snapshot:
  interval: 1h
  retention: 24h   # default

# Validation settings — disabled by default
validation:
  interval: 6h

# L0 retention settings (for VFS support) — both shown at their defaults
l0-retention: 5m
l0-retention-check-interval: 15s

# Database configurations
dbs:
  # S3 replica — monitor-interval, checkpoint-interval, and sync-interval
  # are shown at their defaults
  - path: /var/lib/app1.db
    monitor-interval: 1s
    checkpoint-interval: 1m
    replica:
      url: s3://mybucket/app1
      region: us-east-1
      sync-interval: 1s

  # NATS replica with mTLS
  - path: /var/lib/app2.db
    replica:
      type: nats
      url: nats://nats.example.com:4222/app2-bucket
      username: litestream
      password: ${NATS_PASSWORD}
      root-cas:
        - /etc/ssl/certs/nats-ca.crt
      client-cert: /etc/ssl/certs/litestream-client.crt
      client-key: /etc/ssl/private/litestream-client.key
      max-reconnects: -1
      reconnect-wait: 2s

  # File replica for local backup
  - path: /var/lib/app3.db
    replica:
      path: /backup/app3
```

## Migration from v0.3.x

If you're upgrading from Litestream v0.3.x, note these breaking changes:

1. **Multiple replicas deprecated**: Use single `replica` field instead of `replicas` array
2. **LTX terminology**: References to "WAL" are now "LTX" (Litestream Transaction Log)
3. **Updated cloud clients**: AWS SDK v2, Azure SDK v2 with potential authentication changes
4. **New replica types**: NATS and SFTP support added
5. **MCP integration**: New AI assistant capabilities

See the [Migration Guide]({{< ref "migration" >}}) for detailed upgrade instructions.
