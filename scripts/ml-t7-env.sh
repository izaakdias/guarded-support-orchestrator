#!/usr/bin/env bash
set -euo pipefail

# Prevent macOS AppleDouble resource-fork sidecars on the external training volume.
export COPYFILE_DISABLE=1
ML_T7_ROOT="${SUPPORT_ML_ROOT:-/Volumes/T7 Shield/guarded-support-orchestrator-ml}"
export SUPPORT_ML_ROOT="$ML_T7_ROOT"
export SUPPORT_ML_VENV="${SUPPORT_ML_VENV:-$ML_T7_ROOT/venv}"
export SUPPORT_ML_DATA_DIR="${SUPPORT_ML_DATA_DIR:-$ML_T7_ROOT/data}"
export SUPPORT_ML_ARTIFACTS_DIR="${SUPPORT_ML_ARTIFACTS_DIR:-$ML_T7_ROOT/artifacts}"
export HF_HOME="${HF_HOME:-$ML_T7_ROOT/cache/huggingface}"
export HF_DATASETS_CACHE="${HF_DATASETS_CACHE:-$ML_T7_ROOT/cache/huggingface/datasets}"
export TRANSFORMERS_CACHE="${TRANSFORMERS_CACHE:-$ML_T7_ROOT/cache/huggingface/transformers}"
export TORCH_HOME="${TORCH_HOME:-$ML_T7_ROOT/cache/torch}"
export PIP_CACHE_DIR="${PIP_CACHE_DIR:-$ML_T7_ROOT/cache/pip}"

cleanup_t7_sidecars() {
  # The T7 volume may still emit AppleDouble files for native extensions; they
  # are not project data and can confuse Python package discovery.
  find "$SUPPORT_ML_ROOT" -type f -name '._*' -delete 2>/dev/null || true
}
