const test = require("node:test");
const assert = require("node:assert/strict");

const { createRetrievalTeam, mergeRrf } = require("./multi-agent");

const reference = {
  sourceId: "test-playbook",
  sourceVersion: "test.v1",
  sectionId: "general-support-and-escalation",
  chunkId: "chunk-a",
  excerpt: "The answer is grounded in the support playbook.",
  score: 0.7,
  lexicalScore: 0.8,
  denseScore: 0.6,
};

test("merges retrieval agents with reciprocal rank fusion", () => {
  const result = mergeRrf([
    { agentId: "lexical-retriever", references: [reference] },
    { agentId: "hybrid-retriever", references: [reference] },
  ]);
  assert.equal(result.references[0].chunkId, "chunk-a");
  assert.equal(result.references[0].agreement, 2);
  assert.deepEqual(result.references[0].retrievalAgents, ["lexical-retriever", "hybrid-retriever"]);
  assert.equal(result.sufficient, true);
});

test("keeps working when one retrieval agent fails", async () => {
  const playbookStore = { search: () => [reference] };
  const retriever = { retrieve: async () => { throw new Error("embedding_provider_offline"); } };
  const team = createRetrievalTeam({ playbookStore, retriever });
  const result = await team.run({ query: "support question", subject: "support question", areaHint: "general" });
  assert.equal(result.degraded, true);
  assert.deepEqual(result.retrievalErrors, ["hybrid-retriever:embedding_provider_offline"]);
  assert.equal(result.sufficient, true);
  assert.equal(result.references[0].chunkId, "chunk-a");
});
