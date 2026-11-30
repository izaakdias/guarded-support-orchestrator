const express = require("express");

function requireToken(config) {
  return (req, res, next) => {
    const expected = config.security.dashboardToken;
    if (!expected && config.security.allowMissingDashboardToken) return next();
    const received = req.get("x-orchestrator-token") || req.get("authorization")?.replace(/^Bearer\s+/i, "");
    if (expected && received === expected) return next();
    return res.status(expected ? 401 : 503).json({ success: false, error: expected ? "orchestrator_unauthorized" : "orchestrator_token_not_configured" });
  };
}

function createApiRouter({ config, orchestrator, store }) {
  const router = express.Router();
  const auth = requireToken(config);
  router.get("/status", auth, (_req, res) => res.json({ success: true, status: orchestrator.status() }));
  router.get("/runs", auth, (req, res) => res.json({ success: true, runs: store.listRuns(Number(req.query.limit || 50)) }));
  router.get("/runs/:runId/actions", auth, (req, res) => res.json({ success: true, actions: store.listActions({ runId: req.params.runId, limit: Number(req.query.limit || 50) }) }));
  router.get("/runs/:runId/audit", auth, (req, res) => res.json({ success: true, auditEvents: store.listAuditEvents({ runId: req.params.runId, limit: Number(req.query.limit || 100) }) }));
  router.post("/runs/:runId/actions", auth, async (req, res, next) => { try { res.json({ success: true, ...(await orchestrator.applyApprovedAction({ ...(req.body || {}), runId: req.params.runId })) }); } catch (error) { next(error); } });
  router.get("/tickets/:ticketId/analysis", auth, async (req, res, next) => { try { res.json({ success: true, analysis: await orchestrator.analyzeTicket(req.params.ticketId) }); } catch (error) { next(error); } });
  router.post("/tickets/:ticketId/analyze", auth, async (req, res, next) => { try { res.json({ success: true, analysis: await orchestrator.analyzeTicket(req.params.ticketId, { force: true }) }); } catch (error) { next(error); } });
  router.get("/tickets/:ticketId/actions", auth, (req, res) => res.json({ success: true, actions: store.listActions({ ticketId: req.params.ticketId, limit: Number(req.query.limit || 50) }) }));
  router.get("/tickets/:ticketId/audit", auth, (req, res) => res.json({ success: true, auditEvents: store.listAuditEvents({ ticketId: req.params.ticketId, limit: Number(req.query.limit || 100) }) }));
  router.post("/tickets/:ticketId/actions", auth, async (req, res, next) => { try { res.json({ success: true, ...(await orchestrator.applyApprovedAction({ ...(req.body || {}), ticketId: req.params.ticketId })) }); } catch (error) { next(error); } });
  router.post("/chat/analyze", auth, async (req, res, next) => { try { res.json({ success: true, analysis: await orchestrator.analyzeChat(req.body || {}) }); } catch (error) { next(error); } });
  return router;
}

module.exports = createApiRouter;
module.exports.requireToken = requireToken;
