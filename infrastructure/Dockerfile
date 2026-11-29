FROM node:24-bookworm-slim AS toolchain
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/* \
    && npm install --global pnpm@10.34.5
WORKDIR /app
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY packages/ packages/

FROM toolchain AS api
COPY apps/api/package.json apps/api/package.json
RUN pnpm --filter @ridephoto/api... install --frozen-lockfile
RUN apt-get update && apt-get install -y --no-install-recommends fontconfig fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/* \
    && install -d -o node -g node -m 0750 /app/private-previews
COPY apps/api/ apps/api/
RUN pnpm --filter @ridephoto/api build
ENV NODE_ENV=production
USER node
CMD ["node", "apps/api/dist/main.js"]

FROM toolchain AS web-build
COPY apps/web/package.json apps/web/package.json
RUN pnpm --filter @ridephoto/web... install --frozen-lockfile
COPY apps/web/ apps/web/
ENV NUXT_TELEMETRY_DISABLED=1
RUN pnpm --filter @ridephoto/web build

FROM node:24-bookworm-slim AS web
WORKDIR /app
COPY --from=web-build /app/apps/web/.output/ apps/web/.output/
ENV NODE_ENV=production
USER node
CMD ["node", "apps/web/.output/server/index.mjs"]
