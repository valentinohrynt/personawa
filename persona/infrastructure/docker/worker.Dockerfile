FROM node:22-alpine AS builder
WORKDIR /app
RUN npm install -g pnpm
COPY package.json pnpm-workspace.yaml tsconfig.base.json ./
COPY packages ./packages
COPY apps/worker ./apps/worker
RUN pnpm install --no-frozen-lockfile --config.dangerously-allow-all-builds=true && pnpm --filter @persona/worker... build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
RUN addgroup -g 1001 persona && adduser -D -u 1001 -G persona persona
COPY --from=builder /app ./
USER persona
CMD ["node", "apps/worker/dist/index.js"]
