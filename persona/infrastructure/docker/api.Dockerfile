FROM node:22-alpine AS builder
WORKDIR /app
RUN npm install -g pnpm
COPY package.json pnpm-workspace.yaml tsconfig.base.json ./
COPY packages ./packages
COPY apps/api ./apps/api
RUN pnpm install --no-frozen-lockfile --config.dangerously-allow-all-builds=true && pnpm --filter @persona/api... build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
RUN addgroup -g 1001 persona && adduser -D -u 1001 -G persona persona
COPY --from=builder /app ./
USER persona
EXPOSE 3100
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s CMD wget -qO- http://127.0.0.1:3100/health || exit 1
CMD ["node", "apps/api/dist/index.js"]
