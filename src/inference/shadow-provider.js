function validateShadowPayload(payload) {
  if (!payload || typeof payload !== "object") throw new Error("shadow_inference_response_not_object");
  if (!payload.category || typeof payload.category !== "string") throw new Error("shadow_inference_category_invalid");
  if (!Number.isFinite(Number(payload.confidence))) throw new Error("shadow_inference_confidence_invalid");
  return payload;
}

class ShadowInferenceProvider {
  constructor({ baseUrl, path = "/v1/infer", token = "", timeoutMs = 2500, modelId = "local-lora-shadow" } = {}) {
    this.baseUrl = String(baseUrl || "").replace(/\/$/, "");
    this.path = path.startsWith("/") ? path : `/${path}`;
    this.token = token;
    this.timeoutMs = timeoutMs;
    this.modelId = modelId;
  }

  id() {
    return `shadow:${this.modelId}`;
  }

  async infer(input) {
    if (!this.baseUrl) throw new Error("shadow_inference_base_url_not_configured");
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
      if (!response.ok) throw new Error(`shadow_inference_http_${response.status}`);
      const valid = validateShadowPayload(payload);
      return {
        category: valid.category,
        confidence: Math.max(0, Math.min(1, Number(valid.confidence))),
        metadata: {
          ...(valid.metadata || {}),
          provider: valid.metadata?.provider || this.id(),
          modelId: valid.metadata?.modelId || this.modelId,
          inferenceVersion: valid.metadata?.inferenceVersion || "shadow.v1",
          authoritative: false,
        },
      };
    } finally {
      clearTimeout(timeout);
    }
  }
}

module.exports = ShadowInferenceProvider;
module.exports.validateShadowPayload = validateShadowPayload;
