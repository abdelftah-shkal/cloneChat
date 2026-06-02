import type { ModelDefinition } from "./types.js";

export const MODEL_CATALOG: ModelDefinition[] = [
  {
    id: "gpt-4o-mini",
    provider: "openai",
    label: "GPT-4o mini",
    capabilities: ["chat", "vision", "file", "tts", "stt"]
  },
  {
    id: "gpt-4.1-mini",
    provider: "openai",
    label: "GPT-4.1 mini",
    capabilities: ["chat", "file"]
  },
  {
    id: "gemini-2.0-flash",
    provider: "gemini",
    label: "Gemini 2.0 Flash",
    capabilities: ["chat", "vision", "file", "tts", "stt"]
  },
  {
    id: "gemini-2.5-flash",
    provider: "gemini",
    label: "Gemini 2.5 Flash",
    capabilities: ["chat", "vision", "file", "tts", "stt"]
  },
  {
    id: "gemini-2.5-flash-image",
    provider: "gemini",
    label: "Gemini 2.5 Flash Image",
    capabilities: ["chat", "vision", "file", "image-generation"]
  },
  {
    id: "claude-3-5-sonnet-latest",
    provider: "anthropic",
    label: "Claude 3.5 Sonnet",
    capabilities: ["chat", "vision", "file"]
  },
  {
    id: "deepseek-chat",
    provider: "deepseek",
    label: "DeepSeek Chat",
    capabilities: ["chat"]
  },
  {
    id: "llama3.2",
    provider: "ollama",
    label: "Llama 3.2 (Ollama)",
    capabilities: ["chat", "local"]
  },
  {
    id: "qwen-image-layered",
    provider: "qwen-local",
    label: "Qwen Image Layered (Local)",
    capabilities: ["image-generation", "file", "local"]
  },
  {
    id: "flux-1-schnell",
    provider: "flux-local",
    label: "FLUX.1 Schnell (Local)",
    capabilities: ["image-generation", "local"]
  },
  {
    id: "Qwen/Qwen2.5-7B-Instruct",
    provider: "huggingface",
    label: "Qwen 2.5 7B Instruct (Hugging Face)",
    capabilities: ["chat"]
  },
  {
    id: "openai/gpt-oss-20b",
    provider: "huggingface",
    label: "gpt-oss-20b (Hugging Face)",
    capabilities: ["chat"]
  },
  {
    id: "black-forest-labs/FLUX.1-schnell",
    provider: "huggingface",
    label: "FLUX.1 Schnell (Hugging Face API, gated)",
    capabilities: ["image-generation"]
  }
];
