import argparse
import json
import os
import inspect
from pathlib import Path


ML_ROOT = Path(__file__).resolve().parent


def configured_path(name: str, fallback: Path) -> Path:
    value = os.environ.get(name)
    return Path(value).expanduser() if value else fallback


def target_modules_for(model_name: str) -> list[str]:
    configured = os.environ.get("LORA_TARGET_MODULES")
    if configured:
        return [item.strip() for item in configured.split(",") if item.strip()]
    if "distilbert" in model_name.lower():
        return ["q_lin", "k_lin", "v_lin"]
    return ["query", "key", "value"]


def modules_to_save_for(model_name: str) -> list[str]:
    if "distilbert" in model_name.lower():
        return ["pre_classifier", "classifier"]
    return ["classifier"]


def parse_args():
    parser = argparse.ArgumentParser(description="Train a LoRA or QLoRA support category classifier.")
    parser.add_argument("--model", default=os.environ.get("BASE_MODEL", "distilbert-base-multilingual-cased"))
    parser.add_argument("--data-dir", type=Path, default=configured_path("SUPPORT_ML_DATA_DIR", ML_ROOT / "data"))
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=configured_path("SUPPORT_ML_ARTIFACTS_DIR", ML_ROOT / "artifacts" / "support-intent-lora"),
    )
    parser.add_argument("--epochs", type=float, default=3.0)
    parser.add_argument("--max-length", type=int, default=256)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--train-batch-size", type=int, default=4)
    parser.add_argument("--eval-batch-size", type=int, default=8)
    parser.add_argument("--quantized", action="store_true", help="Use 4-bit QLoRA; requires CUDA and bitsandbytes.")
    return parser.parse_args()


def main():
    args = parse_args()
    try:
        import torch
        from datasets import load_dataset
        from peft import LoraConfig, TaskType, get_peft_model, prepare_model_for_kbit_training
        from transformers import AutoModelForSequenceClassification, AutoTokenizer, DataCollatorWithPadding, Trainer, TrainingArguments
    except ImportError as error:
        raise SystemExit(f"Missing ML dependency: {error}. Install ml/support-intent-risk/requirements.txt first.") from error

    if args.quantized and not torch.cuda.is_available():
        raise SystemExit("QLoRA requires a CUDA host in this implementation; use regular LoRA or an MLX workflow on Apple Silicon.")

    train_file = args.data_dir / "train.jsonl"
    validation_file = args.data_dir / "validation.jsonl"
    if not train_file.exists() or not validation_file.exists():
        raise SystemExit("Dataset files are missing. Run generate_dataset.py first.")

    dataset = load_dataset("json", data_files={"train": str(train_file), "validation": str(validation_file)})
    labels = sorted(set(dataset["train"]["label"]))
    label_to_id = {label: index for index, label in enumerate(labels)}
    id_to_label = {index: label for label, index in label_to_id.items()}
    dataset = dataset.map(lambda item: {"labels": label_to_id[item["label"]]})

    tokenizer = AutoTokenizer.from_pretrained(args.model)

    def tokenize(batch):
        return tokenizer(batch["text"], truncation=True, max_length=args.max_length)

    tokenized = dataset.map(tokenize, batched=True)
    model_columns = set(tokenizer.model_input_names) | {"labels"}
    metadata_columns = [column for column in tokenized["train"].column_names if column not in model_columns]
    if metadata_columns:
        tokenized = tokenized.remove_columns(metadata_columns)
    quantization_config = None
    if args.quantized:
        from transformers import BitsAndBytesConfig
        quantization_config = BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_quant_type="nf4", bnb_4bit_compute_dtype=torch.float16)

    model = AutoModelForSequenceClassification.from_pretrained(
        args.model,
        num_labels=len(labels),
        id2label=id_to_label,
        label2id=label_to_id,
        quantization_config=quantization_config,
        ignore_mismatched_sizes=True,
    )
    if args.quantized:
        model = prepare_model_for_kbit_training(model)
    lora = LoraConfig(
        task_type=TaskType.SEQ_CLS,
        r=8,
        lora_alpha=16,
        lora_dropout=0.05,
        target_modules=target_modules_for(args.model),
        modules_to_save=modules_to_save_for(args.model),
    )
    model = get_peft_model(model, lora)
    model.print_trainable_parameters()

    args.output_dir.mkdir(parents=True, exist_ok=True)
    training_kwargs = {
        "output_dir": str(args.output_dir),
        "learning_rate": 2e-4,
        "num_train_epochs": args.epochs,
        "per_device_train_batch_size": args.train_batch_size,
        "per_device_eval_batch_size": args.eval_batch_size,
        "save_strategy": "epoch",
        "load_best_model_at_end": True,
        "metric_for_best_model": "eval_loss",
        "report_to": [],
        "seed": args.seed,
        "data_seed": args.seed,
        "dataloader_pin_memory": not torch.backends.mps.is_available(),
    }
    training_signature = inspect.signature(TrainingArguments.__init__).parameters
    if "eval_strategy" in training_signature:
        training_kwargs["eval_strategy"] = "epoch"
    else:
        training_kwargs["evaluation_strategy"] = "epoch"

    trainer_kwargs = {
        "model": model,
        "args": TrainingArguments(**training_kwargs),
        "train_dataset": tokenized["train"],
        "eval_dataset": tokenized["validation"],
        "data_collator": DataCollatorWithPadding(tokenizer=tokenizer),
    }
    trainer_signature = inspect.signature(Trainer.__init__).parameters
    if "processing_class" in trainer_signature:
        trainer_kwargs["processing_class"] = tokenizer
    else:
        trainer_kwargs["tokenizer"] = tokenizer
    trainer = Trainer(
        **trainer_kwargs,
    )
    trainer.train()
    trainer.save_model(str(args.output_dir))
    tokenizer.save_pretrained(str(args.output_dir))
    manifest = {
        "base_model": args.model,
        "adapter": "LoRA" if not args.quantized else "QLoRA",
        "synthetic_dataset": True,
        "labels": labels,
        "epochs": args.epochs,
        "max_length": args.max_length,
        "quantized": args.quantized,
        "seed": args.seed,
        "train_batch_size": args.train_batch_size,
        "eval_batch_size": args.eval_batch_size,
        "records": {split: len(dataset[split]) for split in dataset},
        "limitations": ["Synthetic data only", "Policy and risk decisions remain outside the model"],
    }
    (args.output_dir / "training_manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(manifest, indent=2))


if __name__ == "__main__":
    main()
