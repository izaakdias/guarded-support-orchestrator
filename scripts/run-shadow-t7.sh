#!/usr/bin/env bash
set -euo pipefail

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck disable=SC1091
source "$PROJECT_ROOT/scripts/ml-t7-env.sh"
trap cleanup_t7_sidecars EXIT

if [[ ! -x "$SUPPORT_ML_VENV/bin/python" ]]; then
  echo "T7 ML environment is missing. Run npm run ml:setup:t7 first." >&2
  exit 1
fi

MODEL_DIR="${SHADOW_MODEL_DIR:-$SUPPORT_ML_ARTIFACTS_DIR/support-intent-lora}"
HOST="${SHADOW_HOST:-127.0.0.1}"
PORT="${SHADOW_PORT:-8117}"
TOKEN="${INFERENCE_SHADOW_TOKEN:-}"

SERVER_ARGS=(--model-dir "$MODEL_DIR" --host "$HOST" --port "$PORT")
if [[ -n "$TOKEN" ]]; then
  SERVER_ARGS+=(--token "$TOKEN")
fi

if [[ ! -f "$MODEL_DIR/adapter_config.json" ]]; then
  echo "LoRA adapter is missing at $MODEL_DIR. Run npm run ml:train:t7 first." >&2
  exit 1
fi

exec "$SUPPORT_ML_VENV/bin/python" "$PROJECT_ROOT/ml/support-intent-risk/serve.py" "${SERVER_ARGS[@]}"
