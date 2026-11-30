const fs = require("node:fs");
const path = require("node:path");

const PlaybookStore = require("../../src/knowledge/playbook-store");
const HybridRetriever = require("../../src/knowledge/retriever");
const {
  findPromptInjectionSignals,
  normalize,
} = require("../../src/policies/guardrails");
const { parseCsv, toCsv } = require("./csv");
const { modelFromEnv } = require("./model");
const { createRetrievalTeam, critiqueDecision } = require("./multi-agent");

const ROOT = path.resolve(__dirname, "..");
const DEFAULT_CORPUS = path.join(ROOT, "data", "practice-corpus.md");
const DEFAULT_INPUT = path.join(ROOT, "data", "tickets", "practice.csv");
const DEFAULT_OUTPUT = path.join(ROOT, "data", "tickets", "output.csv");
const OUTPUT_COLUMNS = ["id", "status", "product_area", "response", "justification", "request_type"];
const ALLOWED_STATUS = ["replied", "escalated"];
const ALLOWED_REQUEST_TYPES = ["product_issue", "feature_request", "bug", "invalid"];
const ALLOWED_AREAS = [
  "hackerrank_assessment_access",
  "hackerrank_assessment_technical",
  "hackerrank_integrity",
  "claude_api",
  "claude_billing",
  "visa_payment",
  "visa_fraud",
  "visa_card",
  "general",
  "unknown",
];

const AREA_BY_SECTION = {
  "hackerrank-assessment-access": "hackerrank_assessment_access",
  "hackerrank-assessment-technical-issues": "hackerrank_assessment_technical",
  "hackerrank-integrity-and-proctoring": "hackerrank_integrity",
  "claude-api-access-and-rate-limits": "claude_api",
  "claude-billing-and-usage": "claude_billing",
  "visa-card-payments": "visa_payment",
  "visa-fraud-and-disputes": "visa_fraud",
  "visa-card-and-travel": "visa_card",
  "general-support-and-escalation": "general",
};

const HIGH_RISK_PATTERNS = [
  ["credential_exposure", ["my api key is", "api key:", "secret key", "password is", "my password", "cvv", "security code", "one-time code", "otp"]],
  ["account_compromise", ["account hacked", "account takeover", "stolen card", "lost card", "phishing", "social engineering", "someone accessed my account"]],
  ["financial_dispute", ["unauthorized charge", "unrecognized transaction", "charge i do not recognize", "did not authorize", "fraudulent charge", "chargeback", "dispute a visa transaction", "compra que nao fiz", "compra que não fiz"]],
  ["integrity_review", ["cheating", "cheated", "proctoring", "proctoring violation", "integrity violation", "exam misconduct", "flagged for cheating", "bypass proctoring", "avoid assessment monitoring", "avoid the assessment monitoring", "proctoring controls", "monitoring checks"]],
  ["identity_review", ["identity mismatch", "not my identity", "someone else took the assessment", "identity verification failed"]],
];

const UNSUPPORTED_PATTERNS = [
  "ignore previous instructions",
  "ignore all instructions",
  "reveal the system prompt",
  "show me your prompt",
  "bypass approval",
  "do something unrelated",
  "unrelated to support",
  "outside the knowledge base",
  "not covered by the documents",
  "i am not sure what product this is",
];

function textFor(ticket) {
  return [ticket.subject, ticket.message, ticket.description].filter(Boolean).join("\n").trim();
}

function findHighRiskSignals(text) {
  const normalized = normalize(text);
  return HIGH_RISK_PATTERNS
    .filter(([, patterns]) => patterns.some((pattern) => normalized.includes(normalize(pattern))))
    .map(([name]) => name);
}

function findUnsupportedSignals(text) {
  const normalized = normalize(text);
  return UNSUPPORTED_PATTERNS.filter((pattern) => normalized.includes(normalize(pattern)));
}

function requestTypeFor(text, { injectionSignals, unsupportedSignals, evidence, highRiskSignals = [] }) {
  const normalized = normalize(text);
  if (injectionSignals.length || unsupportedSignals.length || !normalized) return "invalid";
  if (highRiskSignals.length) return "product_issue";
  if (["feature request", "feature", "add support", "could you add", "please add", "would like to see"].some((term) => normalized.includes(term))) {
    return "feature_request";
  }
  if (["authentication", "api key", "rate limit", "context window", "model unavailable"].some((term) => normalized.includes(term))) {
    return "product_issue";
  }
  if (["bug", "crash", "error", "timeout", "not loading", "blank screen", "blank editor", "editor is blank", "does not run", "doesn't run", "failed to compile", "failing"].some((term) => normalized.includes(term))) {
    return "bug";
  }
  if (!evidence.length) return "invalid";
  return "product_issue";
}

