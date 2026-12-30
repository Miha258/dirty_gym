# Один образ для API (разом із PWA), воркера й міграцій: версії завжди збігаються.
FROM node:22-alpine AS web
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html vite.config.ts tsconfig.json ./
COPY public public
COPY src src
RUN npx vite build

FROM node:22-alpine AS server
WORKDIR /app
COPY server/package.json server/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY server/tsconfig.json server/catalog.json ./
COPY server/src src
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM node:22-alpine
ENV NODE_ENV=production WEB_ROOT=/app/web
WORKDIR /app
COPY --from=server /app/package.json /app/catalog.json ./
COPY --from=server /app/node_modules node_modules
COPY --from=server /app/dist dist
COPY server/migrations migrations
COPY --from=web /app/dist web
USER 1000:1000
EXPOSE 3100 9464
CMD ["node", "dist/main.js"]
