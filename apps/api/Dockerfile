# Stage 1: Build
FROM node:18-alpine AS builder

WORKDIR /app

COPY package*.json ./
COPY apps/api/package*.json ./apps/api/
COPY tsconfig.base.json ./

WORKDIR /app/apps/api
COPY apps/api/prisma ./prisma
RUN npm install

COPY apps/api/src ./src
COPY apps/api/tsconfig.json ./

RUN npm run build
RUN npm prune --omit=dev

# Stage 2: Production
FROM node:18-alpine AS runner

WORKDIR /app

COPY --from=builder /app/apps/api/dist ./dist
COPY --from=builder /app/apps/api/prisma ./prisma
COPY --from=builder /app/apps/api/node_modules ./node_modules
COPY apps/api/package*.json ./

EXPOSE 3001

CMD ["sh", "-c", "npm run prisma:migrate:deploy && npm run start:runtime"]
