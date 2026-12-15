---
title : "Prometheus Metrics"
date: 2021-02-01T00:00:00Z
layout: docs
menu:
  docs:
    parent: "reference"
weight: 506
---

Litestream exposes metrics in [Prometheus](https://prometheus.io/) format for
monitoring replication health and performance. Metrics are disabled by default
and require enabling the HTTP server.

## Enabling Metrics

Add an `addr` field to your configuration file to enable the metrics endpoint:

```yaml
addr: ":9090"
```

Metrics will be available at `http://localhost:9090/metrics`.


## Database Metrics

These metrics track the state and operations of each replicated database. All
database metrics include a `db` label containing the absolute path to the
database file.

### litestream_db_size

**Type:** Gauge

The current size of the database file in bytes.

```
litestream_db_size{db="/var/lib/myapp.db"} 4194304
```


### litestream_wal_size

**Type:** Gauge

The current size of the WAL (Write-Ahead Log) file in bytes.

```
litestream_wal_size{db="/var/lib/myapp.db"} 32768
```


### litestream_total_wal_bytes

**Type:** Counter

Total number of bytes written to the shadow WAL since Litestream started. This
metric is cumulative and only increases.

```
litestream_total_wal_bytes{db="/var/lib/myapp.db"} 1048576
```


### litestream_txid

**Type:** Gauge

The current transaction ID (TXID) of the database, as recorded at the end of
Litestream's most recent sync. A TXID identifies one L0 LTX file, which covers
everything committed to the WAL since the previous sync and may span many SQLite
transactions. This gauge does not count transactions, and you cannot derive a
transaction count from it.

The value is a position rather than a running total. It stays at zero until the
first sync after startup, even when the replica already holds LTX files.

```
litestream_txid{db="/var/lib/myapp.db"} 42
```


### litestream_sync_count

**Type:** Counter

Number of sync operations performed. A sync operation copies WAL frames to the
shadow WAL for replication.

```
litestream_sync_count{db="/var/lib/myapp.db"} 150
```


### litestream_sync_error_count

**Type:** Counter

Number of errors that have occurred during sync, including database
initialization failures. Monitor this metric for replication health—any
non-zero growth indicates issues with the sync process.

```
litestream_sync_error_count{db="/var/lib/myapp.db"} 0
```


### litestream_sync_seconds

**Type:** Counter

Cumulative time spent syncing shadow WAL, in seconds. Divide by `litestream_sync_count`
to get average sync duration.

```
litestream_sync_seconds{db="/var/lib/myapp.db"} 0.523
```


### litestream_disk_full

**Type:** Gauge

{{< since version="0.5.15" >}}

Whether replication is paused because the local disk is full. Set to `1` when a
sync fails with a disk-full error while staging an LTX file, and reset to `0` on
the next sync that completes without a disk-full error. Use this as an alerting
target for the disk-full staging wedge.

```
litestream_disk_full{db="/var/lib/myapp.db"} 0
```


### litestream_checkpoint_count

**Type:** Counter
**Labels:** `db`, `mode`

Number of checkpoint operations performed. The `mode` label indicates the
checkpoint type: `PASSIVE`, `RESTART`, or `TRUNCATE`.

```
litestream_checkpoint_count{db="/var/lib/myapp.db",mode="PASSIVE"} 60
litestream_checkpoint_count{db="/var/lib/myapp.db",mode="TRUNCATE"} 1
```


### litestream_checkpoint_error_count

**Type:** Counter
**Labels:** `db`, `mode`

Number of checkpoint errors that have occurred, grouped by checkpoint mode.

```
litestream_checkpoint_error_count{db="/var/lib/myapp.db",mode="PASSIVE"} 0
litestream_checkpoint_error_count{db="/var/lib/myapp.db",mode="TRUNCATE"} 0
```


### litestream_checkpoint_seconds

**Type:** Counter
**Labels:** `db`, `mode`

Cumulative time spent checkpointing, in seconds, grouped by checkpoint mode.

```
litestream_checkpoint_seconds{db="/var/lib/myapp.db",mode="PASSIVE"} 1.234
```


### litestream_compaction_verify_error_count

**Type:** Counter

Number of post-compaction verification failures. Litestream verifies data
integrity after compacting LTX files—any non-zero growth indicates a
verification failure that should be investigated.

```
litestream_compaction_verify_error_count{db="/var/lib/myapp.db"} 0
```


### litestream_ltx_files

**Type:** Gauge

{{< since version="0.5.21" >}}

Total number of LTX files in the local metadata directory across all compaction
levels. Updated immediately after each sync that writes WAL frames, and at most
once every 15 seconds during idle monitor ticks so deletions from background
retention are reflected without scanning on every tick. The series is removed
when the database is closed.

```
litestream_ltx_files{db="/var/lib/myapp.db"} 4
```


### litestream_ltx_bytes

**Type:** Gauge

{{< since version="0.5.21" >}}

Total size of LTX files in the local metadata directory across all compaction
levels, in bytes. Updated alongside `litestream_ltx_files` after each sync and
at most once every 15 seconds while idle. Use this metric to monitor local
metadata disk usage alongside `litestream_db_size` and `litestream_wal_size`.
The series is removed when the database is closed.

```
litestream_ltx_bytes{db="/var/lib/myapp.db"} 16384
```


### litestream_l0_retention_files_total

**Type:** Gauge
**Labels:** `db`, `status`

Number of L0 (level zero) LTX files observed during retention enforcement,
grouped by status. The `status` label is one of:

- `eligible`: files eligible for deletion because they have been compacted
  into L1 and are older than the retention window
- `not_compacted`: files retained because they have not yet been compacted
  into L1
- `too_recent`: files retained because they are newer than the retention
  window

Unlike other database metrics, the `db` label contains the database filename
rather than the absolute path.

```
litestream_l0_retention_files_total{db="myapp.db",status="eligible"} 3
litestream_l0_retention_files_total{db="myapp.db",status="not_compacted"} 1
litestream_l0_retention_files_total{db="myapp.db",status="too_recent"} 2
```


## Replica Metrics

These metrics track operations performed against replicas (S3, GCS, Azure, etc.).

### litestream_replica_operation_total

**Type:** Counter
**Labels:** `replica_type`, `operation`

The number of replica operations performed. The `replica_type` label indicates
the storage backend (e.g., `s3`, `gs`, `abs`, `file`). The `operation` label
indicates the operation type: `PUT`, `GET`, `DELETE`, or `LIST`.

```
litestream_replica_operation_total{replica_type="s3",operation="PUT"} 100
litestream_replica_operation_total{replica_type="s3",operation="GET"} 25
litestream_replica_operation_total{replica_type="s3",operation="DELETE"} 10
```


### litestream_replica_operation_bytes

**Type:** Counter
**Labels:** `replica_type`, `operation`

The number of bytes transferred by replica operations.

```
litestream_replica_operation_bytes{replica_type="s3",operation="PUT"} 52428800
litestream_replica_operation_bytes{replica_type="s3",operation="GET"} 4194304
```


### litestream_replica_operation_duration_seconds

**Type:** Histogram
**Labels:** `replica_type`, `operation`

Duration of replica operations, in seconds. As a histogram, this metric
exposes `_bucket`, `_sum`, and `_count` series.

```
litestream_replica_operation_duration_seconds_bucket{replica_type="s3",operation="DELETE",le="0.5"} 8
litestream_replica_operation_duration_seconds_sum{replica_type="s3",operation="DELETE"} 1.25
litestream_replica_operation_duration_seconds_count{replica_type="s3",operation="DELETE"} 10
```


### litestream_replica_operation_errors_total

**Type:** Counter
**Labels:** `replica_type`, `operation`, `code`

Number of replica operation errors. The `code` label contains the error code
returned by the storage provider.

```
litestream_replica_operation_errors_total{replica_type="s3",operation="DELETE",code="AccessDenied"} 1
```


## Validation Metrics

These metrics expose the results of background
[replica validation]({{< ref "config#validation" >}}), which checks LTX files
for sort order and contiguity when `validation.interval` is configured. All
validation metrics include a `db` label containing the absolute path to the
database file and a `level` label containing the compaction level number (L0
plus each configured compaction level; `0`–`3` by default). Snapshot level 9 is
excluded from validation. Validation series are not exported until the first
check runs, one `validation.interval` after startup.

### litestream_validation_checks_total

**Type:** Counter
**Labels:** `db`, `level`, `result`

{{< since version="0.5.18" >}}

Number of replica validation checks performed, grouped by result. A `result`
series appears the first time that outcome occurs. The `result` label is one of:

- `success`: validation passed with no integrity errors
- `invalid`: validation completed and found one or more LTX integrity errors
  (gaps, overlaps, or unsorted files)
- `error`: validation failed to run (for example, a storage backend error while
  listing LTX files). An `error` stops the current validation run, so later
  levels and databases are not checked until the next interval; their gauges
  keep their last value.

```
litestream_validation_checks_total{db="/var/lib/myapp.db",level="0",result="success"} 12
litestream_validation_checks_total{db="/var/lib/myapp.db",level="0",result="invalid"} 1
```


### litestream_last_validation_success

**Type:** Gauge
**Labels:** `db`, `level`

{{< since version="0.5.18" >}}

Whether the last replica validation check succeeded (`1`) or failed (`0`). A
check fails when it reports LTX integrity errors (`invalid`) or cannot complete
(`error`). The series appears after the first check runs, one
`validation.interval` after startup.

```
litestream_last_validation_success{db="/var/lib/myapp.db",level="0"} 1
litestream_last_validation_success{db="/var/lib/myapp.db",level="1"} 1
```


### litestream_last_validation_success_timestamp_seconds

**Type:** Gauge
**Labels:** `db`, `level`

{{< since version="0.5.18" >}}

Unix time (in seconds) of the last successful replica validation check. The
series appears after the first check runs, one `validation.interval` after
startup, and is `0` if no check has succeeded since it appeared.

```
litestream_last_validation_success_timestamp_seconds{db="/var/lib/myapp.db",level="0"} 1.7400000001234567e+09
```


## Example Prometheus Queries

### Replication Lag

Calculate the average sync duration over the last 5 minutes:

```promql
rate(litestream_sync_seconds[5m]) / rate(litestream_sync_count[5m])
```

### Sync Error Rate

Calculate the sync error rate:

```promql
rate(litestream_sync_error_count[5m])
```

### Data Transfer Rate

Calculate bytes uploaded to S3 per second:

```promql
rate(litestream_replica_operation_bytes{operation="PUT"}[5m])
```

### Database Growth

Track database size growth:

```promql
litestream_db_size
```

### Local LTX Metadata Usage

Track total local LTX metadata storage in bytes across all replicated databases:

```promql
sum(litestream_ltx_bytes)
```

### Time Since Last Successful Validation

Track seconds elapsed since the last successful validation check for each
database and compaction level (after at least one check has succeeded):

```promql
time() - (litestream_last_validation_success_timestamp_seconds > 0)
```


## Alerting Examples

Example Prometheus alerting rules:

```yaml
groups:
  - name: litestream
    rules:
      - alert: LitestreamSyncErrors
        expr: increase(litestream_sync_error_count[5m]) > 0
        for: 1m
        labels:
          severity: warning
        annotations:
          summary: "Litestream sync errors detected"
          description: "Database {{ $labels.db }} has sync errors"

      - alert: LitestreamReplicationStopped
        expr: increase(litestream_sync_count[10m]) == 0
        for: 5m
        labels:
          severity: critical
        annotations:
          summary: "Litestream replication appears stopped"
          description: "No sync operations for database {{ $labels.db }}"

      - alert: LitestreamValidationFailed
        expr: litestream_last_validation_success == 0
        for: 5m
        labels:
          severity: critical
        annotations:
          summary: "Litestream replica validation failed"
          description: "Replica validation failed for database {{ $labels.db }} at level {{ $labels.level }}"

      - alert: LitestreamValidationStale
        # Adjust 7200s to 2x your validation.interval (for example, 1h).
        expr: time() - litestream_last_validation_success_timestamp_seconds > 7200
        for: 5m
        labels:
          severity: warning
        annotations:
          summary: "Litestream replica validation is stale"
          description: "No successful validation for database {{ $labels.db }} at level {{ $labels.level }} within 2x the validation interval"

      - alert: LitestreamValidationMissing
        expr: absent(litestream_last_validation_success)
        # Set higher than validation.interval so startup does not trigger it.
        for: 70m
        labels:
          severity: warning
        annotations:
          summary: "Litestream replica validation metrics absent"
          description: "No replica validation checks have reported yet"
```


## Grafana Dashboard

A basic Grafana dashboard can visualize these metrics. Key panels to include:

- Database size over time (`litestream_db_size`)
- Sync operations per second (`rate(litestream_sync_count[1m])`)
- Sync error rate (`rate(litestream_sync_error_count[1m])`)
- Replica bytes transferred (`rate(litestream_replica_operation_bytes[1m])`)
- Local LTX file count and bytes (`litestream_ltx_files`, `litestream_ltx_bytes`)
- WAL size (`litestream_wal_size`)
