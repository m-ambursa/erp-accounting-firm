# Runs the API, the worker, migrations, the seed and restores. Compose picks the command.
FROM node:22-alpine AS build
WORKDIR /repo
RUN corepack enable
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages packages
COPY apps/api apps/api
RUN pnpm install --frozen-lockfile --filter @ap/api...
RUN pnpm build:packages && pnpm --filter @ap/api build && pnpm --filter @ap/api deploy --prod --legacy /out

FROM node:22-alpine
# The client version must match the database server, or its dumps may not restore.
RUN apk add --no-cache postgresql16-client
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out ./
RUN mkdir -p /data && chown node:node /data
ENV STORAGE_LOCAL_DIR=/data
USER node
EXPOSE 4000
CMD ["node", "dist/main.js"]
