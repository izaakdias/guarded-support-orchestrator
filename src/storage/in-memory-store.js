class InMemoryStore {
  constructor({ maxRuns = 250, maxAuditEvents = maxRuns * 20 } = {}) {
    this.maxRuns = maxRuns;
    this.maxAuditEvents = maxAuditEvents;
    this.runs = [];
    this.byRunId = new Map();
    this.byTicketId = new Map();
    this.actions = [];
    this.actionsById = new Map();
    this.actionsByIdempotencyKey = new Map();
    this.auditEvents = [];
  }

  saveRun(run) {
    const nextRun = { ...run, id: run.id || `run_${Date.now()}_${Math.random().toString(16).slice(2)}`, createdAt: run.createdAt || new Date().toISOString() };
    this.runs.unshift(nextRun);
    this.byRunId.set(nextRun.id, nextRun);
    if (nextRun.ticketId) this.byTicketId.set(nextRun.ticketId, nextRun);
    this.runs = this.runs.slice(0, this.maxRuns);
    return nextRun;
  }

  listRuns(limit = 50) { return this.runs.slice(0, limit); }
  getLatestForTicket(ticketId) { return this.byTicketId.get(ticketId) || null; }
  getRun(runId) { return this.byRunId.get(runId) || null; }

  saveAction(action) {
    const nextAction = { ...action, id: action.id || `action_${Date.now()}_${Math.random().toString(16).slice(2)}`, createdAt: action.createdAt || new Date().toISOString(), updatedAt: new Date().toISOString() };
    this.actions.unshift(nextAction);
    this.actionsById.set(nextAction.id, nextAction);
    if (nextAction.idempotencyKey) this.actionsByIdempotencyKey.set(nextAction.idempotencyKey, nextAction);
    this.attachActionToRun(nextAction.runId, nextAction);
    return nextAction;
  }

  updateAction(actionId, patch = {}) {
    const existing = this.actionsById.get(actionId);
    if (!existing) return null;
    const updated = { ...existing, ...patch, updatedAt: new Date().toISOString() };
    this.actionsById.set(actionId, updated);
    if (updated.idempotencyKey) this.actionsByIdempotencyKey.set(updated.idempotencyKey, updated);
    this.actions = this.actions.map((item) => item.id === actionId ? updated : item);
    this.attachActionToRun(updated.runId, updated);
    return updated;
  }

  getActionByIdempotencyKey(key) { return key ? this.actionsByIdempotencyKey.get(key) || null : null; }
  listActions({ runId, ticketId, limit = 50 } = {}) { return this.actions.filter((item) => (!runId || item.runId === runId) && (!ticketId || item.ticketId === ticketId)).slice(0, limit); }

  saveAuditEvent(event) {
    const nextEvent = { ...event, id: event.id || `audit_${Date.now()}_${Math.random().toString(16).slice(2)}`, createdAt: event.createdAt || new Date().toISOString() };
    this.auditEvents.unshift(nextEvent);
    this.auditEvents = this.auditEvents.slice(0, this.maxAuditEvents);
    return nextEvent;
  }

  listAuditEvents({ runId, ticketId, limit = 100 } = {}) { return this.auditEvents.filter((item) => (!runId || item.runId === runId) && (!ticketId || item.ticketId === ticketId)).slice(0, limit); }

  attachActionToRun(runId, action) {
    const run = this.getRun(runId);
    if (!run) return null;
    const updatedRun = { ...run, actions: [action, ...(run.actions || []).filter((item) => item.id !== action.id)] };
    this.byRunId.set(runId, updatedRun);
    this.runs = this.runs.map((item) => item.id === runId ? updatedRun : item);
    if (updatedRun.ticketId) this.byTicketId.set(updatedRun.ticketId, updatedRun);
    return updatedRun;
  }
}

module.exports = InMemoryStore;
