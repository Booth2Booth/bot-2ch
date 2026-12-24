#!/usr/bin/env bash
# Local end-to-end smoke: builds apps/web in development mode (ENVIRONMENT=development, so Access is bypassed with a
# fixed principal), applies the D1 migrations to a throwaway local state, serves the build with `vite preview`
# (local D1 / R2 / DO, no Cloudflare account needed) and runs smoke.ts.
#   pnpm smoke [port]     (default: a free port, so smokes of several worktrees can run at once)
# The last step opens a page in Chromium (once per machine: pnpm exec playwright install chromium).
# The state lives in apps/web/.cloudflare/smoke and is wiped on every run.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
WEB="$ROOT/apps/web"
PORT="${1:-$(node -e "const s = require('node:net').createServer().listen(0, '127.0.0.1', () => { console.log(s.address().port); s.close(); })")}"
STATE="$WEB/.cloudflare/smoke"
LOG="$WEB/.cloudflare/smoke.log"
OUTPUT="$WEB/.cloudflare/output"

# Deployment values from the caller's shell would change the local D1 id and the bindings; the smoke uses the generic
# config. The pepper is a throwaway value for local trips only (a developer's .dev.vars takes precedence over it).
unset BOT2CH_D1_ID BOT2CH_FILES_BUCKET BOT2CH_BODIES_BUCKET BOT2CH_DOMAINS BOT2CH_SHARE_DOMAIN BOT2CH_SHARE_RATE_LIMITER_NAMESPACE BOT2CH_READ_RATE_LIMITER_NAMESPACE BOT2CH_ADMIN_PRINCIPALS BOT2CH_R2_ACCOUNT_ID CLOUDFLARE_ACCOUNT_ID BOT2CH_MAX_ATTACHMENT_BYTES BOT2CH_STORAGE_QUOTA_BYTES BOT2CH_VECTORIZE_INDEX
# A service token would make the smoke take this Worker for a deployed one and leave out the browser checks.
unset BOT2CH_SMOKE_CLIENT_ID BOT2CH_SMOKE_CLIENT_SECRET
# `localhost` is the share host and 127.0.0.1 the board: two hosts of one Worker, as deployed.
export BOT2CH_SHARE_DOMAIN=localhost
# The principal of the development bypass (access-decision.ts) is the admin, so the smoke can move a thread.
export BOT2CH_ADMIN_PRINCIPALS=dev@localhost
export BOT2CH_STATE_DIR="$STATE" TRIP_PEPPER="${TRIP_PEPPER:-local-smoke-pepper}"

# The development build bypasses Access, so it must never be left behind for a `cf deploy --prebuilt`.
trap 'rm -rf "$OUTPUT"' EXIT

cd "$WEB"
pnpm build --mode development >/dev/null
rm -rf "$STATE"
D1_ID="$(pnpm exec tsx -e "import { LOCAL_D1_ID } from './src/config/deployment.ts'; console.log(LOCAL_D1_ID)")"
pnpm exec cf d1 migrations apply "$D1_ID" --local --persist-to "$STATE" --dir src/db/migrations >/dev/null

# Node itself, not `pnpm exec`: killing the pnpm wrapper would leave the server running on the port.
node node_modules/vite/bin/vite.js preview --port "$PORT" --strictPort --host 127.0.0.1 >"$LOG" 2>&1 &
PREVIEW=$!
trap 'kill "$PREVIEW" 2>/dev/null || true; wait "$PREVIEW" 2>/dev/null || true; rm -rf "$OUTPUT"' EXIT

# /api/boards would start the shared post count (kept for a minute) before the smoke has posted.
# An answer counts only while our own server lives: on a taken port it exits, and another server would answer.
READY=0
for _ in $(seq 1 120); do
  sleep 0.5
  kill -0 "$PREVIEW" 2>/dev/null || break
  curl -fsS -o /dev/null "http://127.0.0.1:$PORT/api/viewer" 2>/dev/null && READY=1 && break
done
if [ "$READY" = 0 ] || ! kill -0 "$PREVIEW" 2>/dev/null; then
  echo "smoke FAILED: the preview server did not start on port $PORT" >&2
  tail -20 "$LOG" >&2
  exit 1
fi

cd "$ROOT"
pnpm exec tsx scripts/smoke/smoke.ts "http://127.0.0.1:$PORT" "http://localhost:$PORT"
