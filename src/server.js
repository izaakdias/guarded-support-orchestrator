const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const config = require("./config");
const logger = require("./utils/logger");
const JsonFileStore = require("./storage/json-file-store");
const InMemorySupportSource = require("./clients/in-memory-support-source");
const HttpSupportSource = require("./clients/http-support-source");
const PlaybookStore = require("./knowledge/playbook-store");
const HybridRetriever = require("./knowledge/retriever");
const HttpEmbeddingProvider = require("./knowledge/http-embedding-provider");
const SupportClassifier = require("./agents/classifier");
const N1Agent = require("./agents/n1-agent");
const N2Router = require("./agents/n2-router");
const N3Diagnostics = require("./agents/n3-diagnostics");
const createInferenceProviders = require("./inference/create-provider");
const SupportOrchestrator = require("./orchestrator/support-orchestrator");
const createApiRouter = require("./routes/api");

function createApp({ overrides = {} } = {}) {
  const runtimeConfig = { ...config, ...overrides };
  const store = new JsonFileStore({ filePath: runtimeConfig.storage.path });
  const playbookStore = new PlaybookStore({ filePath: runtimeConfig.playbook.path }).load();
  const embeddingProvider = runtimeConfig.retrieval.embeddingBaseUrl
    ? new HttpEmbeddingProvider({
        baseUrl: runtimeConfig.retrieval.embeddingBaseUrl,
        path: runtimeConfig.retrieval.embeddingPath,
        token: runtimeConfig.retrieval.embeddingToken,
        model: runtimeConfig.retrieval.embeddingModel,
        timeoutMs: runtimeConfig.retrieval.embeddingTimeoutMs,
      })
    : null;
  const retriever = new HybridRetriever({ playbookStore, ...runtimeConfig.retrieval, embeddingProvider });
  const providers = createInferenceProviders(runtimeConfig);
  const supportSource = runtimeConfig.source.baseUrl
    ? new HttpSupportSource({ ...runtimeConfig.source, actionsEnabled: runtimeConfig.actions.enabled })
    : new InMemorySupportSource({ actionsEnabled: runtimeConfig.actions.enabled });
  const classifier = new SupportClassifier({ retriever, inferenceProvider: providers.selected, fallbackProvider: providers.fallback, shadowProvider: providers.shadow, minConfidence: runtimeConfig.automation.minConfidence });
  const orchestrator = new SupportOrchestrator({
    config: runtimeConfig,
    supportSource,
    classifier,
    n1Agent: new N1Agent(),
    n2Router: new N2Router(),
    n3Diagnostics: new N3Diagnostics(),
    store,
  });

  const app = express();
  app.use(helmet());
  app.use(cors({ origin: (origin, callback) => (!origin || runtimeConfig.security.corsOrigins.includes(origin) || runtimeConfig.security.corsOrigins.includes("*")) ? callback(null, true) : callback(new Error("CORS origin blocked")) }));
  app.use(express.json({ limit: "1mb" }));
  app.get("/health", (_req, res) => res.json({ ok: true, service: runtimeConfig.serviceName, ts: new Date().toISOString() }));
  app.use("/v1", createApiRouter({ config: runtimeConfig, orchestrator, store }));
  app.use((error, _req, res, _next) => {
    logger.warn("Request failed", { error: error.message, status: error.status });
    res.status(error.status || 500).json({ success: false, error: error.message || "internal_error" });
  });
  app.locals.orchestrator = orchestrator;
  return app;
}

async function start() {
  const app = createApp();
  const server = app.listen(config.port, () => logger.info("Guarded support orchestrator listening", { port: config.port }));
  const shutdown = () => server.close(() => process.exit(0));
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

module.exports = { createApp, start };
