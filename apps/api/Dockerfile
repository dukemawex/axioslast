# ---- Builder Stage ----
FROM node:20-alpine AS builder

WORKDIR /app

RUN apk add --no-cache openssl

# Copy manifests first for caching
COPY package*.json ./
COPY apps/api/package*.json ./apps/api/
COPY tsconfig.base.json ./

# Copy Prisma before install so postinstall can run generate reliably
COPY apps/api/prisma ./apps/api/prisma

# Install all dependencies required for TypeScript build
RUN npm ci

# Copy service source and build
COPY apps/api ./apps/api
RUN npm run build --workspace @axiospay/api

# ---- Production Stage ----
FROM node:20-alpine AS runner

WORKDIR /app/apps/api

ENV NODE_ENV=production

RUN apk add --no-cache openssl

# Copy manifests
COPY package*.json /app/
COPY apps/api/package*.json ./

# Copy prisma schema and migrations into final image
COPY apps/api/prisma ./prisma

# Install production dependencies for API workspace
RUN cd /app && npm ci --omit=dev --workspace @axiospay/api

# Regenerate prisma client in runtime image
RUN npx prisma generate --schema ./prisma/schema.prisma

# Copy compiled app artifacts
COPY --from=builder /app/apps/api/dist ./dist

# Copy startup script from repository root
COPY start.sh ./start.sh
RUN chmod +x ./start.sh

EXPOSE 3000

CMD ["./start.sh"]
