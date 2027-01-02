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

# The Sentry token only exists for the length of this step: vite uploads the source maps to
# the release named after APP_VERSION, and nobody gets served one. What the TypeScript server
# is made of stays behind: the backend needs the files for the browser and the finished pages.
RUN --mount=type=secret,id=sentry_auth_token \
    SENTRY_AUTH_TOKEN="$(cat /run/secrets/sentry_auth_token 2>/dev/null || true)" \
    bun --bun run build && \
    mkdir web && mv build/client build/pages web/ && \
    find web \( -name '*.map' -o -name '*.map.gz' -o -name '*.map.br' \) -delete

# drizzle-kit alone reads the snapshots.
RUN rm drizzle/meta/*_snapshot.json

# The image library the backend loads, out of the package of sharp.
RUN mkdir libvips && cd node_modules/@img/sharp-libvips-linuxmusl-* && \
    cp README.md /app/libvips/ && cp lib/libvips-cpp.so.* /app/libvips/libvips-cpp.so

RUN echo "GIT_HASH=${GIT_HASH}" > /app/version.txt && \
    echo "BUILD_TIMESTAMP=${BUILD_TIMESTAMP}" >> /app/version.txt

# The backend loads the image library at run time, so it needs cgo.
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

# Production stage - the backend and what it serves. Alpine, not distroless: the image library
# wants musl and libstdc++, and a server with a shell is easier to look into.
FROM alpine:3.25 AS runner
WORKDIR /app

# Runtime-visible version, read by GET /api/health so the post-deploy smoke
# check can confirm the release tag actually made it to the running container.
ARG APP_VERSION=dev
ENV APP_VERSION=${APP_VERSION}

# Fixes Alpine published since the base image was built come in here.
RUN apk --no-cache upgrade && apk --no-cache add ca-certificates libstdc++

# The ids own the files in the volumes of running servers.
RUN addgroup --system --gid 1001 app && \
    adduser --system --uid 1001 --ingroup app app

COPY --from=builder /app/web ./web
COPY --from=builder /app/libvips ./libvips
COPY --from=builder /app/drizzle ./drizzle
COPY --from=builder /app/version.txt ./
COPY --from=backend /server ./server
COPY --from=backend /backend ./backend

RUN mkdir -p /app/uploads && chown app:app /app/uploads

USER app

EXPOSE 3000

ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0
ENV WEB_DIR=/app/web
ENV VIPS_LIBRARY=/app/libvips/libvips-cpp.so
# The AI task photo route accepts 10 x 10MB, and food package imports take up
# to 200MB, so keep the cap above that.
ENV BODY_SIZE_LIMIT=250M
# A big package upload or its import can be silent for a while.
ENV CONNECTION_IDLE_TIMEOUT=255

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD wget --no-verbose --tries=1 --spider "http://127.0.0.1:${PORT}/api/health" || exit 1

CMD ["./server"]
