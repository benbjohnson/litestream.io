# Review Report Template

Use this checklist and report structure at the end of a `review-docs` run.

## Pre-Report Checklist

Confirm every applicable category before emitting the report:

- [ ] Every `bash`/`sh` command in the PR executed (or explicitly marked unverifiable with reason)
- [ ] Every SQL statement executed against SQLite (or N/A)
- [ ] Every YAML/TOML config syntax-checked and parsed with `litestream` (or N/A)
- [ ] Every referenced env var verified against `../litestream` and `content/` (or N/A)
- [ ] Any Go version prerequisite checked against `go.mod` (or N/A)
- [ ] `npm test`, `npm run build`, and `lychee` link check run
- [ ] Docker containers and `/tmp/litestream-review/` cleaned up; source repos clean

## Report Format

```markdown
## Review Report for PR #<pr-number>

### Verification Summary

| Category | Total | Verified | Passed | Failed | Acknowledged Skips |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Commands | X | X | X | X | X |
| SQL | X | X | X | X | X |
| Configs | X | X | X | X | X |
| Env Vars | X | X | X | X | X |
| Go Version | X | X | X | X | X |
| CI Checks (`npm test` / `build` / `lychee`) | X | X | X | X | X |

**Verification Status:** COMPLETE / INCOMPLETE

### Verification Evidence

#### Commands Verified

| # | Command | Executed | Result |
| :--- | :--- | :--- | :--- |
| 1 | `...` | Yes | PASS |

<details>
<summary>Full Command Output Logs</summary>

**Command 1:** `...`
```text
[verbatim output]
```

</details>

#### Configs / SQL / Env Vars / Go Version

Include summary tables and `<details>` blocks with verbatim outputs for each applicable category.

### Acknowledged Unverified Items

| # | Item | Reason | Acknowledged |
| :--- | :--- | :--- | :--- |
| 1 | `...` | ... | Yes / Pending |

### Issues Found

#### Blocking Issues
1. `file:line` — description  
   **Suggested fix:** ...

#### Suggestions
1. `file:line` — description

### Pattern Comparison
- Notes on style, shortcodes, cross-references, and config syntax consistency.

### Cleanup Confirmation
- [x] Docker containers removed
- [x] `/tmp/litestream-review/` removed
- [x] No test files left in source repos
```
