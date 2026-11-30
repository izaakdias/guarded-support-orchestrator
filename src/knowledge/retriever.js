class HybridRetriever {
  constructor({ playbookStore, mode = "hybrid", limit = 4, minScore = 0.08, embeddingProvider = null } = {}) {
    this.playbookStore = playbookStore;
    this.mode = mode;
    this.limit = limit;
    this.minScore = minScore;
    this.embeddingProvider = embeddingProvider;
  }

  async retrieve(query) {
    const baseline = this.playbookStore.search(query, {
      mode: this.embeddingProvider ? "lexical" : this.mode,
      limit: this.embeddingProvider ? Math.max(this.limit * 8, 32) : this.limit,
      minScore: this.embeddingProvider ? 0 : this.minScore,
    });
    let references = baseline;
    let embeddingProviderId = null;
    let embeddingFallback = null;
    if (this.embeddingProvider && baseline.length) {
      try {
        const vectors = await this.embeddingProvider.embed([query, ...baseline.map((item) => item.excerpt)]);
        const queryVector = vectors[0];
        const cosine = (left, right) => {
          let dot = 0;
          let leftNorm = 0;
          let rightNorm = 0;
          for (let index = 0; index < left.length; index += 1) {
            dot += left[index] * right[index];
            leftNorm += left[index] ** 2;
            rightNorm += right[index] ** 2;
          }
          return leftNorm && rightNorm ? Math.max(0, dot / (Math.sqrt(leftNorm) * Math.sqrt(rightNorm))) : 0;
        };
        embeddingProviderId = this.embeddingProvider.id();
        references = baseline
          .map((item, index) => ({
            ...item,
            denseScore: Number(cosine(queryVector, vectors[index + 1]).toFixed(4)),
            score: Number((0.45 * item.lexicalScore + 0.55 * cosine(queryVector, vectors[index + 1])).toFixed(4)),
            retrievalMethod: `hybrid-lexical-${embeddingProviderId}`,
          }))
          .filter((item) => item.score >= this.minScore)
          .sort((left, right) => right.score - left.score || left.chunkId.localeCompare(right.chunkId))
          .slice(0, this.limit);
      } catch (error) {
        embeddingFallback = error.message;
        references = this.playbookStore.search(query, { mode: this.mode, limit: this.limit, minScore: this.minScore });
      }
    }
    return {
      query,
      mode: this.mode,
      sourceVersion: this.playbookStore.version,
      hit: references.length > 0,
      references,
      embeddingProvider: embeddingProviderId,
      embeddingFallback,
    };
  }
}

module.exports = HybridRetriever;
