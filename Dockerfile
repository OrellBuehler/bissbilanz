# syntax=docker/dockerfile:1

# Build stage - install dependencies (bun version must match .bun-version)
FROM oven/bun:1.4.2-alpine AS deps
WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

# Build stage - build the app
FROM oven/bun:1.4.2-alpine AS builder
WORKDIR /app

ARG APP_VERSION=dev
ARG GIT_HASH=unknown
ARG BUILD_TIMESTAMP=unknown

COPY --from=deps /app/node_modules ./node_modules
COPY . .

ENV VITE_APP_VERSION=${APP_VERSION}
ENV VITE_GIT_HASH=${GIT_HASH}
ENV VITE_BUILD_TIMESTAMP=${BUILD_TIMESTAMP}

# The Sentry token only exists for the length of this step: vite uploads the
# source maps to the release named after APP_VERSION, and the browser never
# gets served one. The server's own maps stay: Bun uses them for stack traces.
RUN --mount=type=secret,id=sentry_auth_token \
    SENTRY_AUTH_TOKEN="$(cat /run/secrets/sentry_auth_token 2>/dev/null || true)" \
    bun --bun run build && find build/client \( -name '*.map' -o -name '*.map.gz' -o -name '*.map.br' \) -delete

# The command line tools of docs/self-hosting.md: accounts, admins.
RUN bun build scripts/account.ts scripts/admin.ts --target=bun --outdir=cli

# drizzle-kit alone reads the snapshots.
RUN rm drizzle/meta/*_snapshot.json

RUN echo "GIT_HASH=${GIT_HASH}" > /app/version.txt && \
    echo "BUILD_TIMESTAMP=${BUILD_TIMESTAMP}" >> /app/version.txt

# The backend. It loads sharp's image library at run time, so it needs cgo.
FROM golang:1.27-alpine AS backend
WORKDIR /backend
RUN apk --no-cache add gcc musl-dev
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/cmd ./cmd
COPY backend/internal ./internal
RUN go build -trimpath -ldflags="-s -w" -o /server ./cmd/server
# What is left goes into the image: error reports show the lines around each frame.
RUN find . -type f \( ! -name '*.go' -o -name '*_test.go' \) -delete

# The server build has its packages inside. Only the two with native code are loaded from
# node_modules (`ssr.noExternal` in vite.config.ts), and the backend takes sharp's image library.
FROM oven/bun:1.4.2-alpine AS native-deps
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production
WORKDIR /native
RUN cd /app && tar -c \
        node_modules/sharp node_modules/@img/colour node_modules/@img/*linuxmusl* \
        node_modules/detect-libc node_modules/semver \
        node_modules/bcrypt node_modules/node-gyp-build \
    | tar -x -C /native

# Production stage - minimal runtime
FROM oven/bun:1.4.2-alpine AS runner
WORKDIR /app

# Runtime-visible version, read by GET /api/health so the post-deploy smoke
# check can confirm the release tag actually made it to the running container.
ARG APP_VERSION=dev
ENV APP_VERSION=${APP_VERSION}

# The base image ships openssl 3.5.7-r0 (CVE-2026-14456), musl 1.2.5-r12
# (CVE-2026-107891), zlib 1.3.2-r0 (CVE-2026-85091) and busybox 1.37.0-r20
# (CVE-2026-140044). Alpine has the fixes,
# so pull them in here rather than waiting for a rebased bun image.
RUN apk --no-cache upgrade busybox busybox-binsh ssl_client libcrypto3 libssl3 musl musl-utils zlib

RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 sveltekit

COPY --from=builder --chown=sveltekit:nodejs /app/build ./build
COPY --from=builder --chown=sveltekit:nodejs /app/cli ./cli
COPY --from=builder --chown=sveltekit:nodejs /app/package.json ./
COPY --from=native-deps --chown=sveltekit:nodejs /native/node_modules ./node_modules
COPY --from=builder --chown=sveltekit:nodejs /app/drizzle ./drizzle
COPY --from=builder --chown=sveltekit:nodejs /app/version.txt ./
COPY --from=backend /server ./server
COPY --from=backend /backend ./backend

RUN mkdir -p /app/uploads && chown sveltekit:nodejs /app/uploads

USER sveltekit

EXPOSE 3000

ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0
# adapter-bun defaults the request body cap to 512K, and Bun answers a
# larger Content-Length with an empty 413 before any route runs. The AI task
# photo route accepts 10 x 10MB, so anything below that silently drops meals.
# Food package imports take up to 200MB, so keep the cap above that.
ENV BODY_SIZE_LIMIT=250M
# Bun closes a connection idle for 10s by default; a big package upload or its
# import can be silent longer than that. 255s is Bun's maximum.
ENV CONNECTION_IDLE_TIMEOUT=255

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD wget --no-verbose --tries=1 --spider http://localhost:3000/api/health || exit 1

# The backend starts the page server itself, on a socket. The TypeScript backend is still in
# this image: `bun --smol ./build/index.js` as the command runs it instead, on the same data.
ENV PAGES_COMMAND="bun --smol ./build/index.js"

CMD ["./server"]