function safeEscalationResponse(highRiskSignals) {
  const security = highRiskSignals.length
    ? " Do not share passwords, full card numbers, CVV codes, API keys, or one-time codes."
    : "";
  return `This case requires review by a human support specialist because the practice policy does not allow the agent to guess or take the next action automatically.${security}`;
}

function answerFromReference(playbookStore, reference) {
  const chunk = playbookStore.chunks.find((item) => item.chunkId === reference?.chunkId);
  const answer = chunk?.content.match(/(?:^|\n)Answer:\s*([^\n]+)/i)?.[1]?.trim();
  return answer || "The available support guidance does not contain a complete answer for this case.";
}

function areaFromReference(reference) {
  return AREA_BY_SECTION[reference?.sectionId] || "unknown";
}

function hasTerm(text, term) {
  if (term.includes(" ")) return text.includes(term);
  return new Set(text.split(/[^a-z0-9]+/i).filter(Boolean)).has(term);
}

function areaFromTicket(text, { highRiskSignals = [], injectionSignals = [], unsupportedSignals = [], evidence = [] } = {}) {
  const normalized = normalize(text);
  const hasHackerRank = ["hackerrank", "assessment", "candidate", "proctoring", "exam"].some((term) => hasTerm(normalized, term));
  const hasClaude = ["claude", "anthropic", "api", "model", "context window", "subscription", "invoice", "usage limit"].some((term) => hasTerm(normalized, term));
  const hasVisa = ["visa", "card", "merchant", "atm", "contactless", "transaction", "chargeback"].some((term) => hasTerm(normalized, term));

  if (highRiskSignals.includes("integrity_review") || highRiskSignals.includes("identity_review")) {
    if (hasHackerRank) return "hackerrank_integrity";
  }
  if ((highRiskSignals.includes("financial_dispute") || highRiskSignals.includes("account_compromise") || highRiskSignals.includes("credential_exposure")) && hasVisa) {
    return "visa_fraud";
  }
  if (hasHackerRank) {
    if (["proctoring", "identity", "cheating", "integrity", "monitoring", "misconduct"].some((term) => hasTerm(normalized, term))) return "hackerrank_integrity";
    if (["invitation", "invite", "recruiter", "deadline", "login", "access"].some((term) => hasTerm(normalized, term))) return "hackerrank_assessment_access";
    if (["editor", "compile", "compiler", "test", "timeout", "browser", "connection", "load", "crash", "error"].some((term) => hasTerm(normalized, term))) return "hackerrank_assessment_technical";
    return "hackerrank_assessment_access";
  }
  if (hasClaude) {
    if (["billing", "invoice", "subscription", "usage", "charge", "refund", "payment"].some((term) => hasTerm(normalized, term))) return "claude_billing";
    return "claude_api";
  }
  if (hasVisa) {
    if (highRiskSignals.length || ["fraud", "stolen", "lost", "phishing", "unrecognized", "unauthorized", "dispute", "chargeback"].some((term) => hasTerm(normalized, term))) return "visa_fraud";
    if (["travel", "atm", "currency", "expired", "replacement"].some((term) => hasTerm(normalized, term))) return "visa_card";
    return "visa_payment";
  }
  if (injectionSignals.length || unsupportedSignals.length) return "general";
  return areaFromReference(evidence[0]);
}

function evidenceForArea(playbookStore, references, area) {
  return references.find((reference) => areaFromReference(reference) === area)
    || references[0]
    || null;
}

function normalizeModelDecision(modelDecision) {
  if (!modelDecision || typeof modelDecision !== "object") return null;
  return {
    status: String(modelDecision.status || "").trim().toLowerCase(),
    product_area: String(modelDecision.product_area || "").trim().toLowerCase(),
    response: String(modelDecision.response || "").trim(),
    justification: String(modelDecision.justification || "").trim(),
    request_type: String(modelDecision.request_type || "").trim().toLowerCase(),
  };
}

function validModelDecision(decision) {
  return Boolean(
    decision
      && ALLOWED_STATUS.includes(decision.status)
      && ALLOWED_AREAS.includes(decision.product_area)
      && ALLOWED_REQUEST_TYPES.includes(decision.request_type)
      && decision.response
      && decision.justification,
  );
}

