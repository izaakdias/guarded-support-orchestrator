class HttpSupportSource {
  constructor({ baseUrl, token = "", timeoutMs = 12000, actionsEnabled = false } = {}) {
    this.baseUrl = String(baseUrl || "").replace(/\/$/, "");
    this.token = token;
    this.timeoutMs = timeoutMs;
    this.actionsEnabled = actionsEnabled;
  }

  async request(endpoint, options = {}) {
    if (!this.baseUrl) throw new Error("support_source_not_configured");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await fetch(`${this.baseUrl}${endpoint}`, {
        ...options,
        headers: {
          "Content-Type": "application/json",
          ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
          ...(options.headers || {}),
        },
        signal: controller.signal,
      });
      const contentType = response.headers.get("content-type") || "";
      const payload = contentType.includes("application/json")
        ? await response.json().catch(() => null)
        : await response.text().catch(() => "");
      if (!response.ok) throw new Error(`support_source_http_${response.status}`);
      return payload;
    } finally {
      clearTimeout(timeout);
    }
  }

  getTicket(ticketId) {
    return this.request(`/tickets/${encodeURIComponent(ticketId)}`);
  }

  getTicketMessages(ticketId) {
    return this.request(`/tickets/${encodeURIComponent(ticketId)}/messages`);
  }

  getChatHistory(userId, limit = 25) {
    return this.request(`/users/${encodeURIComponent(userId)}/messages?limit=${Number(limit) || 25}`);
  }

  async applyApprovedAction({ action, ticketId, message, reason, idempotencyKey, approvedBy }) {
    if (!this.actionsEnabled) {
      return { dryRun: true, action, ticketId, message, reason, idempotencyKey, approvedBy };
    }
    return this.request(`/tickets/${encodeURIComponent(ticketId)}/actions`, {
      method: "POST",
      body: JSON.stringify({ action, message, reason, idempotencyKey, approvedBy }),
    });
  }
}

module.exports = HttpSupportSource;
