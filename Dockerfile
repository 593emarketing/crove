FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
ENV DATA_DIR=/app/data
# Auto 180° bake on upload for inverted portrait mounts (set BAKE_FLIP=0 to disable)
ENV BAKE_FLIP=1

RUN addgroup -S nodejs && adduser -S nextjs -G nodejs
RUN apk add --no-cache ffmpeg \
  && mkdir -p /app/data/videos \
  && chown -R nextjs:nodejs /app/data

COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --chown=nextjs:nodejs tv-server.cjs ./tv-server.cjs

USER nextjs
EXPOSE 3000
VOLUME ["/app/data"]
# tv-server serves /api/media with real Content-Length (fixes Smart TV black screens)
CMD ["node", "tv-server.cjs"]
