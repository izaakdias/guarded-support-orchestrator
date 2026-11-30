# Contributing

1. Keep fixtures synthetic and public-safe.
2. Add or update tests for retrieval, inference contracts, guards and action policy.
3. Run `npm run check`, `npm test` and `npm run eval` before opening a pull request.
4. Do not weaken `guarded_copilot`, human approval, idempotency or allowlisted actions without a documented threat-model update.
5. Do not add model or dataset metrics without a reproducible command and an evaluation report.
6. Keep providers optional so the default project remains runnable without external credentials.
