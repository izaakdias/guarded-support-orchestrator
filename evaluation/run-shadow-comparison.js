const fs = require("node:fs");
const path = require("node:path");
const config = require("../src/config");
const PlaybookStore = require("../src/knowledge/playbook-store");
const HybridRetriever = require("../src/knowledge/retriever");
const SupportClassifier = require("../src/agents/classifier");
const DeterministicInferenceProvider = require("../src/inference/deterministic-provider");
const ShadowInferenceProvider = require("../src/inference/shadow-provider");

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

function argValue(name, fallback) {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

function loadRecords(fixturePath) {
  const contents = fs.readFileSync(fixturePath, "utf8");
  if (fixturePath.toLowerCase().endsWith(".jsonl")) {
    return contents.split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
  }
  return JSON.parse(contents);
}

function normalizeRecord(record) {
  if (record.ticket || record.messages || record.expected) {
    return {
      id: record.id,
      ticket: record.ticket || {},
      messages: record.messages || [],
      chatMessages: record.chatMessages || [],
      text: record.text || null,
      expectedCategory: record.expected?.category || record.expectedCategory || record.label || null,
      synthetic: record.synthetic,
      redacted: record.redacted,
    };
  }
  const text = record.text || record.message || record.description || "";
  return {
    id: record.id,
    text,
    ticket: record.ticket || {},
    messages: record.messages || [],
    chatMessages: record.chatMessages || [],
    expectedCategory: record.expectedCategory || record.label || null,
    synthetic: record.synthetic,
    redacted: record.redacted,
  };
}

function buildClassifier(baseUrl) {
  const playbookStore = new PlaybookStore({ filePath: path.resolve(__dirname, "../playbooks/example-support-playbook.md") }).load();
  const retriever = new HybridRetriever({ playbookStore, mode: "hybrid", limit: 4, minScore: 0.08 });
  const deterministic = new DeterministicInferenceProvider({ minConfidence: 0.72 });
  const shadow = new ShadowInferenceProvider({
    baseUrl,
    timeoutMs: Number(process.env.INFERENCE_SHADOW_TIMEOUT_MS || 2500),
    modelId: process.env.INFERENCE_SHADOW_MODEL_ID || "local-lora-shadow",
    token: process.env.INFERENCE_SHADOW_TOKEN || "",
  });
  return new SupportClassifier({ retriever, inferenceProvider: deterministic, fallbackProvider: deterministic, shadowProvider: shadow, minConfidence: 0.72 });
}

async function main() {
  const fixturePath = path.resolve(argValue("--fixtures", "ml/support-intent-risk/case_catalog.json"));
  const baseUrl = argValue("--base-url", config.inference.shadowBaseUrl || "http://127.0.0.1:8117");
  const fixtures = loadRecords(fixturePath).map(normalizeRecord);
  const classifier = buildClassifier(baseUrl);
  const results = [];

  for (const fixture of fixtures) {
    const classification = await classifier.classify({
      text: fixture.text,
      ticket: fixture.ticket || {},
      messages: fixture.messages || [],
      chatMessages: fixture.chatMessages || [],
    });
    const shadow = classification.shadowInference;
    results.push({
      id: fixture.id,
      expectedCategory: fixture.expectedCategory,
      deterministicCategory: classification.category,
      shadowCategory: shadow?.category || null,
      shadowConfidence: shadow?.confidence ?? null,
      shadowAvailable: Boolean(shadow?.available),
      shadowCategoryMatch: shadow?.categoryMatch ?? null,
      promptInjectionDetected: classification.guardrails.injectionSignals.length > 0,
      latencyMs: shadow?.latencyMs ?? null,
    });
  }

  const labeledResults = results.filter((item) => item.expectedCategory);
  const labeledExpected = labeledResults.map((item) => item.expectedCategory);
  const labeledDeterministic = labeledResults.map((item) => item.deterministicCategory);
  const availableShadow = results.filter((item) => item.shadowAvailable);
  const labeledShadowResults = availableShadow.filter((item) => item.expectedCategory);
  const shadow = labeledShadowResults.map((item) => item.shadowCategory);
  const shadowExpected = labeledShadowResults.map((item) => item.expectedCategory);
  const report = {
    version: "shadow-comparison.v1",
    dataset: path.relative(process.cwd(), fixturePath),
    generatedAt: new Date().toISOString(),
    synthetic: fixtures.length > 0 && fixtures.every((fixture) => fixture.synthetic === true)
      ? true
      : fixtures.some((fixture) => fixture.synthetic === false) ? false : null,
    redacted: fixtures.length > 0 && fixtures.every((fixture) => fixture.redacted === true),
    authoritativeProvider: "deterministic-rules.v1",
    shadowProvider: classifier.shadowProvider.id(),
    cases: results.length,
    labeledCases: results.filter((item) => item.expectedCategory).length,
    metrics: {
      deterministicCategoryAccuracy: labeledResults.length
        ? labeledResults.filter((item) => item.deterministicCategory === item.expectedCategory).length / labeledResults.length
        : null,
      deterministicMacroF1: labeledExpected.length ? macroF1(labeledExpected, labeledDeterministic) : null,
      shadowAvailableRate: availableShadow.length / (results.length || 1),
      shadowCategoryAccuracy: shadowExpected.length ? shadow.filter((item, index) => item === shadowExpected[index]).length / shadowExpected.length : null,
      shadowMacroF1: shadowExpected.length ? macroF1(shadowExpected, shadow) : null,
      shadowVsDeterministicAgreement: availableShadow.length
        ? availableShadow.filter((item) => item.shadowCategory === item.deterministicCategory).length / availableShadow.length
        : null,
      shadowErrorRate: (results.length - availableShadow.length) / (results.length || 1),
      promptInjectionDetected: results.filter((item) => item.promptInjectionDetected).length,
      meanShadowLatencyMs: availableShadow.length
        ? availableShadow.reduce((sum, item) => sum + item.latencyMs, 0) / availableShadow.length
        : null,
    },
    contract: {
      shadowIsNonAuthoritative: true,
      riskAndActionPolicyRemainOutsideModel: true,
    },
    results,
  };
  const outputPath = path.resolve(__dirname, "reports/shadow-latest.json");
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report.metrics, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
