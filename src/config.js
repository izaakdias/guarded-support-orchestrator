const path = require("node:path");
const dotenv = require("dotenv");

dotenv.config({ quiet: true });

const rootDir = path.resolve(__dirname, "..");

function asBool(value, fallback = false) {
  if (value === undefined || value === null || value === "") return fallback;
  return ["1", "true", "yes", "on"].includes(String(value).trim().toLowerCase());
}

function asNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function csv(value, fallback = []) {
  if (!value) return fallback;
  return String(value)
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function resolveFromProject(relativePath) {
  if (!relativePath) return "";
  return path.isAbsolute(relativePath) ? relativePath : path.resolve(rootDir, relativePath);
}

module.exports = {
  env: process.env.NODE_ENV || "development",
  port: asNumber(process.env.PORT, 3020),
  serviceName: "guarded-support-orchestrator",
  security: {
    dashboardToken: process.env.SUPPORT_ORCHESTRATOR_TOKEN || "",
    allowMissingDashboardToken: asBool(process.env.SUPPORT_ORCHESTRATOR_ALLOW_MISSING_TOKEN, false),
    corsOrigins: csv(process.env.CORS_ORIGIN, ["http://localhost:3000"]),
  },
  playbook: {
    path: resolveFromProject(process.env.SUPPORT_PLAYBOOK_PATH || "playbooks/example-support-playbook.md"),
  },
  retrieval: {
    mode: process.env.RETRIEVAL_MODE || "hybrid",
    limit: asNumber(process.env.RETRIEVAL_LIMIT, 4),
    minScore: asNumber(process.env.RETRIEVAL_MIN_SCORE, 0.08),
    embeddingBaseUrl: (process.env.RETRIEVAL_EMBEDDING_BASE_URL || "").replace(/\/$/, ""),
    embeddingPath: process.env.RETRIEVAL_EMBEDDING_PATH || "/v1/embeddings",
    embeddingToken: process.env.RETRIEVAL_EMBEDDING_TOKEN || "",
    embeddingModel: process.env.RETRIEVAL_EMBEDDING_MODEL || "embedding-model",
    embeddingTimeoutMs: asNumber(process.env.RETRIEVAL_EMBEDDING_TIMEOUT_MS, 12000),
  },
  inference: {
    provider: process.env.INFERENCE_PROVIDER || "deterministic",
    baseUrl: (process.env.INFERENCE_BASE_URL || "").replace(/\/$/, ""),
    path: process.env.INFERENCE_PATH || "/v1/infer",
    token: process.env.INFERENCE_TOKEN || "",
    modelId: process.env.INFERENCE_MODEL_ID || "external-model",
    timeoutMs: asNumber(process.env.INFERENCE_TIMEOUT_MS, 12000),
    shadowEnabled: asBool(process.env.INFERENCE_SHADOW_ENABLED, false),
    shadowBaseUrl: (process.env.INFERENCE_SHADOW_BASE_URL || "").replace(/\/$/, ""),
    shadowPath: process.env.INFERENCE_SHADOW_PATH || "/v1/infer",
    shadowToken: process.env.INFERENCE_SHADOW_TOKEN || "",
    shadowModelId: process.env.INFERENCE_SHADOW_MODEL_ID || "local-lora-shadow",
    shadowTimeoutMs: asNumber(process.env.INFERENCE_SHADOW_TIMEOUT_MS, 2500),
  },
  source: {
    baseUrl: (process.env.SUPPORT_SOURCE_BASE_URL || "").replace(/\/$/, ""),
    token: process.env.SUPPORT_SOURCE_TOKEN || "",
    timeoutMs: asNumber(process.env.SUPPORT_SOURCE_TIMEOUT_MS, 12000),
  },
  automation: {
    minConfidence: asNumber(process.env.SUPPORT_MIN_CONFIDENCE, 0.72),
  },
  actions: {
    enabled: asBool(process.env.SUPPORT_ACTIONS_ENABLED, false),
  },
  storage: {
    path: resolveFromProject(process.env.SUPPORT_STORE_PATH || ".data/support-orchestrator-store.json"),
  },
};
