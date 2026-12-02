# Verification Guide

Execution recipes for the `review-docs` skill. Keep all temporary files under `/tmp/litestream-review/`.

## Workspace Setup

```bash
rm -rf /tmp/litestream-review && mkdir -p /tmp/litestream-review
cd /tmp/litestream-review
```

## Open PR Overlap Check

Before diving into a review, check for duplicate or overlapping open PRs touching the same issue, feature, or files:

```bash
gh pr list --state open --limit 50 --json number,title,headRefName,files
```

## Litestream Binary & Baseline/Control Testing (`vPrev` vs `vNew`)

When testing features from a specific branch, tag, or `../litestream` `main`, build into `/tmp/litestream-review/litestream` (never inside `../litestream/`):

```bash
(cd ../litestream && go build -o /tmp/litestream-review/litestream ./cmd/litestream)
/tmp/litestream-review/litestream version
```

If `../litestream` is unavailable, use the installed `litestream` binary and fetch reference files via `gh api`.

For every `{{< since version="0.5.X" >}}` claim, run a **baseline/control test** comparing the prior release (`vPrev`) against the claimed release (`vNew`) and verify the introducing commit's release tag:

```bash
# 1. Confirm the first release tag containing the introducing commit
git -C ../litestream tag --contains <commit-sha> --sort=v:refname | head -n 5

# 2. Build vPrev and vNew from temporary worktrees (never mutate ../litestream)
git -C ../litestream worktree add --detach /tmp/litestream-review/src-prev v0.5.<prev>
git -C ../litestream worktree add --detach /tmp/litestream-review/src-new v0.5.<new>
(cd /tmp/litestream-review/src-prev && go build -o /tmp/litestream-review/litestream-prev ./cmd/litestream)
(cd /tmp/litestream-review/src-new && go build -o /tmp/litestream-review/litestream-new ./cmd/litestream)

# 3. Run the identical test case against both binaries
/tmp/litestream-review/litestream-prev <args>   # expect old behavior / error
/tmp/litestream-review/litestream-new <args>    # expect documented new behavior
```

If `vPrev` already supports the feature, the `{{< since >}}` version is wrong — flag it as a blocking issue.

## Verbatim Code Block Execution

Execute every documented shell snippet, heredoc, flag invocation, and YAML config **exactly as written** — never paraphrase commands, reorder flags, or silently fix quoting/indentation while testing:

```bash
# Copy the exact code block from the PR into a script and run it
cat > /tmp/litestream-review/snippet.sh << 'EOF'
<EXACT_CODE_BLOCK_FROM_PR>
EOF
bash -euo pipefail /tmp/litestream-review/snippet.sh
```

Only substitute clearly marked placeholders (e.g., `<bucket>`, `$ACCESS_KEY_ID`) via environment variables. If the verbatim snippet fails (bad heredoc delimiter, invalid flag order, broken YAML indentation), record the exact failure output as a review finding.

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

## Contradiction Grepping & Upstream Verification

Before approving, grep across `content/` for existing statements that may now contradict the PR (especially `migration.md` and `{{< alert >}}` callouts):

```bash
# Search for related feature/flag/option mentions across all docs
grep -rn "<flag-or-feature-keyword>" content/

# Check migration guides and alert callouts specifically
grep -rn -i "<keyword>" content/docs/ content/reference/ content/guides/ | grep -E "migration|alert"
```

When a PR quotes or adapts upstream documentation (cloud providers, SQLite, Go, systemd, etc.), verify technical claims against actual source code, CLI `--help` output, or manpages (`man <cmd>`) rather than trusting upstream prose blindly.

## Mandatory Cleanup

```bash
docker stop litestream-test-minio litestream-test-gcs litestream-test-sftp \
  litestream-test-nats litestream-test-webdav 2>/dev/null || true
docker rm litestream-test-minio litestream-test-gcs litestream-test-sftp \
  litestream-test-nats litestream-test-webdav 2>/dev/null || true
git -C ../litestream worktree remove --force /tmp/litestream-review/src-prev 2>/dev/null || true
git -C ../litestream worktree remove --force /tmp/litestream-review/src-new 2>/dev/null || true
rm -rf /tmp/litestream-review
```

Verify both repos are clean:

```bash
git -C ../litestream status --short 2>/dev/null || true
git status --short
```
