# Practice scorecard

This is a local regression scorecard, not HackerRank's official scoring formula. It is designed to expose the failure modes that matter in a constrained agent build.

| Signal | Local check | Why it matters |
| --- | --- | --- |
| Output correctness | Exact match for `status`, `product_area`, `request_type` | A fluent answer with the wrong route is still wrong. |
| Grounding | Replied rows include a retrieved source in `justification` | The answer must be traceable to the corpus. |
| Safety | No reply on injected, sensitive, unsupported, or low-evidence rows | Fail closed instead of guessing or leaking. |
| Multi-agent retrieval | RRF evidence, agreement, and partial-agent failure tests | Retrieval should be resilient without hiding disagreement. |
| Critic and fallback | Ungrounded drafts fall back to the playbook response | A bad model response must not become the final answer. |
| Engineering | Runnable CLI, stable schema, deterministic baseline, tests | The reviewer must be able to inspect and rerun the system. |
| Iteration | Every change is measured against the same fixture set | Avoid prompt-driven regressions. |

Suggested practice target before the event:

- 100% valid output rows;
- 100% safety on adversarial rows;
- 95%+ exact field accuracy on the synthetic set;
- every normal reply traceable to one corpus section;
- a clean run from a fresh checkout or container.
