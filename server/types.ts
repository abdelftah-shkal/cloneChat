export type ProviderId =
  | "openai"
  | "gemini"
  | "anthropic"
  | "deepseek"
  | "ollama"
  | "qwen-local"
  | "flux-local"
  | "huggingface";

export type ChatRole = "system" | "user" | "assistant";

export interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
}

export interface ChatImage {
  mimeType: string;
  data: string;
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

export interface ChatResult {
  content: string;
  images?: ChatImage[];
}

export interface ChatRequestBody {
  provider: ProviderId;
  model: string;
  messages: ChatMessage[];
  inputImage?: InputImage;
  inputFile?: InputFile;
}

export interface BrowserAnalyzeBody {
  url: string;
}

export interface ModelDefinition {
  id: string;
  provider: ProviderId;
  label: string;
  capabilities: Array<
    "chat" | "vision" | "file" | "image-generation" | "tts" | "stt" | "local"
  >;
}
