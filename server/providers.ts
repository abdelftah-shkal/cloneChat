import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import type { ChatMessage, ChatResult, InputFile, InputImage, ProviderId } from "./types.js";

function getEnvKey(provider: ProviderId): string | undefined {
  switch (provider) {
    case "openai":
      return process.env.OPENAI_API_KEY;
    case "gemini":
      return process.env.GEMINI_API_KEY;
    case "anthropic":
      return process.env.ANTHROPIC_API_KEY;
    case "deepseek":
      return process.env.DEEPSEEK_API_KEY;
    case "huggingface":
      return process.env.HF_TOKEN || process.env.HUGGINGFACE_TOKEN || process.env.HUGGINGFACE_HUB_TOKEN;
    case "ollama":
    case "qwen-local":
    case "flux-local":
      return undefined;
  }
}

function ensureProviderConfig(provider: ProviderId) {
  if (provider === "ollama" || provider === "qwen-local" || provider === "flux-local") {
    return;
  }

  const key = getEnvKey(provider);
  if (!key) {
    if (provider === "huggingface") {
      throw new Error('Missing Hugging Face token. Set HF_TOKEN in your .env file.');
    }
    throw new Error(`Missing API key for provider "${provider}".`);
  }
}

function normalizeGeminiModel(model: string) {
  if (model === "gemini-2.5-flash-image-preview") {
    return "gemini-2.5-flash-image";
  }

  return model;
}

function pythonExecutable() {
  return process.env.PYTHON_EXECUTABLE || "python";
}

async function parseError(response: Response): Promise<string> {
  const text = await response.text();
  if (!text) {
    return `${response.status} ${response.statusText}`;
  }

  try {
    const data = JSON.parse(text) as {
      error?: { message?: string; type?: string; code?: string };
      message?: string;
    };

    if (data.error?.message || data.message) {
      return data.error?.message ?? data.message ?? text;
    }
  } catch {
    // Fall back to raw text when the response is not JSON.
  }

  return text;
}

function normalizeMessages(messages: ChatMessage[]) {
  return messages.map(({ role, content }) => ({ role, content }));
}

function buildMessagesWithFileContext(messages: ChatMessage[], inputFile?: InputFile) {
  if (!inputFile?.content.trim()) {
    return messages;
  }

  const lastUserIndex = [...messages]
    .map((message, index) => ({ message, index }))
    .filter(({ message }) => message.role === "user")
    .at(-1)?.index;

  if (lastUserIndex === undefined) {
    return messages;
  }

  const fileContext = [
    messages[lastUserIndex].content,
    "",
    `Attached file: ${inputFile.name}`,
    `File type: ${inputFile.mimeType || "text/plain"}`,
    "",
    inputFile.content
  ].join("\n");

  return messages.map((message, index) =>
    index === lastUserIndex ? { ...message, content: fileContext } : message
  );
}

function imageDataUrl(inputImage: InputImage) {
  return `data:${inputImage.mimeType};base64,${inputImage.data}`;
}

function normalizeOpenAIMessages(messages: ChatMessage[], inputImage?: InputImage) {
  const withFileContext = buildMessagesWithFileContext(messages);
  const lastUserIndex = [...withFileContext]
    .map((message, index) => ({ message, index }))
    .filter(({ message }) => message.role === "user")
    .at(-1)?.index;

  return withFileContext.map((message, index) => {
    if (inputImage && index === lastUserIndex) {
      return {
        role: message.role,
        content: [
          { type: "text", text: message.content },
          { type: "image_url", image_url: { url: imageDataUrl(inputImage) } }
        ]
      };
    }

    return { role: message.role, content: message.content };
  });
}

function isHuggingFaceImageModel(model: string) {
  return [
    "black-forest-labs/FLUX.1-schnell",
    "stable-diffusion-v1-5/stable-diffusion-v1-5"
  ].includes(model);
}

async function runPython(script: string, args: string[]) {
  return new Promise<string>((resolve, reject) => {
    const child = spawn(pythonExecutable(), [script, ...args], {
      cwd: process.cwd(),
      stdio: ["ignore", "pipe", "pipe"]
    });

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });

    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(stderr.trim() || `${script} failed with exit code ${code}.`));
        return;
      }

      resolve(stdout.trim());
    });
  });
}

