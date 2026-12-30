# Security policy

## Supported versions

Only the latest published release receives security fixes.

## Reporting a vulnerability

Please do not open a public issue. Report privately through GitHub's [security advisories](https://github.com/L-Zlove/prbrief/security/advisories/new) — include the affected version, a description of the problem, and a minimal reproduction if you have one.

You can expect an acknowledgement within a few days and a fix or a written explanation within 14 days.

## What counts as a security issue here

- A crafted diff that makes `prbrief` hang, exhaust memory, or crash unexpectedly
- Leaking a token or any part of the environment into output, logs, or the posted comment
- Path traversal or command injection through file paths, refs, or PR metadata
- Bypassing `--fail-on` or producing a misleading low score for a dangerous change

## Handling of secrets

`prbrief` never reads credentials from the diff or the repository. Tokens are taken from `GITHUB_TOKEN` or `GH_TOKEN`, sent only to `api.github.com`, and never printed.

When running `--comment` in CI, give the token the smallest scope that works: `pull-requests: write` and `contents: read` is enough for the bundled Action.

## Data handling

- Local diff modes make no network requests.
- PR mode calls `api.github.com` only, to read the pull request and its files.
- `--comment` posts the rendered brief as a pull request comment — it is public to anyone who can read the repository.
- No telemetry, no analytics, no third-party endpoints.
