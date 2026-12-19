# Stet Sync: the self-hosted server Stet's desktop app syncs PR files through.
# It stores only ciphertext; the keys never leave the writer's machines.
# Build from the repository root:
#
#   docker build -f apps/sync/Dockerfile -t stet-sync .
#   docker run -d -p 8080:8080 -v stet-sync:/data \
#     -e STET_SYNC_TOKEN="$(openssl rand -base64 32)" stet-sync
#
# Put it behind HTTPS (a reverse proxy, or ngrok). The container listens on
# $PORT (default 8080) and keeps its SQLite database in /data.

FROM node:26-alpine
WORKDIR /app
# Node runs the TypeScript as is, and the server has no dependencies beyond Node.
COPY apps/sync/src ./src
ENV PORT=8080 STET_SYNC_DB=/data/stet-sync.db NODE_ENV=production
RUN mkdir -p /data && chown node:node /data
VOLUME /data
USER node
EXPOSE 8080
CMD ["node", "src/main.ts"]
