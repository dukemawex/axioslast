#!/bin/sh
set -e

echo "=== Prisma: Running migrations ==="
npx prisma migrate deploy --schema ./prisma/schema.prisma

echo "=== App: Starting server ==="
exec node ./dist/index.js
