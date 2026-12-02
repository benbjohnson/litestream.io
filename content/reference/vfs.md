---
title : "VFS Extension"
date: 2025-11-20T00:00:00Z
layout: docs
menu:
  docs:
    parent: "reference"
weight: 505
---

The Litestream VFS provides read-only access to a replicated SQLite database
directly from object storage. It registers a VFS named `litestream`, fetches
pages on-demand, and continuously polls the replica for new LTX files. The VFS
is built separately from the main `litestream` binary and requires CGO.
Pre-built binaries are available in
[GitHub releases](https://github.com/benbjohnson/litestream/releases).


## Installation via package managers

{{< since version="0.5.14" >}}

The VFS extension is distributed as `litestream-vfs` through PyPI, npm, and
RubyGems. These packages bundle the pre-built shared library for supported
platforms, eliminating the need for manual downloads or CGO builds.

**Supported platforms:**

- `x86_64-linux` (Linux Intel/AMD 64-bit)
- `aarch64-linux` (Linux ARM 64-bit)
- `x86_64-darwin` (macOS Intel)
- `arm64-darwin` (macOS Apple Silicon)

### Python

Install from PyPI:

```sh
pip install litestream-vfs
```

**API:**

- `litestream_vfs.load(conn)` — Load the extension into a SQLite connection
- `litestream_vfs.loadable_path()` — Return the path to the shared library

**Example:**

Set the replica URL in the shell before starting Python:

```sh
export LITESTREAM_REPLICA_URL=s3://mybucket/db
```

```python
import sqlite3
import litestream_vfs

conn = sqlite3.connect(":memory:", uri=True)
litestream_vfs.load(conn)

# Open a replica database
conn.execute("ATTACH DATABASE 'file:replica.db?vfs=litestream' AS replica")
```

### Node.js

Install from npm, along with the `sqlite3` package used by the example below:

```sh
npm install litestream-vfs sqlite3
```

The `litestream-vfs` package uses `optionalDependencies` to install only the
binary for your platform automatically.

**API:**

- `getLoadablePath()` — Return the path to the shared library

**Example:**

Set the replica URL in the shell before starting Node.js:

```sh
export LITESTREAM_REPLICA_URL=s3://mybucket/db
```

```javascript
const sqlite3 = require('sqlite3');
const { getLoadablePath } = require('litestream-vfs');

const flags = sqlite3.OPEN_READWRITE | sqlite3.OPEN_CREATE | sqlite3.OPEN_URI;

const db = new sqlite3.Database(':memory:', flags, (err) => {
  if (err) throw err;
  db.loadExtension(getLoadablePath(), (err) => {
    if (err) throw err;
    // Open a replica database
    db.exec("ATTACH DATABASE 'file:replica.db?vfs=litestream' AS replica", (err) => {
      if (err) throw err;
    });
  });
});
```

The example uses the `sqlite3` package because the VFS is selected through a URI
filename, and SQLite parses one only when URI filenames are enabled (for example,
with `SQLITE_OPEN_URI`). `better-sqlite3` does not enable URI filenames by
default, so it treats `file:replica.db?vfs=litestream` as a literal filename and
attaches an empty database by that name. Its only switch is the undocumented
`SQLITE_USE_URI=1` environment variable, read when the module loads. Without it,
the `ATTACH` succeeds and leaves a file named `file:replica.db?vfs=litestream`
in the working directory; the failure surfaces later as a missing-table error.

### Ruby

Install from RubyGems:

```sh
gem install litestream-vfs
```

Platform-specific gems are published for each supported platform.

**API:**

- `LitestreamVfs.load(db)` — Load the extension into a SQLite connection
- `LitestreamVfs.loadable_path` — Return the path to the shared library

**Example:**

Set the replica URL in the shell before starting Ruby:

```sh
export LITESTREAM_REPLICA_URL=s3://mybucket/db
```

```ruby
require 'sqlite3'
require 'litestream_vfs'

db = SQLite3::Database.new(':memory:')
LitestreamVfs.load(db)

# Open a replica database
db.execute("ATTACH DATABASE 'file:replica.db?vfs=litestream' AS replica")
```

### Configuration

Configure the replica location with
[environment variables](#configuration-environment-variables) below or, from
v0.5.17, per database with URI parameters.

The environment is process-wide, and the extension reads it once when it
registers the VFS. Set `LITESTREAM_REPLICA_URL` in the shell or in your process
manager **before your application starts**; setting it from inside the process
(e.g. `os.environ`, `process.env`, or `ENV`) is not reliably visible to the
extension's embedded runtime.

{{< since version="0.5.17" >}} Registration no longer requires
`LITESTREAM_REPLICA_URL`. Per-database configuration belongs in the
`replica_url` URI parameter (`file:replica.db?vfs=litestream&replica_url=...`),
which is read per connection and does not touch the process-wide environment.

Opening a database with no replica location from either source fails with a
generic SQLite error that does not name the cause.

{{< since version="0.5.17" >}} The replica location and the runtime settings can
also be supplied as [URI parameters](#configuration-uri-parameters) on the
database URI, which avoids the environment entirely.


## Build requirements

- Go 1.26+ with a working CGO toolchain (gcc/clang).
- Build with the VFS & extension tags using the repository Makefile (handles platform flags):

```sh
make vfs
```

- Manual Linux build:

```sh
CGO_ENABLED=1 go build -tags "vfs,SQLITE3VFS_LOADABLE_EXT" -buildmode=c-archive -o dist/litestream-vfs.a ./cmd/litestream-vfs
cp dist/litestream-vfs.h src/litestream-vfs.h
gcc -DSQLITE3VFS_LOADABLE_EXT -fPIC -shared -o dist/litestream-vfs.so src/litestream-vfs.c dist/litestream-vfs.a -lpthread -ldl -lm
```

- macOS requires the extra frameworks in the Makefile; prefer `make vfs`.
- Use `.dylib` (macOS) or `.dll` (Windows) if your platform expects it.
- SQLite entrypoint symbol: `sqlite3_litestreamvfs_init`.
- The shared library registers the `litestream` VFS when loaded into SQLite.
- Go applications can link directly by importing `github.com/benbjohnson/litestream`
  with `-tags vfs` and registering the VFS via `sqlite3vfs.RegisterVFS`.


## Supported storage backends

The loadable extension supports all Litestream replica backends. The scheme of
the replica URL selects the backend:

- **S3** — AWS S3 and S3-compatible storage (MinIO, R2, Tigris, etc.)
- **GCS** — Google Cloud Storage
- **ABS** — Azure Blob Storage
- **SFTP** — SSH File Transfer Protocol
- **File** — Local filesystem
- **NATS** — NATS JetStream
- **WebDAV** — WebDAV and WebDAVS servers
- **Alibaba OSS** — Alibaba Cloud Object Storage Service

Go applications can use any `ReplicaClient` when building with `-tags vfs`.
SQLite clients must support loadable extensions.


## VFS registration & usage

- VFS name: `litestream`
- Open URIs with `vfs=litestream`, for example:

```sh
sqlite3
sqlite> .load ./dist/litestream-vfs sqlite3_litestreamvfs_init
sqlite> .open 'file:replica.db?vfs=litestream'
```

- The VFS forces connections to be read-only and rewrites the header so SQLite
  reports `DELETE` journal mode, matching SQLite expectations for external VFSes.
- Temporary files are stored in a private directory created by the VFS and
  cleaned up automatically.


## Configuration (environment variables)

### Replica URL

Set `LITESTREAM_REPLICA_URL` to specify the replica location using a URL format.
Prior to v0.5.17 this variable is required—the loadable extension fails to
initialize without it. {{< since version="0.5.17" >}} Registration succeeds
without it, and the replica location can come from the `replica_url` URI
parameter instead. Go applications linking the VFS directly can also supply the replica URL
through the config registry (`litestream.SetVFSConfig`).

| Scheme | Backend | Example |
|--------|---------|---------|
| `s3://` | AWS S3 / S3-compatible | `s3://mybucket/db` or `s3://mybucket/db?endpoint=s3.us-west-2.amazonaws.com` |
| `gs://` | Google Cloud Storage | `gs://mybucket/db` |
| `abs://` | Azure Blob Storage | `abs://mycontainer/db` |
| `sftp://` | SFTP | `sftp://user@host/path/db` |
| `file://` | Local filesystem | `file:///backups/db` |
| `nats://` | NATS JetStream | `nats://server/subject` |
| `webdav://` | WebDAV | `webdav://server/path/db` |
| `webdavs://` | WebDAV (TLS) | `webdavs://server/path/db` |
| `oss://` | Alibaba OSS | `oss://mybucket/db` |

For S3-compatible storage, append query parameters:

```sh
# MinIO example
LITESTREAM_REPLICA_URL="s3://mybucket/db?endpoint=minio.example.com"

# Cloudflare R2 example
LITESTREAM_REPLICA_URL="s3://mybucket/db?endpoint=<account>.r2.cloudflarestorage.com"
```

### Other configuration

- `LITESTREAM_LOG_LEVEL` — `DEBUG` or `INFO` (default).
- `LITESTREAM_LOG_FILE` — append log output to a file instead of stdout.
  {{< since version="0.5.7" >}}
- `LITESTREAM_S3_ENDPOINT` — custom endpoint for S3-compatible storage
  (alternative to the `endpoint` query parameter in the replica URL).
- Standard cloud provider credentials (AWS, GCP, Azure) are honored by their
  respective SDKs. For example: `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`,
  `AWS_PROFILE`, `GOOGLE_APPLICATION_CREDENTIALS`, `AZURE_STORAGE_ACCOUNT`.

### Runtime tuning

VFS runtime tuning is set in code (Go) by adjusting `VFS.PollInterval` (default
`1s`) and `VFS.CacheSize` (default `10MB`). {{< since version="0.5.17" >}} Both
are also settable per connection through the `poll_interval` and `cache_size`
[URI parameters](#configuration-uri-parameters).


### Write mode configuration

Write mode enables the VFS to sync writes back to object storage instead of
being read-only. See the [VFS Write Mode Guide](/guides/vfs-write-mode) for
usage details.

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `LITESTREAM_WRITE_ENABLED` | boolean | `false` | Enable write mode |
| `LITESTREAM_SYNC_INTERVAL` | duration | `1s` | How often to sync writes to remote |
| `LITESTREAM_BUFFER_PATH` | string | temp file | Local write buffer path for crash recovery |

Write mode assumes a single writer. Multiple concurrent writers trigger conflict
detection.


### Hydration configuration

Hydration restores the full database to a local file in the background while
the VFS continues serving reads. See the [VFS Hydration Guide](/guides/vfs-hydration)
for usage details.

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `LITESTREAM_HYDRATION_ENABLED` | boolean | `false` | Enable background hydration |
| `LITESTREAM_HYDRATION_PATH` | string | temp file | Local file path for hydrated database |

Once hydration completes, all reads are served from the local file instead of
remote storage.

{{< since version="0.5.9" >}} When `LITESTREAM_HYDRATION_PATH` is set to an
explicit path, the hydration file persists across connection restarts. A
companion `.meta` file (e.g. `hydrated.db.meta`) is written alongside the
hydration file to track the current transaction ID (TXID). On the next open, if
both files exist, hydration resumes from the saved TXID instead of performing a
full restore. See the [VFS Hydration Guide](/guides/vfs-hydration/#persistence--resume-behavior)
for details.


## Configuration (URI parameters)

{{< since version="0.5.17" >}} The VFS reads its configuration from the database
URI when a connection opens, so each connection can point at a different replica
or use different tuning without touching the process environment.

`setenv()` is not thread-safe on Linux, so an application that learns its
replica location after startup cannot safely set `LITESTREAM_REPLICA_URL` from
inside the process. URI parameters and the
[config registry](#configuration-go-registry) avoid the environment entirely.

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `replica_url` | string | value of `LITESTREAM_REPLICA_URL` | Replica location for this connection, using the same URL schemes as the environment variable |
| `write_enabled` | boolean | `false` | Enable [write mode](/guides/vfs-write-mode) |
| `sync_interval` | duration | `1s` | How often write mode syncs to the replica |
| `buffer_path` | string | temp file | Local write buffer path for crash recovery |
| `hydration_enabled` | boolean | `false` | Enable background [hydration](/guides/vfs-hydration) |
| `hydration_path` | string | temp file | Local file path for the hydrated database |
| `poll_interval` | duration | `1s` | How often to poll the replica for new LTX files |
| `cache_size` | integer | `10485760` | Page cache size in bytes |

No parameter is required on its own, but a connection needs a replica URL from
one source or another. If no replica URL comes from the URI, the registry, or
`LITESTREAM_REPLICA_URL`, the open fails.

Durations use Go syntax (`250ms`, `5s`, `2m`). Booleans accept `true` (any
case) or `1`; any other value is treated as false. `cache_size` is a plain byte
count with no unit suffix. An unparseable duration or cache size also fails the
open. Parameters the VFS does not recognize are ignored, so driver options such
as `_busy_timeout` can share the same URI.

SQLite does not carry the VFS's error text back to the client, so a bad
parameter surfaces as a generic failure such as `SQL logic error` rather than
naming the cause. Check the parameter values in the URI when an open fails
unexpectedly.

Setting `replica_url` creates a replica client dedicated to that connection,
which is closed when the connection closes.

If the replica URL carries its own query parameters, percent-encode it so its
`&` separators are not read as parameters of the outer URI:

```
file:replica.db?vfs=litestream&replica_url=s3%3A%2F%2Fmybucket%2Fdb%3Fendpoint%3Dminio.example.com
```

URI parameters only reach the VFS when the SQLite client enables URI filename
handling (`SQLITE_OPEN_URI`). The `sqlite3` CLI and the Ruby `sqlite3` gem (with
its vendored SQLite) enable it by default; Python's `sqlite3` module requires
`uri=True` on `sqlite3.connect()`. `better-sqlite3` does not enable URI
filenames by default; its only switch is the undocumented `SQLITE_USE_URI=1`
environment variable, read when the module loads. Without it, `better-sqlite3`
treats the whole string as a literal filename and attaches an empty database
instead of the replica. Use the `sqlite3` package with the `OPEN_URI` flag on
Node.js.

### sqlite3 CLI example

```sh
sqlite3
sqlite> .load ./dist/litestream-vfs sqlite3_litestreamvfs_init
sqlite> .open 'file:replica.db?vfs=litestream&replica_url=s3://mybucket/db&poll_interval=5s'
```

### Python example

```python
import sqlite3
import litestream_vfs

conn = sqlite3.connect(":memory:", uri=True)
litestream_vfs.load(conn)

conn.execute(
    "ATTACH DATABASE 'file:replica.db?vfs=litestream"
    "&replica_url=s3://mybucket/db&poll_interval=5s' AS replica"
)
```

### Node.js example

```javascript
const sqlite3 = require('sqlite3');
const { getLoadablePath } = require('litestream-vfs');

const flags = sqlite3.OPEN_READWRITE | sqlite3.OPEN_CREATE | sqlite3.OPEN_URI;

const db = new sqlite3.Database(':memory:', flags, (err) => {
  if (err) throw err;
  db.loadExtension(getLoadablePath(), (err) => {
    if (err) throw err;
    db.exec(
      "ATTACH DATABASE 'file:replica.db?vfs=litestream" +
      "&replica_url=s3://mybucket/db&poll_interval=5s' AS replica",
      (err) => {
        if (err) throw err;
      }
    );
  });
});
```

### Ruby example

```ruby
require 'sqlite3'
require 'litestream_vfs'

db = SQLite3::Database.new(':memory:')
LitestreamVfs.load(db)

db.execute("ATTACH DATABASE 'file:replica.db?vfs=litestream" \
           "&replica_url=s3://mybucket/db&poll_interval=5s' AS replica")
```


## Configuration (Go registry)

{{< since version="0.5.17" >}} Go applications that link the VFS directly can
register configuration by database name instead of encoding it in the URI:

```go
// Package litestream (requires -tags vfs)
func SetVFSConfig(dbName string, cfg *VFSConfig)
func GetVFSConfig(dbName string) *VFSConfig
func DeleteVFSConfig(dbName string)
```

The registry is mutex-guarded and can be written at any point in the process
lifetime, including while other connections are open. `SetVFSConfig` stores a
copy of the config and `GetVFSConfig` returns a copy, so a caller cannot mutate
registry state after handing it over.

`dbName` is the database path exactly as it appears in the URI before the `?`.
For `file:/var/data/replica.db?vfs=litestream` the key is
`/var/data/replica.db`; for `file:replica.db?vfs=litestream` it is
`replica.db`. The VFS does not resolve relative paths, so the key has to match
the string the connection uses.

`VFSConfig` mirrors the URI parameters. The optional fields are pointers so an
unset field falls back to the VFS default rather than to its zero value:

```go
type VFSConfig struct {
    ReplicaURL       string
    WriteEnabled     *bool
    SyncInterval     *time.Duration
    BufferPath       string
    HydrationEnabled *bool
    HydrationPath    string
    PollInterval     *time.Duration
    CacheSize        *int
}
```

Example (register the VFS as shown in
[Using the VFS from Go](/guides/vfs/#using-the-vfs-from-go) and build with
`-tags vfs`):

```go
pollInterval := 5 * time.Second

litestream.SetVFSConfig("/var/data/replica.db", &litestream.VFSConfig{
    ReplicaURL:   "s3://mybucket/db",
    PollInterval: &pollInterval,
})

db, err := sql.Open("sqlite3", "file:/var/data/replica.db?vfs=litestream")
```

The registry is a Go API only. It is not exposed through the loadable
extension, so Python, Node.js, Ruby, and `sqlite3` clients configure the VFS
with URI parameters or environment variables.


## Configuration precedence

Three sources feed a connection, listed lowest precedence first:

1. **Environment variables** (loadable extension; Go applications start from the
   `VFS` struct fields), read once when the extension registers the VFS and
   applied to every connection. `LITESTREAM_SYNC_INTERVAL` and
   `LITESTREAM_BUFFER_PATH` are read only when `LITESTREAM_WRITE_ENABLED=true`,
   and `LITESTREAM_HYDRATION_PATH` only when `LITESTREAM_HYDRATION_ENABLED=true`.
2. **The registry entry** for the database name, if one is set.
3. **URI parameters** on the connection itself.

Merging happens field by field: a URI parameter overrides the registry entry
for that field alone, and any field set in neither falls back to the VFS
defaults. The merge runs on every open, so two connections to the same database
can hold different settings.


## PRAGMAs & SQL functions

The VFS extension registers custom PRAGMAs and SQL functions for observability
and time travel queries.

### PRAGMA litestream_txid

Returns the current transaction ID as a 16-character hexadecimal string.

```sql
PRAGMA litestream_txid;
-- Returns: 0000000000000042
```

### PRAGMA litestream_lag

Returns the number of seconds since the last successful poll for new LTX files.
Useful for monitoring replica freshness and alerting on stale replicas.

```sql
PRAGMA litestream_lag;
-- Returns: 2
```

A value of `-1` indicates the VFS has not completed its initial poll.

### PRAGMA litestream_time

Gets or sets the point-in-time view for time travel queries.

**Get current time:**

```sql
PRAGMA litestream_time;
-- Returns: 2024-01-15T10:30:00.123456789Z (RFC3339Nano format)
```

**Set to specific timestamp:**

```sql
PRAGMA litestream_time = '2024-01-15T10:30:00Z';
```

**Set to relative time:**

```sql
PRAGMA litestream_time = '5 minutes ago';
PRAGMA litestream_time = 'yesterday';
PRAGMA litestream_time = '2 hours ago';
```

**Reset to latest:**

```sql
PRAGMA litestream_time = 'latest';
```

> **Note**: Time travel requires `l0-retention` to be configured on the primary
> so historical LTX files remain available.

### SQL function equivalents

The same functionality is available via SQL functions:

| Function | Description |
|----------|-------------|
| `litestream_txid()` | Returns current transaction ID |
| `litestream_lag()` | Returns seconds since last poll |
| `litestream_time()` | Returns current view timestamp |
| `litestream_set_time(value)` | Sets the time travel point |

Example:

```sql
SELECT litestream_txid(), litestream_lag(), litestream_time();
SELECT litestream_set_time('10 minutes ago');
```

### PRAGMA litestream_hydration_progress

{{< since version="0.5.7" >}} Returns [hydration](/guides/vfs-hydration) progress
as a percentage (0–100, one decimal place). Returns `0` when hydration is not
enabled. Read-only.

```sql
PRAGMA litestream_hydration_progress;
-- Returns: 45.0
```

### PRAGMA litestream_hydration_file

{{< since version="0.5.7" >}} Returns the local file path of the hydrated
database. Read-only.

```sql
PRAGMA litestream_hydration_file;
-- Returns: /var/lib/litestream/hydrated.db
```

### PRAGMA litestream_write_enabled

{{< since version="0.5.9" >}} Gets or sets [write mode](/guides/vfs-write-mode)
at runtime.

**Get current state:**

```sql
PRAGMA litestream_write_enabled;
-- Returns: 0 (disabled) or 1 (enabled)
```

**Enable or disable:**

```sql
PRAGMA litestream_write_enabled = 1;   -- also accepts true, on
PRAGMA litestream_write_enabled = 0;   -- also accepts false, off
```


## Performance characteristics

- On-demand page fetch with LRU caching sized by `CacheSize` (default 10MB).
- Polling cadence controlled by `PollInterval` (default 1s) to discover new LTX files.
- Page fetch retries: up to 6 attempts with backoff for transient network/read errors.
- Supports SQLite page sizes from 512 to 65536 bytes (auto-detected from LTX headers).
- Two-index isolation: incoming LTX pages are staged while readers hold locks,
  then swapped in to keep long-running reads consistent. See
  [How it works: VFS](/how-it-works/vfs/#memory-implications-of-long-held-transactions)
  for memory considerations with long-held transactions.


## Limitations & constraints

- **Default read-only**: Write attempts fail with `attempt to write a readonly database` unless
  [write mode](/guides/vfs-write-mode) is enabled with `LITESTREAM_WRITE_ENABLED=true`.
- **Write mode constraints**: When enabled, write mode assumes a single writer. Multiple
  concurrent writers trigger conflict detection (not prevention). Applications must handle
  conflicts. See [conflict handling](/guides/vfs-write-mode#conflict-handling).
- **CGO-only**: Requires a CGO-enabled SQLite driver (`github.com/mattn/go-sqlite3`) and `-tags vfs`.
- **Contiguous LTX coverage**: Missing L0 files (e.g., aggressive retention) will error until new files appear.
- **Initial snapshot required**: The VFS waits for available backup files before serving reads.
- **Network latency**: First-page reads incur network latency; place consumers close to the replica endpoint.
- **Hydration disk space**: When [hydration](/guides/vfs-hydration) is enabled, requires local disk space for the full database.


## Architecture overview

The VFS derives a restore plan from the replica, detects the database page size,
builds an in-memory page index from LTX files, and serves pages directly from
remote storage. A polling loop keeps the index fresh by reading new L0/L1 files,
and cached pages are invalidated when newer frames arrive. See
[How it works: VFS](/how-it-works/vfs) for a deeper explanation.
