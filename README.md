# Guarded Support Orchestrator

[![ci](https://github.com/izaakdias/guarded-support-orchestrator/actions/workflows/ci.yml/badge.svg)](https://github.com/izaakdias/guarded-support-orchestrator/actions/workflows/ci.yml)

Open-source reference implementation for grounded support inference with retrieval, fail-closed policy enforcement, audit replay and optional model adaptation.

This project is a generic, public-safe evolution of a support-agent orchestration module. It intentionally contains no private company code, endpoints, credentials, customer data or internal playbook.

## Why it exists

Support AI is more than generating a reply. A useful system must know when its knowledge covers a case, expose the evidence used, abstain when confidence or grounding is weak, and keep external actions behind an explicit human approval boundary.

The runtime demonstrates that pipeline:

```text
ticket / chat
  -> input normalization
  -> risk-first signals and prompt-injection detection
  -> versioned hybrid retrieval
  -> deterministic or optional model inference
  -> grounding and policy gate
  -> N1/N2/N3 recommendation
  -> human-approved allowlisted action
  -> audit event, replay and idempotency record
```

## Current capabilities

- versioned Markdown playbook with stable chunk IDs;
- dependency-free hybrid lexical + hashed-vector retrieval baseline;
- optional HTTP embedding provider for semantic reranking without changing the policy boundary;
- source version, chunk ID, score and excerpt attached to each reference;
- deterministic inference provider with optional HTTP provider contract;
- risk-first classification for safety, fraud, identity, payment, KYC and technical issues;
- prompt-injection detection and fail-closed abstention;
- `guarded_copilot` execution mode;
- `autoSend=false`, `autoResolve=false` and human approval by contract;
- only `internal_note` and `escalate_ticket` are allowlisted;
- dry-run action source by default;
- durable JSON audit store, replay metadata and idempotency keys;
- 74-case bilingual synthetic catalog expanded into 1,036 controlled records;
- group-stratified train/validation/test splits plus a held-out adversarial split;
- T7-backed PyTorch, Transformers and PEFT environment bootstrap;
- deterministic JSONL redaction pipeline for common PII before offline evaluation;
- optional LoRA/QLoRA training path for a small support category classifier;
- Docker and GitHub Actions setup.

The hashed-vector component is a reproducible dense-scoring baseline, not a pretrained semantic embedding model. A real embedding provider can be added behind the retrieval contract without changing the policy boundary.

Set `RETRIEVAL_EMBEDDING_BASE_URL` to an OpenAI-compatible embeddings endpoint to enable semantic reranking. If that provider fails, the runtime falls back to the dependency-free baseline and records the fallback in the retrieval metadata.

## HackerRank Orchestrate practice lab

The `hackerrank/` directory contains a terminal CSV-to-CSV practice adapter modeled on the public shape of HackerRank Orchestrate. It includes a synthetic multi-product corpus, 78 labeled cases, adversarial cases, a deterministic fail-closed baseline, an optional OpenAI-compatible model adapter, an evaluator, and a container smoke-test path.

```bash
npm run hackerrank:dataset
npm run hackerrank:practice
npm run hackerrank:test
```

The local score is a regression signal only. The event's real prompt, corpus, labels, and hidden evaluation remain authoritative when released.

## Run locally

```bash
npm install
cp .env.example .env
npm test
npm run check
npm run eval
npm start
```

The default service runs at `http://localhost:3020` and analyzes a synthetic chat without external integrations:

```bash
curl -X POST http://localhost:3020/v1/chat/analyze \
  -H 'Content-Type: application/json' \
  -d '{
    "userId": "synthetic-user",
    "ticket": {"id": "SYN-001", "subject": "Payment still pending"},
    "messages": [{"senderType": "customer", "message": "My Pix payment is still pending."}]
  }'
```

The response contains the classification, retrieved references, inference metadata, guard result, recommendation and execution policy.

## Evaluation

`npm run eval` runs `evaluation/run-evaluation.js` against synthetic tickets and writes an ignored report to `evaluation/reports/latest.json`.

It measures:

- category accuracy and macro-F1;
- support-tier accuracy;
- risk-flag recall;
- retrieval hit@4;
- abstention accuracy;
- policy violation rate;
- mean latency.

The default fixtures are intentionally small and fast. The extended catalog benchmark is available with `npm run eval:extended`; it is useful for regression and safety-contract checks, not for claiming production quality.

## Optional model adaptation

The `ml/support-intent-risk` directory contains a reproducible dataset generator and a PEFT LoRA/QLoRA training path. The model is only responsible for category classification. Risk, grounding and action permission remain outside the model.

The prepared local ML workspace lives at `/Volumes/T7 Shield/guarded-support-orchestrator-ml`. Run `npm run ml:setup:t7` once, then `npm run ml:validate:t7` before any training. The generated JSONL data and model artifacts stay off the checkout and are ignored by Git.

```bash
python3 ml/support-intent-risk/generate_dataset.py
python3 ml/support-intent-risk/train_lora.py \
  --model distilbert-base-multilingual-cased \
  --data-dir ml/support-intent-risk/data \
  --output-dir ml/support-intent-risk/artifacts/support-intent-lora
```

Regular LoRA can run on a suitable local environment. QLoRA in the included script requires CUDA and a compatible `bitsandbytes` installation. No model weights are committed to this repository.

The trained adapter can also be served locally as a non-authoritative shadow endpoint. Start it with `npm run ml:serve:t7`, then run `npm run eval:shadow`. To exercise the API runtime with the same shadow enabled, start the Node service with `INFERENCE_SHADOW_ENABLED=true`. The shadow result is recorded for comparison only; the deterministic provider remains authoritative for risk, support tier, grounding and actions.

Training and publication are intentionally separate from the runtime. Do not publish an adapter or dataset until the evaluation report and model card are complete. The data is synthetic and must remain labeled as synthetic.

## Security contract

The default policy is deliberately conservative:

- no free web search;
- no ungrounded definitive answer;
- no automatic customer message;
- no automatic ticket resolution;
- no action outside the allowlist;
- no model-only authorization;
- no external action in dry-run mode;
- human approval and idempotency required for every approved action.

This is an educational and portfolio reference implementation, not a drop-in production service. Integrators must add authentication, secret management, PII handling, rate limits, observability and a domain-specific threat model before deployment.

## Resume-ready evidence

After running the benchmark, the project can support claims about the implemented architecture, test coverage and measured synthetic evaluation. It must not be used to claim real customer impact, production adoption, clinical validity or model quality beyond the executed report.

## License

MIT.
