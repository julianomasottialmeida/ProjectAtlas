#!/usr/bin/env bash
set -euo pipefail
umask 077
target=${1:?Informe um arquivo de destino novo}
temporary=$(mktemp "${target}.XXXXXX")
trap 'rm -f "$temporary"' EXIT
docker compose exec -T db pg_dump -U atlas -d atlas -Fc > "$temporary"
test -s "$temporary"
ln -- "$temporary" "$target"
