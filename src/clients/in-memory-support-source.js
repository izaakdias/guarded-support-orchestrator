class InMemorySupportSource {
  constructor({ actionsEnabled = false } = {}) {
    this.actionsEnabled = actionsEnabled;
    this.actions = [];
  }

  async getTicket() {
    throw new Error("support_source_not_configured");
  }

  async getTicketMessages() {
    return { messages: [] };
  }

  async getChatHistory() {
    return { messages: [] };
  }

  async applyApprovedAction({ action, ticketId, message, reason, idempotencyKey, approvedBy }) {
    const record = {
      dryRun: !this.actionsEnabled,
      action,
      ticketId,
      message: message || "",
      reason: reason || "",
      idempotencyKey,
      approvedBy,
    };
    this.actions.push(record);
    return record;
  }
}

module.exports = InMemorySupportSource;
