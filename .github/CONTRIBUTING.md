# Contributing

## Workflow

1. Create a branch from `main`.
2. Make the change and keep it minimal.
3. Run `./scripts/verification/verify.sh`.
4. Open a pull request into `main`. The CI job named `build` must pass and at least
   one approval is required before merge.

Never commit `.env`, `node_modules/`, `dist/`, or `coverage/`.

## Enabling branch protection on GitHub

These steps must be performed by a repository admin **on GitHub**. They cannot be
enabled by files in the repository; this document only records the required
settings. Do not claim protection is active until GitHub shows it.

1. Push the repository to GitHub and confirm the `CI` workflow has run at least
   once on `main` (the `build` check must exist before it can be required).
2. Open **Settings → Branches → Branch protection rules → Add rule**.
3. Branch name pattern: `main`.
4. Enable **Require a pull request before merging**.
5. Enable **Require approvals** and set it to `1`.
6. Enable **Dismiss stale pull request approvals when new commits are pushed**.
7. Enable **Require status checks to pass before merging**.
8. Enable **Require branches to be up to date before merging**.
9. Search for and add the status check named `build`.
10. Enable **Require conversation resolution before merging**.
11. Enable **Include administrators**.
12. Disable **Allow force pushes** and **Allow deletions**.
13. Click **Create** and verify that `main` shows a shield icon.

### Applying the same settings with the GitHub CLI

After setting `OWNER` and `REPO`, run:

```bash
OWNER=your-user-or-org REPO=paylink ./scripts/github/protect-main.sh
```

The script uses the classic Branch Protection API. Confirm the result in the
GitHub UI; exit code 0 alone is not proof that the rule is active.
