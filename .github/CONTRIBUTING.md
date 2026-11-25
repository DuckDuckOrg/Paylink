# Contributing

## Workflow

1. Create a branch from `main`.
2. Make the change and keep it minimal.
3. Run `./scripts/verification/verify.sh`.
4. If you changed `.puml` files, run
   `find docs -name '*.puml' -print0 | xargs -0 -r plantuml -checkonly`.
   Docs-only changes skip CI application jobs, so this check must be run locally.
5. Open a pull request into `main`. The CI job named `ci` must pass and at least
   one approval is required before merge.

Never commit `.env`, `node_modules/`, `dist/`, or `coverage/`.
