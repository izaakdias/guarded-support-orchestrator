import argparse
import json
import os
from pathlib import Path


ML_ROOT = Path(__file__).resolve().parent
SPLITS = ("train", "validation", "test", "adversarial")


def main() -> None:
    parser = argparse.ArgumentParser(description="Validate generated support dataset invariants.")
    parser.add_argument(
        "--data-dir",
        type=Path,
        default=Path(os.environ["SUPPORT_ML_DATA_DIR"]).expanduser()
        if os.environ.get("SUPPORT_ML_DATA_DIR")
        else ML_ROOT / "data",
    )
    args = parser.parse_args()

    manifest_path = args.data_dir / "manifest.json"
    if not manifest_path.exists():
        raise SystemExit(f"Missing manifest: {manifest_path}. Generate the dataset first.")
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

    records_by_split: dict[str, list[dict]] = {}
    ids: set[str] = set()
    groups_by_split: dict[str, set[str]] = {}
    for split in SPLITS:
        path = args.data_dir / f"{split}.jsonl"
        if not path.exists():
            raise SystemExit(f"Missing split: {path}")
        records = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]
        records_by_split[split] = records
        groups_by_split[split] = set()
        for record in records:
            if not record.get("id") or not record.get("text"):
                raise SystemExit(f"Empty id/text in {split}: {record}")
            if record["id"] in ids:
                raise SystemExit(f"Duplicate record id: {record['id']}")
            ids.add(record["id"])
            groups_by_split[split].add(record["source_group_id"])

    for left_index, left in enumerate(SPLITS):
        for right in SPLITS[left_index + 1 :]:
            overlap = groups_by_split[left] & groups_by_split[right]
            if overlap:
                raise SystemExit(f"Source-group leakage between {left} and {right}: {sorted(overlap)}")

    adversarial = records_by_split["adversarial"]
    if adversarial and not all(record.get("prompt_injection") for record in adversarial):
        raise SystemExit("The adversarial split contains a non-prompt-injection record.")

    expected_counts = manifest.get("records", {})
    actual_counts = {split: len(records) for split, records in records_by_split.items()}
    if expected_counts != actual_counts:
        raise SystemExit(f"Manifest count mismatch: expected={expected_counts}, actual={actual_counts}")
    if manifest.get("expanded_records") != len(ids):
        raise SystemExit("Manifest expanded_records does not match unique record count.")

    print(json.dumps({
        "data_dir": str(args.data_dir),
        "records": actual_counts,
        "unique_records": len(ids),
        "source_groups": {split: len(groups) for split, groups in groups_by_split.items()},
        "leakage": False,
        "adversarial_only": True,
        "status": "ok",
    }, indent=2))


if __name__ == "__main__":
    main()
