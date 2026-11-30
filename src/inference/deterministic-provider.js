const {
  categoryFromFlags,
  findRiskFlags,
  priorityFromFlags,
  supportTierFromFlags,
} = require("../policies/guardrails");

class DeterministicInferenceProvider {
  constructor({ minConfidence = 0.72 } = {}) {
    this.minConfidence = minConfidence;
    this.providerId = "deterministic-rules.v1";
  }

  id() {
    return this.providerId;
  }

  infer({ text = "", ticket = {}, evidence = [] } = {}) {
    const riskFlags = findRiskFlags(text);
    const category = categoryFromFlags(riskFlags, ticket.category || "general");
    const priority = priorityFromFlags(riskFlags, ticket.priority);
    const supportTier = supportTierFromFlags(riskFlags);
    const confidence = Math.min(
      0.96,
      0.42 + (evidence.length ? 0.22 : 0) + (riskFlags.length ? 0.18 : 0) + (ticket.category ? 0.08 : 0),
    );
    return {
      category,
      priority,
      supportTier,
      riskFlags,
      confidence: Number(confidence.toFixed(2)),
      suggestedNextAction: supportTier === "N3" ? "escalate_ticket" : supportTier === "N2" ? "route_to_specialist" : "suggest_reply",
      rationale: evidence.length
        ? "Classified with risk-first rules and grounded playbook retrieval."
        : "Classified with risk-first rules without grounded playbook coverage.",
      metadata: {
        provider: this.providerId,
        modelId: null,
        adapterId: null,
        inferenceVersion: "deterministic-rules.v1",
        minConfidence: this.minConfidence,
      },
    };
  }
}

module.exports = DeterministicInferenceProvider;
