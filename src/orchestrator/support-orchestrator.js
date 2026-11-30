const logger = require("../utils/logger");
const { ALLOWED_APPROVED_ACTIONS, BLOCKED_ACTIONS } = require("../policies/guardrails");

const CONTRACT_VERSION = "guarded-support-orchestrator.v1";
const MODE = "guarded_copilot";

function requireText(value, field) {
  const text = String(value || "").trim();
  if (!text) {
    const error = new Error(`${field}_required`);
    error.status = 400;
    throw error;
  }
  return text;
}

function normalizeAction(action) {
  const value = String(action || "").trim().toLowerCase();
  if (["note", "internal-note", "internal_note"].includes(value)) return "internal_note";
  if (["escalate", "escalate-ticket", "escalate_ticket"].includes(value)) return "escalate_ticket";
  return value;
}

class SupportOrchestrator {
  constructor({ config, supportSource, classifier, n1Agent, n2Router, n3Diagnostics, store } = {}) {
    this.config = config;
    this.supportSource = supportSource;
    this.classifier = classifier;
    this.n1Agent = n1Agent;
    this.n2Router = n2Router;
    this.n3Diagnostics = n3Diagnostics;
    this.store = store;
  }

  status() {
    return {
      service: this.config.serviceName,
      contractVersion: CONTRACT_VERSION,
      mode: MODE,
      inferenceProvider: this.classifier.inferenceProvider.id(),
      shadowInference: {
        enabled: Boolean(this.classifier.shadowProvider),
        provider: this.classifier.shadowProvider?.id() || null,
        authoritative: false,
      },
      retrieval: this.classifier.retriever.playbookStore.metadata(),
      execution: {
        allowedApprovedActions: [...ALLOWED_APPROVED_ACTIONS],
        blockedActions: [...BLOCKED_ACTIONS],
        autoSend: false,
        autoResolve: false,
        requiresHumanApproval: true,
      },
      source: {
        configured: Boolean(this.config.source.baseUrl),
        actionsEnabled: this.config.actions.enabled,
        dryRunByDefault: !this.config.actions.enabled,
      },
    };
  }

  async analyzeTicket(ticketId, { force = false } = {}) {
    const previous = this.store.getLatestForTicket(ticketId);
    if (previous && !force) return previous;
    const ticketResponse = await this.supportSource.getTicket(ticketId);
    const ticket = ticketResponse?.ticket || ticketResponse?.data || ticketResponse || {};
    const messagesResponse = await this.supportSource.getTicketMessages(ticketId).catch(() => ({ messages: [] }));
    const messages = messagesResponse?.messages || [];
    const userId = ticket.userId || ticket.user?.id || null;
    const chatResponse = userId
      ? await this.supportSource.getChatHistory(userId, 25).catch(() => ({ messages: [] }))
      : { messages: [] };
    return this.buildRun({
      source: "ticket",
      ticket,
      messages,
      chatMessages: chatResponse?.messages || [],
      replay: force && previous ? { isReplay: true, previousRunId: previous.id, reason: "forced_reanalysis" } : { isReplay: false },
    });
  }

  analyzeChat({ userId, messages = [], ticket = {} } = {}) {
    return this.buildRun({ source: "chat", ticket: { ...ticket, userId: ticket.userId || userId }, messages: [], chatMessages: messages, replay: { isReplay: false } });
  }

