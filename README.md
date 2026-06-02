# VibeCode Chat

## Local Qwen Image Layered mode

This repo now includes a local image-generation mode backed by `Qwen/Qwen-Image-Layered`.

### UI usage

1. Start the app with `npm run dev`
2. Choose provider `Qwen Local`
3. Choose model `Qwen Image Layered (Local)`
4. Upload a reference image in the composer
5. Enter a prompt and send it

The server runs `python/qwen_image_layered.py` and returns the generated layered images into the chat thread.

### Hugging Face API mode for FLUX.1 Schnell

You can also use `FLUX.1 Schnell` through the hosted Hugging Face Inference API.

1. Add `HF_TOKEN` to `.env`
2. Restart the app with `npm run dev`
3. Choose provider `Hugging Face API`
4. Choose model `FLUX.1 Schnell (Hugging Face API)`
5. Send a text-to-image prompt

This mode calls the Hugging Face hosted model and returns the generated image to the chat.

### Python setup

The machine needs Python packages installed separately for the local modes:

```bash
pip install git+https://github.com/huggingface/diffusers
pip install python-pptx
pip install pillow
pip install torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cu121
pip install transformers accelerate sentencepiece
```

Notes:
- The provided local scripts use CUDA and `torch.bfloat16`
- A compatible NVIDIA GPU and CUDA-capable PyTorch build are required
- The current machine has an NVIDIA GTX 1650 Ti with 4GB VRAM, so some local models may still run out of memory depending on the pipeline footprint
- `FLUX.1 Schnell` on Hugging Face is gated, so your `HF_TOKEN` must belong to an account with access to that model

### Files

- `python/qwen_image_layered.py`: local Qwen runner
- `python/flux_schnell.py`: local FLUX runner
- `server/providers.ts`: provider integrations including Hugging Face API
- `server/models.ts`: model catalog entries
- `src/App.tsx`: upload UI and chat integration
