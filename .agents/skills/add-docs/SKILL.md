---
name: add-docs
description: >-
  Create a documentation PR from a GitHub issue in litestream.io, matching the
  existing style, voice, and CI checks. Use when implementing a documentation
  issue (e.g., "add docs for issue #392" or "/add-docs 392").
---

# Add Documentation

Implement documentation for a `litestream.io` GitHub issue (`<issue-number>`) and submit a PR matching existing style, voice, and CI requirements.

If no issue number is provided, ask: `"What issue number contains the documentation request?"`

When an issue number is provided, execute autonomously from branch creation through PR submission without asking for confirmation unless blocked by an unrecoverable error.

## Workflow

1. **Understand the issue & check open PRs** — run `gh issue view <issue-number>` and `gh pr list --state open --limit 50` to check for existing or community PRs addressing the same issue or files before authoring. Identify the doc type (guide, reference, install, concept), target files, and any referenced `benbjohnson/litestream` PRs or commits. When `../litestream` is available locally, verify exact config keys, CLI flags, env vars, defaults, and behavior directly against the source.
2. **Determine target branch(es)** — `main` is v0.5.x (default for all new features, v0.5 changes, new guides, or PRs referencing `litestream` main); `docs-v0.3` is maintenance-only. See [style and conventions](references/style-and-conventions.md#version-and-branch-assessment) for the full decision table.
3. **Research third-party docs (if applicable)** — for external cloud providers or storage backends, verify current endpoints, regions, IAM permissions, and CLI steps against official provider docs and link to them.
4. **Match existing patterns** — read 2–3 similar pages in `content/guides/` or `content/reference/` before editing. Follow [style and conventions](references/style-and-conventions.md) for frontmatter, shortcodes (`{{< since >}}`, `{{< alert >}}`, `{{< version >}}`), Go version checks, and portable dates:
   - Verify every `{{< since version="..." >}}` badge against `git -C ../litestream tag --contains <commit>` (or the GitHub API) so the version matches the first release containing the commit.
   - Hugo `{{< alert >}}` shortcodes render raw HTML inside `text="..."` — use `<code>` and `<strong>`, **not** Markdown backticks or `**bold**`.
5. **Create a fresh branch from `origin/main`:**

   ```bash
   git fetch origin
   git status --porcelain
   git checkout main
   git pull --ff-only origin main
   git checkout -b docs/<issue-number>-<short-description>
   ```

6. **Implement the documentation** — edit/create the required pages, update index listings (`content/guides/_index.md`, `content/reference/_index.md`) when adding new pages, and keep cross-references valid.
7. **Run verification gates** (matching `.github/workflows/lint.yml`):

   ```bash
   npm test
   npm run build
   if command -v lychee >/dev/null 2>&1; then
     lychee --no-progress --offline --config lychee.toml --root-dir public 'public/**/*.html'
   fi
   ```

   Fix all lint, build, and internal-link errors before committing.
8. **Commit and open PR** — do **not** include AI attribution or co-author trailers. Use conventional commit format (`docs(<scope>): <subject>`) with `Closes #<issue-number>` in the commit body and PR description. See [style and conventions](references/style-and-conventions.md#commit-and-pr-format).
9. **Multi-branch follow-up (if applicable)** — if Step 2 determined `docs-v0.3` also needs the fix, repeat from a fresh `docs-v0.3` branch (`docs/<issue-number>-<short-description>-v0.3`) and link the `main` PR.

## Final Output

Report the created PR(s) in this format:

```text
✓ Created PR #<pr-number> that addresses issue #<issue-number>
  URL: <pr-url>
```
