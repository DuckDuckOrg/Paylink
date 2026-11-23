# Security policy

Do not open a public issue for a vulnerability. Use GitHub's private
"Report a vulnerability" flow, or contact the repository owner directly.

Supported versions: the latest commit on `main`.

Never commit `.env`, tokens, passwords, or other credentials. Local defaults in
`.env.example` and `docker/docker-compose.yml` are development-only placeholders
and must be overridden in any shared environment.
