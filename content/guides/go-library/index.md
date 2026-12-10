---
title: "Using Litestream as a Go Library"
date: 2025-12-23T00:00:00Z
layout: docs
menu:
  docs:
    parent: "replica-guides"
weight: 406
---

Litestream can be embedded directly into your Go application as a library,
giving you programmatic control over database replication without running a
separate process. This approach is useful when you need tighter integration
with your application lifecycle or want to customize replication behavior.

{{< alert icon="⚠️" text="The Litestream library API is not considered stable and may change between versions. The CLI interface is recommended for production use cases where API stability is important." >}}


## When to use the library

- Embed replication directly in your Go application without managing a separate Litestream process.
- Implement custom restore-on-startup patterns for ephemeral or containerized deployments.
- Integrate replication lifecycle with your application's graceful shutdown handling.
- Manage multiple databases from a single application with unified compaction.
- Avoid when you need a stable, well-documented interface—the CLI is more mature.


## Prerequisites

- Go 1.26 or later.
- A SQLite driver. The examples use [`modernc.org/sqlite`](https://pkg.go.dev/modernc.org/sqlite) (pure Go, no CGO required).
- Familiarity with Litestream concepts from the [Getting Started](/getting-started) guide.


## Installation

Add Litestream to your Go module:

```sh
go get github.com/benbjohnson/litestream
```

Import the packages you need:

```go
import (
    "github.com/benbjohnson/litestream"
    "github.com/benbjohnson/litestream/file"  // For file backend
    "github.com/benbjohnson/litestream/s3"    // For S3 backend
)
```


## Important constraints

When using Litestream as a library, be aware of these critical requirements:

1. **Required SQLite driver**: You must use [`modernc.org/sqlite`](https://pkg.go.dev/modernc.org/sqlite).
   Litestream uses this driver internally, and mixing drivers causes lock conflicts
   on POSIX systems (Linux, macOS, BSD) due to per-process SQLite locks.

2. **Lifecycle management**: You cannot call `litestream.DB.Close()` or
   `Replica.Stop(true)` while your application still has open database connections.
   Either close all your app's database connections first, or only close Litestream
   when your process is shutting down.

3. **PRAGMA configuration**: Use DSN parameters (e.g., `?_pragma=busy_timeout(5000)`)
   instead of `PRAGMA` statements via `ExecContext`. An `sql.DB` is a connection pool,
   and `ExecContext` only applies the PRAGMA to one random connection from the pool.


## Core concepts

The library uses three main types:

- **`DB`**: Wraps a SQLite database path and manages its replica.
- **`Replica`**: Handles replication to a specific backend (S3, file, etc.).
- **`Store`**: Manages one or more databases and runs background compaction.

The typical lifecycle is:

1. Create a `DB` wrapper for your SQLite database path.
2. Create a replica client for your storage backend.
3. Attach the replica to the database.
4. Create a `Store` with compaction levels.
5. Open the store (starts replication and compaction monitors).
6. Open your application's SQLite connection separately.
7. Close the store on shutdown.


## Basic usage

This example replicates a SQLite database to the local filesystem:

```go
package main

import (
    "context"
    "database/sql"
    "fmt"
    "log"
    "time"

    _ "modernc.org/sqlite"

    "github.com/benbjohnson/litestream"
    "github.com/benbjohnson/litestream/file"
)

func main() {
    ctx := context.Background()
    dbPath := "./myapp.db"
    replicaPath := "./replica"

    // 1. Create the Litestream DB wrapper
    db := litestream.NewDB(dbPath)

    // 2. Create a replica client (file-based)
    client := file.NewReplicaClient(replicaPath)

    // 3. Create a replica and attach it to the database
    replica := litestream.NewReplicaWithClient(db, client)
    db.Replica = replica
    client.Replica = replica // Preserves file permissions

    // 4. Create compaction levels (L0 required, plus at least one more)
    levels := litestream.CompactionLevels{
        {Level: 0},
        {Level: 1, Interval: 10 * time.Second},
    }

    // 5. Create a Store to manage the database and background compaction
    store := litestream.NewStore([]*litestream.DB{db}, levels)

    // 6. Open the store (starts replication and compaction monitors)
    if err := store.Open(ctx); err != nil {
        log.Fatalf("open store: %v", err)
    }
    defer func() {
        if err := store.Close(context.Background()); err != nil {
            log.Printf("close store: %v", err)
        }
    }()

    // 7. Open your app's SQLite connection separately
    // Use DSN parameters for PRAGMAs to ensure they apply to all pooled connections
    dsn := fmt.Sprintf("file:%s?_pragma=busy_timeout(5000)&_pragma=journal_mode(wal)", dbPath)
    sqlDB, err := sql.Open("sqlite", dsn)
    if err != nil {
        log.Fatalf("open sqlite: %v", err)
    }
    defer sqlDB.Close()

    // Use sqlDB for your application queries
    fmt.Println("Replication started. Database ready for use.")
}
```


## S3 backend with restore-on-startup

For production deployments, you typically want to restore from backup if the
local database doesn't exist. This pattern works well with ephemeral containers:

```go
package main

import (
    "context"
    "database/sql"
    "errors"
    "fmt"
    "log"
    "os"
    "time"

    _ "modernc.org/sqlite"

    "github.com/benbjohnson/litestream"
    "github.com/benbjohnson/litestream/s3"
)

const dbPath = "./myapp.db"

func main() {
    ctx := context.Background()

    // Configure S3 client
    client := s3.NewReplicaClient()
    client.Bucket = os.Getenv("LITESTREAM_BUCKET")
    client.Path = os.Getenv("LITESTREAM_PATH")
    client.Region = os.Getenv("AWS_REGION")
    client.AccessKeyID = os.Getenv("AWS_ACCESS_KEY_ID")
    client.SecretAccessKey = os.Getenv("AWS_SECRET_ACCESS_KEY")

    // Restore from S3 if local database doesn't exist
    if err := restoreIfNotExists(ctx, client, dbPath); err != nil {
        log.Fatalf("restore: %v", err)
    }

    // Set up replication (same pattern as basic example)
    db := litestream.NewDB(dbPath)
    replica := litestream.NewReplicaWithClient(db, client)
    db.Replica = replica

    levels := litestream.CompactionLevels{
        {Level: 0},
        {Level: 1, Interval: 10 * time.Second},
    }
    store := litestream.NewStore([]*litestream.DB{db}, levels)

    if err := store.Open(ctx); err != nil {
        log.Fatalf("open store: %v", err)
    }
    defer store.Close(context.Background())

    // Open app database with DSN parameters for PRAGMAs
    dsn := fmt.Sprintf("file:%s?_pragma=busy_timeout(5000)&_pragma=journal_mode(wal)", dbPath)
    sqlDB, _ := sql.Open("sqlite", dsn)
    defer sqlDB.Close()

    log.Println("Database ready with S3 replication")
}

func restoreIfNotExists(ctx context.Context, client *s3.ReplicaClient, dbPath string) error {
    // Check if database already exists
    if _, err := os.Stat(dbPath); err == nil {
        log.Println("Local database found, skipping restore")
        return nil
    } else if !os.IsNotExist(err) {
        return err
    }

    log.Println("Local database not found, attempting restore from S3...")

    // Initialize the client
    if err := client.Init(ctx); err != nil {
        return fmt.Errorf("init s3 client: %w", err)
    }

    // Create a replica (without DB) for restore
    replica := litestream.NewReplicaWithClient(nil, client)

    // Set up restore options
    opt := litestream.NewRestoreOptions()
    opt.OutputPath = dbPath

    // Attempt restore
    if err := replica.Restore(ctx, opt); err != nil {
        // No backup exists - that's OK for a fresh deployment
        if errors.Is(err, litestream.ErrTxNotAvailable) ||
           errors.Is(err, litestream.ErrNoSnapshots) {
            log.Println("No backup found, will create new database")
            return nil
        }
        return err
    }

    log.Println("Database restored from S3")
    return nil
}
```

Set the required environment variables:

```sh
export LITESTREAM_BUCKET="my-backup-bucket"
export LITESTREAM_PATH="databases/myapp"
export AWS_REGION="us-east-1"
export AWS_ACCESS_KEY_ID="AKIAxxxx"
export AWS_SECRET_ACCESS_KEY="xxxx"
```


## Supported backends

The library supports all Litestream replica backends:

| Backend | Client Package | URL Scheme |
|---------|---------------|------------|
| Local filesystem | `github.com/benbjohnson/litestream/file` | `file://` |
| Amazon S3 | `github.com/benbjohnson/litestream/s3` | `s3://` |
| Google Cloud Storage | `github.com/benbjohnson/litestream/gs` | `gs://` |
| Azure Blob Storage | `github.com/benbjohnson/litestream/abs` | `abs://` |
| Alibaba Cloud OSS | `github.com/benbjohnson/litestream/oss` | `oss://` |
| SFTP | `github.com/benbjohnson/litestream/sftp` | `sftp://` |
| NATS JetStream | `github.com/benbjohnson/litestream/nats` | `nats://` |
| WebDAV | `github.com/benbjohnson/litestream/webdav` | `webdav://` |

You can also create a client from a URL:

```go
client, err := litestream.NewReplicaClientFromURL("s3://my-bucket/path")
```


## Configuration options

### Compaction levels

Compaction reduces the number of files in your replica by merging smaller files:

```go
levels := litestream.CompactionLevels{
    {Level: 0},                                    // Required: L0 files
    {Level: 1, Interval: 10 * time.Second},        // Compact every 10s
    {Level: 2, Interval: 1 * time.Minute},         // Optional: longer retention
}
```

### Database options

Configure monitoring and checkpointing behavior:

```go
db := litestream.NewDB(dbPath)
db.MonitorInterval = 1 * time.Second      // How often to check for changes
db.CheckpointInterval = 30 * time.Second  // WAL checkpoint frequency
db.MinCheckpointPageN = 1000              // Minimum pages before checkpoint
```

### Replica options

Configure sync behavior:

```go
replica := litestream.NewReplicaWithClient(db, client)
replica.SyncInterval = 1 * time.Second  // How often to sync to replica
```

### Restore options

Initialize `RestoreOptions` with `litestream.NewRestoreOptions()` to apply
defaults (`DefaultRestoreParallelism`, `DefaultFollowInterval` of `1s`, and
`DefaultFollowLockTimeout` of `5s`):

```go
opt := litestream.NewRestoreOptions()
opt.OutputPath = "/path/to/read-replica.db"
opt.Follow = true
opt.FollowInterval = 1 * time.Second
opt.FollowLockTimeout = 5 * time.Second // Defaults to DefaultFollowLockTimeout (5s)

if err := replica.Restore(ctx, opt); err != nil {
    log.Fatal(err)
}
```

{{< since version="0.5.20" >}} `RestoreOptions.FollowLockTimeout` controls how
long follow mode waits to acquire SQLite's exclusive database lock before
returning an error. If zero or negative, it defaults to
`litestream.DefaultFollowLockTimeout` (`5 * time.Second`). See the
[`litestream restore` follow mode reference](/reference/restore#follow-mode) for
journal-mode and reader configuration requirements.

### S3 TLS configuration

{{< since version="0.5.19" >}} For S3-compatible endpoints using private CAs,
self-signed certificates, or custom TLS requirements (such as mutual TLS or a
minimum TLS version), `s3.ReplicaClient` provides `CAFile` and `TLSConfig`
fields:

```go
client := s3.NewReplicaClient()
client.Bucket = "my-bucket"
client.Endpoint = "https://minio.internal:9000"

// Trust a PEM-encoded CA bundle (appended to system roots; supports ~ expansion)
client.CAFile = "/etc/ssl/certs/internal-ca.pem"

// Or provide a custom *tls.Config (cloned on Init without mutating your config)
client.TLSConfig = &tls.Config{
    MinVersion: tls.VersionTLS13,
    // RootCAs, Certificates (mTLS), etc.
}
```

When both `TLSConfig` and `CAFile` are set, Litestream clones `TLSConfig` (and
its `RootCAs` pool if non-nil) and appends the PEM certificates from `CAFile`.
If `SkipVerify` is also `true`, `InsecureSkipVerify` is set on the cloned
config. The custom TLS configuration is scoped to S3 service requests so AWS
credential providers (STS, IMDS, SSO) keep default system TLS verification.


## Convenience methods

{{< since version="0.5.8" >}} The `DB` type provides convenience methods for
common operations when using Litestream as a library.

### DB.EnsureExists

Restores the database from the replica if the local file does not exist. If
the database already exists or no backup is available, it is a no-op.

```go
db := litestream.NewDB("/path/to/my.db")
client, _ := litestream.NewReplicaClientFromURL("s3://my-bucket/backups")
db.Replica = litestream.NewReplicaWithClient(db, client)

if err := db.EnsureExists(ctx); err != nil {
    log.Fatal(err)
}
```

This replaces the manual `restoreIfNotExists` pattern shown in the
[S3 backend with restore-on-startup](#s3-backend-with-restore-on-startup) example.

### DB.SyncAndWait

Performs a full sync cycle (WAL to LTX to remote) and blocks until complete.
Useful for ensuring data is replicated before shutting down.

```go
if err := db.SyncAndWait(ctx); err != nil {
    log.Printf("Backup failed: %v", err)
}
```

### DB.SyncStatus

Returns the current sync status comparing local and remote transaction positions.

```go
status, err := db.SyncStatus(ctx)
if err != nil {
    log.Fatal(err)
}
log.Printf("Local TXID: %d, Remote TXID: %d, InSync: %t",
    status.LocalTXID, status.RemoteTXID, status.InSync)
```

The returned `SyncStatus` contains:

- `LocalTXID` — The latest local transaction ID
- `RemoteTXID` — The latest transaction ID on the remote replica
- `InSync` — Whether local and remote are at the same position


## Graceful shutdown

Always close the store before your application exits to ensure all pending
writes are flushed to the replica:

```go
// Handle shutdown signals
sigCh := make(chan os.Signal, 1)
signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)

<-sigCh
log.Println("Shutting down...")

// Close the store with a timeout context if needed
ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
defer cancel()

if err := store.Close(ctx); err != nil {
    log.Printf("close store: %v", err)
}
```


## Troubleshooting

- **"database is locked" errors**: Ensure you set `busy_timeout` via DSN parameters
  (e.g., `?_pragma=busy_timeout(5000)`). A value of 5000ms (5 seconds) works well.
  Using `ExecContext` with `PRAGMA` statements only affects one connection in the pool.

- **WAL mode not enabled**: Set `journal_mode` via DSN parameters
  (e.g., `?_pragma=journal_mode(wal)`). Litestream requires WAL mode for replication.

- **No replication occurring**: Verify the store is opened successfully and
  that your replica client has valid credentials.

- **Restore fails with "no snapshots"**: This is expected for a fresh
  deployment with no prior backups. Handle `ErrNoSnapshots` gracefully.


## See also

- [Working examples](https://github.com/benbjohnson/litestream/tree/main/_examples/library) in the Litestream repository
- [VFS Read Replicas](/guides/vfs) for read-only access to replicated data
- [Configuration Reference](/reference/config) for CLI configuration options
- [How It Works](/how-it-works) for background on Litestream internals
