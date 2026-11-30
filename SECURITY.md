# Security policy

This repository is a reference implementation for guarded support inference. It is not a production-ready security boundary.

Please do not submit real customer data, credentials, tokens, payment identifiers or private playbooks in issues or pull requests.

The default runtime is intentionally fail-closed:

- no free web search;
- no autonomous customer communication;
- no autonomous ticket resolution;
- only allowlisted actions;
- human approval and idempotency are required;
- external actions are dry-run unless explicitly enabled.

Report a security issue privately to the repository owner rather than opening a public issue with exploit details.
