import argparse
import base64
import io
import json
from pathlib import Path

import torch
from PIL import Image
from diffusers import QwenImageLayeredPipeline


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--prompt", required=True)
    parser.add_argument("--input", required=True)
    parser.add_argument("--negative-prompt", default=" ")
    parser.add_argument("--steps", type=int, default=50)
    parser.add_argument("--layers", type=int, default=4)
    parser.add_argument("--resolution", type=int, default=640)
    parser.add_argument("--seed", type=int, default=777)
    return parser.parse_args()


def load_pipeline() -> QwenImageLayeredPipeline:
    pipeline = QwenImageLayeredPipeline.from_pretrained("Qwen/Qwen-Image-Layered")
    pipeline = pipeline.to("cuda", torch.bfloat16)
    pipeline.set_progress_bar_config(disable=None)
    return pipeline


def image_to_base64(image: Image.Image) -> str:
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return base64.b64encode(buffer.getvalue()).decode("utf-8")


def main() -> None:
    args = parse_args()
    pipeline = load_pipeline()

    input_image = Image.open(Path(args.input)).convert("RGBA")
    inputs = {
        "prompt": args.prompt,
        "image": input_image,
        "generator": torch.Generator(device="cuda").manual_seed(args.seed),
        "true_cfg_scale": 4.0,
        "negative_prompt": args.negative_prompt,
        "num_inference_steps": args.steps,
        "num_images_per_prompt": 1,
        "layers": args.layers,
        "resolution": args.resolution,
        "cfg_normalize": True,
        "use_en_prompt": True,
    }

    with torch.inference_mode():
        output = pipeline(**inputs)
        layered_images = output.images[0]

    images = []
    output_dir = Path("python/outputs")
    output_dir.mkdir(parents=True, exist_ok=True)

    for index, image in enumerate(layered_images):
        path = output_dir / f"layer_{index}.png"
        image.save(path)
        images.append({
            "mimeType": "image/png",
            "data": image_to_base64(image),
            "path": str(path)
        })

    print(json.dumps({
        "content": f"Generated {len(images)} layered image outputs with Qwen Image Layered.",
        "images": images
    }))


if __name__ == "__main__":
    main()
