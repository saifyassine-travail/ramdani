#!/usr/bin/env bash
# Apply the "MediAssist-transfert" USB folder from the original PC onto this
# machine, without destroying anything.
#
#   ./scripts/apply-transfer.sh /e/MediAssist-transfert config
#   ./scripts/apply-transfer.sh /e/MediAssist-transfert storage
#   ./scripts/apply-transfer.sh /e/MediAssist-transfert compare-db
#
# Three deliberately separate phases, because the transfer folder and this
# machine disagree about two things that cannot both be true at once:
#
#   * APP_KEY. The transfer key is NOT the key the live database was
#     encrypted with. Whichever key is active must match whichever database
#     is in place, or every diagnostic/note column becomes unreadable.
#   * The database itself. The live one is in daily clinical use (patients
#     added, appointments booked months ahead), so `pg_restore --clean`
#     against it is irreversible data loss.
#
# `config` and `storage` are safe and reversible. `compare-db` only ever
# writes to a throwaway database, never to `mediassist`.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC="${1:-}"
PHASE="${2:-}"
STAMP="$(date +%Y-%m-%d-%H%M%S)"

# The data lives in the native Windows PostgreSQL service, NOT in a
# container: there is no `mediassist_db` to `docker cp` into. The
# documented `docker exec mediassist_db pg_restore ...` cannot work here.
PGBIN="/c/Program Files/PostgreSQL/18/bin"
LIVE_DB="mediassist"
SCRATCH_DB="mediassist_transfert"
PGUSER_="${PGUSER:-postgres}"

usage() { sed -n '2,20p' "${BASH_SOURCE[0]}"; exit 1; }
[ -n "$SRC" ] && [ -n "$PHASE" ] || usage
[ -d "$SRC" ] || { echo "transfer folder not found: $SRC" >&2; exit 1; }

# Hash-only comparison: these files hold the APP_KEY, the Google client
# secret and a non-expiring WhatsApp token, so nothing is ever echoed.
value_of() { grep -m1 "^$1=" "$2" 2>/dev/null | cut -d= -f2- | tr -d '\r'; }
fingerprint() { printf '%s' "$1" | sha256sum | cut -c1-12; }

backup() {
  local f="$1"
  [ -f "$f" ] || return 0
  cp -p "$f" "$f.bak-$STAMP"
  echo "    backed up -> $(basename "$f").bak-$STAMP"
}

phase_config() {
  local l_src="$SRC/Backend/MediAssist/.env"
  local a_src="$SRC/Backend/patient-summary-ai/.env"
  local r_src="$SRC/.env"
  for f in "$l_src" "$a_src" "$r_src"; do
    [ -f "$f" ] || { echo "missing in transfer folder: $f" >&2; exit 1; }
  done

  echo "==> root .env (WhatsApp credentials) - copied verbatim"
  backup "$REPO/.env"
  cp "$r_src" "$REPO/.env"

  echo "==> patient-summary-ai/.env (LLM provider) - copied verbatim"
  backup "$REPO/Backend/patient-summary-ai/.env"
  cp "$a_src" "$REPO/Backend/patient-summary-ai/.env"

  # Four lines are carried over from the current file instead of the
  # transfer one. The first three were approved as "keep the working
  # lines"; the fourth is the one that must not move until the database
  # question is settled.
  echo "==> Backend/MediAssist/.env - copied, preserving 4 lines"
  local dst="$REPO/Backend/MediAssist/.env"
  local keep_sslmode keep_env keep_debug keep_appkey
  #   DB_SSLMODE  : absent from the transfer file, so config/database.php
  #                 falls back to `require`; this PostgreSQL has no SSL and
  #                 refuses the connection outright ("server does not
  #                 support SSL, but SSL was required").
  keep_sslmode="$(value_of DB_SSLMODE "$dst")"
  #   APP_ENV / APP_DEBUG : the transfer file says local/true, which prints
  #                 stack traces containing patient data to whoever hits an
  #                 error on a machine the clinic uses for real work.
  keep_env="$(value_of APP_ENV "$dst")"
  keep_debug="$(value_of APP_DEBUG "$dst")"
  #   APP_KEY     : the live database is encrypted with THIS key. It may
  #                 only be replaced by the transfer key at the same moment
  #                 the database is replaced by the transfer dump.
  keep_appkey="$(value_of APP_KEY "$dst")"

  backup "$dst"
  cp "$l_src" "$dst"
  for pair in "DB_SSLMODE=$keep_sslmode" "APP_ENV=$keep_env" "APP_DEBUG=$keep_debug" "APP_KEY=$keep_appkey"; do
    local key="${pair%%=*}" val="${pair#*=}"
    [ -n "$val" ] || continue
    if grep -q "^$key=" "$dst"; then
      # The value can contain / and + (base64 key), so use | as the
      # delimiter and escape any | in the value.
      sed -i "s|^$key=.*|$key=${val//|/\\|}|" "$dst"
    else
      printf '%s=%s\n' "$key" "$val" >> "$dst"
    fi
    echo "    kept $key from the current file"
  done

  echo "==> consistency checks (fingerprints only, no secrets printed)"
  local a b
  a="$(fingerprint "$(value_of DJANGO_AI_API_KEY "$dst")")"
  b="$(fingerprint "$(value_of SERVICE_API_KEY "$REPO/Backend/patient-summary-ai/.env")")"
  if [ "$a" = "$b" ]; then
    echo "    OK  DJANGO_AI_API_KEY == SERVICE_API_KEY ($a)"
  else
    echo "    FAIL DJANGO_AI_API_KEY ($a) != SERVICE_API_KEY ($b)" >&2
  fi

  local provider key_name key_val
  provider="$(value_of LLM_PROVIDER "$REPO/Backend/patient-summary-ai/.env")"
  case "$provider" in
    openai) key_name=OPENAI_API_KEY ;;
    gemini) key_name=GEMINI_API_KEY ;;
    groq)   key_name=GROQ_API_KEY ;;
    ollama) key_name="" ;;
    *)      echo "    FAIL unknown LLM_PROVIDER=$provider" >&2; key_name="" ;;
  esac
  if [ -z "$key_name" ]; then
    echo "    OK  LLM_PROVIDER=$provider needs no API key"
  elif [ -n "$(value_of "$key_name" "$REPO/Backend/patient-summary-ai/.env")" ]; then
    echo "    OK  LLM_PROVIDER=$provider and $key_name is filled in"
  else
    echo "    FAIL LLM_PROVIDER=$provider but $key_name is empty" >&2
  fi

  local live_key xfer_key
  live_key="$(fingerprint "$keep_appkey")"
  xfer_key="$(fingerprint "$(value_of APP_KEY "$l_src")")"
  echo "    APP_KEY in use: $live_key   (transfer folder has: $xfer_key)"
  [ "$live_key" = "$xfer_key" ] || cat <<'WARN'
    NOTE The active APP_KEY is still this machine's, matching the live
         database. Do not swap in the transfer key unless the transfer
         dump is restored in the same step.
