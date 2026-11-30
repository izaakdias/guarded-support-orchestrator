import argparse
import json
import re
from pathlib import Path


PATTERNS = [
    ("email", re.compile(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", re.IGNORECASE), "<EMAIL>"),
    ("url", re.compile(r"\b(?:https?://|www\.)[^\s<>]+", re.IGNORECASE), "<URL>"),
    ("uuid", re.compile(r"\b[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b", re.IGNORECASE), "<UUID>"),
    ("card", re.compile(r"(?<!\w)(?:\d[ -]?){13,19}(?!\w)"), "<CARD>"),
    ("phone", re.compile(r"(?<!\w)(?:\+?\d[\d ()-]{7,}\d)(?!\w)"), "<PHONE>"),
    (
        "identifier",
        re.compile(
            r"\b(?:ticket|case|booking|order|user|driver)\s*(?:id|identifier|number|code|#)\s*[:#=\-]?\s*[A-Z0-9][A-Z0-9_-]{2,}\b"
            r"|\b(?:TKT|CASE|BOOK|ORD|USR|DRV)[-_][A-Z0-9-]{3,}\b",
            re.IGNORECASE,
        ),
        "<IDENTIFIER>",
    ),
]


def redact_text(value: str, counts: dict[str, int]) -> str:
    result = value
    for name, pattern, replacement in PATTERNS:
        result, replacements = pattern.subn(replacement, result)
        counts[name] += replacements
    return result


def redact_value(value, counts):
    if isinstance(value, str):
        return redact_text(value, counts)
    if isinstance(value, list):
        return [redact_value(item, counts) for item in value]
    if isinstance(value, dict):
        return {key: redact_value(item, counts) for key, item in value.items()}
    return value


def main():
    parser = argparse.ArgumentParser(description="Deterministically redact common PII and secrets from JSONL records.")
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    counts = {name: 0 for name, _pattern, _replacement in PATTERNS}
    records = []
    for line in args.input.read_text(encoding="utf-8").splitlines():
        if line.strip():
            record = redact_value(json.loads(line), counts)
            if isinstance(record, dict):
                record["redacted"] = True
                record["redaction_version"] = "common-pii-regex.v2"
            records.append(record)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text("".join(f"{json.dumps(record, ensure_ascii=False, sort_keys=True)}\n" for record in records), encoding="utf-8")
    print(json.dumps({"input": str(args.input), "output": str(args.output), "records": len(records), "redactions": counts}, indent=2))


if __name__ == "__main__":
    main()
