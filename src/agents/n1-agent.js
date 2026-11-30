class N1Agent {
  buildRecommendation({ classification, ticket = {} }) {
    if (classification.guardrails.abstain || classification.supportTier !== "N1") {
      return {
        action: "handoff",
        reply: "This case needs review by the responsible support team.",
        requiresHumanApproval: true,
        autoSend: false,
        autoResolve: false,
      };
    }

    if (!classification.playbookReferences.length) {
      return {
        action: "ask_clarifying_question",
        reply: "Please provide a little more context so the team can review the case safely.",
        requiresHumanApproval: true,
        autoSend: false,
        autoResolve: false,
      };
    }

    const subject = ticket.subject || ticket.title || "your request";
    return {
      action: "suggest_reply",
      reply: `I understand the issue about ${subject}. A support specialist should review the grounded playbook guidance and confirm the next step.`,
      groundedReferences: classification.playbookReferences.map((item) => item.chunkId),
      requiresHumanApproval: true,
      autoSend: false,
      autoResolve: false,
    };
  }
}

module.exports = N1Agent;
