class HttpEmbeddingProvider {
  constructor({ baseUrl, path = "/v1/embeddings", token = "", model = "embedding-model", timeoutMs = 12000 } = {}) {
    this.baseUrl = String(baseUrl || "").replace(/\/$/, "");
    this.path = path.startsWith("/") ? path : `/${path}`;
    this.token = token;
    this.model = model;
    this.timeoutMs = timeoutMs;
  }

  id() {
    return `http:${this.model}`;
  }

  async embed(texts) {
    if (!this.baseUrl) throw new Error("embedding_base_url_not_configured");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await fetch(`${this.baseUrl}${this.path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
        },
        body: JSON.stringify({ model: this.model, input: texts }),
        signal: controller.signal,
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !Array.isArray(payload?.data)) throw new Error(`embedding_http_${response.status}`);
      const vectors = payload.data.map((item) => item.embedding);
      if (vectors.length !== texts.length || vectors.some((item) => !Array.isArray(item) || !item.length)) {
        throw new Error("embedding_response_shape_invalid");
      }
      return vectors;
    } finally {
      clearTimeout(timeout);
    }
  }
}

module.exports = HttpEmbeddingProvider;
