const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const PlaybookStore = require("./playbook-store");

function store() {
  return new PlaybookStore({ filePath: path.resolve(__dirname, "../../playbooks/example-support-playbook.md") }).load();
}

test("retrieval returns stable versioned evidence with hybrid scores", () => {
  const first = store();
  const second = store();
  const firstResult = first.search("Pix payment invoice", { mode: "hybrid", minScore: 0.08 });
  const secondResult = second.search("Pix payment invoice", { mode: "hybrid", minScore: 0.08 });
  assert.ok(firstResult.length > 0);
  assert.equal(firstResult[0].sectionId, "payments-and-refunds");
  assert.equal(firstResult[0].chunkId, secondResult[0].chunkId);
  assert.equal(firstResult[0].sourceVersion, "open-support.v1");
  assert.equal(firstResult[0].retrievalMethod, "hybrid-lexical-hash-vector");
});

test("retrieval abstains when the query has no matching tokens", () => {
  const result = store().search("qzv impossible", { mode: "hybrid", minScore: 0.08 });
  assert.deepEqual(result, []);
});
