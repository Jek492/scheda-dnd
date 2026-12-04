#!/usr/bin/env bash
# Carica deploy/dist su Cloudflare come Worker (nome in CF_WORKER, predefinito "scheda").
# Richiede: CF_ACCOUNT, CF_DB (id del database D1), un token API (header Authorization) e il secret ACCESS_CODES già impostato sul Worker.
set -euo pipefail
cd "$(dirname "$0")/dist"
cat > meta.json <<EOF
{"main_module":"worker.mjs","compatibility_date":"2026-12-01","keep_bindings":["secret_text"],
 "bindings":[{"type":"d1","name":"DB","id":"${CF_DB}"}]}
EOF
curl -sS -X PUT "https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT}/workers/scripts/${CF_WORKER:-scheda}" \
  ${CF_TOKEN:+-H "Authorization: Bearer $CF_TOKEN"} \
  -F "metadata=@meta.json;type=application/json" \
  -F "worker.mjs=@worker.mjs;type=application/javascript+module" \
  -F "api.mjs=@api.mjs;type=application/javascript+module"
