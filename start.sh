#!/bin/sh
set -e

echo "=== Prisma: Running migrations ==="
if [ -d "/app/apps/api" ]; then
	cd /app/apps/api
elif [ -d "apps/api" ]; then
	cd apps/api
fi
npx prisma migrate deploy --schema prisma/schema.prisma

echo "=== App: Starting server ==="
exec node dist/index.js
