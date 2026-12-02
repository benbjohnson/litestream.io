---
name: review-docs
description: >-
  Review a litestream.io documentation PR for technical accuracy by testing
  commands, validating configs and SQL, verifying environment variables and Go
  versions, and comparing against existing doc patterns. Use when reviewing a
  docs PR (e.g., "review docs PR #153" or "/review-docs 153").
---

# Review Documentation PR

Review documentation PR `#<pr-number>` for technical accuracy by testing commands, validating configs, verifying SQL/env vars/Go versions, and ensuring consistency with existing patterns.

**If no PR number is provided:**

Display usage information and ask the user: "What PR number would you like to review?"

**Mode Note:**
- When invoked directly by a user, this is a guided process — present the validation plan and get approval before executing tests, and confirm any unverified items.
- When invoked autonomously by a swarm worker or automated review pipeline, proceed directly through the validation plan and clearly list any items that could not be verified (with reasons) in the report for human/coordinator acknowledgment.

---

## Non-Negotiable Verification Requirements

**These requirements cannot be skipped or waived. Every PR review MUST complete these verifications.**

### 1. Command Verification (MANDATORY)

Every shell command (`bash`, `sh`) in the PR MUST be executed. No exceptions.

- If it can't run locally, it MUST run in Docker
- If it requires real cloud credentials, test equivalent with local emulator (MinIO for S3, fake-gcs-server for GCS, etc.)
- Commands that truly cannot be tested must be explicitly acknowledged

### 2. SQL Command Verification (MANDATORY)

Every SQL statement MUST be run against a real SQLite database:

- Create a test database
- Execute the exact SQL from the documentation
- Verify output matches what the documentation claims
- PRAGMA statements, SELECT queries, schema commands — all must be tested

### 3. Config Verification (MANDATORY)

Every YAML/TOML configuration MUST be validated:

- **Syntax validation**: Parse without errors (use `yq`, `python3 -c "import yaml"`, etc.)
- **Litestream validation**: Run with `litestream replicate -config <file>` (or the relevant subcommand) to verify it's accepted
- **Environment variable placeholders**: Check format is correct (`${VAR}` or `$VAR`)

### 4. Environment Variable Verification (MANDATORY)

Every environment variable referenced MUST be checked:

- Verify the naming follows existing conventions (check `content/` for patterns)
- Verify it's documented or has a cross-reference
- Test with actual values where possible

### 5. Evidence Requirement (MANDATORY)

The final report MUST include proof of every verification:

- **Full command output** (not paraphrased) in collapsible sections
- **SQL query results** with exact output
- **Config validation output** showing success/failure
- **Any errors encountered** and how they were resolved

### 6. Go Version Verification (MANDATORY)

If the PR mentions a minimum Go version requirement (e.g., "Go 1.24 or later"), verify it matches the litestream `go.mod`:

```bash
# Try local repo first, fall back to GitHub API
if [ -f ../litestream/go.mod ]; then
  grep "^go " ../litestream/go.mod
else
  gh api repos/benbjohnson/litestream/contents/go.mod --jq '.content' | base64 -d | grep "^go "
fi
```

- The documented version MUST match or be compatible with `go.mod`
- If `go.mod` says `go 1.24.1`, documentation should say "Go 1.24 or later"
- Flag any mismatch as a **blocking issue**

### 7. Temporary Directory Requirement (MANDATORY)

**ALL test artifacts MUST be created in `/tmp/litestream-review/` — NEVER in source repositories.**

- **Test databases**: `/tmp/litestream-review/test.db`
- **Config files**: `/tmp/litestream-review/litestream.yml`
- **Test scripts**: `/tmp/litestream-review/test.sh`
- **Build artifacts**: `/tmp/litestream-review/dist/`
- **Any generated files**: `/tmp/litestream-review/`

**Setup at start of review:**

```bash
rm -rf /tmp/litestream-review && mkdir -p /tmp/litestream-review
cd /tmp/litestream-review
```

**Cleanup at end of review:**

```bash
rm -rf /tmp/litestream-review
```

**NEVER create files in:**

- `../litestream/` (the Litestream source repo)
- The current documentation repo (except for actual doc edits)
- Any other source repository
- User's home directory

**HARD BLOCK**: You cannot generate a final report until ALL verifications are complete OR each item that cannot be verified has been explicitly acknowledged.

---

## Litestream Binary Location

The Litestream source code MAY be available at `../litestream` (relative). This is optional — not all contributors will have the repo cloned locally.

**If local repo is not available:**
- Use `gh api` to fetch files from GitHub (e.g., `go.mod` for version checks)
- Use the installed `litestream` binary for command testing
- Skip tests that require building from source (acknowledge in report)

If testing requires a specific branch, tag, or unreleased feature:

1. Check if the docs PR references a Litestream PR (e.g., "Documents feature from litestream#862")
2. Build into `/tmp/litestream-review/litestream` (do NOT leave binaries in `../litestream/`):

   ```bash
   (cd ../litestream && go build -o /tmp/litestream-review/litestream ./cmd/litestream)
   ```

3. Use the built binary for testing:

   ```bash
   /tmp/litestream-review/litestream version
   /tmp/litestream-review/litestream replicate ...
   ```

## 0. Check PR Rebase Status

**This MUST be the first check before any other review steps.**

```bash
gh pr view <pr-number> --json mergeStateStatus,mergeable,baseRefName,headRefName,title
```

Evaluate the results:

- `mergeable: MERGEABLE` — PR can be merged cleanly, proceed with review
- `mergeable: CONFLICTING` — PR has merge conflicts, needs rebase
- `mergeStateStatus: BEHIND` — PR is behind base branch, may need rebase
- `mergeStateStatus: BLOCKED` — PR is blocked (may have conflicts or policy issues)