WARN
}

phase_storage() {
  local src="$SRC/Backend/MediAssist/storage/app"
  [ -d "$src" ] || { echo "missing: $src" >&2; exit 1; }
  local dst="$REPO/Backend/MediAssist/storage/app"
  echo "==> merging $src into $dst (adds and overwrites, never deletes)"
  mkdir -p "$dst"
  cp -rv "$src/." "$dst/" | tail -5
  echo "    files now under storage/app: $(find "$dst" -type f | wc -l)"
}

phase_compare_db() {
  local dump="$SRC/mediassist.dump"
  [ -f "$dump" ] || { echo "missing: $dump" >&2; exit 1; }
  export PGPASSWORD="${DB_PASSWORD:-root}"

  echo "==> restoring the dump into '$SCRATCH_DB' (the live '$LIVE_DB' is not touched)"
  "$PGBIN/psql" -U "$PGUSER_" -d postgres -v ON_ERROR_STOP=1 -q \
    -c "DROP DATABASE IF EXISTS $SCRATCH_DB;" -c "CREATE DATABASE $SCRATCH_DB;"
  # No --clean/--if-exists: the database was just created empty. Errors are
  # tolerated (owner/extension noise) but the counts below are the real test.
  "$PGBIN/pg_restore" -U "$PGUSER_" -d "$SCRATCH_DB" --no-owner --no-privileges "$dump" || true

  echo
  printf '%-22s %12s %12s\n' "" "LIVE" "TRANSFER"
  for q in \
    "patients|SELECT count(*) FROM patients" \
    "appointments|SELECT count(*) FROM appointments" \
    "users|SELECT count(*) FROM users" \
    "last patient added|SELECT coalesce(max(created_at)::text,'-') FROM patients" \
    "last appointment row|SELECT coalesce(max(updated_at)::text,'-') FROM appointments" \
    "latest appointment|SELECT coalesce(max(appointment_date)::text,'-') FROM appointments"
  do
    local label="${q%%|*}" sql="${q#*|}" a b
    a="$("$PGBIN/psql" -U "$PGUSER_" -d "$LIVE_DB"    -tAc "$sql" 2>/dev/null || echo "?")"
    b="$("$PGBIN/psql" -U "$PGUSER_" -d "$SCRATCH_DB" -tAc "$sql" 2>/dev/null || echo "?")"
    printf '%-22s %12s %12s\n' "$label" "${a:0:12}" "${b:0:12}"
  done
  echo
  echo "Nothing was overwritten. Compare the two columns and decide which"
  echo "database to keep before anything is restored over '$LIVE_DB'."
}

case "$PHASE" in
  config)     phase_config ;;
  storage)    phase_storage ;;
  compare-db) phase_compare_db ;;
  *)          usage ;;
esac
