FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src src
COPY public public
RUN npm run build && npm test && npm prune --omit=dev
FROM node:24-bookworm-slim
WORKDIR /app
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/dist dist
COPY --from=build /app/public public
COPY package.json ./
RUN mkdir /data && chown node:node /data && touch /data/.keep && chown node:node /data/.keep
USER node
EXPOSE 3000
CMD ["node","dist/server.js"]