async function callOpenAI(model: string, messages: ChatMessage[], inputImage?: InputImage, inputFile?: InputFile): Promise<ChatResult> {
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.OPENAI_API_KEY ?? ""}`
    },
    body: JSON.stringify({
      model,
      messages: normalizeOpenAIMessages(buildMessagesWithFileContext(messages, inputFile), inputImage),
      temperature: 0.7
    })
  });

  if (!response.ok) {
    const errorText = await parseError(response);

    if (response.status === 401 && /incorrect api key|invalid_api_key/i.test(errorText)) {
      throw new Error(
        "OpenAI rejected the API key. Update OPENAI_API_KEY in .env with a valid key from platform.openai.com, then restart the server."
      );
    }

    throw new Error(errorText);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };

  return {
    content: data.choices?.[0]?.message?.content ?? ""
  };
}

async function callGemini(model: string, messages: ChatMessage[], inputImage?: InputImage, inputFile?: InputFile): Promise<ChatResult> {
  const normalizedModel = normalizeGeminiModel(model);
  const prompt = buildMessagesWithFileContext(messages, inputFile)
    .map((message) => `${message.role.toUpperCase()}: ${message.content}`)
    .join("\n\n");

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${normalizedModel}:generateContent?key=${process.env.GEMINI_API_KEY ?? ""}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: prompt },
              ...(inputImage
                ? [{ inlineData: { mimeType: inputImage.mimeType, data: inputImage.data } }]
                : [])
            ]
          }
        ]
      })
    }
  );

  if (!response.ok) {
    throw new Error(await parseError(response));
  }

  const data = (await response.json()) as {
    candidates?: Array<{
      content?: {
        parts?: Array<{
          text?: string;
          inlineData?: { mimeType?: string; data?: string };
          inline_data?: { mime_type?: string; data?: string };
        }>;
      };
    }>;
  };

  const parts = data.candidates?.[0]?.content?.parts ?? [];
  const content = parts.map((part) => part.text ?? "").join("").trim();
  const images = parts
    .map((part) => part.inlineData ?? part.inline_data)
    .filter((part): part is { mimeType?: string; mime_type?: string; data?: string } => Boolean(part?.data))
    .map((part) => ({
      mimeType: part.mimeType ?? part.mime_type ?? "image/png",
      data: part.data ?? ""
    }));

  return { content, images };
}

async function callAnthropic(model: string, messages: ChatMessage[], inputFile?: InputFile): Promise<ChatResult> {
  const withFileContext = buildMessagesWithFileContext(messages, inputFile);
  const systemMessages = withFileContext
    .filter((message) => message.role === "system")
    .map((message) => message.content)
    .join("\n\n");

  const conversation = withFileContext
    .filter((message) => message.role !== "system")
    .map((message) => ({
      role: message.role === "assistant" ? "assistant" : "user",
      content: message.content
    }));

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY ?? "",
      "anthropic-version": "2023-06-01"
    },
    body: JSON.stringify({
      model,
      max_tokens: 1024,
      system: systemMessages || undefined,
      messages: conversation
    })
  });

  if (!response.ok) {
    throw new Error(await parseError(response));
  }

  const data = (await response.json()) as {
    content?: Array<{ type?: string; text?: string }>;
  };

  return {
    content:
      data.content?.filter((item) => item.type === "text").map((item) => item.text ?? "").join("") ?? ""
  };
}

async function callDeepSeek(model: string, messages: ChatMessage[], inputFile?: InputFile): Promise<ChatResult> {
  const response = await fetch("https://api.deepseek.com/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.DEEPSEEK_API_KEY ?? ""}`
    },
    body: JSON.stringify({
      model,
      messages: normalizeMessages(buildMessagesWithFileContext(messages, inputFile)),
      stream: false
    })
  });

  if (!response.ok) {
    throw new Error(await parseError(response));
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };

  return {
    content: data.choices?.[0]?.message?.content ?? ""
  };
}

async function callOllama(model: string, messages: ChatMessage[], inputFile?: InputFile): Promise<ChatResult> {
  const baseUrl = process.env.OLLAMA_BASE_URL ?? "http://127.0.0.1:11434";
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model,
      messages: normalizeMessages(buildMessagesWithFileContext(messages, inputFile)),
      stream: false
    })
  });

  if (!response.ok) {
    throw new Error(await parseError(response));
  }

  const data = (await response.json()) as {
    message?: { content?: string };
  };

  return {
    content: data.message?.content ?? ""
  };
}

