# syntax=docker/dockerfile:1.7
ARG NODE_VERSION=24.21.0

# base: workspace + native runtime library only. Manifests are copied before
# any source so only a lockfile change invalidates the dependency layers.
FROM node:${NODE_VERSION}-alpine AS base
WORKDIR /app
RUN apk add --no-cache openssl
COPY backend/package.json backend/package-lock.json ./
# Prisma generate needs a syntactically valid URL; no DB is contacted.
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build?schema=public

# deps: full (dev + prod) install for compilation. npm tarballs live in a
# BuildKit cache mount, so a lockfile edit no longer re-downloads everything.
FROM base AS deps
# Source maps are only useful for debugging; removing them in the install layer
# (not a later RUN) keeps them out of the image entirely.
RUN --mount=type=cache,target=/root/.npm,sharing=locked npm ci --no-audit --no-fund \
 && find node_modules -type f -name '*.map' -delete

# prisma: generate the client once for the full dependency tree. Only the
# schema is copied, so schema edits never invalidate the npm install above.
FROM deps AS prisma
COPY backend/prisma ./prisma
# Prisma downloads query/schema engines outside npm's cache; cache that too so
# the production-deps generation below reuses them instead of re-downloading.
RUN --mount=type=cache,target=/root/.cache/prisma npx prisma generate \
 && find node_modules/.prisma/client -type f -name 'libquery_engine-debian-*' -delete

# build: compile only the requested app with the full toolchain available.
FROM prisma AS build
COPY backend/ ./
ARG APP=core-service
RUN npx nest build ${APP}

# development: hot reload. The compose override bind-mounts source over /app
# and keeps node_modules in an anonymous volume seeded from this stage.
FROM prisma AS development
# bash for scripts/verification/verify.sh; Docker CLI + Compose so the shell
# service can run that script's smoke test from inside the container.
RUN apk add --no-cache bash
COPY --from=docker:cli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=docker:cli /usr/local/libexec/docker/cli-plugins/docker-compose /usr/local/libexec/docker/cli-plugins/docker-compose
COPY --from=docker:cli /usr/local/libexec/docker/cli-plugins/docker-buildx /usr/local/libexec/docker/cli-plugins/docker-buildx
COPY backend/ ./
EXPOSE 3000
CMD ["npm", "run", "start:dev"]

# production-deps: direct prod-only install using the SAME npm cache mount.
# This replaces `npm prune --omit=dev`, which was the slowest single step:
# prune walks and unlinks ~545 packages (tens of thousands of files) in the
# overlay filesystem. Extracting the already-cached prod tarballs is faster,
# and the two installs can run concurrently because both start from `base`.
FROM base AS production-deps
RUN --mount=type=cache,target=/root/.npm,sharing=locked npm ci --omit=dev --no-audit --no-fund \
 && find node_modules -type f -name '*.map' -delete
# Reuse the client generated in the `prisma` stage instead of generating a
# second time (which re-downloaded engines and cost ~15s per build).
COPY --from=prisma /app/node_modules/.prisma /app/node_modules/.prisma
COPY --from=prisma /app/node_modules/@prisma/client /app/node_modules/@prisma/client

# production: minimal runtime image. Only Alpine + the Node binary; no npm,
# yarn, headers, compiler, dev tooling or source.
FROM alpine:3.24.2 AS production
WORKDIR /app
ENV NODE_ENV=production
RUN apk add --no-cache openssl tini libstdc++ libgcc \
 && addgroup -g 1000 node \
 && adduser -u 1000 -G node -s /bin/sh -D node
COPY --from=base /usr/local/bin/node /usr/local/bin/node
COPY --from=production-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=production-deps --chown=node:node /app/package.json ./package.json
COPY --from=build --chown=node:node /app/dist ./dist
# Schema + migrations are required at startup by `prisma migrate deploy`.
COPY --chown=node:node backend/prisma ./prisma
USER node
ARG APP=core-service
ENV APP=${APP}
EXPOSE 3000
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["sh", "-c", "node node_modules/prisma/build/index.js migrate deploy && node \"dist/${APP}/src/main.js\""]
