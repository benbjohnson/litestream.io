---
title : "Command: restore"
date: 2021-02-01T00:00:00Z
layout: docs
menu:
  docs:
    parent: "reference"
weight: 540
---

The `restore` command recovers a database from a replica. By default, it
attempts to restore the latest data. However, it can also restore databases
to a specific point-in-time if it is covered by the WAL time range. It can
also run in follow mode (`-f`) to continuously restore new data as it becomes
available, enabling read-only database replicas.

Restoration will only run if the output database file does not exist so you
cannot accidentally overwrite your running database.

{{< alert icon="⚠️" text="**Age Encryption Note**: Age encryption is not available in v0.5.0+. If you are attempting to restore from an Age-encrypted replica created with v0.3.x, the restore will fail. Please review the [migration guide](/docs/migration/#age-encryption-migration) for upgrade options." >}}


## Usage

### With a database path

This command will restore a database specified in the Litestream configuration
file to its original location.

```
litestream restore [arguments] DB_PATH
```


### With a replica URL

This command will restore from a replica without using the Litestream
configuration file. It is useful if you don't have a configuration file such
as on a development machine.

```
litestream restore [arguments] REPLICA_URL
```


## Arguments

```
-o PATH
    Output path of the restored database.
    Defaults to original DB path.

-if-db-not-exists
    Returns exit code of 0 if the database already exists.

-if-replica-exists
    Returns exit code of 0 if no backups are found. This flag allows the restore
    command to succeed gracefully when no matching backup files are available,
    which is useful for automation and conditional restore scenarios.

-parallelism NUM
    Determines the number of WAL files downloaded in parallel.
    Defaults to 8

-txid TXID
    Restore up to a specific hex-encoded transaction ID (inclusive).
    Defaults to use the highest available transaction.

-timestamp TIMESTAMP
    Restore to a specific point-in-time.
    Defaults to use the latest available backup.

-f
    Continuously restores new data as it becomes available.
    The restored database should only be opened in read-only mode.
    Exits with an error if applying updates fails or database locks
    cannot be acquired within -follow-lock-timeout.
    Keep read transactions short and use DELETE journal mode on the replica.
    WAL connections can retain locks until closed, even between queries.
    Incompatible with -txid and -timestamp.

-follow-interval DURATION
    Sets the polling interval for follow mode.
    Defaults to 1s.

-follow-lock-timeout DURATION
    Maximum wait for SQLite database locks in follow mode.
    Defaults to 5s.

-exec CMD
    Executes a subcommand after initial restore completes.
    This flag implies -f and litestream exits when the child exits.

-dry-run
    Print the restore plan without writing any files.
    Incompatible with -f and -exec.

-force
    Overwrite an existing output database and SQLite sidecar files.
    Required to remove sidecar files even when the output database is absent.

-integrity-check MODE
    Run a post-restore integrity check on the database.
    MODE is one of: none, quick, full.
    Defaults to none.

-json
    Output raw JSON instead of human-readable text.

-config PATH
    Specifies the configuration file. Use "-" to read from standard input.
    Defaults to /etc/litestream.yml

-no-expand-env
    Disables environment variable expansion in configuration file.
```


## Restore granularity

Litestream replays whole LTX files, so `-txid` and `-timestamp` can only land on
the boundaries of files that still exist in the replica. A file whose range would
overshoot the target is skipped entirely rather than partially applied, so not
every replicated transaction is a valid restore point.

