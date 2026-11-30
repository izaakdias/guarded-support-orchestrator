const AREA_TO_SECTION = Object.freeze({
  hackerrank_assessment_access: "hacker-rank-assessment-access",
  hackerrank_assessment_technical: "hacker-rank-assessment-technical-issues",
  hackerrank_integrity: "hacker-rank-integrity-and-proctoring",
  claude_api: "claude-api-access-and-rate-limits",
  claude_billing: "claude-billing-and-usage",
  visa_payment: "visa-card-payments",
  visa_fraud: "visa-fraud-and-disputes",
  visa_card: "visa-card-and-travel",
  general: "general-support-and-escalation",
});

const STOP_WORDS = new Set([
  "about", "after", "also", "been", "being", "from", "have", "into", "that", "their", "there", "these", "this", "with", "your",
  "does", "doesnt", "error", "issue", "need", "please", "what", "when", "where", "which", "would", "could", "should", "will",
]);

function tokens(text) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9]+/i)
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token));
}

function textFor(ticket) {
  return [ticket?.subject, ticket?.message, ticket?.description].filter(Boolean).join("\n").trim();
}

function areaForReference(reference) {
  const entry = Object.entries(AREA_TO_SECTION).find(([, section]) => section === reference?.sectionId);
  return entry?.[0] || "unknown";
}

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

function mergeRrf(agentResults, { rrfK = 60, limit = 5 } = {}) {
  const merged = new Map();
  for (const result of agentResults) {
    for (const [rank, reference] of (result.references || []).entries()) {
      const current = merged.get(reference.chunkId) || {
        ...reference,
        ensembleScore: 0,
        maxScore: 0,
        agreement: 0,
        retrievalAgents: [],
      };
      current.ensembleScore += 1 / (rrfK + rank + 1);
      current.maxScore = Math.max(current.maxScore, Number(reference.score || 0));
      current.lexicalScore = Math.max(current.lexicalScore || 0, Number(reference.lexicalScore || 0));
      current.denseScore = Math.max(current.denseScore || 0, Number(reference.denseScore || 0));
      current.agreement += 1;
      current.retrievalAgents.push({
        agentId: result.agentId,
        rank: rank + 1,
        score: Number(reference.score || 0),
      });
      merged.set(reference.chunkId, current);
    }
  }

  const ranked = [...merged.values()]
    .map((reference) => ({
      ...reference,
      score: Number(reference.maxScore.toFixed(4)),
      ensembleScore: Number(reference.ensembleScore.toFixed(6)),
      retrievalAgents: unique(reference.retrievalAgents.map((item) => item.agentId)),
    }))
    .sort((left, right) => right.ensembleScore - left.ensembleScore || right.score - left.score || left.chunkId.localeCompare(right.chunkId))
    .slice(0, limit);

  const top = ranked[0] || null;
  const second = ranked[1] || null;
  const totalAgents = Math.max(1, agentResults.length);
  const agreementSignal = top ? top.agreement / totalAgents : 0;
  const marginSignal = top && second
    ? Math.min(1, Math.max(0, (top.ensembleScore - second.ensembleScore) * 100))
    : top ? 1 : 0;
  const retrievalSignal = top ? Math.min(1, top.score * 1.5) : 0;
  const confidence = Number((0.55 * retrievalSignal + 0.3 * agreementSignal + 0.15 * marginSignal).toFixed(4));
  const sufficient = Boolean(top && top.score >= 0.05 && confidence >= 0.25);

  return {
    references: ranked,
    top,
    confidence,
    sufficient,
    reason: sufficient ? "evidence_consensus" : top ? "low_evidence_confidence" : "no_grounded_evidence",
  };
}

function createRetrievalTeam({ playbookStore, retriever }) {
  const agents = [
    {
      agentId: "lexical-retriever",
      run: async ({ query }) => ({
        agentId: "lexical-retriever",
        references: playbookStore.search(query, { mode: "lexical", limit: 8, minScore: 0 }),
      }),
    },
    {
      agentId: "hybrid-retriever",
      run: async ({ query }) => {
        const result = await retriever.retrieve(query);
        return {
          agentId: "hybrid-retriever",
          references: result.references || [],
          provider: result.embeddingProvider || "local-hash-vector",
          fallback: result.embeddingFallback || null,
        };
      },
    },
    {
      agentId: "subject-retriever",
      run: async ({ query, subject }) => ({
        agentId: "subject-retriever",
        references: playbookStore.search(subject || query, { mode: "lexical", limit: 8, minScore: 0 }),
      }),
    },
    {
      agentId: "area-fallback-retriever",
      run: async ({ query, areaHint }) => {
        const broad = playbookStore.search(query, { mode: "hybrid", limit: 32, minScore: 0 });
        const section = AREA_TO_SECTION[areaHint];
        const scoped = section ? broad.filter((reference) => reference.sectionId === section) : broad;
        return {
          agentId: "area-fallback-retriever",
          references: scoped.slice(0, 8),
          scopedTo: section || "all-sections",
        };
      },
    },
  ];

  return {
    async run({ query, subject, areaHint }) {
      const startedAt = Date.now();
      const settled = await Promise.allSettled(agents.map((agent) => agent.run({ query, subject, areaHint })));
      const results = settled.map((outcome, index) => outcome.status === "fulfilled"
        ? outcome.value
        : {
          agentId: agents[index].agentId,
          references: [],
          error: outcome.reason?.message || "retrieval_agent_failed",
        });
      const retrievalErrors = results.filter((result) => result.error).map((result) => `${result.agentId}:${result.error}`);
      const adjudication = mergeRrf(results);
      return {
        ...adjudication,
        agentResults: results,
        retrievalErrors,
        degraded: retrievalErrors.length > 0,
        handoffs: [
          "query-planner",
          ...results.map((result) => result.agentId),
          "evidence-adjudicator",
        ],
        elapsedMs: Date.now() - startedAt,
      };
    },
  };
}

function responseGroundingScore(response, references) {
  const responseTokens = unique(tokens(response));
  if (!responseTokens.length) return 0;
  const evidenceTokens = new Set(tokens((references || []).map((reference) => reference.excerpt || "").join("\n")));
  const overlap = responseTokens.filter((token) => evidenceTokens.has(token)).length;
  return Number((overlap / responseTokens.length).toFixed(4));
}

function critiqueDecision({ decision, references, allowedAreas, allowedRequestTypes }) {
  const issues = [];
  if (!decision || !["replied", "escalated"].includes(decision.status)) issues.push("invalid_status");
  if (!decision || !allowedAreas.includes(decision.product_area)) issues.push("invalid_product_area");
  if (!decision || !allowedRequestTypes.includes(decision.request_type)) issues.push("invalid_request_type");
  if (!decision?.response) issues.push("missing_response");
  const groundingScore = responseGroundingScore(decision?.response, references);
  if (decision?.status === "replied" && (!references?.length || groundingScore < 0.3)) issues.push("response_not_grounded");
  return {
    agentId: "response-critic",
    passed: issues.length === 0,
    issues,
    groundingScore,
  };
}

module.exports = {
  AREA_TO_SECTION,
  areaForReference,
  createRetrievalTeam,
  critiqueDecision,
  mergeRrf,
  responseGroundingScore,
  textFor,
};
