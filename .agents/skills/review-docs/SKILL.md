---
name: review-docs
description: >-
  Review a litestream.io documentation PR for technical accuracy by executing
  documented commands, validating YAML configs and SQL, verifying env vars,
  Go versions, CI builds, and internal links. Use when reviewing a docs PR
  (e.g., "review docs PR #153" or "/review-docs 153").
---

# Review Documentation PR

Review documentation PR `#<pr-number>` for technical accuracy and consistency with `litestream.io` patterns and CI gates.

If no PR number is provided, ask: `"What PR number would you like to review?"`

**Execution Mode:**
- **Interactive (direct user invocation):** Present the validation plan in Step 2 for approval before running tests, and ask for explicit acknowledgment of any unverifiable items before generating the final report.
- **Autonomous (swarm / automated reviewer):** Execute the validation plan directly, capture all evidence, and clearly list any unverifiable items with reasons in the report for coordinator/human acknowledgment.

## Non-Negotiable Rules

1. **Test every documented artifact:**
   - **Shell commands (`bash`, `sh`)** — execute locally or in Docker (emulate S3 with MinIO, GCS with `fake-gcs-server`, etc.).
   - **SQL statements** — execute against a real SQLite WAL database and verify output.
   - **YAML/TOML configs** — syntax-validate and test parsing with the `litestream` CLI.
   - **Environment variables** — verify names against `../litestream` source and existing docs in `content/`.
   - **Go version claims** — verify against `../litestream/go.mod` (or GitHub API fallback).
2. **Isolate all test artifacts in `/tmp/litestream-review/`:** Never create test DBs, configs, scripts, or built binaries inside `../litestream/` or the `litestream.io` repo. Clean up `/tmp/litestream-review/` and any `litestream-test-*` Docker containers before reporting.
3. **Capture verbatim evidence:** Include full, unparaphrased command/SQL/config outputs in the report. Never silently skip an item.

## Workflow

1. **Check rebase status first:**

   ```bash
   gh pr view <pr-number> --json mergeStateStatus,mergeable,baseRefName,headRefName,title
   ```

   If `mergeable` is `CONFLICTING` (or significantly `BEHIND`), flag it before reviewing.
2. **Analyze PR & build validation plan:** Run `gh pr view <pr-number>` and `gh pr diff <pr-number>`. Catalog all commands, SQL, configs, env vars, Go version claims, and replica types. Determine whether to use the installed `litestream` binary or build from `../litestream` into `/tmp/litestream-review/litestream`.
3. **Run verifications:** Follow [verification guide](references/verification-guide.md) for Docker container setup, SQL/command/config/env-var/Go-version checks, and cleanup.
4. **Run repo CI checks** (on the PR branch):

   ```bash
   npm test
   npm run build
   if command -v lychee >/dev/null 2>&1; then
     lychee --no-progress --offline --config lychee.toml --root-dir public 'public/**/*.html'
   fi
   ```

5. **Compare against existing patterns:** Check `content/` for outdated env var names, deprecated config syntax, missing cross-references, `{{< since >}}` shortcodes, and consistent formatting.
6. **Clean up & verify clean git trees:** Stop/remove `litestream-test-*` containers, `rm -rf /tmp/litestream-review`, and confirm `git status --short` is clean in both `../litestream` and `litestream.io`.
7. **Generate report:** Use the checklist and evidence format in [report template](references/report-template.md).
