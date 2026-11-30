class N3Diagnostics {
  recommend({ classification, ticket = {} }) {
    if (classification.supportTier !== "N3") return null;
    return {
      route: "engineering-safety-risk",
      action: "technical_or_risk_escalation",
      groundedReferences: classification.playbookReferences.map((item) => item.chunkId),
      requiresHumanApproval: true,
      autoSend: false,
      autoResolve: false,
      diagnosticChecklist: [
        "Correlate the case with active incidents and alerts.",
        "Check trace, booking, payment, account or incident identifiers when authorized.",
        "Review logs and metrics for the event window.",
        "Avoid exposing sensitive investigation details to the end user.",
        "Record a concrete mitigation request for the responsible team.",
      ],
      correlationKeys: {
        ticketId: ticket.id || ticket.ticketId || null,
        userId: ticket.userId || null,
        incidentId: ticket.metadata?.incidentId || null,
      },
    };
  }
}

module.exports = N3Diagnostics;
