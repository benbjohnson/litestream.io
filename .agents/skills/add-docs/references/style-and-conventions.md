# Style, Conventions, and Branch Rules

Reference material for the `add-docs` skill in `litestream.io`.

## Version and Branch Assessment

`litestream.io` maintains two documentation branches:

- **`main`**: v0.5.x documentation (latest stable)
- **`docs-v0.3`**: v0.3.x documentation (maintenance fixes only)

| Condition | Branch Decision |
| :--- | :--- |
| Mentions `v0.5`, new feature, breaking change, or migration | `main` only |
| Mentions `v0.3` specifically | `docs-v0.3` only |
| Doc bug, typo, or clarity fix (no version specified) | Both branches |
| New provider/platform guide | `main` only (default) |
| References a PR merged to `benbjohnson/litestream` `main` | `main` only |

Default to **`main` only** when uncertain.

## Frontmatter and Dates

Use **yesterday's UTC date** to avoid Hugo's future-date exclusion across timezones:

```bash
python3 -c 'from datetime import datetime, timedelta, timezone; print((datetime.now(timezone.utc) - timedelta(days=1)).strftime("%Y-%m-%dT00:00:00Z"))'
```

Frontmatter template for a new replica guide (`content/guides/<provider>/index.md`):

```yaml
---
title: "Replicating to [Provider Name]"
date: YYYY-MM-DDT00:00:00Z
layout: docs
menu:
  docs:
    parent: "replica-guides"
weight: NNN
---
```

When adding a new guide, also update:

1. `content/guides/_index.md` — add the guide to the listing
2. `content/reference/config.md` — add configuration options if applicable

## Shortcodes

Available Hugo shortcodes in `layouts/shortcodes/`:

- `{{< since version="0.5.19" >}}` — badge for newly introduced options, flags, commands, or metrics
- `{{< alert icon="⚠️" text="..." >}}` — callout banners for warnings or notes
- `{{< version >}}` — renders `params.litestreamVersion` from `hugo.yaml`

## Go Version Prerequisite Check

If a page mentions a minimum Go version (e.g., "Go 1.26 or later"), verify it against `litestream`'s `go.mod`:

```bash
if [ -f ../litestream/go.mod ]; then
  grep "^go " ../litestream/go.mod
else
  gh api repos/benbjohnson/litestream/contents/go.mod --jq '.content' | base64 -d | grep "^go "
fi
```

Match the major.minor version (e.g., `go 1.26.11` → `"Go 1.26 or later"`).

## Commit and PR Format

Do **not** include AI attribution, "Generated with Claude", or co-author trailers.

```bash
git add -A
git commit -m "docs(<scope>): <subject>

Closes #<issue-number>"
git push -u origin docs/<issue-number>-<short-description>
gh pr create --title "docs(<scope>): <subject>" --body "## Summary
- <bullet points of changes>

Closes #<issue-number>

## Test plan
- [ ] \`npm test\` passes
- [ ] \`npm run build\` succeeds
- [ ] Internal links verified (\`lychee\`)
- [ ] Content matches existing style/voice"
```

## Multi-Branch (`docs-v0.3`) Procedure

Only run when the assessment requires updating `docs-v0.3`:

```bash
git fetch origin
git checkout docs-v0.3
git pull --ff-only origin docs-v0.3
git checkout -b docs/<issue-number>-<short-description>-v0.3
```

Apply v0.3-appropriate edits, run `npm test` and `npm run build`, open a PR targeting `--base docs-v0.3`, and link to the `main` PR.
