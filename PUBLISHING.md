# Publishing model artifacts

Publishing is intentionally manual. Do not upload the dataset or adapter until:

1. `npm run eval` has been run and the report is reviewed;
2. the ML evaluator has produced a base-versus-adapter comparison;
3. the model card and dataset card describe synthetic data and limitations;
4. no secret, private playbook or real support record is present;
5. the Hugging Face namespace and repository visibility have been explicitly chosen.

The intended artifacts are:

- a synthetic support-intent dataset;
- an optional LoRA/QLoRA classifier adapter;
- a model card that states the model cannot authorize actions;
- an inference example that returns a category only.

The production runtime should consume a versioned artifact only after it passes the same policy and adversarial evaluation used by the deterministic baseline.
