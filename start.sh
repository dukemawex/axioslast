#!/bin/sh
set -e

echo "=== Prisma: Running migrations ==="
if ! output=$(npx prisma migrate deploy --schema ./prisma/schema.prisma 2>&1); then
	echo "$output"
	echo "=== Prisma: migrate deploy failed ==="

	case "$output" in
		*P3005*)
			echo "=== Prisma: Detected P3005, baselining existing migrations ==="
			for migration in ./prisma/migrations/*/; do
				[ -d "$migration" ] || continue
				name=$(basename "$migration")
				echo "Resolving: $name"
				npx prisma migrate resolve --applied "$name" --schema ./prisma/schema.prisma
			done

			echo "=== Prisma: Retrying migrate deploy ==="
			npx prisma migrate deploy --schema ./prisma/schema.prisma
			;;
		*)
			echo "=== Prisma: Non-P3005 migration error, aborting startup ==="
			exit 1
			;;
	esac
else
	echo "$output"
fi

echo "=== App: Starting server ==="
exec node ./dist/index.js
