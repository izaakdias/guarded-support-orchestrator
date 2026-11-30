const { policyGate } = require("../policies/guardrails");

function compactMessages(messages = [], limit = 12) {
  return messages
    .slice(-limit)
    .map((message) => `${message.senderType || message.senderId || "user"}: ${message.message || message.text || ""}`)
    .join("\n");
}

function buildConversationText({ ticket = {}, messages = [], chatMessages = [] } = {}) {
  return [
    ticket.subject,
    ticket.title,
    ticket.description,
    ticket.category,
    compactMessages(messages),
    compactMessages(chatMessages),
  ].filter(Boolean).join("\n");
}

class SupportClassifier {
  constructor({ retriever, inferenceProvider, fallbackProvider, shadowProvider = null, minConfidence = 0.72 } = {}) {
    this.retriever = retriever;
    this.inferenceProvider = inferenceProvider;
    this.fallbackProvider = fallbackProvider;
    this.shadowProvider = shadowProvider;
    this.minConfidence = minConfidence;
  }

  async collectShadow({ text, ticket, messages, chatMessages, evidence, primaryInference }) {
    if (!this.shadowProvider) return null;
    const startedAt = Date.now();
    try {
      const shadowInference = await Promise.resolve(this.shadowProvider.infer({ text, ticket, messages, chatMessages, evidence }));
      return {
        enabled: true,
        available: true,
        provider: this.shadowProvider.id(),
        category: shadowInference.category,
        confidence: Number(shadowInference.confidence || 0),
        categoryMatch: shadowInference.category === primaryInference.category,
        latencyMs: Date.now() - startedAt,
        metadata: { ...(shadowInference.metadata || {}), authoritative: false },
      };
    } catch (error) {
      return {
        enabled: true,
        available: false,
        provider: this.shadowProvider.id(),
        category: null,
        confidence: null,
        categoryMatch: null,
        latencyMs: Date.now() - startedAt,
        error: error.message,
        metadata: { authoritative: false },
      };
    }
  }

  async classify({ ticket = {}, messages = [], chatMessages = [], text: providedText = null } = {}) {
    const text = providedText === null ? buildConversationText({ ticket, messages, chatMessages }) : String(providedText || "");
    const retrieval = await Promise.resolve(this.retriever.retrieve(text));
    let inference;
    let fallbackUsed = false;
    try {
      inference = await Promise.resolve(this.inferenceProvider.infer({
        text,
        ticket,
        messages,
        chatMessages,
        evidence: retrieval.references,
      }));
    } catch (error) {
      if (!this.fallbackProvider) throw error;
      fallbackUsed = true;
      inference = await Promise.resolve(this.fallbackProvider.infer({
        text,
        ticket,
        messages,
        chatMessages,
        evidence: retrieval.references,
      }));
    }

    const shadowInference = await this.collectShadow({ text, ticket, messages, chatMessages, evidence: retrieval.references, primaryInference: inference });

    const guardrails = policyGate({
      text,
      evidence: retrieval.references,
      inference,
      minConfidence: this.minConfidence,
      retrievalMinScore: this.retriever.minScore,
    });

    return {
      category: inference.category,
      priority: inference.priority,
      supportTier: inference.supportTier,
      confidence: Number(inference.confidence || 0),
      riskFlags: inference.riskFlags || [],
      canAutoReply: false,
      needsHuman: true,
      playbookVersion: retrieval.sourceVersion,
      playbookReferences: retrieval.references,
      retrieval: {
        mode: retrieval.mode,
        hit: retrieval.hit,
        sourceVersion: retrieval.sourceVersion,
        references: retrieval.references,
      },
      inference: {
        ...inference,
        fallbackUsed,
      },
      shadowInference,
      guardrails,
      rationale: [
        inference.rationale,
        retrieval.hit ? "Grounded references were retrieved from the versioned playbook." : "No strong playbook coverage was retrieved.",
        guardrails.abstain ? `Policy gate requires abstention: ${guardrails.failed.join(", ")}.` : "Policy gate passed grounding checks; human approval is still required.",
      ],
    };
  }
}

module.exports = SupportClassifier;
module.exports.buildConversationText = buildConversationText;
