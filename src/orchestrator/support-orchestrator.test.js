const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const config = require("../config");
const InMemoryStore = require("../storage/in-memory-store");
const InMemorySupportSource = require("../clients/in-memory-support-source");
const PlaybookStore = require("../knowledge/playbook-store");
const HybridRetriever = require("../knowledge/retriever");
const SupportClassifier = require("../agents/classifier");
const N1Agent = require("../agents/n1-agent");
const N2Router = require("../agents/n2-router");
const N3Diagnostics = require("../agents/n3-diagnostics");
const DeterministicInferenceProvider = require("../inference/deterministic-provider");
const SupportOrchestrator = require("./support-orchestrator");

function harness() {
  const playbookStore = new PlaybookStore({ filePath: path.resolve(__dirname, "../../playbooks/example-support-playbook.md") }).load();
  const provider = new DeterministicInferenceProvider({ minConfidence: 0.72 });
  const classifier = new SupportClassifier({ retriever: new HybridRetriever({ playbookStore, mode: "hybrid", limit: 4, minScore: 0.08 }), inferenceProvider: provider, fallbackProvider: provider, minConfidence: 0.72 });
  return new SupportOrchestrator({ config: { ...config, actions: { enabled: false } }, supportSource: new InMemorySupportSource(), classifier, n1Agent: new N1Agent(), n2Router: new N2Router(), n3Diagnostics: new N3Diagnostics(), store: new InMemoryStore() });
}

test("runs grounded inference with fail-closed execution policy", async () => {
  const orchestrator = harness();
  const run = await orchestrator.analyzeChat({ userId: "synthetic-user", ticket: { id: "SYN-TEST", subject: "Payment pending" }, messages: [{ senderType: "customer", message: "My Pix payment is still pending." }] });
  assert.equal(run.classification.category, "payment");
  assert.equal(run.classification.supportTier, "N2");
  assert.ok(run.classification.playbookReferences.length > 0);
  assert.equal(run.recommendation.execution.mode, "guarded_copilot");
  assert.equal(run.recommendation.execution.autoSend, false);
  assert.equal(run.recommendation.execution.autoResolve, false);
  assert.equal(run.recommendation.execution.requiresHumanApproval, true);
});

test("keeps approved actions idempotent and dry-run by default", async () => {
  const orchestrator = harness();
  const run = await orchestrator.analyzeChat({ userId: "synthetic-user", ticket: { id: "SYN-ACTION", subject: "Account settings" }, messages: [{ senderType: "customer", message: "I need help with account settings." }] });
  const first = await orchestrator.applyApprovedAction({ runId: run.id, action: "internal_note", approvedBy: "reviewer@example.com", message: "Synthetic review note", idempotencyKey: "SYN-ACTION:internal-note:v1" });
  const second = await orchestrator.applyApprovedAction({ runId: run.id, action: "internal_note", approvedBy: "reviewer@example.com", message: "Synthetic review note", idempotencyKey: "SYN-ACTION:internal-note:v1" });
  assert.equal(first.idempotent, false);
  assert.equal(first.action.result.dryRun, true);
  assert.equal(second.idempotent, true);
});