If conflicts are detected, flag immediately and request rebase before proceeding (unless explicitly told to continue anyway).

## 1. Analyze PR

Fetch the PR details and diff:

```bash
gh pr view <pr-number>
gh pr diff <pr-number>
```

From the diff, extract and catalog:

- All code blocks (`bash`, `yaml`, `sh`, `sql`, etc.)
- Environment variables mentioned
- Configuration snippets
- Command-line examples
- Third-party services referenced

Identify which replica type(s) the PR documents:

| Replica Type | Service | Docker Image |
|--------------|---------|--------------|
| `s3` | AWS S3 & S3-compatible | `minio/minio` |
| `gs` | Google Cloud Storage | `fsouza/fake-gcs-server` |
| `oss` | Alibaba Cloud OSS | *(real service only)* |
| `sftp` | SFTP servers | `atmoz/sftp` |
| `nats` | NATS JetStream | `nats:latest -js` |
| `file` | Local filesystem | *(none needed)* |
| `webdav` | WebDAV servers | `bytemark/webdav` |

S3-compatible providers (AWS, MinIO, Backblaze, Wasabi, Cloudflare R2, DigitalOcean, Linode, Scaleway, Vultr, OCI, Filebase, Tigris, Neon) all use the `s3` type with custom endpoints — test with MinIO.

## 2. Create Validation Plan

Outline:

- Testable items found and testing approach (local execution, Docker container, real service, manual)
- Required credentials
- Docker containers needed
- Litestream binary to use (installed vs built from `../litestream`)

In interactive mode, wait for user approval before proceeding.

## 3. Check Credentials

Check `.envrc` for existing credentials if needed:

```bash
cat .envrc 2>/dev/null || echo "No .envrc found"
```

## 4. Spin Up Docker Containers (If Needed)

```bash
# MinIO (S3-compatible)
docker run -d --name litestream-test-minio -p 9000:9000 -p 9001:9001 \
  -e MINIO_ROOT_USER=minioadmin -e MINIO_ROOT_PASSWORD=minioadmin \
  minio/minio server /data --console-address ":9001"

# Fake GCS
docker run -d --name litestream-test-gcs -p 4443:4443 \
  fsouza/fake-gcs-server -scheme http -port 4443

# SFTP
docker run -d --name litestream-test-sftp -p 2222:22 \
  atmoz/sftp testuser:testpass:::upload

# NATS with JetStream
docker run -d --name litestream-test-nats -p 4222:4222 \
  nats:latest -js

# WebDAV
docker run -d --name litestream-test-webdav -p 8080:80 \
  -e USERNAME=user -e PASSWORD=pass \
  bytemark/webdav
```

Use the `litestream-test-*` prefix for easy cleanup.

## 5. Execute Tests

All tests MUST be run in `/tmp/litestream-review/`.

### 5.1 SQL Command Verification (MANDATORY if SQL present)

```bash
mkdir -p /tmp/litestream-review
sqlite3 /tmp/litestream-review/test.db "PRAGMA journal_mode=WAL; CREATE TABLE test(id INTEGER PRIMARY KEY, name TEXT);"
sqlite3 /tmp/litestream-review/test.db "<SQL_FROM_DOCS>"
```

### 5.2 Command Verification (MANDATORY)

```bash
cd /tmp/litestream-review
<COMMAND_FROM_DOCS>
```

Capture exact command, full terminal output, exit code, and any errors/warnings.

### 5.3 Config Verification (MANDATORY if YAML/TOML present)

```bash
cat > /tmp/litestream-review/litestream.yml << 'EOF'
<CONFIG_FROM_DOCS>
EOF

python3 -c "import yaml; yaml.safe_load(open('/tmp/litestream-review/litestream.yml'))" && echo "YAML syntax: VALID" || echo "YAML syntax: INVALID"
```

Validate with the `litestream` binary and check env var placeholder formatting (`${VAR}` or `$VAR`).

### 5.4 Environment Variable Verification (MANDATORY if env vars present)

Check naming conventions against `content/` and verify against `../litestream` source code.

### 5.5 Markdown Lint & Build Check

```bash
npm run lint:markdown
```

## 6. Pattern Comparison

Compare PR changes against existing documentation:

- Outdated env var names or deprecated config syntax
- Missing cross-references
- Style, voice, and `{{< since version="0.5.X" >}}` shortcode consistency
- Code block formatting (language tags and indentation)

## 7. Cleanup

**MANDATORY: Clean up ALL test artifacts before generating the report.**

```bash
docker stop litestream-test-minio litestream-test-gcs litestream-test-sftp \
  litestream-test-nats litestream-test-webdav 2>/dev/null || true
docker rm litestream-test-minio litestream-test-gcs litestream-test-sftp \
  litestream-test-nats litestream-test-webdav 2>/dev/null || true
rm -rf /tmp/litestream-review
```

Verify no test files remain in `../litestream` or the current repo (`git status --short`).

## 8. Generate Report with Verification Evidence

Present a structured report containing:

1. **Verification Summary** table (Commands, SQL, Configs, Env Vars, Go Version: Total / Verified / Passed / Failed / Acknowledged Skips)
2. **Verification Evidence** (tables + collapsible `<details>` blocks with full command/SQL/config output)
3. **Acknowledged Unverified Items** (item, reason, acknowledged status)
4. **Issues Found** split into **Blocking Issues** (`file:line` + suggested fix) and **Suggestions**
5. **Pattern Comparison** observations
6. **Cleanup Confirmation** checklist

In interactive mode, ask if the user wants to leave comments on the PR, apply suggested fixes locally, or just note the findings.
