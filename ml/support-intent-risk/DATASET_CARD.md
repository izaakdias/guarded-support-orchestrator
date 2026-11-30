# Synthetic Support Dataset

The source of truth is `case_catalog.json`. It contains hand-authored ordinary, high-risk, bilingual, uncertain and prompt-injection cases. `generate_dataset.py` creates 14 controlled context variants per source case and writes `train`, `validation`, `test` and `adversarial` JSONL files.

Splitting happens at the source-case group level before variants are created. This prevents a wrapper variant of a test case from appearing in training. The adversarial split is held out from training.

It contains category, support tier, risk flags and abstention labels. Prompt injection and unsupported requests are kept in an adversarial split.

The current generated manifest contains 1,036 records from 74 source cases: 588 train, 168 validation, 168 test and 112 adversarial. The language mix is 574 English and 462 Portuguese records. The split is deterministic and group-stratified, with 42 train groups, 12 validation groups, 12 test groups and 8 adversarial groups.

`redact_dataset.py` accepts JSONL exports and applies deterministic substitutions for common emails, URLs, phones, card-like numbers, UUIDs and ticket-style identifiers. It preserves labels and source-group metadata, but it is only a first-pass hygiene control and does not certify anonymization.

No real customer or support data is included. Generated artifacts belong on the configured T7 workspace and are ignored by Git. Results must not be presented as production performance.
