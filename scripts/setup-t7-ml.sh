#!/usr/bin/env bash
set -euo pipefail

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck disable=SC1091
source "$PROJECT_ROOT/scripts/ml-t7-env.sh"
trap cleanup_t7_sidecars EXIT

if [[ ! -d "/Volumes/T7 Shield" ]]; then
  echo "T7 Shield is not mounted at /Volumes/T7 Shield." >&2
  exit 1
fi

mkdir -p "$SUPPORT_ML_ROOT" "$SUPPORT_ML_DATA_DIR" "$SUPPORT_ML_ARTIFACTS_DIR" \
  "$HF_HOME" "$HF_DATASETS_CACHE" "$TRANSFORMERS_CACHE" "$TORCH_HOME" "$PIP_CACHE_DIR"

PYTHON_BIN="${PYTHON_BIN:-python3}"
if [[ ! -x "$SUPPORT_ML_VENV/bin/python" ]]; then
  "$PYTHON_BIN" -m venv "$SUPPORT_ML_VENV"
fi

VENV_PYTHON="$SUPPORT_ML_VENV/bin/python"
"$VENV_PYTHON" -m pip install --upgrade pip setuptools wheel
"$VENV_PYTHON" -m pip install -r "$PROJECT_ROOT/ml/support-intent-risk/requirements.txt"

"$VENV_PYTHON" "$PROJECT_ROOT/ml/support-intent-risk/generate_dataset.py" \
  --source "$PROJECT_ROOT/ml/support-intent-risk/case_catalog.json" \
  --output "$SUPPORT_ML_DATA_DIR"

"$VENV_PYTHON" "$PROJECT_ROOT/ml/support-intent-risk/validate_dataset.py" \
  --data-dir "$SUPPORT_ML_DATA_DIR"

cat <<EOF

T7 ML environment ready:
  Python:    $VENV_PYTHON
  Data:      $SUPPORT_ML_DATA_DIR
  Artifacts: $SUPPORT_ML_ARTIFACTS_DIR
  HF cache:  $HF_HOME

The local M1 Pro path uses regular LoRA/PEFT when the model and dependencies support MPS.
QLoRA remains disabled here because the included path requires CUDA + bitsandbytes.
EOF
