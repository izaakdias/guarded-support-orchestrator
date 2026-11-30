# Architecture

## Pipeline

```text
Input
  |
  v
Normalizer and context compaction
  |
  +--> risk-first rules and prompt-injection detector
  |
  v
Versioned playbook retrieval
  |       lexical baseline
  |       optional HTTP embeddings
  v
Inference provider
  |       deterministic default
  |       optional HTTP model
  v
Grounding and policy gate
  |
  +--> abstain and request review
  |
  v
N1/N2/N3 recommendation
  |
  v
Human approval
  |
  v
Allowlisted action sink
  |
  v
Audit, replay and idempotency
```

## Separation of responsibilities

The model never owns the safety boundary. Retrieval provides evidence, inference proposes structured labels, and the policy gate decides whether the result can be shown as a grounded recommendation. The action sink is a separate integration boundary and is dry-run by default.

## Retrieval contract

The playbook store emits stable `chunkId`, `sourceId`, `sourceVersion`, `sectionId`, `score`, `lexicalScore`, `denseScore` and `retrievalMethod`. This makes a run reproducible when the playbook changes and allows an evaluator to measure hit@k and abstention.

The built-in hashed-vector score is a dependency-free baseline. A compatible embeddings endpoint can rerank candidates through `HttpEmbeddingProvider`. A failed embedding call falls back to the local baseline and records the fallback.

## Inference contract

Providers return category, priority, support tier, risk flags, confidence, suggested action and model metadata. The HTTP provider is schema-validated. If it fails, the classifier falls back to deterministic inference.

## Safety contract

The service stays in `guarded_copilot` mode. A model or retrieval result cannot enable autosend, autoresolve or an unallowlisted action. Human approval, `approvedBy` and `idempotencyKey` are required for every approved action. External source actions are disabled by default.
