# AGENTS.md

This file provides guidance to AI coding agents (Claude Code, Codex, Antigravity, and others) when working in this repository.

## Project Overview

This is the official Litestream website (litestream.io) built with the Hugo static site generator and the Doks theme. Litestream is a streaming SQLite replication tool created by Ben Johnson.

## Architecture

- **Static Site Generator**: Hugo with Doks theme
- **Content Structure**: Markdown files in `content/` organized by section
- **Templates**: Hugo layouts in `layouts/` with custom partials and shortcodes (`since`, `alert`, `version`)
- **Assets**: SCSS stylesheets and JavaScript in `assets/`
- **Configuration**: Split configuration in `config/_default/` with environment-specific overrides

### Key Directories

- `content/`: All site content in Markdown format
  - `docs/`: Main documentation
  - `guides/`: Platform-specific guides (AWS S3, Azure, GCS, etc.)
  - `reference/`: CLI, config, IPC, metrics, and VFS reference
  - `install/`: Installation instructions by platform
- `layouts/`: Hugo template files and shortcodes
- `assets/`: Source CSS (SCSS) and JavaScript
- `static/`: Static assets (images, fonts, etc.)
- `archetypes/`: Content templates for `hugo new`
- `.agents/skills/`: Shared project skills (`add-docs`, `review-docs`), symlinked from `.claude/skills`

## Development Commands

### Local Development

```bash
npm install          # Install dependencies
npm run start        # Start Hugo dev server with live reload
```

### Building

```bash
npm run build        # Build production site
npm run clean        # Clean build artifacts
```

### Testing & Linting

CI (`.github/workflows/lint.yml`) runs:

```bash
npm test             # Run all linters (eslint, stylelint, markdownlint)
npm run build        # Build production site into public/
lychee --no-progress --offline --config lychee.toml --root-dir public 'public/**/*.html'
```

Individual linters:

```bash
npm run lint:scripts   # Lint JavaScript files
npm run lint:styles    # Lint SCSS files
npm run lint:markdown  # Lint Markdown content
```

### Content Creation

```bash
hugo new docs/section/TITLE/index.md    # Create new documentation page
```

## Content Guidelines

- Documentation uses Hugo's built-in markup with Goldmark renderer
- Code blocks use syntax highlighting with Dracula theme
- Images should be optimized and placed in appropriate `static/` subdirectories
- Cross-references between pages use Hugo's internal link syntax
- Use `{{< since version="0.5.X" >}}` for newly introduced features/options
- Do not include AI attribution or co-author trailers in commits or PRs

## Configuration

- Main config: `config/_default/config.toml`
- Site parameters: `config/_default/params.toml`
- Litestream version is centrally managed in `hugo.yaml` params

## Multi-Version Documentation

This project maintains two active documentation versions:

- **`main` branch**: v0.5.x documentation (latest stable)
- **`docs-v0.3` branch**: v0.3.x documentation (maintenance/critical fixes only)

### When Making Documentation Changes

**Before you start:**

1. Identify the type of change: bug fix, new feature, or breaking change
2. Check if the issue/feature exists in both v0.3.x and v0.5.x versions
3. Review version-specific differences (configs, capabilities, APIs)
4. Determine which branch(es) need updates

**Update both branches when:**

- Documentation bugs (typos, broken links, clarity issues)
- Platform-specific guides (unless the feature does not exist in v0.3)
- General concepts and how-it-works content
- Installation instructions (unless v0.3-specific)

**Update only one branch when:**

- Version-specific features (new in v0.5.x)
- Breaking changes and migrations
- Deprecated features (v0.3 only)
- Version-specific configuration options

**Cross-branch workflow:**

- Create PR for primary branch first
- If applicable to both, switch branches and apply the same changes
- Adjust for version-specific differences
- Cross-reference issues/PRs between branches

## Deployment

The `main` branch (v0.5.x docs) automatically deploys to GitHub Pages via `.github/workflows/deploy.yml` when changes are pushed. The `docs-v0.3` branch is maintained separately for the v0.3.x documentation.