  async buildRun({ source, ticket, messages, chatMessages, replay = { isReplay: false } }) {
    const classification = await this.classifier.classify({ ticket, messages, chatMessages });
    const n1 = this.n1Agent.buildRecommendation({ classification, ticket });
    const n2 = this.n2Router.recommend({ classification, ticket });
    const n3 = this.n3Diagnostics.recommend({ classification, ticket });
    const execution = {
      mode: MODE,
      canAutoReply: false,
      autoSend: false,
      autoResolve: false,
      requiresHumanApproval: true,
      activeActions: [n1?.action, n2?.action, n3?.action].filter(Boolean),
      allowedApprovedActions: [...ALLOWED_APPROVED_ACTIONS],
      blockedActions: [...BLOCKED_ACTIONS],
    };
    const run = this.store.saveRun({
      source,
      ticketId: ticket.id || ticket.ticketId || null,
      userId: ticket.userId || ticket.user?.id || null,
      classification,
      recommendation: { n1, n2, n3, nextAction: n3?.action || n2?.action || n1?.action || "review", execution },
      audit: {
        contractVersion: CONTRACT_VERSION,
        mode: MODE,
        playbookVersion: classification.playbookVersion,
        inferenceProvider: classification.inference?.metadata?.provider || null,
        inferenceModelId: classification.inference?.metadata?.modelId || null,
        shadowInferenceProvider: classification.shadowInference?.provider || null,
        shadowCategory: classification.shadowInference?.category || null,
        shadowCategoryMatch: classification.shadowInference?.categoryMatch ?? null,
        shadowAvailable: classification.shadowInference?.available ?? null,
        retrievalMode: classification.retrieval?.mode || null,
        replay: { isReplay: Boolean(replay.isReplay), previousRunId: replay.previousRunId || null, reason: replay.reason || null },
        autoSend: false,
        autoResolve: false,
        requiresHumanApproval: true,
      },
    });
    this.recordAuditEvent({
      type: replay.isReplay ? "run_replayed" : "run_created",
      runId: run.id,
      ticketId: run.ticketId,
      supportTier: classification.supportTier,
      category: classification.category,
      confidence: classification.confidence,
      abstain: classification.guardrails.abstain,
      guardFailures: classification.guardrails.failed,
    });
    logger.info("Support analysis completed", { runId: run.id, category: classification.category, tier: classification.supportTier, abstain: classification.guardrails.abstain });
    return run;
  }

  async applyApprovedAction({ runId, ticketId, action, approvedBy, message, reason, idempotencyKey } = {}) {
    const approver = requireText(approvedBy, "approvedBy");
    const normalizedAction = normalizeAction(action);
    if (!ALLOWED_APPROVED_ACTIONS.includes(normalizedAction)) {
      const error = new Error("approved_action_not_allowed");
      error.status = 400;
      throw error;
    }
    const run = (runId && this.store.getRun(runId)) || (ticketId && this.store.getLatestForTicket(ticketId));
    if (!run) {
      const error = new Error("orchestrator_run_not_found");
      error.status = 404;
      throw error;
    }
    const resolvedTicketId = run.ticketId || ticketId || `chat-${run.id}`;
    const key = idempotencyKey || `${run.id}:${normalizedAction}:${approver}`;
    const existing = this.store.getActionByIdempotencyKey(key);
    if (existing) return { action: existing, idempotent: true, retryableWithNewIdempotencyKey: existing.status === "failed" };

    const actionRecord = this.store.saveAction({
      runId: run.id,
      ticketId: resolvedTicketId,
      type: normalizedAction,
      status: "executing",
      approvedBy: approver,
      idempotencyKey: key,
      guardrails: { mode: MODE, humanApproved: true, autoSend: false, autoResolve: false, dryRun: !this.config.actions.enabled },
      input: { message: String(message || "").trim(), reason: String(reason || "").trim() },
    });
    this.recordAuditEvent({ type: "approved_action_started", runId: run.id, ticketId: resolvedTicketId, actionId: actionRecord.id, actionType: normalizedAction, idempotencyKey: key, approvedBy: approver });
    try {
      const result = await this.supportSource.applyApprovedAction({ action: normalizedAction, ticketId: resolvedTicketId, message, reason, idempotencyKey: key, approvedBy: approver });
      const updated = this.store.updateAction(actionRecord.id, { status: "succeeded", completedAt: new Date().toISOString(), result });
      this.recordAuditEvent({ type: "approved_action_succeeded", runId: run.id, ticketId: resolvedTicketId, actionId: updated.id, actionType: normalizedAction, idempotencyKey: key, approvedBy: approver, dryRun: Boolean(result?.dryRun) });
      return { action: updated, idempotent: false };
    } catch (error) {
      this.store.updateAction(actionRecord.id, { status: "failed", failedAt: new Date().toISOString(), error: error.message });
      this.recordAuditEvent({ type: "approved_action_failed", runId: run.id, ticketId: resolvedTicketId, actionId: actionRecord.id, actionType: normalizedAction, idempotencyKey: key, approvedBy: approver, error: error.message });
      throw error;
    }
  }

  recordAuditEvent(event) {
    return this.store.saveAuditEvent({ ...event, contractVersion: CONTRACT_VERSION, mode: MODE, autoSend: false, autoResolve: false, requiresHumanApproval: true });
  }
}

module.exports = SupportOrchestrator;
