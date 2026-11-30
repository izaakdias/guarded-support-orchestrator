const DeterministicInferenceProvider = require("./deterministic-provider");
const HttpInferenceProvider = require("./http-provider");
const ShadowInferenceProvider = require("./shadow-provider");

function createInferenceProviders(config) {
  const deterministic = new DeterministicInferenceProvider({
    minConfidence: config.automation.minConfidence,
  });
  const selected = config.inference.provider === "http"
    ? new HttpInferenceProvider(config.inference)
    : deterministic;
  const shadow = config.inference.shadowEnabled && config.inference.shadowBaseUrl
    ? new ShadowInferenceProvider({
        baseUrl: config.inference.shadowBaseUrl,
        path: config.inference.shadowPath,
        token: config.inference.shadowToken,
        timeoutMs: config.inference.shadowTimeoutMs,
        modelId: config.inference.shadowModelId,
      })
    : null;
  return { selected, fallback: deterministic, shadow };
}

module.exports = createInferenceProviders;
