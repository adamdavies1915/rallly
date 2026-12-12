FROM node:24-bookworm-slim AS build
WORKDIR /app/bikeeasy-mcp
COPY bikeeasy-mcp/package*.json ./
RUN npm ci
COPY packages/ui/src ../packages/ui/src
COPY packages/tailwind-config/shared-styles.css ../packages/tailwind-config/shared-styles.css
COPY bikeeasy-mcp/tsconfig.json bikeeasy-mcp/build-ui.mjs ./
COPY bikeeasy-mcp/src src
COPY bikeeasy-mcp/public public
ARG SOURCE_REVISION
RUN npm run build && npm test && npm prune --omit=dev
FROM node:24-bookworm-slim
WORKDIR /app
COPY --from=build /app/bikeeasy-mcp/node_modules node_modules
COPY --from=build /app/bikeeasy-mcp/dist/*.js dist/
COPY --from=build /app/bikeeasy-mcp/dist/public dist/public
COPY bikeeasy-mcp/package.json ./
RUN mkdir /data && chown node:node /data && touch /data/.keep && chown node:node /data/.keep
USER node
EXPOSE 3000
CMD ["node","dist/server.js"]
