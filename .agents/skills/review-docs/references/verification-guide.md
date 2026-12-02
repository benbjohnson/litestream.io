# Verification Guide

Execution recipes for the `review-docs` skill. Keep all temporary files under `/tmp/litestream-review/`.

## Workspace Setup

```bash
rm -rf /tmp/litestream-review && mkdir -p /tmp/litestream-review
cd /tmp/litestream-review
```

## Litestream Binary

When testing features from a specific branch, tag, or `../litestream` `main`, build into `/tmp/litestream-review/litestream` (never inside `../litestream/`):

```bash
(cd ../litestream && go build -o /tmp/litestream-review/litestream ./cmd/litestream)
/tmp/litestream-review/litestream version
```

If `../litestream` is unavailable, use the installed `litestream` binary and fetch reference files via `gh api`.

## Docker Emulators by Replica Type

| Replica Type | Service | Docker Command |
| :--- | :--- | :--- |
| `s3` | AWS S3 & S3-compatible (MinIO, R2, B2, Tigris, Neon, etc.) | `docker run -d --name litestream-test-minio -p 9000:9000 -p 9001:9001 -e MINIO_ROOT_USER=minioadmin -e MINIO_ROOT_PASSWORD=minioadmin minio/minio server /data --console-address ":9001"` |
| `gs` | Google Cloud Storage | `docker run -d --name litestream-test-gcs -p 4443:4443 fsouza/fake-gcs-server -scheme http -port 4443` |
| `sftp` | SFTP | `docker run -d --name litestream-test-sftp -p 2222:22 atmoz/sftp testuser:testpass:::upload` |
| `nats` | NATS JetStream | `docker run -d --name litestream-test-nats -p 4222:4222 nats:latest -js` |
| `webdav` | WebDAV | `docker run -d --name litestream-test-webdav -p 8080:80 -e USERNAME=user -e PASSWORD=pass bytemark/webdav` |
| `file` | Local filesystem | *(none needed)* |
| `oss` | Alibaba Cloud OSS | *(real service only — acknowledge if credentials unavailable)* |

## SQL Verification

```bash
sqlite3 /tmp/litestream-review/test.db "PRAGMA journal_mode=WAL; CREATE TABLE test(id INTEGER PRIMARY KEY, name TEXT);"
sqlite3 /tmp/litestream-review/test.db "<SQL_FROM_DOCS>"
```

## Config Verification

```bash
cat > /tmp/litestream-review/litestream.yml << 'EOF'
<CONFIG_FROM_DOCS>
EOF

# 1. YAML syntax check
python3 -c "import yaml; yaml.safe_load(open('/tmp/litestream-review/litestream.yml'))"

# 2. Litestream config parse check
/tmp/litestream-review/litestream databases -config /tmp/litestream-review/litestream.yml

# 3. Extract env var placeholders
grep -oE '\$\{?[A-Z_]+\}?' /tmp/litestream-review/litestream.yml | sort -u || true
```

## Environment Variable Verification

- Check `.envrc` if testing against live services (`cat .envrc 2>/dev/null`).
- Verify env var names exist in `../litestream` (e.g., `grep -rn "VAR_NAME" ../litestream/`).
- Check naming consistency across `content/` (`grep -rn "VAR_NAME" content/`).

## Go Version Verification

```bash
if [ -f ../litestream/go.mod ]; then
  grep "^go " ../litestream/go.mod
else
  gh api repos/benbjohnson/litestream/contents/go.mod --jq '.content' | base64 -d | grep "^go "
fi
```

Flag any mismatch between `go.mod` and documented minimum Go versions as a **blocking issue**.

## Mandatory Cleanup

```bash
docker stop litestream-test-minio litestream-test-gcs litestream-test-sftp \
  litestream-test-nats litestream-test-webdav 2>/dev/null || true
docker rm litestream-test-minio litestream-test-gcs litestream-test-sftp \
  litestream-test-nats litestream-test-webdav 2>/dev/null || true
rm -rf /tmp/litestream-review
```

Verify both repos are clean:

```bash
git -C ../litestream status --short 2>/dev/null || true
git status --short
```