async function callHuggingFaceChat(model: string, messages: ChatMessage[], inputFile?: InputFile): Promise<ChatResult> {
  const token = getEnvKey("huggingface");
  const response = await fetch("https://router.huggingface.co/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token ?? ""}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model,
      messages: normalizeMessages(buildMessagesWithFileContext(messages, inputFile)),
      max_tokens: 1024
    })
  });

  if (!response.ok) {
    throw new Error(await parseError(response));
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };

  return {
    content: data.choices?.[0]?.message?.content ?? ""
  };
}

async function callHuggingFaceImage(model: string, messages: ChatMessage[], inputFile?: InputFile): Promise<ChatResult> {
  const token = getEnvKey("huggingface");
  const prompt = [...buildMessagesWithFileContext(messages, inputFile)]
    .reverse()
    .find((message) => message.role === "user")
    ?.content?.trim();

  if (!prompt) {
    throw new Error("A text prompt is required for the Hugging Face image model.");
  }

  const response = await fetch(`https://router.huggingface.co/hf-inference/models/${model}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token ?? ""}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      inputs: prompt,
      parameters: {
        guidance_scale: 0,
        num_inference_steps: 4,
        max_sequence_length: 256
      }
    })
  });

  if (!response.ok) {
    const errorText = await parseError(response);
    if (response.status === 401 || /gated|restricted|authenticated/i.test(errorText)) {
      throw new Error(
        `Hugging Face denied access to "${model}". Add HF_TOKEN in .env with Inference Providers permission and make sure your account can access this model.`
      );
    }
    throw new Error(errorText);
  }

  const arrayBuffer = await response.arrayBuffer();
  const mimeType = response.headers.get("content-type") || "image/png";
  const data = Buffer.from(arrayBuffer).toString("base64");

  return {
    content: `Generated an image with ${model} via the Hugging Face API.`,
    images: [{ mimeType, data }]
  };
}

async function callHuggingFace(model: string, messages: ChatMessage[], inputFile?: InputFile): Promise<ChatResult> {
  if (isHuggingFaceImageModel(model)) {
    return callHuggingFaceImage(model, messages, inputFile);
  }

  return callHuggingFaceChat(model, messages, inputFile);
}

async function callQwenLocal(model: string, messages: ChatMessage[], inputImage?: InputImage): Promise<ChatResult> {
  if (model !== "qwen-image-layered") {
    throw new Error(`Unsupported local Qwen model: ${model}`);
  }

  if (!inputImage?.data) {
    throw new Error("Qwen Image Layered requires a reference image upload.");
  }

  const prompt = [...messages].reverse().find((message) => message.role === "user")?.content?.trim();
  if (!prompt) {
    throw new Error("A text prompt is required for Qwen Image Layered.");
  }

  const ext = inputImage.mimeType.split("/")[1] ?? "png";
  const tempFile = path.join(os.tmpdir(), `qwen-input-${Date.now()}.${ext}`);
  await fs.writeFile(tempFile, Buffer.from(inputImage.data, "base64"));

  try {
    const output = await runPython("python/qwen_image_layered.py", ["--prompt", prompt, "--input", tempFile]);
    return JSON.parse(output) as ChatResult;
  } finally {
    await fs.rm(tempFile, { force: true });
  }
}

async function callFluxLocal(model: string, messages: ChatMessage[]): Promise<ChatResult> {
  if (model !== "flux-1-schnell") {
    throw new Error(`Unsupported local FLUX model: ${model}`);
  }

  const prompt = [...messages].reverse().find((message) => message.role === "user")?.content?.trim();
  if (!prompt) {
    throw new Error("A text prompt is required for FLUX.1 Schnell.");
  }

  const output = await runPython("python/flux_schnell.py", ["--prompt", prompt]);
  return JSON.parse(output) as ChatResult;
}

export async function chatCompletion(
  provider: ProviderId,
  model: string,
  messages: ChatMessage[],
  inputImage?: InputImage,
  inputFile?: InputFile
): Promise<ChatResult> {
  ensureProviderConfig(provider);

  switch (provider) {
    case "openai":
      return callOpenAI(model, messages, inputImage, inputFile);
    case "gemini":
      return callGemini(model, messages, inputImage, inputFile);
    case "anthropic":
      return callAnthropic(model, messages, inputFile);
    case "deepseek":
      return callDeepSeek(model, messages, inputFile);
    case "ollama":
      return callOllama(model, messages, inputFile);
    case "qwen-local":
      return callQwenLocal(model, messages, inputImage);
    case "flux-local":
      return callFluxLocal(model, messages);
    case "huggingface":
      return callHuggingFace(model, messages, inputFile);
  }
}

