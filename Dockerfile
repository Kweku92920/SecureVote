# Multi-stage persistent hosting build for SecureVote (Express + background workers + built frontend)
FROM node:22-alpine AS builder

WORKDIR /app

# Copy workspace manifests first for optimal Docker layer caching
COPY package.json package-lock.json* ./
COPY backend/package.json ./backend/
COPY frontend/package.json ./frontend/

RUN npm ci || npm install

# Copy application source and build the frontend SPA
COPY backend ./backend
COPY frontend ./frontend

RUN npm run build

# Runtime stage — lean image with production dependencies and built static frontend
FROM node:22-alpine AS runner

ENV NODE_ENV=production
ENV PORT=3000

WORKDIR /app

# Create a non-root user for hardened runtime execution
RUN addgroup -S securevote && adduser -S securevote -G securevote

COPY package.json package-lock.json* ./
COPY backend/package.json ./backend/
COPY frontend/package.json ./frontend/

RUN (npm ci --omit=dev || npm install --omit=dev) && npm cache clean --force

COPY backend ./backend
COPY --from=builder /app/frontend/dist ./frontend/dist

RUN chown -R securevote:securevote /app

USER securevote

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT}/api/health >/dev/null || exit 1

CMD ["node", "backend/src/server.js"]