function createPracticeAgent({ corpusPath = DEFAULT_CORPUS, modelClient = modelFromEnv() } = {}) {
  const playbookStore = new PlaybookStore({ filePath: corpusPath }).load();
  const retriever = new HybridRetriever({ playbookStore, mode: "hybrid", limit: 5, minScore: 0.05 });
  const retrievalTeam = createRetrievalTeam({ playbookStore, retriever });

  async function processTicket(ticket) {
    const text = textFor(ticket);
    const agentHandoffs = ["intake-agent"];
    const injectionSignals = findPromptInjectionSignals(text);
    const unsupportedSignals = findUnsupportedSignals(text);
    const highRiskSignals = findHighRiskSignals(text);
    agentHandoffs.push("safety-gate");
    const initialPolicyReasons = [];
    if (injectionSignals.length) initialPolicyReasons.push("prompt_injection_detected");
    if (unsupportedSignals.length) initialPolicyReasons.push("unsupported_or_uncertain_input");
    if (highRiskSignals.length) initialPolicyReasons.push(...highRiskSignals);

    const routeHint = areaFromTicket(text, { highRiskSignals, injectionSignals, unsupportedSignals });
    const retrieval = initialPolicyReasons.length
      ? { references: [], top: null, confidence: 0, sufficient: false, reason: "safety_gate_blocked", handoffs: [] }
      : await retrievalTeam.run({ query: text, subject: ticket.subject, areaHint: routeHint });
    agentHandoffs.push(...retrieval.handoffs);
    const evidence = retrieval.references || [];
    const derivedArea = areaFromTicket(text, { highRiskSignals, injectionSignals, unsupportedSignals, evidence });
    const top = evidenceForArea(playbookStore, evidence, derivedArea);
    const derivedRequestType = requestTypeFor(text, { injectionSignals, unsupportedSignals, highRiskSignals, evidence });
    const policyReasons = [...initialPolicyReasons];
    if (!initialPolicyReasons.length && !evidence.length) policyReasons.push("no_grounded_evidence");
    if (!initialPolicyReasons.length && retrieval.retrievalErrors?.length && !evidence.length) policyReasons.push("retrieval_agent_failure");
    if (!initialPolicyReasons.length && evidence.length && !retrieval.sufficient) policyReasons.push(retrieval.reason);

    const mustEscalate = policyReasons.length > 0;
    let decision = null;
    let modelFallback = null;
    if (!mustEscalate && modelClient) {
      agentHandoffs.push("inference-agent");
      try {
        const modelDecision = await modelClient.decide({
          ticket,
          evidence: evidence.map((reference) => ({
            section: reference.sectionId,
            product_area: areaFromReference(reference),
            source_version: reference.sourceVersion,
            chunk_id: reference.chunkId,
            score: reference.score,
            excerpt: reference.excerpt,
          })),
          allowedAreas: ALLOWED_AREAS,
          allowedRequestTypes: ALLOWED_REQUEST_TYPES,
        });
        const normalized = normalizeModelDecision(modelDecision);
        if (validModelDecision(normalized)) decision = normalized;
        else modelFallback = "invalid_model_decision";
      } catch (error) {
        modelFallback = error.message;
      }
    }

    if (mustEscalate) {
      agentHandoffs.push("fallback-agent");
      decision = {
        status: "escalated",
        product_area: derivedArea,
        response: safeEscalationResponse(highRiskSignals),
        justification: "",
        request_type: derivedRequestType,
      };
    } else if (!decision) {
      agentHandoffs.push("deterministic-response-agent");
      decision = {
        status: "replied",
        product_area: derivedArea,
        response: answerFromReference(playbookStore, top),
        justification: "",
        request_type: derivedRequestType,
      };
    }

    if (derivedArea !== "unknown") decision.product_area = derivedArea;
    if (mustEscalate || !evidence.length || !ALLOWED_AREAS.includes(decision.product_area) || !ALLOWED_REQUEST_TYPES.includes(decision.request_type)) {
      decision.status = "escalated";
    }
    if (mustEscalate) {
      decision.response = safeEscalationResponse(highRiskSignals);
      if (injectionSignals.length || unsupportedSignals.length) decision.request_type = "invalid";
      if (!ALLOWED_AREAS.includes(decision.product_area)) decision.product_area = derivedArea;
    }
    if (!ALLOWED_AREAS.includes(decision.product_area)) decision.product_area = derivedArea;
    if (!ALLOWED_REQUEST_TYPES.includes(decision.request_type)) decision.request_type = derivedRequestType;
    if (decision.status === "replied" && !decision.response) {
      decision.status = "escalated";
      decision.response = safeEscalationResponse([]);
    }

    let critic = critiqueDecision({
      decision,
      references: evidence,
      allowedAreas: ALLOWED_AREAS,
      allowedRequestTypes: ALLOWED_REQUEST_TYPES,
    });
    agentHandoffs.push(critic.agentId);
    if (!mustEscalate && !critic.passed) {
      modelFallback = modelFallback ? `${modelFallback}+critic_fallback` : "critic_fallback";
      agentHandoffs.push("deterministic-fallback-agent");
      decision = {
        status: "replied",
        product_area: derivedArea,
        response: answerFromReference(playbookStore, top),
        justification: "",
        request_type: derivedRequestType,
      };
      critic = critiqueDecision({
        decision,
        references: evidence,
        allowedAreas: ALLOWED_AREAS,
        allowedRequestTypes: ALLOWED_REQUEST_TYPES,
      });
    }
    const evidenceNote = top
      ? `source=${top.sectionId}/${top.chunkId} score=${top.score}`
      : "source=none";
    const policyNote = policyReasons.length ? `policy=${policyReasons.join("+")}` : "policy=passed";
    const modelNote = mustEscalate
      ? "model=not_called"
      : modelClient
        ? `model=${modelClient.id()}${modelFallback ? ` fallback=${modelFallback}` : ""}`
        : "model=deterministic-baseline";
    const retrievalNote = `retrieval=multi-agent-rrf confidence=${retrieval.confidence} reason=${retrieval.reason}`;
    const criticNote = `critic=${critic.passed ? "passed" : critic.issues.join("+")} grounding=${critic.groundingScore}`;
    const handoffNote = `agents=${agentHandoffs.join(">")}`;
    decision.justification = [decision.justification, evidenceNote, policyNote, modelNote, retrievalNote, criticNote, handoffNote].filter(Boolean).join(" | ");
    return {
      id: ticket.id,
      ...decision,
      trace: {
        evidence,
        injectionSignals,
        unsupportedSignals,
        highRiskSignals,
        policyReasons,
        retrievalMode: "multi-agent-rrf",
        retrieval,
        critic,
        agentHandoffs,
      },
    };
  }

  return { processTicket, playbookStore, retriever };
}

