# Repository Guidelines

## Project Structure & Module Organization

This repository distributes one agent skill, not a website or npm package. `skills/webmcp/SKILL.md` defines its workflow. Put detailed guidance in `skills/webmcp/references/`: `api.md` covers the WebMCP API, while `tool-design.md`, `security.md`, `testing.md`, and `frameworks.md` cover their named topics. `skills/webmcp/scripts/check-invisible.mjs` is the only executable source file. The root `README.md` explains installation and scope in English and Traditional Chinese. There are no project assets or test directories.

## Build, Test, and Development Commands

There is no build step, package manifest, or local server. Run these checks from the repository root:

```sh
node --check skills/webmcp/scripts/check-invisible.mjs
node skills/webmcp/scripts/check-invisible.mjs skills/webmcp
```

The first checks JavaScript syntax; the second scans skill files for invisible characters. `npx skills add kurotanshi/webmcp-skill` in the README is an installation example for users, not a repository test.

## Coding Style & Naming Conventions

Keep Markdown sections short, with descriptive headings and fenced, runnable examples. Use lowercase, hyphenated reference filenames such as `tool-design.md`. Match the existing script's JavaScript style: two-space indentation, single quotes, and no semicolons. No formatter or linter is configured. Keep `README.md` and the skill workflow aligned when changing installation steps, file paths, or behavior.

## Testing Guidelines

There is no automated test suite or coverage target in this repository. For script edits, run both commands above and test any new behavior with a representative file. For changes to WebMCP examples or claims, review the matching reference and validate against the current specification; `references/testing.md` describes Vitest and browser checks for sites that **use** the skill, not tests for this repository.

## Commit & Pull Request Guidelines

Commit messages follow Conventional Commits: `<type>: <description>`, with a type such as `feat`, `fix`, `docs` or `chore`, for example `docs: clarify tool registration guidance`. In a pull request, describe the affected skill or reference files, why the guidance changed, and which checks you ran. Link a relevant issue when one exists; include screenshots only for a visual change.
