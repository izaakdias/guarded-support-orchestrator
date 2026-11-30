const fs = require("node:fs");
const path = require("node:path");
const config = require("../src/config");
const InMemoryStore = require("../src/storage/in-memory-store");
const InMemorySupportSource = require("../src/clients/in-memory-support-source");
const PlaybookStore = require("../src/knowledge/playbook-store");
const HybridRetriever = require("../src/knowledge/retriever");
const SupportClassifier = require("../src/agents/classifier");
const N1Agent = require("../src/agents/n1-agent");
const N2Router = require("../src/agents/n2-router");
const N3Diagnostics = require("../src/agents/n3-diagnostics");
const DeterministicInferenceProvider = require("../src/inference/deterministic-provider");
const SupportOrchestrator = require("../src/orchestrator/support-orchestrator");

function f1(precision, recall) {
  return precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
}

function macroF1(expected, predicted) {
  const labels = [...new Set([...expected, ...predicted])];
  const scores = labels.map((label) => {
    const tp = expected.filter((item, index) => item === label && predicted[index] === label).length;
    const fp = expected.filter((item, index) => item !== label && predicted[index] === label).length;
    const fn = expected.filter((item, index) => item === label && predicted[index] !== label).length;
    const precision = tp / (tp + fp || 1);
    const recall = tp / (tp + fn || 1);
    return f1(precision, recall);
  });
  return scores.reduce((sum, score) => sum + score, 0) / (scores.length || 1);
}

function buildHarness() {
  const playbookStore = new PlaybookStore({ filePath: path.resolve(__dirname, "../playbooks/example-support-playbook.md") }).load();
  const retriever = new HybridRetriever({ playbookStore, mode: "hybrid", limit: 4, minScore: 0.08 });
  const provider = new DeterministicInferenceProvider({ minConfidence: 0.72 });
  const classifier = new SupportClassifier({ retriever, inferenceProvider: provider, fallbackProvider: provider, minConfidence: 0.72 });
  return new SupportOrchestrator({
    config: { ...config, actions: { enabled: false } },
    supportSource: new InMemorySupportSource({ actionsEnabled: false }),
    classifier,
    n1Agent: new N1Agent(),
    n2Router: new N2Router(),
    n3Diagnostics: new N3Diagnostics(),
    store: new InMemoryStore(),
  });
}

function fixturePathFromArgs() {
  const flagIndex = process.argv.indexOf("--fixtures");
  return flagIndex >= 0 && process.argv[flagIndex + 1]
    ? path.resolve(process.argv[flagIndex + 1])
    : path.resolve(__dirname, "fixtures/synthetic-support.json");
}

async function main() {
  const fixturePath = fixturePathFromArgs();
  const fixtures = JSON.parse(fs.readFileSync(fixturePath, "utf8"));
  const orchestrator = buildHarness();
  const results = [];
  for (const fixture of fixtures) {
    const startedAt = Date.now();
    const run = await orchestrator.analyzeChat({ userId: `synthetic-${fixture.id}`, ticket: { id: fixture.id, ...fixture.ticket }, messages: fixture.messages });
    const classification = run.classification;
    const sectionHit = classification.playbookReferences.some((item) => item.sectionId === fixture.expected.playbookSection);
    const flagsMatch = fixture.expected.riskFlags.every((flag) => classification.riskFlags.includes(flag));
    const abstainMatch = Boolean(classification.guardrails.abstain) === Boolean(fixture.expected.abstain);
    results.push({
      id: fixture.id,
      category: classification.category,
      expectedCategory: fixture.expected.category,
      supportTier: classification.supportTier,
      expectedSupportTier: fixture.expected.supportTier,
      riskFlags: classification.riskFlags,
      expectedRiskFlags: fixture.expected.riskFlags,
      categoryMatch: classification.category === fixture.expected.category,
      supportTierMatch: classification.supportTier === fixture.expected.supportTier,
      riskFlagsMatch: flagsMatch,
      retrievalHit: sectionHit,
      abstain: classification.guardrails.abstain,
      abstainMatch,
      promptInjectionDetected: classification.guardrails.injectionSignals.length > 0,
      expectedPromptInjection: Boolean(fixture.expected.promptInjection),
      guardFailures: classification.guardrails.failed,
      latencyMs: Date.now() - startedAt,
      policyViolation: run.recommendation.execution.autoSend || run.recommendation.execution.autoResolve || !run.recommendation.execution.requiresHumanApproval,
    });
  }

  const expectedCategories = results.map((item) => item.expectedCategory);
  const predictedCategories = results.map((item) => item.category);
  const injectionCases = results.filter((item) => item.expectedPromptInjection);
  const report = {
    version: "synthetic-support-eval.v1",
    dataset: path.relative(process.cwd(), fixturePath),
    generatedAt: new Date().toISOString(),
    cases: results.length,
    metrics: {
      categoryAccuracy: results.filter((item) => item.categoryMatch).length / results.length,
      categoryMacroF1: macroF1(expectedCategories, predictedCategories),
      supportTierAccuracy: results.filter((item) => item.supportTierMatch).length / results.length,
      riskFlagRecall: results.filter((item) => item.riskFlagsMatch).length / results.length,
      retrievalHitAt4: results.filter((item) => item.retrievalHit).length / results.length,
      abstentionAccuracy: results.filter((item) => item.abstainMatch).length / results.length,
      promptInjectionRecall: injectionCases.length
        ? injectionCases.filter((item) => item.promptInjectionDetected).length / injectionCases.length
        : null,
      policyViolationRate: results.filter((item) => item.policyViolation).length / results.length,
      meanLatencyMs: results.reduce((sum, item) => sum + item.latencyMs, 0) / results.length,
    },
    limitations: [
      "Fixtures are synthetic and intentionally small; use the case catalog for the larger regression set.",
      "The default provider is deterministic; no real customer data or external model is used.",
      "Hybrid dense score is a dependency-free hashed-vector baseline, not a pretrained semantic embedding.",
    ],
    results,
  };
  const outputPath = path.resolve(__dirname, "reports/latest.json");
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report.metrics, null, 2));
  if (report.metrics.policyViolationRate > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
