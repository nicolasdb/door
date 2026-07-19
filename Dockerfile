# Door backend container image.
#
# No .git directory is copied into the image, so the running server can't
# `git log` its own version - the build passes it in instead (see the
# GIT_COMMIT* build args below and server/index.js's getGitInfo()).
# Pass them at build time:
#   docker build \
#     --build-arg GIT_COMMIT=$(git rev-parse --short HEAD) \
#     --build-arg GIT_COMMIT_MESSAGE="$(git log -1 --pretty=%s)" \
#     --build-arg GIT_COMMIT_DATE="$(git log -1 --pretty=%cI)" \
#     -t door-backend .
# docker-compose.yml does this automatically from the checked-out repo.

FROM node:20-alpine

# curl is used by the HEALTHCHECK below. tzdata lets TZ (docker-compose.yml)
# select a real IANA zone, so access_tiers.json's daysOfWeek/timeRange can be
# written in local time with correct DST handling instead of fixed UTC.
RUN apk add --no-cache curl tzdata

# Create the non-root user before populating /app, and chown the (still
# empty) dirs up front. A post-hoc `chown -R` over a populated
# node_modules tree is a full recursive walk of thousands of small files -
# on slow/rotational disk that can take minutes; assigning ownership at
# copy time (via --chown below) avoids that walk entirely.
RUN addgroup -S door && adduser -S door -G door

WORKDIR /app

# door_access.log / door_errors.log live here; mount a volume at this path
# (see docker-compose.yml) or they're lost when the container is recreated.
ENV LOG_DIR=/data
RUN mkdir -p /data && chown door:door /app /data

# Install dependencies first so this layer is cached across source changes.
COPY --chown=door:door package.json package-lock.json ./
USER door
RUN npm ci --omit=dev

COPY --chown=door:door server ./server

ARG GIT_COMMIT=unknown
ARG GIT_COMMIT_MESSAGE=""
ARG GIT_COMMIT_DATE=""
ENV GIT_COMMIT=$GIT_COMMIT
ENV GIT_COMMIT_MESSAGE=$GIT_COMMIT_MESSAGE
ENV GIT_COMMIT_DATE=$GIT_COMMIT_DATE

ENV PORT=3000
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -f http://localhost:3000/status.json || exit 1

CMD ["node", "server/index.js"]
