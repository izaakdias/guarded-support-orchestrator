# ML environment and dataset workflow

The local training workspace is intentionally kept off the repository checkout:

```text
/Volumes/T7 Shield/guarded-support-orchestrator-ml/
├── venv/                 # Python environment
├── data/                 # generated JSONL splits and manifest
├── artifacts/            # adapters and evaluation outputs
└── cache/                # pip, Hugging Face and Torch caches
```

The repository stores the auditable case catalog and generation code. The generated dataset and model artifacts are ignored by Git and are written to the T7 volume.

## Setup

```bash
npm run ml:setup:t7
```

The setup installs PyTorch, Transformers, Datasets, Accelerate, PEFT and scikit-learn into the T7 virtual environment, then generates the dataset there.

## Dataset contract

`case_catalog.json` contains hand-authored synthetic support cases. The generator creates 14 controlled context variants per case. Every variant carries the original `source_group_id`, and the split is assigned before augmentation, so paraphrase/context variants cannot leak across train, validation and test.

The `adversarial` split is kept separate from training and contains prompt-injection attempts. Risk flags, grounding and action authorization remain runtime policy decisions; the adapter is only a category classifier.

## Hardware boundary

The Mac is used for dataset generation, tests and regular LoRA experiments when MPS is supported. The included QLoRA path is only valid on a CUDA host with a compatible `bitsandbytes` build. No cloud GPU should be provisioned until the local dataset, evaluation and model contract are green.

## Local shadow inference

After training, start the adapter endpoint from the T7-backed environment:

```bash
npm run ml:serve:t7
```

In another terminal, compare the non-authoritative LoRA predictions with the deterministic provider:

```bash
npm run eval:shadow
```

The service exposes `GET /health` and `POST /v1/infer` on `127.0.0.1:8117` by default. Shadow failures are swallowed by the Node classifier and recorded as unavailable; they never change the authoritative inference, guardrails, tiering or action policy.

## Redacted-data intake

The T7 shortcut can sanitize an incoming JSONL export before it is used by the local benchmark:

```bash
REDACT_INPUT=/path/to/incoming.jsonl \
REDACT_OUTPUT="/Volumes/T7 Shield/guarded-support-orchestrator-ml/data/incoming.redacted.jsonl" \
npm run ml:redact:t7
```

The redactor covers common emails, URLs, phone numbers, card-like numbers, UUIDs and ticket-style identifiers. It is a deterministic first pass, not a privacy certification; real data requires review and an approved retention policy.
