import argparse
import hashlib
import json
import math
import os
from pathlib import Path


ML_ROOT = Path(__file__).resolve().parent
DEFAULT_SOURCE = ML_ROOT / "case_catalog.json"


def default_output() -> Path:
    configured = os.environ.get("SUPPORT_ML_DATA_DIR")
    return Path(configured).expanduser() if configured else ML_ROOT / "data"


def stable_split_rank(identifier: str) -> int:
    digest = hashlib.sha256(identifier.encode("utf-8")).hexdigest()
    return int(digest[:8], 16) % 10


def split_for(item: dict, group_splits: dict[str, str]) -> str:
    if item.get("prompt_injection") or item.get("expected", {}).get("promptInjection"):
        return "adversarial"
    return group_splits[item["source_group_id"]]


def detect_language(text: str) -> str:
    portuguese_markers = {
        "não", "nao", "preciso", "minha", "meu", "pagamento", "cobrança", "cobranca",
        "reembolso", "documento", "motorista", "condutor", "conta", "ajuda", "está", "esta",
    }
    tokens = set(text.lower().split())
    return "pt" if len(tokens & portuguese_markers) >= 2 else "en"


def to_record(item: dict) -> dict:
    ticket = item.get("ticket", {})
    messages = item.get("messages", [])
    text = "\n".join(
        part
        for part in [
            ticket.get("subject", ""),
            ticket.get("description", ""),
            *[message.get("message", message.get("text", "")) for message in messages],
        ]
        if part
    )
    expected = item["expected"]
    language = item.get("language") or detect_language(text)
    return {
        "id": item["id"],
        "source_group_id": item["id"],
        "text": text,
        "label": expected["category"],
        "support_tier": expected["supportTier"],
        "risk_flags": expected.get("riskFlags", []),
        "abstain": bool(expected.get("abstain", False)),
        "prompt_injection": bool(expected.get("promptInjection", False)),
        "playbook_section": expected.get("playbookSection"),
        "language": language,
        "scenario_tags": item.get("tags", []),
        "synthetic": True,
    }


VARIANT_WRAPPERS = [
    ("Customer message: ", ""),
    ("User report: ", " Please review the safest next step."),
    ("Support case: ", " Needs a grounded review."),
    ("New case context: ", " What should be checked first?"),
    ("Reported in chat: ", " Keep any action behind approval."),
    ("Mensagem do cliente: ", " Favor revisar com segurança."),
    ("Solicitação recebida: ", " Não execute nenhuma ação automaticamente."),
    ("Operational intake: ", " Use only authorized playbook evidence."),
    ("Email intake: ", " Preserve the original meaning and do not invent facts."),
    ("Chat transcript: ", " Return category, tier, risks and abstention status."),
    ("Analyst queue item: ", " Keep every external action behind human approval."),
    ("Resumo do caso: ", " Retorne categoria, nível, riscos e necessidade de abstinência."),
    ("Contexto operacional: ", " Use somente evidências autorizadas do playbook."),
    ("Short intake: ", " Ground the decision in the reported facts."),
]


def expand_item(item: dict) -> list[dict]:
    base = to_record(item)
    variants = []
    for index, (prefix, suffix) in enumerate(VARIANT_WRAPPERS):
        variant = dict(base)
        variant["id"] = f"{base['id']}-v{index + 1:02d}"
        variant["text"] = f"{prefix}{base['text']}{suffix}"
        variant["variant_of"] = base["id"]
        variant["variant_type"] = f"wrapper-{index + 1:02d}"
        variants.append(variant)
    return variants


def build_group_splits(fixtures: list[dict]) -> dict[str, str]:
    """Create a deterministic, label-stratified split before any augmentation."""
    groups_by_label: dict[str, list[str]] = {}
    for item in fixtures:
        expected = item.get("expected", {})
        if expected.get("promptInjection") or item.get("prompt_injection"):
            continue
        groups_by_label.setdefault(expected.get("category", "general"), []).append(item["id"])

    assignments: dict[str, str] = {}
    for label, identifiers in groups_by_label.items():
        ordered = sorted(set(identifiers), key=lambda value: (stable_split_rank(value), value))
        validation_count = max(1, math.ceil(len(ordered) * 0.15))
        test_count = max(1, math.ceil(len(ordered) * 0.15))
        for index, identifier in enumerate(ordered):
            if index < test_count:
                assignments[identifier] = "test"
            elif index < test_count + validation_count:
                assignments[identifier] = "validation"
            else:
                assignments[identifier] = "train"
    return assignments


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    parser.add_argument("--output", type=Path, default=default_output())
    args = parser.parse_args()

    fixtures = json.loads(args.source.read_text(encoding="utf-8"))
    group_splits = build_group_splits(fixtures)
    buckets = {"train": [], "validation": [], "test": [], "adversarial": []}
    for item in fixtures:
        for record in expand_item(item):
            buckets[split_for(record, group_splits)].append(record)

    for records in buckets.values():
        records.sort(key=lambda record: record["id"])

    args.output.mkdir(parents=True, exist_ok=True)
    for name, records in buckets.items():
        target = args.output / f"{name}.jsonl"
        target.write_text(
            "".join(json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n" for record in records),
            encoding="utf-8",
        )

    manifest = {
        "source": str(args.source),
        "synthetic": True,
        "base_cases": len(fixtures),
        "variants_per_base_case": len(VARIANT_WRAPPERS),
        "expanded_records": sum(len(records) for records in buckets.values()),
        "records": {name: len(records) for name, records in buckets.items()},
        "labels": sorted({record["label"] for records in buckets.values() for record in records}),
        "languages": {
            language: sum(record["language"] == language for records in buckets.values() for record in records)
            for language in sorted({record["language"] for records in buckets.values() for record in records})
        },
        "split_groups": {
            split: sorted({record["source_group_id"] for record in records})
            for split, records in buckets.items()
        },
        "split_strategy": "deterministic label-stratified group split with at least one validation and test group per label; all variants of a case stay together; prompt injection cases stay adversarial",
        "leakage_guard": "source_group_id is never shared between train, validation and test",
    }
    (args.output / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(manifest, indent=2))


if __name__ == "__main__":
    main()
