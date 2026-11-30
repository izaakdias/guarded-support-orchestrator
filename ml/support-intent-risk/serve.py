import argparse
import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


def load_runtime(model_dir: Path, requested_device: str, max_length: int):
    try:
        import torch
        from peft import PeftConfig, PeftModel
        from transformers import AutoModelForSequenceClassification, AutoTokenizer
    except ImportError as error:
        raise SystemExit(f"Missing ML dependency: {error}. Install requirements.txt first.") from error

    manifest_path = model_dir / "training_manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else {}
    peft_config = PeftConfig.from_pretrained(str(model_dir))
    base_model_name = manifest.get("base_model") or peft_config.base_model_name_or_path
    labels = manifest.get("labels") or []
    if not base_model_name or not labels:
        raise SystemExit("The adapter must contain a base model and labels in training_manifest.json.")

    label_to_id = {label: index for index, label in enumerate(labels)}
    id_to_label = {index: label for label, index in label_to_id.items()}
    tokenizer = AutoTokenizer.from_pretrained(str(model_dir))
    backbone = AutoModelForSequenceClassification.from_pretrained(
        base_model_name,
        num_labels=len(labels),
        id2label=id_to_label,
        label2id=label_to_id,
        ignore_mismatched_sizes=True,
    )
    model = PeftModel.from_pretrained(backbone, str(model_dir))
    if requested_device == "auto":
        if torch.cuda.is_available():
            device = torch.device("cuda")
        elif getattr(torch.backends, "mps", None) and torch.backends.mps.is_available():
            device = torch.device("mps")
        else:
            device = torch.device("cpu")
    else:
        device = torch.device(requested_device)
    model.to(device)
    model.eval()
    return {
        "torch": torch,
        "model": model,
        "tokenizer": tokenizer,
        "labels": labels,
        "device": device,
        "max_length": max_length,
        "base_model": base_model_name,
    }


def predict(runtime, text: str):
    torch = runtime["torch"]
    inputs = runtime["tokenizer"](
        text,
        truncation=True,
        max_length=runtime["max_length"],
        return_tensors="pt",
    )
    inputs = {key: value.to(runtime["device"]) for key, value in inputs.items()}
    with torch.no_grad():
        logits = runtime["model"](**inputs).logits
        probabilities = torch.softmax(logits, dim=-1)[0]
    index = int(torch.argmax(probabilities).item())
    return {
        "category": runtime["labels"][index],
        "confidence": float(probabilities[index].item()),
        "metadata": {
            "provider": "local-lora-shadow",
            "modelId": runtime["base_model"],
            "adapter": "LoRA",
            "inferenceVersion": "local-lora-shadow.v1",
            "device": str(runtime["device"]),
            "authoritative": False,
        },
    }


class InferenceHandler(BaseHTTPRequestHandler):
    runtime = None
    token = ""

    def _send_json(self, status, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _authorized(self):
        if not self.token:
            return True
        return self.headers.get("Authorization", "") == f"Bearer {self.token}"

    def do_GET(self):
        if self.path != "/health":
            self._send_json(404, {"error": "not_found"})
            return
        self._send_json(200, {
            "ok": True,
            "provider": "local-lora-shadow",
            "device": str(self.runtime["device"]),
            "baseModel": self.runtime["base_model"],
            "labels": self.runtime["labels"],
            "authoritative": False,
        })

    def do_POST(self):
        if self.path != "/v1/infer":
            self._send_json(404, {"error": "not_found"})
            return
        if not self._authorized():
            self._send_json(401, {"error": "unauthorized"})
            return
        try:
            content_length = int(self.headers.get("Content-Length", "0"))
            if content_length > 1_000_000:
                self._send_json(413, {"error": "payload_too_large"})
                return
            payload = json.loads(self.rfile.read(content_length) or b"{}")
            text = str(payload.get("text", "")).strip()
            if not text:
                self._send_json(400, {"error": "text_required"})
                return
            self._send_json(200, predict(self.runtime, text))
        except (ValueError, json.JSONDecodeError) as error:
            self._send_json(400, {"error": f"invalid_request:{error}"})
        except Exception as error:
            self._send_json(500, {"error": f"inference_failed:{error}"})

    def log_message(self, format, *args):
        return


def main():
    parser = argparse.ArgumentParser(description="Serve the local LoRA adapter as a non-authoritative shadow endpoint.")
    parser.add_argument("--model-dir", type=Path, required=True)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8117)
    parser.add_argument("--token", default=os.environ.get("INFERENCE_SHADOW_TOKEN", ""))
    parser.add_argument("--device", default="auto", choices=["auto", "cpu", "cuda", "mps"])
    parser.add_argument("--max-length", type=int, default=160)
    args = parser.parse_args()
    runtime = load_runtime(args.model_dir, args.device, args.max_length)
    InferenceHandler.runtime = runtime
    InferenceHandler.token = args.token
    server = ThreadingHTTPServer((args.host, args.port), InferenceHandler)
    print(json.dumps({
        "listening": f"http://{args.host}:{args.port}",
        "health": f"http://{args.host}:{args.port}/health",
        "device": str(runtime["device"]),
        "base_model": runtime["base_model"],
        "authoritative": False,
    }), flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
