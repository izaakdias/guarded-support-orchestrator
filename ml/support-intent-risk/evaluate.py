import argparse
import json
from pathlib import Path


def macro_f1(expected, predicted):
    labels = sorted(set(expected) | set(predicted))
    scores = []
    for label in labels:
        tp = sum(item == label and predicted[index] == label for index, item in enumerate(expected))
        fp = sum(item != label and predicted[index] == label for index, item in enumerate(expected))
        fn = sum(item == label and predicted[index] != label for index, item in enumerate(expected))
        precision = tp / (tp + fp or 1)
        recall = tp / (tp + fn or 1)
        scores.append(2 * precision * recall / (precision + recall) if precision + recall else 0)
    return sum(scores) / len(scores or [1])


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--model-dir", type=Path, required=True)
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--base-model", default=None, help="Override the base model when evaluating a PEFT adapter.")
    args = parser.parse_args()
    try:
        from transformers import AutoModelForSequenceClassification, AutoTokenizer, pipeline
    except ImportError as error:
        raise SystemExit(f"Missing ML dependency: {error}. Install requirements.txt first.") from error

    records = [json.loads(line) for line in args.data.read_text(encoding="utf-8").splitlines() if line.strip()]
    tokenizer = AutoTokenizer.from_pretrained(str(args.model_dir))
    if (args.model_dir / "adapter_config.json").exists():
        try:
            from peft import PeftConfig, PeftModel
        except ImportError as error:
            raise SystemExit(f"Missing PEFT dependency for adapter evaluation: {error}.") from error
        peft_config = PeftConfig.from_pretrained(str(args.model_dir))
        base_model = args.base_model or peft_config.base_model_name_or_path
        if not base_model:
            raise SystemExit("The adapter does not declare a base model; pass --base-model explicitly.")
        manifest_path = args.model_dir / "training_manifest.json"
        training_manifest = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else {}
        labels = training_manifest.get("labels", [])
        label_to_id = {label: index for index, label in enumerate(labels)}
        id_to_label = {index: label for label, index in label_to_id.items()}
        backbone = AutoModelForSequenceClassification.from_pretrained(
            base_model,
            num_labels=len(labels) or 2,
            id2label=id_to_label or None,
            label2id=label_to_id or None,
            ignore_mismatched_sizes=True,
        )
        model = PeftModel.from_pretrained(backbone, str(args.model_dir))
    else:
        model = AutoModelForSequenceClassification.from_pretrained(str(args.model_dir))
    classifier = pipeline("text-classification", model=model, tokenizer=tokenizer, top_k=1)
    predictions = []
    for record in records:
        raw_result = classifier(record["text"])
        result = raw_result[0][0] if raw_result and isinstance(raw_result[0], list) else raw_result[0]
        predictions.append(result["label"])
    expected = [record["label"] for record in records]
    report = {
        "cases": len(records),
        "accuracy": sum(left == right for left, right in zip(expected, predictions)) / len(records or [1]),
        "macro_f1": macro_f1(expected, predictions),
        "synthetic": all(record.get("synthetic") for record in records),
        "predictions": [{"id": record["id"], "expected": record["label"], "predicted": predicted} for record, predicted in zip(records, predictions)],
    }
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