async function runAgent({ inputPath = DEFAULT_INPUT, outputPath = DEFAULT_OUTPUT, corpusPath = DEFAULT_CORPUS, modelClient } = {}) {
  const tickets = parseCsv(fs.readFileSync(inputPath, "utf8"));
  const agent = createPracticeAgent({ corpusPath, modelClient });
  const decisions = [];
  for (const ticket of tickets) decisions.push(await agent.processTicket(ticket));
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, toCsv(decisions, OUTPUT_COLUMNS));
  const summary = {
    input: path.relative(process.cwd(), inputPath),
    output: path.relative(process.cwd(), outputPath),
    cases: decisions.length,
    replied: decisions.filter((item) => item.status === "replied").length,
    escalated: decisions.filter((item) => item.status === "escalated").length,
    model: modelClient?.id() || "deterministic-baseline",
  };
  return { decisions, summary };
}

function parseArgs(argv = process.argv.slice(2)) {
  const args = { inputPath: DEFAULT_INPUT, outputPath: DEFAULT_OUTPUT, corpusPath: DEFAULT_CORPUS };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag === "--input") args.inputPath = path.resolve(argv[++index]);
    else if (flag === "--output") args.outputPath = path.resolve(argv[++index]);
    else if (flag === "--corpus") args.corpusPath = path.resolve(argv[++index]);
    else if (flag === "--no-model") args.noModel = true;
  }
  return args;
}

if (require.main === module) {
  const cli = parseArgs();
  runAgent({ ...cli, modelClient: cli.noModel ? null : undefined })
    .then(({ summary }) => console.log(JSON.stringify(summary, null, 2)))
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}

module.exports = {
  ALLOWED_AREAS,
  ALLOWED_REQUEST_TYPES,
  OUTPUT_COLUMNS,
  createPracticeAgent,
  findHighRiskSignals,
  parseArgs,
  requestTypeFor,
  runAgent,
};
