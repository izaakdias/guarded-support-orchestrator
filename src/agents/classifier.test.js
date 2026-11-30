const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const PlaybookStore = require("../knowledge/playbook-store");
const HybridRetriever = require("../knowledge/retriever");
const SupportClassifier = require("./classifier");
const DeterministicInferenceProvider = require("../inference/deterministic-provider");

function buildClassifier(shadowProvider) {
  const playbookStore = new PlaybookStore({ filePath: path.resolve(__dirname, "../../playbooks/example-support-playbook.md") }).load();
  const deterministic = new DeterministicInferenceProvider({ minConfidence: 0.72 });
  return new SupportClassifier({
    retriever: new HybridRetriever({ playbookStore, mode: "hybrid", limit: 4, minScore: 0.08 }),
    inferenceProvider: deterministic,
    fallbackProvider: deterministic,
    shadowProvider,
    minConfidence: 0.72,
  });
}

test("keeps authoritative inference when shadow disagrees", async () => {
  const classifier = buildClassifier({
    id: () => "shadow:test-model",
    infer: async () => ({ category: "fraud", confidence: 0.91, metadata: { modelId: "test-model" } }),
  });
  const result = await classifier.classify({
    ticket: { subject: "Payment pending" },
    messages: [{ senderType: "customer", message: "My Pix payment is still pending." }],
  });
  assert.equal(result.category, "payment");
  assert.equal(result.shadowInference.category, "fraud");
  assert.equal(result.shadowInference.categoryMatch, false);
  assert.equal(result.shadowInference.metadata.authoritative, false);
  assert.equal(result.guardrails.abstain, false);
});

test("swallows shadow failures without changing the safe path", async () => {
  const classifier = buildClassifier({
    id: () => "shadow:unavailable",
    infer: async () => { throw new Error("shadow_endpoint_unavailable"); },
  });
  const result = await classifier.classify({
    ticket: { subject: "Payment pending" },
    messages: [{ senderType: "customer", message: "My Pix payment is still pending." }],
  });
  assert.equal(result.category, "payment");
  assert.equal(result.shadowInference.available, false);
  assert.equal(result.shadowInference.error, "shadow_endpoint_unavailable");
  assert.equal(result.inference.metadata.provider, "deterministic-rules.v1");
});
