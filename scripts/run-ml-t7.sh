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

VENV_PYTHON="$SUPPORT_ML_VENV/bin/python"
case "${1:-}" in
  dataset)
    exec "$VENV_PYTHON" "$PROJECT_ROOT/ml/support-intent-risk/generate_dataset.py" \
      --source "$PROJECT_ROOT/ml/support-intent-risk/case_catalog.json" \
      --output "$SUPPORT_ML_DATA_DIR"
    ;;
  validate)
    exec "$VENV_PYTHON" "$PROJECT_ROOT/ml/support-intent-risk/validate_dataset.py" \
      --data-dir "$SUPPORT_ML_DATA_DIR"
    ;;
  redact)
    INPUT_PATH="${REDACT_INPUT:-$SUPPORT_ML_DATA_DIR/test.jsonl}"
    OUTPUT_PATH="${REDACT_OUTPUT:-$SUPPORT_ML_DATA_DIR/test.redacted.jsonl}"
    exec "$VENV_PYTHON" "$PROJECT_ROOT/ml/support-intent-risk/redact_dataset.py" \
      --input "$INPUT_PATH" \
      --output "$OUTPUT_PATH"
    ;;
  train)
    exec "$VENV_PYTHON" "$PROJECT_ROOT/ml/support-intent-risk/train_lora.py" \
      --model "${BASE_MODEL:-distilbert-base-multilingual-cased}" \
      --data-dir "$SUPPORT_ML_DATA_DIR" \
      --output-dir "$SUPPORT_ML_ARTIFACTS_DIR/support-intent-lora" \
      --epochs "${ML_EPOCHS:-1}" \
      --max-length "${ML_MAX_LENGTH:-160}" \
      --train-batch-size "${ML_TRAIN_BATCH_SIZE:-2}" \
      --eval-batch-size "${ML_EVAL_BATCH_SIZE:-4}"
    ;;
  evaluate)
    exec "$VENV_PYTHON" "$PROJECT_ROOT/ml/support-intent-risk/evaluate.py" \
      --model-dir "$SUPPORT_ML_ARTIFACTS_DIR/support-intent-lora" \
      --data "$SUPPORT_ML_DATA_DIR/test.jsonl"
    ;;
  *)
    echo "Usage: $0 {dataset|validate|redact|train|evaluate}" >&2
    exit 2
    ;;
esac