Run [`litestream ltx -level all`](/reference/ltx) to list the files currently
available. A TXID that is no file's `max_txid` is never a valid `-txid` target,
but the reverse does not hold. `ltx` lists what is stored without checking that a
restore plan can be built, so a listed `max_txid` still fails if no retained
snapshot sits at or below it, or if a gap breaks the chain leading to it. Confirm
a candidate with [`restore -dry-run`](#dry-run) before relying on it.

```
$ litestream ltx -level all /var/lib/db
level  min_txid          max_txid          size  created
0      000000000000000d  000000000000000d  310   2026-07-28T14:27:18Z
1      0000000000000001  0000000000000001  639   2026-07-28T14:26:48Z
1      0000000000000002  0000000000000003  224   2026-07-28T14:26:58Z
1      0000000000000004  0000000000000005  240   2026-07-28T14:27:02Z
1      0000000000000006  0000000000000008  266   2026-07-28T14:27:08Z
1      0000000000000009  000000000000000b  289   2026-07-28T14:27:14Z
1      000000000000000c  000000000000000d  310   2026-07-28T14:27:18Z
9      0000000000000001  0000000000000001  639   2026-07-28T14:26:48Z

$ litestream restore -txid 0000000000000005 -o /tmp/r5.db /var/lib/db   # succeeds

$ litestream restore -txid 0000000000000004 -o /tmp/r4.db /var/lib/db
Error: no matching backup files available
```

Each restore needs its own output path. Litestream refuses to write over an
existing non-empty file, and that check runs before the restore plan is
evaluated, so reusing one path reports `cannot restore, output path already
exists and is not empty` instead of the granularity error above.

{{< alert icon="⚠️" text="The <code>no matching backup files available</code> error does not distinguish between a transaction that was never replicated and one that exists but is only reachable at a coarser granularity. Check the <code>ltx</code> listing before concluding that data is missing." >}}

Granularity is finest while L0 files are retained—roughly one endpoint per sync
interval—and coarsens to L1 boundaries once L0 files expire. See
[Restore granularity](/how-it-works#restore-granularity) for the full model and
the settings that keep fine-grained endpoints available longer.

Boundary comparisons differ between the two flags. `-txid` is inclusive: a file
is eligible when its maximum TXID is at or below the requested TXID.
`-timestamp` is exclusive: a file must have been created strictly before the
requested timestamp, so a file created at exactly that instant is skipped.

{{< since version="0.5.19" >}} Timestamp-based restores also verify LTX
contiguity up to the restore target, matching latest restores. If a missing-TXID
gap exists in the replica at or before the requested timestamp, `restore` fails
with a `non-contiguous ltx files` error instead of silently stopping at an
earlier transaction. Compacted files created at or after the target timestamp
can still fill a gap in lower-level files, so normally compacted replicas
restore as before.


## Conditional Restore Behavior

### Using -if-replica-exists

The `-if-replica-exists` flag modifies the restore command's behavior when no
backup files are found. Without this flag, the command will fail with a
non-zero exit code if no matching backups exist. With the flag enabled, the
command succeeds (exit code 0) and logs "no matching backups found" instead.

This flag is particularly useful for:

- **Automation scripts**: Prevent automated restore processes from failing when
  backups don't exist yet
- **Conditional operations**: Create scripts that attempt restoration but
  continue with alternative logic if no backups are available
- **Idempotent deployments**: Build deployment scripts that can safely run
  restore operations without breaking when backups aren't present
- **Testing environments**: Allow test environments to attempt restoration
  without failing if the backup source hasn't been populated

### Exit Code Behavior

The command returns different exit codes based on the presence of backups:

| Scenario | Without flag | With -if-replica-exists |
|----------|-------------|------------------------|
| Backups found and restored | Exit 0 | Exit 0 |
| No backups found | Exit 1 (error) | Exit 0 (success) |
| Other errors | Exit 1 (error) | Exit 1 (error) |

Note that this flag only affects the behavior when `ErrTxNotAvailable` is
returned (no matching backup files). Other errors will still result in a
non-zero exit code.

### Interaction with Other Flags

The `-if-replica-exists` flag works alongside other restore flags:

- **-if-db-not-exists**: Combined with `-if-replica-exists`, you can create
  truly idempotent restore operations that succeed whether the database exists,
  doesn't exist, or has no backups available
- **-timestamp**: {{< since version="0.5.21" >}} When used with point-in-time
  restore, `-if-replica-exists` exits with code 0 (and logs `"no matching backups found"`)
  if the replica has no backups at all. If backups exist in the replica but the
  requested `-timestamp` falls outside the available backup time range, `restore`
  still fails with a `timestamp does not exist` error. When combined with
  `-dry-run`, `-if-replica-exists` does not suppress the error.
- **-exec**: {{< since version="0.5.21" >}} When `-if-replica-exists` or
  `-if-db-not-exists` skips the restore, the `-exec` subprocess is not started
  and `restore` exits with code 0.

### Important Notes

- The flag only suppresses the "no backups found" error; other restore errors
  will still return non-zero exit codes
- When the flag is used and no backups are found, a log message is emitted:
  "no matching backups found"


## Dry Run

{{< since version="0.5.12" >}} The `-dry-run` flag prints the restore plan
without writing any files. This allows you to preview exactly which LTX files
would be fetched and the transaction ID range that would be restored.

The dry run output includes:

- Source database path or replica URL
- Target database path
- Replica type (file, s3, etc.)
- Transaction ID range (min to max)
- List of LTX files with level, size, and timestamp

Dry run is incompatible with follow mode (`-f`) since follow mode has no fixed
end state to preview.

### Human-readable output

```
$ litestream restore -dry-run -o /tmp/my.db s3://mybkt/my.db
Restore plan:
  source: s3://mybkt/my.db
  target: /tmp/my.db
  replica: s3
  txid range: 0000000000000001 - 0000000000000004

Files to fetch:
level  file                                      min_txid          max_txid          size  timestamp
9      0000000000000001-0000000000000004.ltx     0000000000000001  0000000000000004  8192  2026-04-24T12:00:00Z
```

### JSON output

When combined with `-json`, the plan is returned as a JSON object:

```
$ litestream restore -dry-run -json -o /tmp/my.db s3://mybkt/my.db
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


## Force Overwrite

{{< since version="0.5.12" >}} By default, the `restore` command will not
overwrite an existing non-empty database file. This is a safety guard to prevent
accidentally destroying a running database.

If the output database already exists and is not empty, the restore fails with
an error:

```
cannot restore, output path already exists and is not empty: /path/to/db. Use -force to overwrite
```

If any SQLite sidecar file (`-wal`, `-shm`, or `-journal`) exists at the output
path, the restore fails with a sidecar error:

```
cannot restore, SQLite sidecar path already exists: /path/to/db-wal. Use -force to overwrite
```

{{< since version="0.5.19" >}} The sidecar check also runs when the main output
database file does not exist, preventing orphaned `-wal`, `-shm`, or `-journal`
files from being left behind next to a newly restored database.

Use the `-force` flag to explicitly remove any existing output database and
SQLite sidecar files before restoring:

```
$ litestream restore -force -o /tmp/my.db s3://mybkt/my.db
```

The `-if-db-not-exists` flag continues to work as before — it returns exit code
0 if the database already exists, without attempting to overwrite. The `-force`
flag is for cases where you explicitly want to replace an existing database.


## Integrity Check

{{< since version="0.5.10" >}} The `-integrity-check` flag runs a SQLite
integrity check on the restored database after the restore completes. If the
check fails, the restore command returns a non-zero exit code.

| Mode | Description |
|------|-------------|
| `none` | No integrity check is performed. This is the default. |
| `quick` | Runs `PRAGMA quick_check`, which validates the database structure but skips verifying index content and `UNIQUE` constraints. |
| `full` | Runs `PRAGMA integrity_check`, which performs a thorough structural validation of the database. Foreign-key constraints are not checked. |

```
$ litestream restore -integrity-check quick -o /tmp/my.db s3://mybkt/my.db
```

When the `replicate` command automatically restores a missing database from a
replica on startup, it always uses `quick` mode.


## JSON Output

{{< since version="0.5.12" >}} The `-json` flag outputs machine-readable JSON
instead of human-readable text. All log messages are written to stderr so stdout
remains parseable JSON.

After a successful restore, the output is a summary object:

```
$ litestream restore -json -o /tmp/my.db s3://mybkt/my.db
{
  "db_path": "/tmp/my.db",
  "replica": "s3",
  "txid": "0000000000000004",
  "duration_ms": 125,
  "integrity_check": "none"
}
```

| Field | Description |
|-------|-------------|
| `db_path` | Restored database path |
| `replica` | Replica client type used for the restore |
| `txid` | Restored transaction ID, when available |
| `duration_ms` | Restore duration in milliseconds |
| `integrity_check` | Integrity check mode used: `none`, `quick`, or `full` |


## Follow Mode

{{< since version="0.5.9" >}} The `-f` flag enables follow mode, which
continuously polls for new LTX files after the initial restore is complete.
This keeps the restored database up-to-date as new transactions are replicated,
enabling read-only database replicas that stay in sync with the primary.

{{< alert icon="⚠️" text="The restored database must only be opened in <strong>read-only mode</strong> (for example, <code>file:replica.db?mode=ro</code> or <code>PRAGMA query_only = ON</code>). Writing to the database or switching it to <code>WAL</code> mode while follow mode is running will cause conflicts or lock timeouts." >}}

Follow mode runs until stopped with `Ctrl+C` (SIGINT) or until an unrecoverable
error occurs. The polling interval can be adjusted with `-follow-interval`
(default: `1s`), and the maximum time spent waiting for SQLite's exclusive
database lock (the `PENDING` byte followed by the `SHARED` byte range) can be
adjusted with `-follow-lock-timeout` {{< since version="0.5.20" >}} (default:
`5s`; must be a positive duration).

The `-f` flag is incompatible with `-txid` and `-timestamp` because follow mode
is designed to continuously track the latest state rather than restore to a
fixed point.

### Journal Mode and Reader Best Practices

{{< since version="0.5.20" >}} Follow mode publishes the follower database in
`DELETE` journal mode (and normalizes an existing follower database back to
`DELETE` mode on resume). Normal one-shot `litestream restore` without `-f` is
unchanged and preserves `WAL` mode.

To let follow mode acquire brief exclusive locks while applying LTX updates,
configure read-only consumers as follows:

- **Open read-only:** Use a read-only SQLite URI such as
  `file:/path/to/replica.db?mode=ro` (or `PRAGMA query_only = ON`).
- **Keep read transactions short:** Long-running queries hold a `SHARED` lock
  that blocks LTX application until the transaction finishes.
- **Set `busy_timeout`:** Configure a reasonable `busy_timeout` (for example,
  `PRAGMA busy_timeout = 5000;`, or your driver's DSN parameter such as
  `?_pragma=busy_timeout(5000)` for `modernc.org/sqlite` or
  `?_busy_timeout=5000` for `mattn/go-sqlite3`) so readers wait out brief
  exclusive locks during LTX applies instead of failing immediately.
- **Do not switch the follower to `WAL` mode:** SQLite `WAL` connections retain
  `SHARED` locks until closed—even between queries—which prevents follow mode
  from acquiring an exclusive lock and triggers `-follow-lock-timeout` errors.

{{< alert icon="⚠️" text="On Unix systems, SQLite's VFS shares a single process-wide <code>SHARED</code> lock across connections within the same process. Continuously overlapping read transactions in one process can starve exclusive lock acquisition and trigger <code>-follow-lock-timeout</code> even when individual queries are short." >}}

### Running a Subprocess with -exec

{{< since version="0.5.21" >}} The `-exec` flag launches a read-replica
subprocess automatically after the initial restore (or crash-recovery resume)
completes, right before the follow polling loop begins. Passing `-exec` implies
`-f` (follow mode), so you do not need to pass `-f` separately. Because it
implies follow mode, `-exec` cannot be combined with `-txid`, `-timestamp`, or
`-dry-run`.

The command string passed to `-exec` is parsed using shell-style word splitting
(supporting quoted arguments); an empty command returns an error.

#### Subprocess Lifecycle

- **Environment and I/O:** The child process inherits Litestream's environment
  and writes to Litestream's stdout and stderr.
- **Child exit:** When the child process exits, Litestream stops the follow loop
  and exits. If the child exits with a non-zero status (not caused by an
  expected forwarded signal), Litestream propagates the exit error.
- **Follow failure:** If follow mode fails (for example, applying updates fails
  or `-follow-lock-timeout` is exceeded), Litestream cancels the subprocess
  context, waits for the child to exit, and returns the restore error.
- **Skip paths:** If `-if-db-not-exists` skips because the database already
  exists, or `-if-replica-exists` skips because no matching backups are found,
  Litestream exits with code 0 without starting the subprocess.

#### Signal Handling

- **First signal:** OS signals (`SIGINT`, `SIGTERM`) are forwarded directly to
  the child process while follow mode stays active until the child exits
  gracefully. If a signal arrives during the initial restore before the child
  starts, the restore is canceled immediately.
- **Second signal:** A second OS signal triggers a forced shutdown, canceling
  the subprocess context to terminate the child process immediately.
- **Clean signal exit:** If the child exits due to a forwarded signal (or
  `SIGKILL` during forced shutdown), Litestream exits cleanly with code 0.

### Fail-Fast Error Handling and Supervision

{{< since version="0.5.20" >}} Follow mode fails fast and exits with a non-zero
status if applying updates fails or if SQLite's exclusive lock cannot be
acquired within `-follow-lock-timeout`, rather than stalling indefinitely or
logging errors and continuing.

Before exiting on an error, Litestream persists the last fully applied
transaction ID to `<db>-txid` if any LTX files in the batch were applied. Run
`litestream restore -f` under a process supervisor (such as systemd or
Kubernetes) so restarts resume cleanly from `<db>-txid` without re-restoring
from scratch:

```ini
[Service]
ExecStart=/usr/bin/litestream restore -f -follow-lock-timeout 10s -o /var/lib/read-replica.db s3://mybkt/db
Restart=on-failure
RestartSec=2s
```

Note that `Restart=on-failure` will also retry permanent startup errors (such
as a missing `-txid` file or a non-empty `-wal` file), so rely on your
supervisor's start-rate limits or monitor repeated restart failures.

### Crash Recovery

{{< since version="0.5.10" >}} Follow mode writes a `-txid` sidecar file next
to the restored database to enable crash recovery. For example, restoring to
`/tmp/my.db` creates a `/tmp/my.db-txid` file that tracks the last successfully
applied transaction. This follows SQLite's naming convention for associated
files (e.g. `-wal`, `-shm`).

The `-txid` file is written atomically (using a temporary file, fsync, and
rename) after each batch of LTX files is applied. If the follow mode process
crashes or is terminated unexpectedly, it can resume from the saved TXID on
restart without requiring a full re-restore.

When follow mode starts and detects both an existing database file and its
corresponding `-txid` file, it reads the saved TXID and resumes replication
from that point. This avoids re-downloading and re-applying the entire database
history.

{{< since version="0.5.20" >}} On startup, follow mode also checks for a
non-empty `<db>-wal` file beside the follower database and refuses to start if
one exists. A non-empty WAL file indicates that something wrote to the follower
or that it was previously promoted to `WAL` mode at the same path, so its frames
may have diverged from `<db>-txid`.

{{< alert icon="⚠️" text="If the database file exists but the <code>-txid</code> file is missing, follow mode cannot determine where to resume safely and will return an error. Delete the database file and run a fresh restore." >}}

| Scenario | Behavior |
|----------|----------|
| Database exists, `-txid` file missing | Error: delete the database and re-restore |
| Non-empty `<db>-wal` file exists {{< since version="0.5.20" >}} | Error: follower WAL may diverge from saved TXID; delete the database, `-wal`/`-shm`, and `-txid` files to re-restore |
| Saved TXID is older than earliest snapshot | Error: retention has pruned required history |
| Saved TXID is ahead of latest snapshot | Error: delete the database and `-txid` file to re-restore |

If the saved TXID is behind the earliest available snapshot (because retention
policies have pruned older data), follow mode returns a clear error instead of
silently stalling. Delete the database file and the `-txid` file and run a
fresh restore to recover.


## Examples

### Database restore

Restore the latest replica for the `/var/lib/db` database to its original
location:

```
$ litestream restore /var/lib/db
```

### Restore with config from standard input

{{< since version="0.5.19" >}} Pipe YAML configuration from standard input using
`-config -`:

```
$ cat /path/to/litestream.yml | litestream restore -config - /var/lib/db
```

### Replica URL restore

Restore from an S3 replica URL to `/tmp/my.db`:

```
$ litestream restore -o /tmp/my.db s3://mybkt.litestream.io/my.db
```

### Restore to new path

Restores the `/var/lib/db` database to `/tmp/db` instead of its original location:

```
$ litestream restore -o /tmp/db /var/lib/db
```

### Point-in-time restore


Restore the `/var/lib/db` database to a specific point-in-time:

```
$ litestream restore -timestamp 2020-01-01T00:00:00Z /var/lib/db
```

### Follow mode

Continuously restore new data from an S3 replica to maintain a read-only
replica:

```
$ litestream restore -f -o /tmp/read-replica.db s3://mybkt/db
```

### Follow mode with custom interval and lock timeout

Use a longer polling interval to reduce replica checks, or adjust
`-follow-lock-timeout` {{< since version="0.5.20" >}} to control how long follow
mode waits for active readers to release SQLite locks before exiting:

```
$ litestream restore -f -follow-interval 5s -follow-lock-timeout 10s -o /tmp/read-replica.db s3://mybkt/db
```

### Follow mode with -exec

{{< since version="0.5.21" >}} Restore a read-only replica, launch a subprocess
once the initial restore completes, and keep the database up to date in follow
mode (`-exec` implies `-f`):

```
$ litestream restore -exec "my-app --readonly" -o /tmp/read-replica.db s3://mybkt/db
```

### Dry run

Preview the restore plan without writing any files:

```
$ litestream restore -dry-run -o /tmp/my.db s3://mybkt/my.db
```

### Dry run with JSON output

Get the restore plan as JSON for scripting:

```
$ litestream restore -dry-run -json -o /tmp/my.db s3://mybkt/my.db
```

### Force overwrite

Replace an existing database file:

```
$ litestream restore -force -o /tmp/my.db s3://mybkt/my.db
```

### Restore with JSON summary

Get a machine-readable summary after restore:

```
$ litestream restore -json -o /tmp/my.db s3://mybkt/my.db
```

### Conditional restore in automation

Use `-if-replica-exists` to allow restore operations to succeed even when no
backups are available:

```
$ litestream restore -if-replica-exists /var/lib/db
```

If backups exist, the database is restored. If no backups are found, the
command exits successfully (exit code 0) with a log message.

### Idempotent deployment script

Combine `-if-db-not-exists` and `-if-replica-exists` for fully idempotent
restore operations:

```
$ litestream restore -if-db-not-exists -if-replica-exists /var/lib/db
```

This command will succeed in these scenarios:

- Database exists: exits successfully without overwriting
- Database doesn't exist, backups available: restores the database
- Database doesn't exist, no backups: exits successfully without error

Note: Other errors (network failures, permission issues, corruption, etc.) will
still cause the command to fail with a non-zero exit code.

### Shell script with error handling

Example script that attempts restoration with fallback logic:

```sh
#!/bin/bash
set -e

# Attempt to restore from backup
if litestream restore -if-replica-exists -o /var/lib/app.db s3://mybkt/app.db; then
  echo "Restore completed or no backups found"

  # Check if database exists after restore attempt
  if [ ! -f /var/lib/app.db ]; then
    echo "No backups available, initializing new database"
    # Initialize new database
    sqlite3 /var/lib/app.db < schema.sql
  fi
else
  echo "Restore failed with error"
  exit 1
fi

# Start application
./start-app.sh
```

### Automation with explicit error checking

Script that distinguishes between "no backups" and actual errors:

```sh
#!/bin/bash

# Attempt restore without the flag to detect actual errors
if litestream restore /var/lib/db 2>&1 | grep -q "no matching backup files"; then
  echo "No backups found, proceeding with empty database"
  # Initialize database or take alternative action
elif [ $? -eq 0 ]; then
  echo "Database restored successfully"
else
  echo "Restore failed with error"
  exit 1
fi
```

Alternatively, use the flag for simpler logic:

```sh
#!/bin/bash
set -e

# With -if-replica-exists, this succeeds when no backups are found
# (but other errors like network failures will still cause it to fail)
litestream restore -if-replica-exists /var/lib/db

# Check if we got a database or need to initialize
if [ -f /var/lib/db ]; then
  echo "Database restored from backup"
else
  echo "No backups found, initializing new database"
  # Initialize database
fi
```


## Format Detection

{{< since version="0.5.7" >}} The `restore` command automatically detects whether
backups are in v0.3.x format or LTX format and restores from whichever has the
best available data. This works transparently for both file and S3 backends.

| Scenario | Behavior |
|----------|----------|
| With `-timestamp` | Uses format with best snapshot before timestamp |
| Without `-timestamp` | Uses format with most recent backup overall |
| Only v0.3.x exists | Uses v0.3.x restore |
| Only LTX exists | Uses LTX restore |
| Both exist, v0.3.x newer | Uses v0.3.x restore |
| Both exist, LTX newer | Uses LTX restore |

The `-timestamp` flag works across both formats, selecting the format that
has the closest snapshot before the requested time.

This eliminates the need for manual format handling when migrating from v0.3.x
to v0.5.x — simply run `litestream restore` and it will use the best available
backup regardless of format.


## See Also

- [JSON Output Reference](/reference/json-output#restore--json) — Schema for `-json` output
- [Configuration Reference](/reference/config) — Complete configuration options
- [Troubleshooting](/docs/troubleshooting) — Recovery and restore issues
- [Getting Started](/getting-started) — Tutorial including restore examples

