#!/usr/bin/env bash
# Submit the reminder templates in this folder to Meta for review.
#
#   ./submit.sh                  # submit every *.json here
#   ./submit.sh rappel_rendez_vous.ar.json
#
# Reads WHATSAPP_TOKEN and WHATSAPP_WABA_ID from the project root .env (which
# is gitignored — the token must never be committed). A template starts as
# PENDING and only becomes usable once Meta marks it APPROVED; sending against
# a PENDING one is refused with error 132001, which the client treats as
# transient and retries, so nothing is lost while review is in progress.
#
# Re-submitting an existing name+language is rejected by Meta; edit it in
# WhatsApp Manager instead, or delete it first.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"

[ -f "$ROOT/.env" ] || { echo "missing $ROOT/.env" >&2; exit 1; }
set -a; . "$ROOT/.env"; set +a

: "${WHATSAPP_TOKEN:?WHATSAPP_TOKEN not set in $ROOT/.env}"
: "${WHATSAPP_WABA_ID:?WHATSAPP_WABA_ID not set in $ROOT/.env}"

API="${WHATSAPP_GRAPH_URL:-https://graph.facebook.com}/${WHATSAPP_API_VERSION:-v21.0}"

files=("$@")
if [ ${#files[@]} -eq 0 ]; then
  # Only the payloads, never this script.
  mapfile -t files < <(cd "$HERE" && ls -1 ./*.json 2>/dev/null)
fi
[ ${#files[@]} -gt 0 ] || { echo "no .json payloads found in $HERE" >&2; exit 1; }

for f in "${files[@]}"; do
  path="$HERE/$(basename "$f")"
  [ -f "$path" ] || { echo "skip: $path not found" >&2; continue; }
  echo "==> submitting $(basename "$path")"
  # --data-binary, not -d: -d strips newlines, and the body text is multi-line.
  curl -sS --max-time 60 -X POST "$API/${WHATSAPP_WABA_ID}/message_templates" \
    -H "Authorization: Bearer ${WHATSAPP_TOKEN}" \
    -H "Content-Type: application/json; charset=utf-8" \
    --data-binary "@$path"
  echo
done

echo "==> current templates"
curl -sS --max-time 30 -G "$API/${WHATSAPP_WABA_ID}/message_templates" \
  --data-urlencode "fields=name,language,status,category" \
  --data-urlencode "limit=50" \
  -H "Authorization: Bearer ${WHATSAPP_TOKEN}"
echo
