# The application as one image. README, Deployment explains how it is used.
FROM node:26-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Building only checks that there is an address; nothing connects to a database until the application runs.
RUN DATABASE_URL=postgres://localhost/none npm run build && npm prune --omit=dev && rm -rf .next/cache

FROM node:26-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /app ./
USER node
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start"]
