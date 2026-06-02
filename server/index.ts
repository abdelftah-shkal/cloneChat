import "dotenv/config";
import cors from "cors";
import express from "express";
import { z } from "zod";
import { analyzePage } from "./browser.js";
import { MODEL_CATALOG } from "./models.js";
import { chatCompletion } from "./providers.js";
import type { ChatMessage } from "./types.js";

function looksLikeImageRequest(text: string) {
  return /(generate|create|make|draw|design)\s+.*\b(image|photo|picture|illustration|art|logo|icon|poster|portrait|render)\b|\bimage of\b|\bpicture of\b/i.test(text);
}

const app = express();
const port = Number(process.env.PORT ?? 3001);

app.use(cors());
app.use(express.json({ limit: "50mb" }));

const chatSchema = z.object({
  provider: z.enum(["openai", "gemini", "anthropic", "deepseek", "ollama", "qwen-local", "flux-local", "huggingface"]),
  model: z.string().min(1),
  messages: z.array(
    z.object({
      id: z.string(),
      role: z.enum(["system", "user", "assistant"]),
      content: z.string()
    })
  ),
  inputImage: z
    .object({
      mimeType: z.string(),
      data: z.string()
    })
    .optional(),
  inputFile: z
    .object({
      name: z.string(),
      mimeType: z.string(),
      content: z.string()
    })
    .optional()
});

const browserSchema = z.object({
  url: z.string().url()
});

app.get("/api/models", (_request, response) => {
  response.json({ models: MODEL_CATALOG });
});

app.post("/api/chat", async (request, response) => {
  const parsed = chatSchema.safeParse(request.body);
  if (!parsed.success) {
    response.status(400).json({ error: "Invalid request body.", details: parsed.error.flatten() });
    return;
  }

  try {
    const { provider, model, messages, inputImage, inputFile } = parsed.data;
    const modelConfig = MODEL_CATALOG.find((item) => item.provider === provider && item.id === model);
    const lastUserMessage = [...messages].reverse().find((message) => message.role === "user")?.content ?? "";

    if (looksLikeImageRequest(lastUserMessage) && !modelConfig?.capabilities.includes("image-generation")) {
      response.json({
        content:
          "This model cannot return real images. Switch to a model with image-generation support, such as Gemini 2.5 Flash Image, Qwen Image Layered (Local), or FLUX.1 Schnell (Local), and try again.",
        images: []
      });
      return;
    }

    if (inputImage && !modelConfig?.capabilities.includes("vision")) {
      response.status(400).json({ error: `The selected model "${modelConfig?.label || model}" does not support image input. Switch to a vision-capable model like GPT-4o, Gemini, or Qwen Local Image Layered.` });
      return;
    }

    const result = await chatCompletion(provider, model, messages as ChatMessage[], inputImage, inputFile);
    response.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    response.status(500).json({ error: message });
  }
});

app.post("/api/chat/stream", async (request, response) => {
  const parsed = chatSchema.safeParse(request.body);
  if (!parsed.success) {
    response.status(400).json({ error: "Invalid request body." });
    return;
  }

  response.setHeader("Content-Type", "text/event-stream");
  response.setHeader("Cache-Control", "no-cache");
  response.setHeader("Connection", "keep-alive");

  try {
    const { provider, model, messages, inputImage, inputFile } = parsed.data;
    const modelConfig = MODEL_CATALOG.find((item) => item.provider === provider && item.id === model);
    const lastUserMessage = [...messages].reverse().find((message) => message.role === "user")?.content ?? "";

    if (looksLikeImageRequest(lastUserMessage) && !modelConfig?.capabilities.includes("image-generation")) {
      response.write(`data: ${JSON.stringify({ token: "This model cannot return real images. Switch to Gemini 2.5 Flash Image, Qwen Image Layered (Local), or FLUX.1 Schnell (Local) and try again." })}\n\n`);
      response.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      response.end();
      return;
    }

    if (inputImage && !modelConfig?.capabilities.includes("vision")) {
      response.write(`data: ${JSON.stringify({ error: `The selected model "${modelConfig?.label || model}" does not support image input. Switch to a vision-capable model like GPT-4o, Gemini, or Qwen Local Image Layered.`, done: true })}\n\n`);
      response.end();
      return;
    }

    const result = await chatCompletion(provider, model, messages as ChatMessage[], inputImage, inputFile);

    if (result.images?.length) {
      response.write(`data: ${JSON.stringify({ result, done: true })}\n\n`);
      response.end();
      return;
    }

    for (const token of result.content.split(/(\s+)/)) {
      if (!token) {
        continue;
      }

      response.write(`data: ${JSON.stringify({ token })}\n\n`);
      await new Promise((resolve) => setTimeout(resolve, 12));
    }

    response.write(`data: ${JSON.stringify({ done: true })}\n\n`);
    response.end();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    response.write(`data: ${JSON.stringify({ error: message, done: true })}\n\n`);
    response.end();
  }
});

app.post("/api/browser/analyze", async (request, response) => {
  const parsed = browserSchema.safeParse(request.body);
  if (!parsed.success) {
    response.status(400).json({ error: "Invalid URL." });
    return;
  }

  try {
    const result = await analyzePage(parsed.data.url);
    response.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    response.status(500).json({ error: message });
  }
});

app.listen(port, () => {
  console.log(`Server listening on http://localhost:${port}`);
});


