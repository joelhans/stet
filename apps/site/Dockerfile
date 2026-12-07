# The Stet website: built with Astro, served as static files by Caddy.
# Build from the repository root so the pnpm workspace and lockfile are in
# the context:
#
#   docker build -f apps/site/Dockerfile -t stet-site .
#   docker run --rm -p 8080:8080 stet-site
#
# The container listens on $PORT (default 8080), which most container
# platforms set for you.

FROM node:26-alpine AS build
WORKDIR /repo
# Node 26 no longer ships corepack; match the root packageManager.
RUN npm install -g pnpm@12.0.0
# Manifests first so dependency installs cache across content edits.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/site/package.json apps/site/
RUN pnpm install --frozen-lockfile --filter @stet/site...
COPY apps/site apps/site
# The site reads the app's version from here for its download links.
COPY apps/app/src-tauri/tauri.conf.json apps/app/src-tauri/
RUN pnpm --filter @stet/site build

FROM caddy:2-alpine
COPY apps/site/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/site/dist /srv
ENV PORT=8080
EXPOSE 8080
