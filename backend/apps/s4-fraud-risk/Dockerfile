# syntax=docker/dockerfile:1.7
# Independent image for the s4-fraud-risk service. The build context is backend/ so the
# service can compile its local @paylink/platform dependency.
ARG NODE_VERSION=24.22.3

FROM node:${NODE_VERSION}-alpine AS base
WORKDIR /app
RUN apk add --no-cache openssl

# Platform is a local file: dependency; install and build it first so the
# service resolves its compiled JavaScript and type declarations.
COPY platform/package.json platform/package-lock.json ./platform/
RUN --mount=type=cache,target=/root/.npm,sharing=shared \
    cd platform && npm ci --no-audit --no-fund

FROM base AS build
COPY platform ./platform
RUN cd platform && npm run build

COPY apps/s4-fraud-risk/package.json apps/s4-fraud-risk/package-lock.json apps/s4-fraud-risk/.npmrc ./apps/s4-fraud-risk/
RUN --mount=type=cache,target=/root/.npm,sharing=shared \
    cd apps/s4-fraud-risk && npm ci --no-audit --no-fund

COPY apps/s4-fraud-risk/prisma ./apps/s4-fraud-risk/prisma
COPY apps/s4-fraud-risk/src ./apps/s4-fraud-risk/src
COPY apps/s4-fraud-risk/tsconfig.json apps/s4-fraud-risk/tsconfig.build.json ./apps/s4-fraud-risk/
RUN --mount=type=cache,target=/root/.cache/prisma \
    cd apps/s4-fraud-risk && npx prisma generate && npm run build

# Production dependency tree, with the generated Prisma client from the build.
FROM base AS production-deps
COPY apps/s4-fraud-risk/package.json apps/s4-fraud-risk/package-lock.json apps/s4-fraud-risk/.npmrc ./apps/s4-fraud-risk/
RUN --mount=type=cache,target=/root/.npm,sharing=shared \
    cd apps/s4-fraud-risk && npm ci --omit=dev --no-audit --no-fund
COPY --from=build /app/apps/s4-fraud-risk/node_modules/.prisma ./apps/s4-fraud-risk/node_modules/.prisma
COPY --from=build /app/apps/s4-fraud-risk/node_modules/@prisma/client ./apps/s4-fraud-risk/node_modules/@prisma/client

FROM alpine:3.25.1 AS runtime
WORKDIR /app
ENV NODE_ENV=production
RUN apk add --no-cache openssl tini libstdc++ libgcc \
 && addgroup -g 1000 node \
 && adduser -u 1000 -G node -s /bin/sh -D node
COPY --from=base /usr/local/bin/node /usr/local/bin/node
COPY --from=production-deps --chown=node:node /app/apps/s4-fraud-risk/node_modules ./apps/s4-fraud-risk/node_modules
COPY --from=build --chown=node:node /app/platform/dist ./apps/s4-fraud-risk/node_modules/@paylink/platform/dist
COPY --from=build --chown=node:node /app/apps/s4-fraud-risk/dist ./apps/s4-fraud-risk/dist
COPY apps/s4-fraud-risk/package.json ./apps/s4-fraud-risk/package.json
WORKDIR /app/apps/s4-fraud-risk
USER node
ENV NODE_PATH=/app/apps/s4-fraud-risk/node_modules
EXPOSE 3000
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "dist/main.js"]

# One-shot migration job: Prisma CLI and this service schema only, not the
# application build tree. Keep the Prisma version in sync with package.json.
FROM node:${NODE_VERSION}-alpine AS migrate
WORKDIR /app
RUN apk add --no-cache openssl
RUN --mount=type=cache,target=/root/.npm \
    npm i -g prisma@6.19.3 --no-audit --no-fund
COPY apps/s4-fraud-risk/prisma ./prisma
CMD ["prisma", "migrate", "deploy"]

# Hot-reload development target. Compose bind-mounts backend/ over /app and
# keeps each node_modules directory in an anonymous volume.
FROM build AS development
RUN apk add --no-cache bash
WORKDIR /app/apps/s4-fraud-risk
EXPOSE 3000
# tsx/esbuild do not emit decorator metadata, which Nest DI needs; compile with tsc and run the output.
CMD ["sh", "-c", "[ -f /app/platform/dist/index.js ] || npm --prefix /app/platform run build; npx tsc -p tsconfig.build.json --watch --preserveWatchOutput & until [ -f dist/main.js ]; do sleep 1; done; exec node --watch dist/main.js"]
