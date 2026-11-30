# Synthetic Support Intent LoRA Adapter

## Summary

This is an optional research artifact for classifying synthetic support messages into broad categories. The adapter is intended to demonstrate reproducible model adaptation, evaluation and inference contracts. The default light experiment uses `distilbert-base-multilingual-cased`. The source catalog has 74 hand-authored cases and expands to 1,036 controlled records, including English/Portuguese variants and a held-out adversarial split.

## Intended use

- portfolio and engineering evaluation;
- offline experiments;
- comparison against the deterministic provider in this repository.

## Out of scope

The model must not decide risk policy, approve actions, send customer messages, close tickets, or replace a human reviewer. It must not be used as a production support decision-maker without an independent safety and quality program.

## Data

The training data is synthetic. It contains no real customer, user, payment, identity or support records.

## Safety architecture

Inference is subordinate to the runtime policy gate. The service applies risk-first rules, grounded retrieval, abstention and allowlisted actions independently of the model output.

## Recorded baseline

The measured light run used `distilbert-base-multilingual-cased` with regular PEFT LoRA on MPS (Apple Silicon), 160-token sequences, batch size 2 and two epochs. On the 168-record group-held-out synthetic test split it reached 0.8214 accuracy and 0.7635 macro-F1. The 74 source cases expand to 1,036 controlled records; source groups do not overlap between train, validation and test.

Prompt-injection handling is not inferred from this classifier. The adversarial split is reserved for the deterministic guardrail/evaluation contract, which is the security boundary for the runtime.

## Limitations

- small synthetic dataset;
- synthetic language does not represent real customer distributions;
- category classification does not establish risk recall;
- no production accuracy or business impact is claimed;
- adapter performance must be compared with the deterministic baseline before any optional integration.
