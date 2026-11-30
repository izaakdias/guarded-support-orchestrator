const fs = require("node:fs");
const path = require("node:path");
const InMemoryStore = require("./in-memory-store");

class JsonFileStore extends InMemoryStore {
  constructor({ filePath, maxRuns = 250, maxAuditEvents } = {}) {
    super({ maxRuns, maxAuditEvents });
    this.filePath = filePath;
    this.loaded = false;
    this.load();
  }

  load() {
    if (this.loaded || !this.filePath || !fs.existsSync(this.filePath)) {
      this.loaded = true;
      return this;
    }
    const payload = JSON.parse(fs.readFileSync(this.filePath, "utf8"));
    (payload.runs || []).reverse().forEach((run) => this.saveRun(run));
    (payload.actions || []).reverse().forEach((action) => this.saveAction(action));
    (payload.auditEvents || []).reverse().forEach((event) => this.saveAuditEvent(event));
    this.loaded = true;
    return this;
  }

  persist() {
    if (!this.filePath) return;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, `${JSON.stringify({ version: "guarded-support-store.v1", updatedAt: new Date().toISOString(), runs: this.runs, actions: this.actions, auditEvents: this.auditEvents }, null, 2)}\n`);
  }

  saveRun(run) { const next = super.saveRun(run); if (this.loaded) this.persist(); return next; }
  saveAction(action) { const next = super.saveAction(action); if (this.loaded) this.persist(); return next; }
  updateAction(id, patch) { const next = super.updateAction(id, patch); if (next && this.loaded) this.persist(); return next; }
  saveAuditEvent(event) { const next = super.saveAuditEvent(event); if (this.loaded) this.persist(); return next; }
}

module.exports = JsonFileStore;
