# Synthetic support intent and risk adapter

This directory contains an optional, reproducible training path for a small open-weight classifier. It is deliberately separated from the runtime so the service keeps its deterministic provider and fail-closed policy by default.

The intended task is support category classification. Risk flags and action permissions remain policy decisions outside the model.

## Quick start

```bash
npm run ml:setup:t7
npm run ml:dataset:t7
python3 ml/support-intent-risk/train_lora.py \
  --model distilbert-base-multilingual-cased \
  --data-dir "/Volumes/T7 Shield/guarded-support-orchestrator-ml/data" \
  --output-dir "/Volumes/T7 Shield/guarded-support-orchestrator-ml/artifacts/support-intent-lora"
python3 ml/support-intent-risk/evaluate.py \
  --model-dir "/Volumes/T7 Shield/guarded-support-orchestrator-ml/artifacts/support-intent-lora" \
  --data "/Volumes/T7 Shield/guarded-support-orchestrator-ml/data/test.jsonl"
```

After setup, the shortcut commands are `npm run ml:validate:t7`, `npm run ml:train:t7` and `npm run ml:evaluate:t7`. See [`docs/ML-ENVIRONMENT.md`](../../docs/ML-ENVIRONMENT.md).

The training command requires a Python environment with `torch`, `transformers`, `datasets`, `accelerate`, and `peft`. The T7 shortcut defaults to a light first pass (`distilbert-base-multilingual-cased`, one epoch, 160-token sequences, batch 2) for the M1 Pro; the recorded baseline below used two epochs. Add `--quantized` only on a CUDA machine with a compatible `bitsandbytes` installation. On Apple Silicon, use regular PEFT/LoRA instead of claiming QLoRA.

The dataset is generated from an auditable synthetic case catalog with stratified group splits, bilingual cases, controlled context variants and a held-out adversarial split. It is still synthetic and remains a research and portfolio artifact, not a production support model.

## Recorded light baseline

Using the T7-backed environment, MPS on an M1 Pro, `distilbert-base-multilingual-cased`, regular LoRA, batch size 2, 160-token sequences and two epochs:

- test records: 168;
- accuracy: 0.8214;
- macro-F1: 0.7635.

These numbers are reproducibility evidence on a synthetic, group-held-out test set. They are not production quality claims. The adversarial split is evaluated by the deterministic guardrail contract, not by this category classifier.

To expose the trained adapter for a local, non-authoritative comparison, run `npm run ml:serve:t7` in one terminal and `npm run eval:shadow` in another. The comparison report is written to the ignored `evaluation/reports/shadow-latest.json` path.

For an incoming JSONL export, redact common emails, URLs, phones, card-like numbers, UUIDs and ticket identifiers before evaluation or storage:

```bash
REDACT_INPUT=/path/to/incoming.jsonl \
REDACT_OUTPUT="/Volumes/T7 Shield/guarded-support-orchestrator-ml/data/incoming.redacted.jsonl" \
npm run ml:redact:t7
node evaluation/run-shadow-comparison.js \
  --fixtures "/Volumes/T7 Shield/guarded-support-orchestrator-ml/data/incoming.redacted.jsonl"
```

Redaction is deterministic hygiene, not a guarantee of anonymization. A real-data run still requires a human privacy review, a data-retention decision and labeled records if quality metrics are needed.
