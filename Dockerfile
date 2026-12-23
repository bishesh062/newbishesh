# syntax=docker/dockerfile:1
# One image for the API (which also serves the built web app) and the background worker.
#   docker build -t sahayog-health .
# See docs/deployment.md. Not built on the development machine (no Docker there); CI builds it.

# ---- Build the web app ----------------------------------------------------------------------
FROM node:24-alpine AS client-build
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --workspace client --include-workspace-root=false --ignore-scripts
COPY client client
# Build-time settings for the web app (public values only; never put secrets here).
ARG VITE_APP_NAME="Sahayog Health"
ARG VITE_MAP_TILE_URL=""
ARG VITE_MAP_TILE_ATTRIBUTION=""
RUN npm run build -w client

# ---- Runtime ----------------------------------------------------------------------------------
FROM node:24-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --workspace server --include-workspace-root=false --omit=dev --ignore-scripts && npm cache clean --force
COPY server/src server/src
COPY server/scripts server/scripts
COPY --from=client-build /app/client/dist client/dist
# Uploaded documents are stored in MongoDB by default (STORAGE_DRIVER=gridfs). With
# STORAGE_DRIVER=local they go to /data/storage instead: mount a private volume there.
RUN mkdir -p /data/storage && chown -R node:node /data
ENV PORT=4000 CLIENT_DIST_DIR=/app/client/dist STORAGE_LOCAL_DIR=/data/storage
USER node
WORKDIR /app/server
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -qO- http://127.0.0.1:4000/api/health >/dev/null || exit 1
CMD ["node", "src/server.js"]
