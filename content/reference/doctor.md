---
title : "Command: doctor"
date: 2026-12-14T00:00:00Z
layout: docs
menu:
  docs:
    parent: "reference"
weight: 515
---

{{< since version="0.5.21" >}} The `doctor` command inspects a Litestream
configuration file for S3 region configuration risks, unrecognized or duplicate
YAML keys, and legacy `LITESTREAM_*` credential environment variables. With
`-check-s3`, it also queries S3 live to verify bucket regions and list access.
With `-fix`, it can atomically pin discovered regions directly in your
configuration file.


## Usage

```
litestream doctor [arguments]
```


## Arguments

```
-config PATH
    Specifies the configuration file. Use "-" to read from standard input.
    Defaults to /etc/litestream.yml

-check-s3
    Query S3 GetBucketLocation and ListObjectsV2 (MaxKeys=1) to verify
    actual bucket regions, credentials, and regional access.

-fix
    Pin discovered regions directly in the configuration file (implies
    -check-s3). Preserves existing YAML comments and unrelated environment
    variable placeholders; refuses multi-document files, symlinks, YAML
    aliases/merges, and templated region values.

-json
    Output raw JSON instead of human-readable text.

-no-expand-env
    Disables environment variable expansion in configuration file.
```


## Checks Performed

### YAML Configuration Keys

`doctor` validates the configuration file with strict YAML decoding (respecting
`-no-expand-env`) and reports any unrecognized keys (such as typos like `regin:`
or `sync_interval:`) or duplicate mapping keys as `warn` findings with line
numbers.

It also validates each database's replica structure and reports `error` findings
for missing or empty replicas, specifying both `replica` and deprecated
`replicas`, configuring more than one replica per database, or malformed replica
URLs.

### S3 Region Diagnosis

For every configured S3 replica, `doctor` resolves the effective region and its
source (`region_source`):

| Source | Description | Default Status |
|--------|-------------|----------------|
| `replica` | Explicit `region:` set on the replica | `ok` |
| `global` | Inherited top-level `region:` in the config file | `ok` (`warn` if it overrides a different `?region=` in the replica URL) |
| `url` | Region parsed from the replica URL host or `?region=` query parameter | `ok` |
| `custom-endpoint-default` | Custom `endpoint:` with no explicit region (defaults to `us-east-1`) | `ok` |
| `AWS_REGION` | Ambient `AWS_REGION` environment variable | `warn` |
| `AWS_DEFAULT_REGION` | Ambient `AWS_DEFAULT_REGION` environment variable | `warn` |
| `aws-profile:<name>` | Region loaded from an AWS shared config profile (for example, `aws-profile:default`) | `warn` |
| `bucket-discovery` | No region configured; relies on `GetBucketLocation` at runtime | `warn` |

Non-S3 replicas (such as `file`, `gs`, `abs`, `sftp`, `nats`, or `webdav`) are
reported as `ok` (`non-S3 replica`).

### Legacy Credential Environment Variables

`doctor` warns when legacy `LITESTREAM_ACCESS_KEY_ID` or
`LITESTREAM_SECRET_ACCESS_KEY` environment variables are set in the process
environment or referenced via `$VAR` / `${VAR}` placeholders in the
configuration file (when environment expansion is enabled). Only variable names
are printed; secret values are never logged or exposed.

When standard `AWS_ACCESS_KEY_ID` or `AWS_SECRET_ACCESS_KEY` variables are also
set, `doctor` notes that `AWS_*` variables take precedence for startup fallback
(or that complete explicit credential pairs in the config file take precedence
over the AWS SDK environment chain).

### Live S3 Checks (`-check-s3`)

When `-check-s3` is enabled, `doctor` performs live checks against AWS S3 for
each standard AWS S3 replica:

