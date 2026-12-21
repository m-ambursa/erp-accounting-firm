# Runs the API, the worker, migrations, the seed and restores. Compose picks the command.
FROM node:22-alpine AS build
WORKDIR /repo
RUN corepack enable
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages packages
COPY apps/api apps/api
RUN pnpm install --frozen-lockfile --filter @ap/api...
RUN pnpm build:packages && pnpm --filter @ap/api build && pnpm --filter @ap/api deploy --prod --legacy /out

# Built on the database's own image, so pg_dump and pg_restore are always the server's version.
FROM postgres:16-alpine
RUN apk add --no-cache libstdc++ && adduser -D -u 1000 node
COPY --from=build /usr/local/bin/node /usr/local/bin/node
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out ./
RUN mkdir -p /data && chown node:node /data
ENV STORAGE_LOCAL_DIR=/data
USER node
EXPOSE 4000
ENTRYPOINT []
STOPSIGNAL SIGTERM
CMD ["node", "dist/main.js"]
