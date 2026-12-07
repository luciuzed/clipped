FROM node:24-bookworm-slim AS base
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && install -d -o node -g node /data

FROM node:24-bookworm-slim AS workspace
WORKDIR /app
COPY package.json package-lock.json LICENSE ./
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json
COPY shared/package.json shared/package.json

FROM workspace AS build
RUN npm ci --no-audit --no-fund
COPY backend ./backend
COPY frontend ./frontend
COPY shared ./shared
RUN npm run build

FROM workspace AS dependencies
RUN npm ci --omit=dev --workspace backend --workspace shared --no-audit --no-fund

FROM base AS development
COPY --from=build --chown=node:node /app /app
USER node
ENV HOST=0.0.0.0 DATA_DIR=/data
CMD ["npm", "run", "dev"]

FROM base AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 DATA_DIR=/data
COPY --from=dependencies /app/node_modules ./node_modules
COPY --from=dependencies /app/backend ./backend
COPY --from=dependencies /app/package.json /app/LICENSE ./
COPY --from=build /app/shared ./shared
COPY --from=build /app/backend/dist ./backend/dist
COPY --from=build /app/backend/migrations ./backend/migrations
COPY --from=build /app/frontend/dist ./frontend/dist
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]
CMD ["node", "backend/dist/index.js", "--built"]