1. **Bucket region lookup** — Calls `GetBucketLocation` (falling back to
   `HeadBucket`'s `X-Amz-Bucket-Region` header when needed) and flags a
   cross-region mismatch as an `error` if the effective region differs from the
   actual bucket region.
2. **Bucket list access** — Runs a lightweight `ListObjectsV2` request
   (`MaxKeys=1`, scoped to the replica's `<path>/` prefix) and reports
   `list_access` as `ok`, `error`, or `skipped`.

If `GetBucketLocation` is denied (for example, by an AWS Service Control Policy)
but the replica region is pinned and `ListObjectsV2` succeeds in that region,
`doctor` reports `status` as `ok` and `list_access` as `ok`. If the replica is
unpinned (`bucket-discovery`) and `GetBucketLocation` is denied, `doctor` flags
an `error` because runtime region discovery would fail.

Live S3 network requests are skipped (`list_access: skipped`) for:

- Custom S3-compatible endpoints (`endpoint:` set)
- S3 Access Point and Multi-Region Access Point (MRAP) ARNs (regional Access
  Point ARNs still validate the configured region against the ARN's embedded
  region)
- S3 Express One Zone directory buckets (`--x-s3`)

### Pinning Regions with `-fix`

Passing `-fix` implies `-check-s3` and writes discovered explicit `region:`
entries directly into the configuration file for unpinned or mismatched AWS S3
replicas.

- Before modifying the file, `doctor` verifies `ListObjectsV2` access in each
  target region and aborts without writing if any replica has an unfixable
  error.
- Updates are applied via `yaml.v3` AST byte-span edits so existing comments,
  key order, formatting, and unrelated `$ENV_VAR` placeholders remain intact.
- After rewriting in memory, `doctor` re-parses the configuration to verify that
  no unrelated fields changed, then writes the file atomically (temporary file,
  `fsync`, and rename) while preserving file permissions and ownership.
- `-fix` refuses to modify `-config -` (stdin), symlinks, non-regular files,
  multi-document YAML files, YAML anchors/aliases/merge keys (`<<`), duplicate
  keys, or templated `region:` values containing `$`.


## Output

### Table Output

By default, `doctor` prints aligned human-readable tables.

If there are general configuration or environment warnings (unrecognized or
duplicate YAML keys, or legacy `LITESTREAM_*` credential variables), they appear
first in a separate table:

| Column | Description |
|--------|-------------|
| `status` | Finding severity: `OK`, `WARN`, or `ERROR` |
| `scope` | `(config)` for YAML key or config reference findings, or `(env)` for process environment findings |
| `notes` | Diagnostic message and suggested remediation |

Replica findings appear in the main table:

| Column | Description |
|--------|-------------|
| `status` | Finding severity: `OK`, `WARN`, or `ERROR` |
| `path` | Database `path` (or `dir` for directory replication) |
| `bucket` | S3 bucket name (blank for non-S3 replicas) |
| `region` | Effective region resolved for the replica |
| `source` | Where the effective region came from (`replica`, `global`, `url`, `custom-endpoint-default`, `AWS_REGION`, `AWS_DEFAULT_REGION`, `aws-profile:<name>`, or `bucket-discovery`) |
| `bucket_region` | Actual bucket region discovered via S3 (populated under `-check-s3`) |
| `list_access` | `ListObjectsV2` check result: `ok`, `error`, or `skipped` (column shown only when `-check-s3` is used) |
| `notes` | Diagnostic message and suggested remediation |

### JSON Output

With `-json`, `doctor` writes a JSON object containing `config_path`,
`findings`, and (when `-fix` updated the file) `fixed`:

| Field | Type | Description |
|-------|------|-------------|
| `config_path` | string | Resolved configuration file path (or `-` for stdin) |
| `findings` | array | List of finding objects (`[]` when empty) |
| `fixed` | boolean | `true` when `-fix` updated the configuration file; omitted otherwise |

See the [JSON Output Reference](/reference/json-output#doctor--json) for the
complete finding object schema.


## Exit Codes

| Exit Code | Meaning |
|-----------|---------|
| `0` | No `error` findings (warnings alone exit `0`) |
| Non-zero | One or more `error` findings, `-fix` aborted/failed, invalid CLI arguments, or unreadable/invalid config file |


## Examples

### Inspect a configuration file offline

Run static checks without making network requests to S3:

```bash
litestream doctor -config /etc/litestream.yml
```

Example output for an unpinned S3 replica with an unrecognized YAML key:

```text
status  scope     notes
WARN    (config)  unrecognized YAML key "regin" (line 5) — remove or fix the unrecognized YAML key

status  path          bucket    region  source            bucket_region  notes
WARN    /var/lib/db   mybucket          bucket-discovery                 S3 region not pinned; relies on GetBucketLocation — run 'litestream doctor -config /etc/litestream.yml -fix' or set 'region:' on the replica
```

### Verify bucket regions and S3 list access

Query S3 to verify the actual bucket region and confirm `ListObjectsV2` access:

```bash
litestream doctor -config /etc/litestream.yml -check-s3
```

### Pin discovered regions in place

Automatically write discovered `region:` values into your configuration file:

```bash
litestream doctor -config /etc/litestream.yml -fix
```

### Output JSON for CI or automation

```bash
litestream doctor -config /etc/litestream.yml -json
```

```json
{
  "config_path": "/etc/litestream.yml",
  "findings": [
    {
      "db_path": "/var/lib/db",
      "replica_type": "s3",
      "bucket": "mybucket",
      "status": "ok",
      "effective_region": "us-west-2",
      "region_source": "replica"
    }
  ]
}
```

### Read config from standard input

Pipe YAML configuration from standard input using `-config -` (not supported
with `-fix`):

```bash
cat /etc/litestream.yml | litestream doctor -config -
```


## See Also

- [JSON Output Reference](/reference/json-output#doctor--json) — Complete schema for `doctor -json` output
- [Command: databases](/reference/databases) — List databases specified in the config file
- [Command: status](/reference/status) — Report local replication status
- [Configuration Reference](/reference/config) — Complete configuration options
- [Troubleshooting](/docs/troubleshooting) — Diagnosing common configuration and replication issues
