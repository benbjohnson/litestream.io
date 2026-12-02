---
title: "Global Replica Defaults"
date: 2025-12-03T00:00:00Z
layout: docs
menu:
  docs:
    parent: "replica-guides"
weight: 350
---

{{< since version="0.5.3" >}} Global replica defaults eliminate configuration
duplication by allowing you to set default settings at the top level of your
configuration file. These defaults are automatically inherited by all replicas
while still allowing per-replica overrides.

## Overview

When managing multiple databases with Litestream, you often need the same
credentials, regions, and timing settings across all replicas. Previously, this
required duplicating settings for each database entry. Global defaults solve
this by letting you define shared settings once.

### Before: Verbose configuration with duplication

```yaml
dbs:
  - path: /db1.sqlite
    replica:
      type: s3
      access-key-id: AKIAxxxxxxxxxxxxxxxx
      secret-access-key: xxxxxxxxxxxxxxxxxxxxxxxxxxxxxx/xxxxxxxxx
      region: us-west-2
      endpoint: custom.endpoint.com
      bucket: bucket1

  - path: /db2.sqlite
    replica:
      type: s3
      access-key-id: AKIAxxxxxxxxxxxxxxxx      # duplicated
      secret-access-key: xxxxxxxxxxxxxxxxxxxxxxxxxxxxxx/xxxxxxxxx   # duplicated
      region: us-west-2           # duplicated
      endpoint: custom.endpoint.com # duplicated
      bucket: bucket2
```

### After: Clean configuration with global defaults

```yaml
# Global defaults inherited by all replicas
access-key-id: AKIAxxxxxxxxxxxxxxxx
secret-access-key: xxxxxxxxxxxxxxxxxxxxxxxxxxxxxx/xxxxxxxxx
region: us-west-2
endpoint: custom.endpoint.com

dbs:
  - path: /db1.sqlite
    replica:
      type: s3
      bucket: bucket1

  - path: /db2.sqlite
    replica:
      type: s3
      bucket: bucket2
```

## Supported Global Settings

Global defaults support settings across all replica types. Settings are applied
to replicas where they are relevant.

### Timing Settings

These settings apply to all replica types:

| Setting | Description | Default |
|---------|-------------|---------|
| `sync-interval` | How often to push frames to replica | `1s` |
| `validation-interval` | How often to validate replica integrity | disabled |
| `max-sync-ltx-files` | Maximum L0 LTX files uploaded per background monitor sync run (`0` uploads all pending files in one run) | `256` |

