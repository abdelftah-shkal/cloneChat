export type ProviderId = "openai" | "gemini" | "anthropic" | "deepseek" | "ollama" | "qwen-local" | "flux-local" | "huggingface";
export type MessageRole = "system" | "user" | "assistant";

export interface ModelDefinition {
  id: string;
  provider: ProviderId;
  label: string;
  capabilities: Array<
    "chat" | "vision" | "file" | "image-generation" | "tts" | "stt" | "local"
  >;
}

export interface MessageImage {
  mimeType: string;
  data: string;
}

export interface Message {
  id: string;
  role: MessageRole;
  content: string;
  createdAt: string;
  replyToId?: string;
  images?: MessageImage[];
}

export interface Conversation {
  id: string;
  title: string;
  preview: string;
  createdAt: string;
  updatedAt: string;
  provider: ProviderId;
  model: string;
  messages: Message[];
}

export interface ChatResponse {
  content: string;
  images?: MessageImage[];
}

export interface InputImage {
  mimeType: string;
  data: string;
}

export interface InputFile {
  name: string;
  mimeType: string;
  content: string;
}

export interface BrowserAnalysisResult {
  analyzedAt: string;
  cookieBannerClosed: boolean;
  menuItems: string[];
  visibleSections: Array<{
    heading: string;
    snippet: string;
    top: number;
  }>;
  layoutDescription: string;
  screenshotBase64: string;
}
