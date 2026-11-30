const crypto = require("node:crypto");
const fs = require("node:fs");

function normalize(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function tokenize(text) {
  return normalize(text)
    .split(/[^a-z0-9]+/i)
    .filter((token) => token.length >= 3);
}

function slug(value) {
  return normalize(value).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "section";
}

function hashInt(value) {
  return Number.parseInt(crypto.createHash("sha256").update(value).digest("hex").slice(0, 8), 16);
}

function vectorize(text, dimensions = 96) {
  const vector = Array.from({ length: dimensions }, () => 0);
  tokenize(text).forEach((token) => {
    const index = hashInt(token) % dimensions;
    const sign = hashInt(`${token}:sign`) % 2 === 0 ? 1 : -1;
    vector[index] += sign;
  });
  return vector;
}

function cosine(left, right) {
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (let index = 0; index < left.length; index += 1) {
    dot += left[index] * right[index];
    leftNorm += left[index] ** 2;
    rightNorm += right[index] ** 2;
  }
  if (!leftNorm || !rightNorm) return 0;
  return Math.max(0, dot / (Math.sqrt(leftNorm) * Math.sqrt(rightNorm)));
}

function splitSections(markdown) {
  const sections = [];
  let current = { title: "Playbook", lines: [] };
  for (const line of markdown.split(/\r?\n/)) {
    const heading = line.match(/^#{1,4}\s+(.+)$/);
    if (heading) {
      if (current.lines.join("\n").trim()) sections.push(current);
      current = { title: heading[1].trim(), lines: [] };
    } else {
      current.lines.push(line);
    }
  }
  if (current.lines.join("\n").trim()) sections.push(current);
  return sections;
}

function chunkText(text, maxChars = 720) {
  const paragraphs = text.split(/\n\s*\n/).map((item) => item.trim()).filter(Boolean);
  const chunks = [];
  let current = "";
  for (const paragraph of paragraphs) {
    const candidate = current ? `${current}\n\n${paragraph}` : paragraph;
    if (current && candidate.length > maxChars) {
      chunks.push(current);
      current = paragraph;
    } else if (paragraph.length > maxChars) {
      for (let offset = 0; offset < paragraph.length; offset += maxChars) {
        chunks.push(paragraph.slice(offset, offset + maxChars));
      }
      current = "";
    } else {
      current = candidate;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

class PlaybookStore {
  constructor({ filePath, chunkSize = 720 } = {}) {
    this.filePath = filePath;
    this.chunkSize = chunkSize;
    this.loadedAt = null;
    this.version = "unknown";
    this.chunks = [];
  }

  load() {
    const markdown = fs.readFileSync(this.filePath, "utf8");
    this.version = markdown.match(/^Version:\s*([^\n]+)/im)?.[1]?.trim() || "unknown";
    this.chunks = [];
    splitSections(markdown).forEach((section) => {
      const sectionId = slug(section.title);
      chunkText(section.lines.join("\n"), this.chunkSize).forEach((content, index) => {
        const chunkId = crypto.createHash("sha256")
          .update(`${this.version}|${sectionId}|${index}|${content}`)
          .digest("hex")
          .slice(0, 16);
        this.chunks.push({
          sourceId: "example-support-playbook",
          sourceVersion: this.version,
          sectionId,
          chunkId,
          title: section.title,
          content,
          excerpt: content.slice(0, 900),
          tokens: new Set(tokenize(`${section.title}\n${content}`)),
          vector: vectorize(`${section.title}\n${content}`),
        });
      });
    });
    this.loadedAt = new Date().toISOString();
    return this;
  }

  search(query, { limit = 5, minScore = 0, mode = "hybrid" } = {}) {
    const queryTokens = new Set(tokenize(query));
    if (!queryTokens.size) return [];
    const queryVector = vectorize(query);
    return this.chunks
      .map((chunk) => {
        const matched = [...queryTokens].filter((token) => chunk.tokens.has(token)).length;
        const lexicalScore = matched / queryTokens.size;
        const denseScore = cosine(queryVector, chunk.vector);
        const score = lexicalScore > 0
          ? (mode === "lexical" ? lexicalScore : (0.7 * lexicalScore) + (0.3 * denseScore))
          : 0;
        return {
          sourceId: chunk.sourceId,
          sourceVersion: chunk.sourceVersion,
          sectionId: chunk.sectionId,
          chunkId: chunk.chunkId,
          title: chunk.title,
          excerpt: chunk.excerpt,
          score: Number(score.toFixed(4)),
          lexicalScore: Number(lexicalScore.toFixed(4)),
          denseScore: Number(denseScore.toFixed(4)),
          retrievalMethod: mode === "lexical" ? "lexical" : "hybrid-lexical-hash-vector",
        };
      })
      .filter((match) => match.score >= minScore)
      .sort((left, right) => right.score - left.score || left.chunkId.localeCompare(right.chunkId))
      .slice(0, limit);
  }

  metadata() {
    return {
      path: this.filePath,
      version: this.version,
      loadedAt: this.loadedAt,
      chunks: this.chunks.length,
      retrieval: "hybrid-lexical-hash-vector",
    };
  }
}

module.exports = PlaybookStore;
module.exports.tokenize = tokenize;
