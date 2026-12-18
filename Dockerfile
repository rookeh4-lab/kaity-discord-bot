FROM node:22-alpine AS builder
WORKDIR /app/discord-bot

COPY package*.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM node:22-alpine
WORKDIR /app/discord-bot
ENV NODE_ENV=production

COPY --from=builder /app/discord-bot/package*.json ./
RUN npm ci --omit=dev
COPY --from=builder /app/discord-bot/dist ./dist
COPY assets ./assets

CMD ["node", "--dns-result-order=ipv4first", "dist/index.js"]