{{< since version="0.5.15" >}} `max-sync-ltx-files` is inherited by every replica unless a replica sets
its own value. The cap applies only to the periodic monitor loop; a manual
`litestream sync` and the final sync on shutdown always upload all pending
files. See the [Configuration Reference](/reference/config#replica-settings)
for details.

Note: Snapshot and retention settings (`snapshot.interval`, `snapshot.retention`)
are configured separately at the top level under the `snapshot:` section. Since
v0.5.12 you can also set `snapshot.interval`/`snapshot.retention` on an individual
database, but those values are promoted to the global snapshot configuration
rather than applied per-database — the effective snapshot schedule is always
global. See the [Configuration Reference](/reference/config#per-database-snapshot-settings)
for the promotion and conflict rules.

### S3 and S3-Compatible Settings

These settings apply to S3, Backblaze B2, DigitalOcean Spaces, and other
S3-compatible services:

| Setting | Description |
|---------|-------------|
| `access-key-id` | AWS access key or equivalent |
| `secret-access-key` | AWS secret key or equivalent |
| `region` | Bucket region |
| `endpoint` | Custom endpoint URL for S3-compatible services |
| `bucket` | Default bucket name |
| `force-path-style` | Use path-style URLs instead of virtual-hosted |
| `skip-verify` | Disable TLS verification |
| `ca-file` | {{< since version="0.5.19" >}} Path to PEM-encoded CA certificate bundle |

### Azure Blob Storage Settings

| Setting | Description |
|---------|-------------|
| `account-name` | Azure storage account name |
| `account-key` | Azure storage account key |

### SFTP Settings

| Setting | Description |
|---------|-------------|
| `host` | SFTP server hostname and port |
| `user` | Username for authentication |
| `password` | Password for authentication |
| `key-path` | Path to SSH private key file |
| `concurrent-writes` | Boolean toggle enabling concurrent writes (default: `true`) |

### NATS JetStream Settings

| Setting | Description |
|---------|-------------|
| `jwt` | JWT token for NATS 2.0 authentication |
| `seed` | Seed for NATS 2.0 authentication |
| `creds` | Path to NATS credentials file |
| `nkey` | NKey for signature-based authentication |
| `username` | Username for basic authentication |
| `password` | Password for basic authentication |
| `token` | Token for simple authentication |
| `root-cas` | List of CA certificate file paths (auto-enables TLS) |
| `client-cert` | Client certificate for mutual TLS (auto-enables TLS) |
| `client-key` | Client private key for mutual TLS |
| `max-reconnects` | Maximum reconnection attempts |
| `reconnect-wait` | Wait time between reconnection attempts |
| `timeout` | Connection timeout |

## Override Behavior

Individual replicas can override any global default. Per-replica settings always
take precedence over global defaults.

```yaml
# Global defaults
region: us-west-2
sync-interval: 30s

dbs:
  # This replica uses all global defaults
  - path: /db1.sqlite
    replica:
      type: s3
      bucket: bucket1

  # This replica overrides region but keeps other defaults
  - path: /db2.sqlite
    replica:
      type: s3
      bucket: bucket2
      region: us-east-1  # Overrides global region

  # This replica overrides multiple settings
  - path: /db3.sqlite
    replica:
      type: s3
      bucket: bucket3
      region: eu-west-1
      sync-interval: 1s  # More frequent sync
```

## Multi-Replica-Type Configuration

Global defaults work seamlessly when you have databases replicating to different
storage backends. Each replica type uses the global settings relevant to it.

```yaml
# Global settings apply to appropriate replica types
access-key-id: AKIAxxxxxxxxxxxxxxxx       # Used by S3 replicas
secret-access-key: xxxxxxxxxxxxxxxxxxxxxxxxxxxxxx/xxxxxxxxx
account-name: myazureaccount              # Used by ABS replicas
account-key: ${AZURE_ACCOUNT_KEY}
host: backup.example.com:22               # Used by SFTP replicas
user: backupuser
sync-interval: 1m                         # Used by all replicas

dbs:
  # S3 replica uses access-key-id, secret-access-key, sync-interval
  - path: /app1.sqlite
    replica:
      type: s3
      bucket: s3-backups

  # ABS replica uses account-name, account-key, sync-interval
  - path: /app2.sqlite
    replica:
      type: abs
      bucket: azure-container

  # SFTP replica uses host, user, sync-interval
  - path: /app3.sqlite
    replica:
      type: sftp
      path: /backup/app3
      key-path: /etc/litestream/sftp_key
```

## Common Use Cases

### Multi-Tenant Deployments

For applications managing multiple tenant databases with shared infrastructure:

```yaml
access-key-id: ${AWS_ACCESS_KEY_ID}
secret-access-key: ${AWS_SECRET_ACCESS_KEY}
region: us-west-2
sync-interval: 10s

dbs:
  - path: /data/tenant1.db
    replica:
      type: s3
      bucket: backups
      path: tenant1

  - path: /data/tenant2.db
    replica:
      type: s3
      bucket: backups
      path: tenant2

  - path: /data/tenant3.db
    replica:
      type: s3
      bucket: backups
      path: tenant3
```

### Development and Production Environments

Use environment variables with global defaults for environment-specific
configuration:

```yaml
access-key-id: ${LITESTREAM_ACCESS_KEY_ID}
secret-access-key: ${LITESTREAM_SECRET_ACCESS_KEY}
region: ${LITESTREAM_REGION}
endpoint: ${LITESTREAM_ENDPOINT}  # Empty in production, set for local MinIO

dbs:
  - path: /var/lib/app.db
    replica:
      type: s3
      bucket: ${LITESTREAM_BUCKET}
```

## Best Practices

### Use environment variables for credentials

Avoid hardcoding credentials in configuration files:

```yaml
access-key-id: ${AWS_ACCESS_KEY_ID}
secret-access-key: ${AWS_SECRET_ACCESS_KEY}
```

### Keep replica-specific settings with the replica

Settings like `bucket` and `path` that are unique to each replica should remain
in the replica configuration:

```yaml
# Good: Shared settings are global
region: us-west-2
sync-interval: 10s

dbs:
  - path: /db1.sqlite
    replica:
      type: s3
      bucket: bucket1   # Unique to this replica
      path: db1         # Unique to this replica
```

### Document your configuration

When using global defaults, add comments to clarify which settings are global
and why:

```yaml
# Global S3 settings for all database replicas
# All databases use the same AWS account and region
access-key-id: ${AWS_ACCESS_KEY_ID}
secret-access-key: ${AWS_SECRET_ACCESS_KEY}
region: us-west-2

# Global timing settings
sync-interval: 1h

dbs:
  # ...
```

## Backward Compatibility

Existing Litestream configurations continue to work unchanged. Global defaults
are purely additive. If you have per-replica settings defined, they continue to
take precedence.

The legacy `replicas:` array format also continues to work, though single
`replica` configuration is recommended for new deployments.

## Troubleshooting

### Verifying global defaults are applied

Run Litestream with debug logging to see resolved configuration:

```sh
litestream replicate -config /etc/litestream.yml -log-level debug
```

### Understanding override precedence

Settings are applied in this order (later values override earlier):

1. Built-in defaults
2. Global configuration settings
3. Per-replica settings

### Common mistakes

**Missing type field**: When using global defaults, ensure each replica still
specifies its `type` or uses a `url` that implies the type:

```yaml
# Wrong: No type specified
dbs:
  - path: /db.sqlite
    replica:
      bucket: mybucket

# Correct: Type specified
dbs:
  - path: /db.sqlite
    replica:
      type: s3
      bucket: mybucket

# Also correct: URL implies type
dbs:
  - path: /db.sqlite
    replica:
      url: s3://mybucket/db
```


## See Also

- [Configuration Reference](/reference/config) - Complete configuration options
- [Troubleshooting](/docs/troubleshooting) - Common issues and solutions
