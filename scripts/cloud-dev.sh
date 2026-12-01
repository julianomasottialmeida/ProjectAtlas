#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
state=/workspace/scratch/projectatlas-dev
mkdir -p "$state"
if [[ ! -s "$state/app.env" ]]; then
  db_password=$(node -p "require('node:crypto').randomBytes(24).toString('hex')")
  ui_password=$(node -p "require('node:crypto').randomBytes(24).toString('hex')")
  temporary=$(mktemp "$state/app.env.XXXXXX")
  cat > "$temporary" <<VARS
POSTGRES_DB=atlas
POSTGRES_USER=atlas
POSTGRES_PASSWORD=$db_password
DATABASE_URL=postgresql://atlas:$db_password@127.0.0.1:15433/atlas
ATLAS_ADMIN_EMAIL=development@example.test
ATLAS_ADMIN_PASSWORD=$ui_password
COOKIE_SECURE=false
VARS
  ln "$temporary" "$state/app.env"
  rm -f "$temporary"
fi

container=projectatlas-cloud-postgres
if ! docker container inspect "$container" >/dev/null 2>&1; then
  docker run -d --name "$container" --label io.projectatlas.purpose=cloud-dev \
    --env-file "$state/app.env" -p 127.0.0.1:15433:5432 \
    -v projectatlas-cloud-pgdata:/var/lib/postgresql/data postgres:16-bookworm >/dev/null
else
  [[ $(docker container inspect -f '{{index .Config.Labels "io.projectatlas.purpose"}}' "$container") == cloud-dev ]]
  docker start "$container" >/dev/null
fi
deadline=$((SECONDS + 60))
until docker exec "$container" pg_isready -U atlas -d atlas >/dev/null 2>&1; do
  if ((SECONDS >= deadline)); then printf 'PostgreSQL de desenvolvimento indisponível\n' >&2; exit 1; fi
  sleep 1
done
npm run build
printf 'Credenciais de desenvolvimento: %s/app.env\n' "$state"
exec node --env-file="$state/app.env" server/index.js
