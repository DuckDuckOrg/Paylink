#!/usr/bin/env bash
set -euo pipefail

: "${OWNER:?Set OWNER to the GitHub user or organisation}"
: "${REPO:?Set REPO to the repository name}"

if ! command -v gh >/dev/null 2>&1; then
  echo 'GitHub CLI (gh) is required: https://cli.github.com' >&2
  exit 1
fi

gh auth status >/dev/null

echo 'Applying branch protection to main...'
gh api --method PUT "repos/$OWNER/$REPO/branches/main/protection" --input - <<'JSON'
{
  "required_status_checks": {
    "strict": true,
    "contexts": ["build"]
  },
  "enforce_admins": true,
  "required_pull_request_reviews": {
    "required_approving_review_count": 1,
    "dismiss_stale_reviews": true,
    "require_code_owner_reviews": false,
    "require_last_push_approval": false
  },
  "restrictions": null,
  "required_linear_history": true,
  "required_conversation_resolution": true,
  "allow_force_pushes": false,
  "allow_deletions": false,
  "block_creations": false
}
JSON

echo 'Branch protection applied.'
echo 'Verify it in GitHub: Settings -> Branches -> main (look for a shield icon).'
echo 'The "build" check must have run at least once on main before it can be required.'
