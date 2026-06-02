import argparse
import base64
import io
import json
import os
import sys
from pathlib import Path

import torch
from diffusers import FluxPipeline

MODEL_ID = "black-forest-labs/FLUX.1-schnell"


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--prompt", required=True)
    parser.add_argument("--seed", type=int, default=0)
    parser.add_argument("--steps", type=int, default=4)
    parser.add_argument("--max-sequence-length", type=int, default=256)
    return parser.parse_args()


def resolve_hf_token() -> str | None:
    return (
        os.getenv("HF_TOKEN")
        or os.getenv("HUGGINGFACE_TOKEN")
        or os.getenv("HUGGINGFACE_HUB_TOKEN")
    )


def load_pipeline() -> FluxPipeline:
    token = resolve_hf_token()
    pipe = FluxPipeline.from_pretrained(
        MODEL_ID,
        torch_dtype=torch.bfloat16,
        token=token,
    )
    pipe.enable_model_cpu_offload()
    return pipe


def image_to_base64(image) -> str:
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return base64.b64encode(buffer.getvalue()).decode("utf-8")


def fail(message: str) -> None:
    print(message, file=sys.stderr)
    raise SystemExit(1)


def main() -> None:
    args = parse_args()

    try:
        pipe = load_pipeline()
    except Exception as exc:
        text = str(exc)
        if "GatedRepoError" in text or "401" in text or "restricted" in text or "authenticated" in text:
            fail(
                "FLUX.1 Schnell is a gated Hugging Face model. Add HF_TOKEN to your .env with a token that has access to black-forest-labs/FLUX.1-schnell, then restart the app."
            )
        fail(f"Unable to load FLUX.1 Schnell: {text}")

    try:
        image = pipe(
            args.prompt,
            guidance_scale=0.0,
            num_inference_steps=args.steps,
            max_sequence_length=args.max_sequence_length,
            generator=torch.Generator("cpu").manual_seed(args.seed),
        ).images[0]
    except Exception as exc:
        fail(f"FLUX.1 Schnell generation failed: {exc}")

    output_dir = Path("python/outputs")
    output_dir.mkdir(parents=True, exist_ok=True)
    output_path = output_dir / "flux-schnell.png"
    image.save(output_path)

    print(json.dumps({
        "content": "Generated an image with FLUX.1 Schnell.",
        "images": [{
            "mimeType": "image/png",
            "data": image_to_base64(image),
            "path": str(output_path)
        }]
    }))


if __name__ == "__main__":
    main()
