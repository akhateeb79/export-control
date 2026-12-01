FROM node:20-alpine AS client-build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY client ./client
RUN npm run client:build

FROM node:20-alpine
WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY --from=client-build /app/client/dist ./client/dist
COPY api ./api
COPY src ./src
COPY services ./services

ENV NODE_ENV=production
ENV PORT=3000
EXPOSE 3000

RUN addgroup -S appgroup && adduser -S appuser -G appgroup
USER appuser

CMD ["node", "api/server.js"]
