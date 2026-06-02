import type { BrowserAnalysisResult, ChatResponse, InputFile, InputImage, Message, ModelDefinition, ProviderId } from "../types";

export async function fetchModels(): Promise<ModelDefinition[]> {
  const response = await fetch("/api/models");
  if (!response.ok) {
    throw new Error("Unable to load models.");
  }

  const data = (await response.json()) as { models: ModelDefinition[] };
  return data.models;
}

export async function sendChat(
  messages: Message[],
  provider: ProviderId,
  model: string,
  inputImage?: InputImage,
  inputFile?: InputFile
): Promise<ChatResponse> {
  const response = await fetch("/api/chat", {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      provider,
      model,
      inputImage,
      inputFile,
      messages: messages.map(({ id, role, content }) => ({ id, role, content }))
    })
  });

  if (!response.ok) {
    const data = (await response.json().catch(() => ({ error: "Request failed." }))) as {
      error?: string;
    };
    throw new Error(data.error ?? "Request failed.");
  }

  return (await response.json()) as ChatResponse;
}

export async function streamChat(
  messages: Message[],
  provider: ProviderId,
  model: string,
  onToken: (token: string) => void,
  inputImage?: InputImage,
  inputFile?: InputFile
) {
  const response = await fetch("/api/chat/stream", {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      provider,
      model,
      inputImage,
      inputFile,
      messages: messages.map(({ id, role, content }) => ({ id, role, content }))
    })
  });

  if (!response.ok || !response.body) {
    throw new Error("Streaming is unavailable.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split("\n\n");
    buffer = chunks.pop() ?? "";

    for (const chunk of chunks) {
      const line = chunk.trim();
      if (!line.startsWith("data:")) {
        continue;
      }

      const data = JSON.parse(line.slice(5).trim()) as {
        token?: string;
        error?: string;
        done?: boolean;
        result?: ChatResponse;
      };
      if (data.error) {
        throw new Error(data.error);
      }

      if (data.result) {
        onToken(data.result.content);
      }

      if (data.token) {
        onToken(data.token);
      }
    }
  }
}

export async function analyzeWebsite(url: string): Promise<BrowserAnalysisResult> {
  const response = await fetch("/api/browser/analyze", {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ url })
  });

  if (!response.ok) {
    const data = (await response.json().catch(() => ({ error: "Analysis failed." }))) as {
      error?: string;
    };
    throw new Error(data.error ?? "Analysis failed.");
  }

  return (await response.json()) as BrowserAnalysisResult;
}
