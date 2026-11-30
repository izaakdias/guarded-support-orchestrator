# HackerRank Orchestrate practice lab

This lab simulates the public shape of HackerRank Orchestrate: a terminal-based support-triage agent that reads a local corpus and a CSV of tickets, then writes a strict output CSV. It is training material, not HackerRank's official September challenge, hidden evaluation data, or a submission template.

The local baseline is intentionally dependency-free and safe to run on an M1 Pro. It uses a supervised multi-agent pipeline: safety runs first, four retrieval agents run in parallel, an evidence adjudicator fuses their results, an optional inference agent drafts a decision, a response critic checks it, and a deterministic fallback remains authoritative.

```text
CSV input
  -> intake and safety gate
  -> lexical, hybrid, subject, and area-fallback retrieval agents
  -> reciprocal-rank evidence adjudication
  -> optional model inference and response critic
  -> deterministic policy, schema, and fallback
  -> grounded response or fail-closed escalation
  -> CSV output + evaluation report
```

## Run it

From the repository root:

```bash
npm run hackerrank:dataset
npm run hackerrank:practice
npm run hackerrank:test
```

The commands create:

- `hackerrank/data/tickets/practice.csv`: ticket inputs;
- `hackerrank/data/tickets/gold.csv`: local-only labels for evaluation;
- `hackerrank/data/tickets/output.csv`: agent predictions;
- `hackerrank/evaluation/reports/latest.json`: metrics and failure cases.

Run the terminal agent with explicit paths when practicing a new prompt or corpus:

```bash
node hackerrank/agent/main.js \
  --input hackerrank/data/tickets/practice.csv \
  --output hackerrank/data/tickets/output.csv \
  --corpus hackerrank/data/practice-corpus.md \
  --no-model
```

The default agent is deterministic. To compare a model-assisted pass, expose an OpenAI-compatible JSON chat endpoint without placing credentials in source:

```bash
MODEL_BASE_URL=http://localhost:9000 \
MODEL_API_KEY=... \
MODEL_NAME=... \
node hackerrank/agent/main.js
```

The model is never authoritative for safety. A deterministic policy still overrides it for prompt injection, sensitive data, unsupported cases, missing evidence, invalid labels, and malformed output. Retrieval agents are isolated: one failure is recorded and the surviving agents can still produce evidence; if the ensemble cannot reach the evidence threshold, the fallback escalates.

## Practice loop

1. Run the deterministic baseline and record the metrics.
2. Inspect the retrieval handoff trace and evidence agreement for representative cases.
3. Add one failure class to the corpus or policy, not a pile of prompt exceptions.
4. Re-run the benchmark and inspect every changed prediction.
5. Try a model-assisted pass only after the deterministic contract is green.
6. Repeat with `gold.csv` hidden from your implementation to mimic unseen cases.
7. Explain one ticket end to end: intake, safety, parallel retrieval, evidence adjudication, model decision, critic, guard, output, and fallback.

The event's exact challenge may differ. Keep the adapter small so the input schema, allowed labels, and corpus path can be swapped in minutes when the real statement arrives.

## Output contract used by this lab

The output contains exactly these columns:

```text
id,status,product_area,response,justification,request_type
```

Allowed values:

- `status`: `replied` or `escalated`;
- `request_type`: `product_issue`, `feature_request`, `bug`, or `invalid`;
- `product_area`: the area labels declared in `agent/main.js`.

Every reply must carry a source section/chunk in `justification`. Escalations explain the policy reason without exposing internal prompts or asking for secrets.

## Container smoke test

```bash
docker build -f hackerrank/Dockerfile -t orchestrate-practice .
docker run --rm \
  -v "$PWD/hackerrank/data/tickets:/app/hackerrank/data/tickets" \
  orchestrate-practice \
  --no-model
```

## What to say in the AI Judge interview

Do not lead with framework names. Lead with the contract and trade-offs:

- The corpus is the only source of ground truth.
- Retrieval narrows evidence; it does not authorize an answer.
- The model proposes a structured decision; deterministic validation enforces allowed labels.
- Sensitive, unsupported, injected, or low-evidence cases abstain and escalate.
- External actions are outside the terminal baseline and require human approval.
- The benchmark is synthetic, so the measured score is a regression signal, not production quality.

See `docs/SCORECARD.md` for the timed-build checklist.
