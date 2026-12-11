# Security policy

Do not open a public issue for a vulnerability. Use GitHub's private
"Report a vulnerability" flow, or contact the repository owner directly.

Supported versions: the latest commit on `main`.

Never commit `.env`, tokens, passwords, or other credentials. Local defaults in
`.env.example`, `backend/.env.example` and `docker/docker-compose.yml` are
development-only placeholders and must be overridden in any shared environment.

## Deployment exposure

- S1 is the only public application service. S2–S7 must not publish host ports.
- `docker-compose.override.yml` mounts the Docker socket into the `shell`
  profile container. That container is a privileged local tool; never expose it
  or run it on an untrusted host.
- Portainer mounts the Docker socket and publishes `9000`/`9443`. Remove it from
  a public deployment or place it behind authentication and TLS.
- Set `BETTER_AUTH_SECRET` to at least 32 random characters and
  `TOPUPNET_WEBHOOK_SECRET` to a random value outside local development.
- `ARCJET_MODE=DRY_RUN` is the default so a missing or wrong Arcjet key cannot
  silently block traffic. Set `LIVE` only after configuring the key.
