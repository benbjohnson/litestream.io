---
title: "Migration Guide"
description: "Guide for upgrading Litestream and migrating between configurations"
lead: "Learn how to migrate between Litestream versions and replica configurations."
date: 2025-08-21T00:00:00+00:00
lastmod: 2025-08-21T00:00:00+00:00
draft: false
images: []
menu:
  docs:
    parent: "help"
weight: 800
toc: true
---

## Overview

This guide covers upgrading Litestream versions, migrating configuration formats, and switching between replica types. Follow the appropriate section based on your current setup and target version.

## Version Upgrades

### Upgrading to v0.5.0+

{{< since version="0.5.0" >}} includes MCP support and NATS replication.

#### Pre-Upgrade Checklist

1. **Backup your current setup**:

   ```bash
   # Stop Litestream
   sudo systemctl stop litestream
   
   # Backup configuration
   cp /etc/litestream.yml /etc/litestream.yml.backup
   
   # Backup binary
   cp $(which litestream) /usr/local/bin/litestream.backup
   ```

2. **Review configuration changes** (see Configuration Migration below)

3. **Test in staging environment** before upgrading production

#### Installation

Download and install the new version:

```bash
# Download latest stable release (check https://github.com/benbjohnson/litestream/releases)
wget https://github.com/benbjohnson/litestream/releases/download/v{{< version >}}/litestream-{{< version >}}-linux-x86_64.tar.gz

# Extract and install
tar -xzf litestream-{{< version >}}-linux-x86_64.tar.gz
sudo mv litestream /usr/local/bin/
sudo chmod +x /usr/local/bin/litestream

# Verify installation
litestream version
```

### Upgrading from v0.3.x to v0.5.0+

#### Key Changes

