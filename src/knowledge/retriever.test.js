const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const PlaybookStore = require("./playbook-store");
const HybridRetriever = require("./retriever");

test("can rerank lexical candidates through an optional embedding provider", async () => {
  const playbookStore = new PlaybookStore({ filePath: path.resolve(__dirname, "../../playbooks/example-support-playbook.md") }).load();
  const embeddingProvider = {
    id: () => "mock-embedding.v1",
    embed: async (texts) => texts.map((_text, index) => index === 0 ? [1, 0] : [1, 0]),
  };
  const retriever = new HybridRetriever({ playbookStore, mode: "hybrid", limit: 2, minScore: 0.08, embeddingProvider });
  const result = await retriever.retrieve("payment invoice");
  assert.equal(result.embeddingProvider, "mock-embedding.v1");
  assert.ok(result.references.length > 0);
  assert.equal(result.references[0].retrievalMethod, "hybrid-lexical-mock-embedding.v1");
});
