function validateInference(payload) {
  if (!payload || typeof payload !== "object") throw new Error("inference_response_not_object");
  const required = ["category", "supportTier", "priority", "confidence", "riskFlags"];
  for (const field of required) {
    if (payload[field] === undefined || payload[field] === null) throw new Error(`inference_field_missing:${field}`);
  }
  if (!Array.isArray(payload.riskFlags)) throw new Error("inference_riskFlags_not_array");
  if (!Number.isFinite(Number(payload.confidence))) throw new Error("inference_confidence_invalid");
  return payload;
}

class HttpInferenceProvider {
  constructor({ baseUrl, path = "/v1/infer", token = "", timeoutMs = 12000, modelId = "external-model" } = {}) {
    this.baseUrl = String(baseUrl || "").replace(/\/$/, "");
    this.path = path.startsWith("/") ? path : `/${path}`;
    this.token = token;
    this.timeoutMs = timeoutMs;
    this.modelId = modelId;
  }

  id() {
    return `http:${this.modelId}`;
  }

  async infer(input) {
    if (!this.baseUrl) throw new Error("inference_base_url_not_configured");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await fetch(`${this.baseUrl}${this.path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
        },
        body: JSON.stringify(input),
        signal: controller.signal,
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(`inference_http_${response.status}`);
      const valid = validateInference(payload);
      return {
        ...valid,
        confidence: Math.max(0, Math.min(1, Number(valid.confidence))),
        metadata: {
          ...(valid.metadata || {}),
          provider: this.id(),
          modelId: valid.metadata?.modelId || this.modelId,
          inferenceVersion: valid.metadata?.inferenceVersion || "http.v1",
        },
      };
    } finally {
      clearTimeout(timeout);
    }
  }
}

module.exports = HttpInferenceProvider;