1. **SQLite Driver Change**:
   - Migration from `mattn/go-sqlite3` (cgo-based) to `modernc.org/sqlite` (pure Go)
   - No cgo requirement for main binary (simpler builds, better cross-compilation)
   - **PRAGMA configuration syntax changed** (see [SQLite Driver Migration](#sqlite-driver-migration) below)

2. **Cloud SDK Upgrades**:
   - AWS SDK v1 → v2 with improved credential chain support
   - Azure SDK v1 → v2 with Managed Identity support (see [Azure SDK v2 Migration](#azure-sdk-v2-migration) below)

3. **Command Changes**:
   - `litestream wal` → `litestream ltx` (WAL command renamed to LTX)
   - New `mcp-addr` configuration option for Model Context Protocol support
   - NATS replica support with JetStream

4. **Configuration Changes**:
   - Single `replica` field replaces the `replicas` array. A `replicas` array
     holding exactly one entry still loads, but two or more is now a startup
     error (see [Single Replica vs Multiple Replicas](#single-replica-vs-multiple-replicas))
   - New global configuration sections: `levels`, `snapshot`, `exec`
   - Extended replica configuration options

5. **Transparent v0.3.x Restore** {{< since version="0.5.7" >}}:
   - `litestream restore` now automatically detects and restores from v0.3.x
     format backups without any special flags or configuration
   - Both v0.3.x and LTX formats are compared and the most recent backup is used
   - See [restore format detection](/reference/restore/#format-detection) for details

#### Migration Steps

1. **Update configuration format**:

```yaml
# OLD FORMAT (still supported, but only with a single replica)
dbs:
  - path: /var/lib/app.db
    replicas:
      - url: s3://my-bucket/app

# NEW FORMAT (recommended)
dbs:
  - path: /var/lib/app.db
    replica:
      url: s3://my-bucket/app
```

{{< alert icon="⚠️" text="Retention is <strong>not</strong> a replica setting and never has been in v0.5. If your v0.3.x config had <code>retention</code> under a replica, drop it during the migration and set the global <code>snapshot.retention</code> instead. Litestream ignores unrecognized keys rather than rejecting them, so a leftover <code>retention:</code> under <code>replica:</code> starts cleanly and leaves you on the 24h default (since v0.5.19, Litestream logs a <code>configuration contains unrecognized or duplicate key</code> warning)." >}}

Retention moved to the root `snapshot` block, which applies to every database:

```yaml
# v0.3.x per-replica retention becomes a global snapshot setting
snapshot:
  retention: 72h

dbs:
  - path: /var/lib/app.db
    replica:
      url: s3://my-bucket/app
```

See [Retention period]({{< ref "/reference/config" >}}#retention-period) for the
full retention model.

1. **Override default settings**:

```yaml
# Add MCP support (disabled by default)
mcp-addr: "127.0.0.1:3001"

# Override global snapshot configuration (defaults: interval=24h, retention=24h)
snapshot:
  interval: 24h
  retention: 168h

# Override the default compaction levels (defaults: L1=30s, L2=5m, L3=1h).
# Each level takes an interval only; retention is not a per-level setting.
levels:
  - interval: 1h
  - interval: 24h
```

{{< alert icon="💡" text="Litestream always configures compaction levels. Omit the <code>levels</code> block entirely to keep the L1/L2/L3 defaults. Specifying it <strong>replaces</strong> the defaults rather than adding to them, so the two-entry example above leaves you with L1=1h and L2=24h." >}}

1. **Update command usage**:

```bash
# OLD: Query WAL information
litestream wal /path/to/db.sqlite

# NEW: Query LTX information
litestream ltx /path/to/db.sqlite
```

1. **Restart services**:

```bash
# Restart Litestream with new configuration
sudo systemctl restart litestream

# Verify it's working
sudo systemctl status litestream
litestream databases
```

### Age Encryption Migration

{{< alert icon="⚠️" text="**Important**: Age encryption is not available in v0.5.0+. If you are upgrading from v0.3.x with Age encryption configured, your replica will be rejected with an explicit error message." >}}

#### Who is Affected

If you meet **any** of the following conditions, this section applies to you:

- Running v0.3.x with Age encryption enabled
- Have Age encryption configured in your `litestream.yml`
- Have existing Age-encrypted backups in S3, GCS, Azure, or other storage

#### Why Age Encryption Was Disabled

Age encryption was removed from v0.5.0+ as part of the LTX storage layer refactor. The core issue is that **Age encrypts entire files as a single unit**, which doesn't align with Litestream's new architecture.

Litestream's v0.5+ uses the LTX format which allows **per-page encryption** - the ability to fetch and decrypt individual pages from storage (S3, GCS, etc.) without needing the entire file. This is more efficient and provides better integration with cloud storage.

The feature was not maintained and has been disabled to prevent accidental data loss from misconfigured encryption (users believing their data was encrypted when it wasn't being encrypted at all).

#### Upgrade Options

Choose the option that best fits your situation:

#### Option 1: Stay on v0.3.x

If you need Age encryption, remain on v0.3.x until the feature is restored:

```bash
# Check your current version
litestream version

# If you've already upgraded to v0.5, downgrade to latest v0.3
wget https://github.com/benbjohnson/litestream/releases/download/v0.3.14/litestream-v0.3.14-linux-amd64.tar.gz
tar -xzf litestream-v0.3.14-linux-amd64.tar.gz
sudo mv litestream /usr/local/bin/
sudo systemctl restart litestream
```

#### Option 2: Upgrade to v0.5.0+ (Remove Age Encryption)

If you can migrate away from Age encryption:

1. **Validate your current backups are accessible**:

   ```bash
   litestream restore -o /tmp/test-restore.db /var/lib/app.db
   ```

2. **Remove Age encryption from configuration**:

   ```yaml
   # REMOVE this entire section from your litestream.yml
   age:
     identities:
       - /etc/litestream/age-identity.txt
     recipients:
       - age1xxxxxxxxxxxxx

   # Your replica should look like:
   replica:
     url: s3://my-bucket/app
     # No 'age' section
   ```

3. **Migrate existing encrypted backups** (optional):

   ```bash
   # Decrypt and restore from v0.3.x backup
   litestream restore -o /tmp/decrypted.db /var/lib/app.db

   # Stop replication
   sudo systemctl stop litestream

   # Delete old encrypted replica (careful!)
   # Example for S3:
   aws s3 rm s3://my-bucket/app --recursive

   # Update configuration and restart
   sudo systemctl start litestream
   ```

4. **Verify new backups are working**:

   ```bash
   # Wait a few minutes for replication to occur
   litestream databases

   # Test restore functionality
   litestream restore -o /tmp/verify.db /var/lib/app.db
   ```

#### Option 3: Use Unencrypted Backups Temporarily

While Age encryption is unavailable, use standard unencrypted replication:

```yaml
snapshot:
  retention: 72h

dbs:
  - path: /var/lib/app.db
    replica:
      url: s3://my-bucket/app
```

For encryption at rest, consider:

- S3 Server-Side Encryption (SSE-S3, SSE-KMS)
- Google Cloud Storage encryption
- Azure Blob Storage encryption
- Encrypted storage volumes at the provider level

#### Frequently Asked Questions

**Q: Will my v0.3.x Age-encrypted backups still work with v0.5?**

A: No. If you have v0.3.x Age-encrypted backups and try to restore with v0.5, the restore will fail because Age encryption is not available in v0.5. You must either stay on v0.3.x to restore the backups or decrypt them first while still on v0.3.x.

**Q: Do I need to re-encrypt existing backups?**

A: No, your existing v0.3.x Age-encrypted backups remain encrypted in storage. The issue only affects upgrading to v0.5.0+. If you stay on v0.3.x, your backups continue to work normally.

**Q: What if I'm already using Age encryption in production?**

A: Do not upgrade to v0.5.0+ at this time. Stay on v0.3.x. Monitor the [Litestream releases](https://github.com/benbjohnson/litestream/releases) page for updates on Age encryption restoration.

**Q: When will encryption be restored?**

A: Encryption support will be re-implemented **directly in the LTX format** to support per-page encryption. This is planned work but no timeline has been announced. The implementation is complex and requires careful design to work efficiently with cloud storage providers.

If you need encryption immediately, you can:

- Stay on v0.3.x with Age encryption
- Use provider-level encryption (S3 SSE-KMS, GCS encryption, Azure encryption, etc.)
- Use database-level encryption (SQLCipher)

See [issue #458](https://github.com/benbjohnson/litestream/issues/458) (LTX Support) for the tracking issue on encryption and other planned LTX features.

#### Validation Before Upgrading

Before upgrading to v0.5.0+, if you use Age encryption:

```bash
# Check if you have Age encryption in your config
grep -n "age:" /etc/litestream.yml

# If the above returns results, you MUST:
# 1. Stay on v0.3.x, OR
# 2. Remove Age encryption configuration before upgrading
```

### Azure SDK v2 Migration

{{< since version="0.5.0" >}} Litestream v0.5.0 upgraded from the deprecated Azure Storage SDK (`github.com/Azure/azure-storage-blob-go`) to the modern Azure SDK for Go v2 (`github.com/Azure/azure-sdk-for-go/sdk/storage/azblob`). This change brings significant improvements in authentication, reliability, and maintenance.

#### Why This Change Was Made

The migration to Azure SDK v2 provides several benefits:

- **Modern authentication**: Support for Azure's default credential chain including Managed Identity
- **Better reliability**: Improved retry policies with exponential backoff
- **Active maintenance**: The legacy SDK was retired in September 2024
- **Consistent patterns**: Aligned with AWS SDK v2 upgrade for unified configuration experience

{{< alert icon="💡" text="The legacy azure-storage-blob-go SDK reached end of Community Support on September 13, 2024. All new Azure Blob Storage integrations should use the modern SDK." >}}

#### Authentication Changes

The most significant improvement is support for Azure's **default credential chain** (`DefaultAzureCredential`). This allows flexible authentication across different environments without code changes.

##### Credential Chain Order

When no explicit credentials are configured, Litestream attempts authentication in this order:

1. **Environment Credential** (service principal via environment variables)
2. **Workload Identity Credential** (Kubernetes workload identity)
3. **Managed Identity Credential** (Azure VMs, App Service, Functions)
4. **Azure CLI Credential** (local development with `az login`)
5. **Azure Developer CLI Credential** (local development with `azd auth login`)

{{< alert icon="💡" text="When running outside Azure infrastructure, the credential chain may take several seconds to complete as it attempts each method. This is normal behavior—the Managed Identity check times out when not on Azure. For faster startup in non-Azure environments, use explicit credentials (account key or service principal environment variables)." >}}

##### Environment Variables for Service Principal

To authenticate using a service principal, set these environment variables:

```bash
export AZURE_CLIENT_ID=your-app-id
export AZURE_TENANT_ID=your-tenant-id
export AZURE_CLIENT_SECRET=your-client-secret
```

For certificate-based authentication:

```bash
export AZURE_CLIENT_ID=your-app-id
export AZURE_TENANT_ID=your-tenant-id
export AZURE_CLIENT_CERTIFICATE_PATH=/path/to/cert.pem
export AZURE_CLIENT_CERTIFICATE_PASSWORD=optional-password
```

##### Managed Identity (Recommended for Azure)

When running on Azure infrastructure (VMs, App Service, Container Apps, AKS), Managed Identity is the recommended authentication method. No credentials or environment variables are required:

```yaml
dbs:
  - path: /var/lib/app.db
    replica:
      url: abs://STORAGEACCOUNT@CONTAINERNAME/PATH
      # No account-key needed - uses Managed Identity
```

{{< alert icon="⚠️" text="Managed Identity only works when running on Azure infrastructure. For local development, use Azure CLI authentication (<code>az login</code>) or explicit credentials." >}}

##### Shared Key Authentication (Backward Compatible)

Existing configurations using account keys continue to work:

```yaml
dbs:
  - path: /var/lib/app.db
    replica:
      url: abs://STORAGEACCOUNT@CONTAINERNAME/PATH
      account-key: ACCOUNTKEY
```

Or using environment variables:

```bash
export LITESTREAM_AZURE_ACCOUNT_KEY=your-account-key
```

#### Configuration Migration

##### No Breaking Changes

The upgrade to Azure SDK v2 maintains **full backward compatibility**. All existing Litestream configurations for Azure Blob Storage will continue to work without modification.

##### New Capabilities

With SDK v2, you can now:

- Use Managed Identity without any credential configuration
- Use service principal authentication via environment variables
- Benefit from improved retry handling automatically

##### Before and After Examples

**Shared Key Authentication** (unchanged):

```yaml
# v0.3.x and v0.5.x - identical configuration
dbs:
  - path: /var/lib/app.db
    replica:
      type: abs
      account-name: mystorageaccount
      account-key: ${AZURE_STORAGE_KEY}
      bucket: mycontainer
      path: backups/app
```

**Managed Identity** (new in v0.5.x):

```yaml
# v0.5.x - no credentials needed on Azure infrastructure
dbs:
  - path: /var/lib/app.db
    replica:
      type: abs
      account-name: mystorageaccount
      bucket: mycontainer
      path: backups/app
      # Automatically uses Managed Identity when available
```

**Service Principal** (new in v0.5.x):

```bash
# Set environment variables
export AZURE_CLIENT_ID=12345678-1234-1234-1234-123456789012
export AZURE_TENANT_ID=87654321-4321-4321-4321-210987654321
export AZURE_CLIENT_SECRET=your-client-secret
```

```yaml
# Configuration - no credentials in file
dbs:
  - path: /var/lib/app.db
    replica:
      type: abs
      account-name: mystorageaccount
      bucket: mycontainer
      path: backups/app
```

#### Retry Policy Changes

Azure SDK v2 includes improved retry handling:

| Setting | Value | Description |
|---------|-------|-------------|
| Max Retries | 10 | Maximum retry attempts |
| Retry Delay | 1-30 seconds | Exponential backoff range |
| Try Timeout | 15 minutes | Timeout per individual attempt |
| Status Codes | 408, 429, 500, 502, 503, 504 | HTTP codes that trigger retries |

These settings are optimized for Azure Blob Storage and follow [Azure SDK best practices](https://learn.microsoft.com/en-us/azure/storage/blobs/storage-retry-policy-go).

#### Troubleshooting

##### Authentication Errors

**Error**: `DefaultAzureCredential: failed to acquire a token`

**Solutions**:

1. **On Azure infrastructure**: Ensure Managed Identity is enabled for your resource
2. **Local development**: Run `az login` to authenticate with Azure CLI
3. **Service principal**: Verify environment variables are set correctly

```bash
# Check if environment variables are set
echo $AZURE_CLIENT_ID
echo $AZURE_TENANT_ID
echo $AZURE_CLIENT_SECRET

# Test Azure CLI authentication
az account show
```

**Error**: `AZURE_TENANT_ID, AZURE_CLIENT_ID, and AZURE_CLIENT_SECRET must be set`

**Solution**: This indicates service principal authentication is being attempted but environment variables are missing. Either:

- Set all three environment variables, or
- Use a different authentication method (Managed Identity, Azure CLI, or account key)

##### Timeout Errors

If you encounter timeout errors with large databases:

```yaml
dbs:
  - path: /var/lib/app.db
    replica:
      type: abs
      account-name: mystorageaccount
      bucket: mycontainer
      path: backups/app
      # SDK v2 has a 15-minute per-operation timeout by default
      # Contact the Litestream team if you need adjustments
```

##### Verifying SDK Version

To confirm you're running Litestream v0.5.0+ with Azure SDK v2:

```bash
litestream version
# Should show v0.5.0 or later
```

##### Common Migration Issues

**Issue**: Authentication worked in v0.3.x but fails in v0.5.x

**Cause**: The SDK v2 credential chain may behave differently than SDK v1

**Solution**: Explicitly specify credentials using either:

- `account-key` in configuration
- `LITESTREAM_AZURE_ACCOUNT_KEY` environment variable
- Service principal environment variables (`AZURE_CLIENT_ID`, etc.)

#### Breaking Changes

There are no breaking changes. All v0.3.x Azure Blob Storage configurations work with v0.5.0 without modification. The SDK upgrade is transparent to users with existing configurations.

#### Further Reading

- [Azure Blob Storage Guide](/guides/azure)
- [Azure SDK for Go Authentication Overview](https://learn.microsoft.com/en-us/azure/developer/go/sdk/authentication/authentication-overview)
- [DefaultAzureCredential Documentation](https://pkg.go.dev/github.com/Azure/azure-sdk-for-go/sdk/azidentity#DefaultAzureCredential)
- [Azure Blob Storage Retry Policies](https://learn.microsoft.com/en-us/azure/storage/blobs/storage-retry-policy-go)

### SQLite Driver Migration

{{< since version="0.5.0" >}} Litestream v0.5.0 migrated from [mattn/go-sqlite3](https://github.com/mattn/go-sqlite3) (cgo-based) to [modernc.org/sqlite](https://pkg.go.dev/modernc.org/sqlite) (pure Go). This change provides significant benefits but requires attention to PRAGMA configuration syntax.

#### Why This Change Was Made

The migration to `modernc.org/sqlite` provides several benefits:

- **No cgo requirement**: The main Litestream binary no longer requires a C compiler or cgo toolchain to build
- **Easier cross-compilation**: Build for any platform without complex cross-compilation toolchains
- **Signed macOS releases**: Enables automatic signing of Apple Silicon Mac releases
- **Simpler deployment**: No C library dependencies to manage

{{< alert icon="💡" text="The VFS feature (litestream-vfs) still uses cgo-based drivers for performance reasons and remains experimental." >}}

#### PRAGMA Configuration Changes

The most significant change is how PRAGMAs are configured in database connection strings. The `modernc.org/sqlite` driver uses a different syntax than `mattn/go-sqlite3`.

##### Syntax Comparison

| PRAGMA | mattn/go-sqlite3 (v0.3.x) | modernc.org/sqlite (v0.5.0+) |
|--------|---------------------------|------------------------------|
| busy_timeout | `?_busy_timeout=5000` | `?_pragma=busy_timeout(5000)` |
| journal_mode | `?_journal_mode=WAL` | `?_pragma=journal_mode(WAL)` |
| synchronous | `?_synchronous=NORMAL` | `?_pragma=synchronous(NORMAL)` |
| foreign_keys | `?_foreign_keys=1` | `?_pragma=foreign_keys(1)` |
| cache_size | `?_cache_size=2000` | `?_pragma=cache_size(2000)` |

##### Connection String Examples

**v0.3.x (mattn/go-sqlite3):**

```text
file:/path/to/db.sqlite?_busy_timeout=5000&_journal_mode=WAL&_synchronous=NORMAL
```

**v0.5.0+ (modernc.org/sqlite):**

```text
file:/path/to/db.sqlite?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=synchronous(NORMAL)
```

##### Multiple PRAGMAs

The `_pragma` parameter can be specified multiple times:

```text
file:/path/to/db.sqlite?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(1)
```

#### Impact on Litestream Users

For most Litestream users, this change is transparent. Litestream handles database connections internally and has been updated to use the new syntax. However, if you:

- **Use Litestream as a library**: Update your connection strings to use the new `_pragma=name(value)` syntax
- **Pass custom DSN options**: Review and update your database paths
- **Build Litestream from source**: Note that cgo is no longer required for the main binary

#### For Library Users

If you embed Litestream as a library and need to configure SQLite pragmas:

```go
// v0.3.x style (mattn/go-sqlite3) - NO LONGER WORKS
// dsn := "file:/path/to/db?_busy_timeout=5000"

// v0.5.0+ style (modernc.org/sqlite)
dsn := "file:/path/to/db?_pragma=busy_timeout(5000)"
```

#### Building from Source

v0.5.0+ simplifies the build process:

```bash
# v0.3.x required cgo
CGO_ENABLED=1 go build ./cmd/litestream

# v0.5.0+ does not require cgo for main binary
CGO_ENABLED=0 go build ./cmd/litestream
```

Cross-compilation is now straightforward:

```bash
# Build for Linux on macOS (or any platform)
GOOS=linux GOARCH=amd64 go build ./cmd/litestream
GOOS=linux GOARCH=arm64 go build ./cmd/litestream
GOOS=windows GOARCH=amd64 go build ./cmd/litestream
```

#### Driver Selection for Library Users

If you use Litestream as a library and need the cgo-based driver (for VFS support or performance testing):

```go
import (
    // Pure Go driver (default in v0.5.0+)
    _ "modernc.org/sqlite"

    // OR cgo-based driver (for VFS/experimental features)
    // _ "github.com/mattn/go-sqlite3"
)
```

Build tags control which driver is compiled:

```bash
# Default: modernc.org/sqlite
go build ./cmd/litestream

# VFS extension (requires cgo and additional build steps)
# See the VFS Guide for complete build instructions:
# https://litestream.io/guides/vfs/
```

#### Common PRAGMA Reference

Here are commonly used PRAGMAs with the v0.5.0+ syntax:

```text
# Recommended production settings
?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=synchronous(NORMAL)&_pragma=foreign_keys(1)

# Individual PRAGMAs:
_pragma=busy_timeout(5000)      # Wait 5 seconds for locks
_pragma=journal_mode(WAL)       # Write-ahead logging (required by Litestream)
_pragma=synchronous(NORMAL)     # Balance safety and performance
_pragma=foreign_keys(1)         # Enable foreign key constraints
_pragma=cache_size(-64000)      # 64MB cache (negative = KB)
_pragma=mmap_size(268435456)    # 256MB memory-mapped I/O
```

See the [SQLite PRAGMA documentation](https://www.sqlite.org/pragma.html) for the complete list.

#### Troubleshooting Driver Issues

**Error**: `unknown pragma` or PRAGMA not taking effect

**Solution**: Ensure you're using the `_pragma=name(value)` syntax, not the old `_name=value` syntax.

**Error**: Build failures with cgo errors

**Solution**: For v0.5.0+, you don't need cgo. Ensure `CGO_ENABLED=0` or simply don't set it (defaults work).

**Error**: Performance differences after upgrade

**Solution**: While `modernc.org/sqlite` is highly optimized, some workloads may see slight differences. If performance is critical, benchmark your specific use case. The pure Go implementation performs comparably to cgo for most workloads.

## Configuration Migration

### Single Replica vs Multiple Replicas

The new configuration format uses a single `replica` field instead of a `replicas` array:

```yaml
# OLD - fails to start on v0.5
dbs:
  - path: /var/lib/app.db
    replicas:
      - url: s3://primary-bucket/app
      - url: s3://secondary-bucket/app
      - type: file
        path: /local/backup

# NEW - one replica per database
dbs:
  - path: /var/lib/app.db
    replica:
      url: s3://primary-bucket/app
```

v0.5 supports exactly one replica per database so that a single remote is the
source of truth. A `replicas` array with more than one entry is rejected at
startup:

```text
Error: multiple replicas on a single database are no longer supported
```

Choose whichever destination you want to be authoritative and drop the rest.

{{< alert icon="⚠️" text="Do not work around this by listing the same database path under several <code>dbs</code> entries. Each entry derives its metadata directory from the database path, so duplicate paths give you two managers writing to the same <code>.db-litestream</code> directory and racing over the same LTX files. It starts without complaint, then intermittently logs <code>sync error</code> messages as they remove each other's temporary files." >}}

If you genuinely need a second copy in another location, replicate at the
storage layer instead: S3 Cross-Region Replication, GCS dual-region buckets, or
an equivalent provider feature. See
[Legacy Multiple Replicas]({{< ref "/reference/config" >}}#legacy-multiple-replicas)
for more detail.

### Global Configuration Sections

New global sections provide better control:

```yaml
# Global snapshot configuration
snapshot:
  interval: 24h
  retention: 168h

# Global compaction levels (interval only)
levels:
  - interval: 5m
  - interval: 1h
  - interval: 24h

# Subcommand to run alongside replication
exec: "myapp -config /etc/myapp.conf"

# Enable MCP server
mcp-addr: "127.0.0.1:3001"

dbs:
  - path: /var/lib/app.db
    replica:
      url: s3://my-bucket/app
```

Two fields here are easy to get wrong:

- `exec` is a single command string, not a list of hooks. Litestream runs the
  command alongside replication and shuts down when it exits. Passing a list
  fails immediately with `cannot unmarshal !!seq into string`.
- `levels` entries accept `interval` only. Retention is configured once, in the
  root `snapshot` block.

## Replica Type Migration

### Migrating from File to S3

1. **Prepare S3 bucket and credentials**:

   ```bash
   # Create S3 bucket
   aws s3 mb s3://my-litestream-backups
   
   # Configure credentials
   aws configure
   ```

2. **Update configuration**:

   ```yaml
   dbs:
     - path: /var/lib/app.db
       replica:
         # OLD: File replica
         # type: file  
         # path: /backup/app
         
         # NEW: S3 replica
         url: s3://my-litestream-backups/app
         region: us-east-1
   ```

3. **Perform initial sync**:

   ```bash
   # Stop current replication
   sudo systemctl stop litestream
   
   # Start with new configuration
   sudo systemctl start litestream
   
   # Verify replication
   litestream databases
   ```

### Migrating from S3 to NATS

1. **Set up NATS server with JetStream**:

   ```bash
   # Start NATS with JetStream enabled
   nats-server -js
   ```

2. **Update configuration**:

   ```yaml
   dbs:
     - path: /var/lib/app.db
       replica:
         # OLD: S3 replica
         # url: s3://my-bucket/app
         
         # NEW: NATS replica
         type: nats
         url: nats://localhost:4222/my-app-bucket
         # Add authentication if needed
         username: litestream
         password: ${NATS_PASSWORD}
   ```

3. **Create NATS object store bucket**:

   Litestream requires a JetStream Object Store bucket, and the bucket must
   exist before Litestream starts:

   ```bash
   # Create JetStream Object Store bucket
   nats object add my-app-bucket
   ```

### Migrating Between Cloud Providers

#### S3 to Google Cloud Storage

```yaml
dbs:
  - path: /var/lib/app.db
    replica:
      # OLD: AWS S3
      # url: s3://aws-bucket/app
      # region: us-east-1
      
      # NEW: Google Cloud Storage
      url: gs://gcs-bucket/app
      # Set up Application Default Credentials
```

#### S3 to Azure Blob Storage

```yaml
dbs:
  - path: /var/lib/app.db
    replica:
      # OLD: AWS S3
      # url: s3://aws-bucket/app
      
      # NEW: Azure Blob Storage
      url: abs://storage-account/container/app
      account-name: ${AZURE_STORAGE_ACCOUNT}
      account-key: ${AZURE_STORAGE_KEY}
```

## Data Migration

### Copying Existing Backups

When changing replica types, you may want to preserve existing backups:

1. **Export current backups**:

   ```bash
   # List available LTX files
   litestream ltx /var/lib/app.db
   
   # Restore latest to temporary file
   litestream restore -o /tmp/app-backup.db /var/lib/app.db
   ```

2. **Initialize new replica with existing data**:

   ```bash
   # Stop replication
   sudo systemctl stop litestream
   
   # Update configuration to new replica type
   # Start replication (will sync current database)
   sudo systemctl start litestream
   ```

### Switching Replica Destinations

Your application keeps serving reads and writes throughout this process; only
Litestream restarts. The new destination stays behind until it catches up, so
keep the old one intact until you have verified the new one.

Because v0.5 allows only one replica per database, you cannot write to the old
and new destinations at the same time. Migrate sequentially instead:

{{< alert icon="⚠️" text="Do not skip the reset in step 4. Litestream tracks its replication position in the local metadata directory, not per destination. An empty destination starts at TXID 0, so Litestream tries to upload from TXID 1. On any database that has been running long enough for L0 retention to expire those files, they are already gone. Replication then stalls with <code>no such file or directory</code> on an L0 file, and eventually <code>shutdown sync timeout</code>. A newly created database will not show this, because nothing has been compacted away yet." >}}

1. **Confirm the current replica restores cleanly** before changing anything:

   ```bash
   litestream restore -o /tmp/preflight.db /var/lib/app.db
   sqlite3 /tmp/preflight.db "PRAGMA integrity_check;"
   ```

2. **Stop Litestream**:

   ```bash
   sudo systemctl stop litestream
   ```

3. **Point the database at the new destination**:

   ```yaml
   dbs:
     - path: /var/lib/app.db
       replica:
         type: nats
         url: nats://localhost:4222/new-bucket
   ```

4. **Reset the local Litestream state**:

   ```bash
   litestream reset /var/lib/app.db
   ```

   This removes the local LTX files under the database's `.db-litestream`
   metadata directory so the next sync starts with a fresh snapshot. The
   database file itself is not touched.

5. **Start Litestream** and wait for the replica to catch up:

   ```bash
   sudo systemctl start litestream
   journalctl -u litestream -f
   ```

   Each sync logs a `replica sync` line carrying both positions. The new
   destination has caught up once `txid.replica` matches `txid.db`:

   ```text
   msg="replica sync" system=store db=app.db replica=file txid.replica=0000000000000002 txid.db=0000000000000002
   ```

6. **Verify the new destination before retiring the old one**. Write a marker
   row first, so the restore proves the destination is current rather than
   merely intact:

   ```bash
   sqlite3 /var/lib/app.db "CREATE TABLE IF NOT EXISTS litestream_check(id INTEGER PRIMARY KEY, at TEXT); INSERT INTO litestream_check(at) VALUES (datetime('now'));"
   ```

   Wait for the next `replica sync` line to show the two positions matching
   again, then restore and confirm the marker arrived:

   ```bash
   litestream restore -o /tmp/verify.db /var/lib/app.db
   sqlite3 /tmp/verify.db "PRAGMA integrity_check;"
   sqlite3 /tmp/verify.db "SELECT count(*) FROM litestream_check;"
   ```

   Leave the old bucket in place until the marker count matches what you wrote.
   It remains a valid point-in-time backup up to the moment you switched.

## Command-Line Migration

### Script Updates

Update any scripts using deprecated commands:

```bash
#!/bin/bash

# OLD commands
# litestream wal /var/lib/app.db
# litestream databases -replica s3

# NEW commands  
litestream ltx /var/lib/app.db
litestream databases
```

### Cron Job Updates

Update cron jobs and systemd timers:

```bash
# OLD cron job
# 0 2 * * * litestream wal -path /var/lib/app.db

# NEW cron job
0 2 * * * litestream ltx /var/lib/app.db
```

## Testing Migration

### Validation Steps

After migration, validate your setup:

1. **Verify configuration**:

   ```bash
   litestream databases
   ```

2. **Test restore functionality**:

   ```bash
   litestream restore -o /tmp/test-restore.db /var/lib/app.db
   sqlite3 /tmp/test-restore.db "PRAGMA integrity_check;"
   ```

3. **Monitor replication**:

   ```bash
   # Watch for replication activity
   tail -f /var/log/litestream.log
   ```

### Rollback Plan

Always have a rollback plan:

1. **Keep old binary available**:

   ```bash
   # Quick rollback if needed
   sudo cp /usr/local/bin/litestream.backup /usr/local/bin/litestream
   sudo cp /etc/litestream.yml.backup /etc/litestream.yml
   sudo systemctl restart litestream
   ```

2. **Restore from backup if needed**:

   ```bash
   litestream restore -o /var/lib/app-recovered.db /var/lib/app.db
   ```

## Common Migration Issues

### Configuration Validation Errors

**Error**: `cannot unmarshal !!seq into string`
**Solution**: You passed a list to a field that expects a single value. The
usual cause is writing `exec` as a list of hooks; it takes one command string.
The full message reports the offending line:

```text
Error: yaml: unmarshal errors:
  line 2: cannot unmarshal !!seq into string
```

**Error**: `multiple replicas on a single database are no longer supported`
**Solution**: Reduce the `replicas` array to a single entry, or move it to the
`replica` field. See [Single Replica vs Multiple Replicas](#single-replica-vs-multiple-replicas).

### Settings That Appear to Have No Effect

Litestream ignores unrecognized configuration keys instead of rejecting them, so
a misplaced setting starts cleanly and has no effect (since v0.5.19, Litestream
logs a `configuration contains unrecognized or duplicate key` warning). If a
value seems not to apply, confirm it belongs where you put it. The
[Configuration Reference]({{< ref "/reference/config" >}}) is the authoritative
list. Two common cases:

- `retention` under a `replica` block. It is global: use `snapshot.retention`.
- `retention` on a `levels` entry. Levels take `interval` only.

To check what Litestream actually loaded, run `litestream databases -config
/etc/litestream.yml` to confirm each database resolved to the replica type you
expect. For compaction and snapshot settings, read the `replicate` startup log:
it logs a `starting compaction monitor` line per level with the interval in
effect, where level 9 is the snapshot level.

### Checking Replication Progress

`litestream databases` reads the configuration and prints each database path
with its replica type. It reports no transaction IDs, no lag, and no
synchronization state, so it cannot tell you whether a replica is current.
Switching between two destinations of the same type produces identical output
either way. Use it to confirm the config parsed, nothing more.

For replication progress, use `litestream status` for the local transaction ID
and WAL size, and read the `replicate` log for the `replica sync` lines that
carry both `txid.replica` and `txid.db`. A replica is caught up when those two
match.

### Missing Dependencies

**Error**: MCP server fails to start
**Solution**: Ensure all required ports are available and firewall rules permit access

### Permission Issues

**Error**: `permission denied` when accessing new replica locations  
**Solution**: Verify credentials and access permissions for new replica type

## Getting Help

### Migration Support

- **Documentation**: [Configuration Reference]({{< ref "/reference/config" >}})
- **Issues**: [Report migration problems](https://github.com/benbjohnson/litestream/issues)

### Professional Services

For complex migrations or production environments, consider:

- Reviewing migration plan with the community
- Testing in staging environment first
- Planning maintenance windows for critical systems

## Next Steps

After migration:

- [Enable MCP integration]({{< ref "/reference/mcp" >}})
- [Troubleshooting Guide]({{< ref "/docs/troubleshooting" >}})
- [Configuration Reference]({{< ref "/reference/config" >}})
