import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { analyzeWebsite, fetchModels, sendChat, streamChat } from "./lib/api";
import { loadConversations, saveConversations } from "./lib/storage";
import { formatTimestamp, truncate, uid } from "./lib/utils";
import MarkdownContent from "./MarkdownContent";
import type {
  BrowserAnalysisResult,
  ChatResponse,
  Conversation,
  InputFile,
  InputImage,
  Message,
  ModelDefinition,
  ProviderId
} from "./types";

const SYSTEM_PROMPT = `You are a helpful AI assistant inside a multi-model chat workspace. Keep responses clear and practical.`;

function looksLikeImageRequest(text: string) {
  return /(generate|create|make|draw|design)\s+.*\b(image|photo|picture|illustration|art|logo|icon|poster|portrait|render)\b|\bimage of\b|\bpicture of\b/i.test(
    text
  );
}

function readStoredConversations() {
  return typeof window === "undefined" ? [] : loadConversations();
}

function createConversation(provider: ProviderId, model: string): Conversation {
  const now = new Date().toISOString();
  return {
    id: uid("conv"),
    title: "New Chat",
    preview: "",
    createdAt: now,
    updatedAt: now,
    provider,
    model,
    messages: [
      {
        id: uid("msg"),
        role: "system",
        content: SYSTEM_PROMPT,
        createdAt: now
      }
    ]
  };
}

export default function App() {
  const [models, setModels] = useState<ModelDefinition[]>([]);
  const [selectedProvider, setSelectedProvider] = useState<ProviderId>("openai");
  const [selectedModel, setSelectedModel] = useState("gpt-4o-mini");
  const [conversations, setConversations] = useState<Conversation[]>(() => readStoredConversations());
  const [activeConversationId, setActiveConversationId] = useState<string>(
    () => readStoredConversations()[0]?.id ?? ""
  );
  const [draft, setDraft] = useState("");
  const [replyToId, setReplyToId] = useState<string>();
  const [editingMessageId, setEditingMessageId] = useState<string>();
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [analysis, setAnalysis] = useState<BrowserAnalysisResult | null>(null);
  const [inputImage, setInputImage] = useState<InputImage | undefined>();
  const [inputImageName, setInputImageName] = useState("");
  const [inputFile, setInputFile] = useState<InputFile | undefined>();
  const [loading, setLoading] = useState(false);
  const [streaming, setStreaming] = useState(true);
  const [error, setError] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const threadRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    fetchModels()
      .then((catalog) => {
        setModels(catalog);

        const storedConversation = readStoredConversations()[0];
        if (storedConversation) {
          setSelectedProvider(storedConversation.provider);
          setSelectedModel(storedConversation.model);
          setActiveConversationId(storedConversation.id);
          return;
        }

        const defaultModel = catalog.find((item) => item.provider === "openai") ?? catalog[0];
        if (defaultModel) {
          const first = createConversation(defaultModel.provider, defaultModel.id);
          setSelectedProvider(defaultModel.provider);
          setSelectedModel(defaultModel.id);
          setConversations([first]);
          setActiveConversationId(first.id);
        }
      })
      .catch((err: Error) => setError(err.message));
  }, []);

  useEffect(() => {
    if (conversations.length > 0) {
      saveConversations(conversations);
    }
  }, [conversations]);

  useEffect(() => {
    threadRef.current?.scrollTo({
      top: threadRef.current.scrollHeight,
      behavior: "smooth"
    });
  }, [activeConversationId, conversations, loading]);

  useEffect(() => {
    function handleBeforeUnload(event: BeforeUnloadEvent) {
      const hasPendingDraft = draft.trim() || inputImage || inputFile;
      if (!hasPendingDraft) {
        return;
      }

      event.preventDefault();
      event.returnValue = "";
    }

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [draft, inputFile, inputImage]);

  const filteredModels = useMemo(
    () => models.filter((item) => item.provider === selectedProvider),
    [models, selectedProvider]
  );

  const activeConversation =
    conversations.find((conversation) => conversation.id === activeConversationId) ??
    conversations[0];
  const currentModelDefinition = filteredModels.find((item) => item.id === selectedModel);
  const visibleMessages = (activeConversation?.messages ?? []).filter(
    (message) => message.role !== "system"
  );

  const capabilities = currentModelDefinition?.capabilities ?? [];
  const supportsImageGeneration = capabilities.includes("image-generation");
  const supportsLocalImageLayering =
    selectedProvider === "qwen-local" && selectedModel === "qwen-image-layered";
  const supportsFluxLocal =
    selectedProvider === "flux-local" && selectedModel === "flux-1-schnell";
  const supportsVisionInput = capabilities.includes("vision") || supportsLocalImageLayering;
  const supportsFileInput = capabilities.includes("file") || capabilities.includes("chat");
  const hasPendingContext = Boolean(replyToId || editingMessageId || inputImage || inputFile);
  const activeConversationLabel = activeConversation?.title ?? "New Chat";
  const lastUpdated = activeConversation?.updatedAt
    ? formatTimestamp(activeConversation.updatedAt)
    : "";

  function syncConversation(nextConversation: Conversation) {
    setConversations((current) => {
      const exists = current.some((item) => item.id === nextConversation.id);
      const next = exists
        ? current.map((item) => (item.id === nextConversation.id ? nextConversation : item))
        : [nextConversation, ...current];
      return next.sort((a, b) => +new Date(b.updatedAt) - +new Date(a.updatedAt));
    });
    setActiveConversationId(nextConversation.id);
  }

  function clearComposerContext() {
    setReplyToId(undefined);
    setEditingMessageId(undefined);
    setInputImage(undefined);
    setInputImageName("");
    setInputFile(undefined);
  }

  function startNewChat() {
    const conversation = createConversation(selectedProvider, selectedModel);
    syncConversation(conversation);
    setDraft("");
    setAnalysis(null);
    setError("");
    clearComposerContext();
  }

  function updateConversationMessages(
    messages: Message[],
    provider = selectedProvider,
    model = selectedModel
  ) {
    if (!activeConversation) {
      return;
    }

    const firstUserMessage = messages.find((message) => message.role === "user");
    const updatedAt = new Date().toISOString();

    syncConversation({
      ...activeConversation,
      provider,
      model,
      messages,
      updatedAt,
      title: firstUserMessage ? truncate(firstUserMessage.content, 32) : "New Chat",
      preview: truncate(messages[messages.length - 1]?.content ?? "", 72)
    });
  }

  async function requestAssistantResponse(messages: Message[]) {
    const assistantId = uid("msg");
    const nextMessages = [
      ...messages,
      {
        id: assistantId,
        role: "assistant" as const,
        content: "",
        createdAt: new Date().toISOString(),
        images: []
      }
    ];

    updateConversationMessages(nextMessages);
    setLoading(true);

    try {
      if (streaming && !supportsImageGeneration && !supportsLocalImageLayering && !supportsFluxLocal) {
        let collected = "";
        await streamChat(
          messages,
          selectedProvider,
          selectedModel,
          (token) => {
            collected += token;
            updateConversationMessages(
              nextMessages.map((message) =>
                message.id === assistantId ? { ...message, content: collected } : message
              )
            );
          },
          inputImage,
          inputFile
        );
      } else {
        const result: ChatResponse = await sendChat(
          messages,
          selectedProvider,
          selectedModel,
          inputImage,
          inputFile
        );
        updateConversationMessages(
          nextMessages.map((message) =>
            message.id === assistantId
              ? { ...message, content: result.content, images: result.images ?? [] }
              : message
          )
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      updateConversationMessages(messages);
    } finally {
      setLoading(false);
    }
  }

  async function runWebsiteAnalysis(url: string) {
    const result = await analyzeWebsite(url.trim());
    setAnalysis(result);

    if (!activeConversation) {
      return;
    }

    const summary = [
      `Website analysis for ${url.trim()}:`,
      result.layoutDescription,
      `Cookie banner closed: ${result.cookieBannerClosed ? "Yes" : "No"}.`,
      `Main menu: ${result.menuItems.join(", ") || "No menu items detected"}.`,
      `Visible sections: ${
        result.visibleSections.map((section) => section.heading).join(", ") || "No sections detected"
      }.`
    ].join("\n");

    const now = new Date().toISOString();
    updateConversationMessages([
      ...activeConversation.messages,
      {
        id: uid("msg"),
        role: "user",
        content: `/analyze ${url.trim()}`,
        createdAt: now
      },
      {
        id: uid("msg"),
        role: "assistant",
        content: summary,
        createdAt: new Date().toISOString()
      }
    ]);
  }

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) {
      setInputImage(undefined);
      setInputImageName("");
      return;
    }

    const data = await file.arrayBuffer();
    const bytes = new Uint8Array(data);
    let binary = "";
    for (const byte of bytes) {
      binary += String.fromCharCode(byte);
    }

    setInputImage({
      mimeType: file.type || "image/png",
      data: btoa(binary)
    });
    setInputImageName(file.name);
    setError("");
  }

  function extractPdfText(buffer: ArrayBuffer): string {
    const raw = new TextDecoder("utf-8", { fatal: false }).decode(buffer);
    const parts: string[] = [];
    const regex = /\(([^)]*)\)\s*Tj|\(([^)]*)\)\s*'/g;
    let match;
    while ((match = regex.exec(raw)) !== null) {
      const text = match[1] || match[2];
      if (text.replace(/[^a-zA-Z0-9\s]/g, "").length > 2) {
        parts.push(text);
      }
    }
    if (parts.length > 10) return parts.join(" ").slice(0, 50000);
    return "";
  }

  async function handleDocumentChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) {
      setInputFile(undefined);
      return;
    }

    const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
    const isProbablyText =
      file.type.startsWith("text/") ||
      /\.(txt|md|json|js|jsx|ts|tsx|css|html|py|java|c|cpp|cs|php|rb|go|rs|sql|xml|yaml|yml)$/i.test(
        file.name
      );

    if (!isProbablyText && !isPdf) {
      setError("Only text, code, and PDF files are supported right now.");
      return;
    }

    let content: string;

    if (isPdf) {
      const buffer = await file.arrayBuffer();
      content = extractPdfText(buffer);
      if (!content) {
        setError("Could not extract text from this PDF. Try a text-based file instead.");
        return;
      }
    } else {
      content = await file.text();
    }

    const trimmed = content.trim();
    if (!trimmed) {
      setError("The selected file is empty.");
      return;
    }

    setInputFile({
      name: file.name,
      mimeType: file.type || (isPdf ? "application/pdf" : "text/plain"),
      content: trimmed.slice(0, 50000)
    });
    setError("");
  }

  async function handleSubmit(event?: FormEvent) {
    event?.preventDefault();
    setError("");

    const content = draft.trim();
    if (!content || !activeConversation || loading) {
      return;
    }

    if (looksLikeImageRequest(content) && !supportsImageGeneration) {
      setError(
        "The selected model cannot generate real images. Switch to Gemini 2.5 Flash Image, Qwen Image Layered (Local), or FLUX.1 Schnell (Local) and try again."
      );
      return;
    }

    if (inputImage && !supportsVisionInput) {
      setError(`${inputImageName || "Image"} cannot be sent — the selected model does not support image input. Switch to a vision-capable model like GPT-4o, Gemini, or Qwen Local Image Layered.`);
      return;
    }

    if (supportsLocalImageLayering && !inputImage) {
      setError("Qwen Image Layered needs a reference image upload before you send the prompt.");
      return;
    }

    if (content.toLowerCase().startsWith("/analyze ")) {
      const url = content.slice(9).trim();
      setDraft("");
      setWebsiteUrl(url);
      setLoading(true);
      try {
        await runWebsiteAnalysis(url);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Unable to analyze website.");
      } finally {
        setLoading(false);
      }
      return;
    }

    const now = new Date().toISOString();
    let messages = [...activeConversation.messages];

    if (editingMessageId) {
      const editIndex = messages.findIndex((message) => message.id === editingMessageId);
      if (editIndex === -1) {
        return;
      }

      messages = [
        ...messages.slice(0, editIndex),
        { ...messages[editIndex], content, images: [] },
        ...messages.slice(editIndex + 1).filter((message) => message.role === "system")
      ];
    } else {
      messages = [
        ...messages,
        {
          id: uid("msg"),
          role: "user",
          content,
          createdAt: now,
          replyToId
        }
      ];
    }

    updateConversationMessages(messages);
    setDraft("");
    setReplyToId(undefined);
    setEditingMessageId(undefined);
    await requestAssistantResponse(messages);
  }

  async function handleRegenerate() {
    if (!activeConversation || loading) {
      return;
    }

    const lastUserIndex = [...activeConversation.messages]
      .map((message, index) => ({ message, index }))
      .filter(({ message }) => message.role === "user")
      .at(-1)?.index;

    if (lastUserIndex === undefined) {
      return;
    }

    const prunedMessages = activeConversation.messages.slice(0, lastUserIndex + 1);
    updateConversationMessages(prunedMessages);
    await requestAssistantResponse(prunedMessages);
  }

  function handleDeleteConversation(id: string) {
    setConversations((current) => current.filter((c) => c.id !== id));
    if (activeConversationId === id) {
      const next = conversations.find((c) => c.id !== id);
      if (next) {
        setActiveConversationId(next.id);
        setSelectedProvider(next.provider);
        setSelectedModel(next.model);
      } else {
        startNewChat();
      }
    }
  }

  function handleDeleteLastUserMessage() {
    if (!activeConversation || loading) {
      return;
    }

    const pairs = [...activeConversation.messages]
      .map((message, index) => ({ message, index }))
      .filter(({ message }) => message.role === "user");

    const lastUser = pairs.at(-1);
    if (!lastUser) {
      return;
    }

    const nextMessages = activeConversation.messages.filter((_, index) => {
      if (index === lastUser.index) {
        return false;
      }

      const maybeAssistant = activeConversation.messages[lastUser.index + 1];
      if (maybeAssistant?.role === "assistant" && index === lastUser.index + 1) {
        return false;
      }

      return true;
    });

    updateConversationMessages(nextMessages);
  }

  function autoResize() {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }

  function handleCopy(content: string, id: string) {
    navigator.clipboard.writeText(content);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  }

  useEffect(() => {
    autoResize();
  }, [draft]);

  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(""), 8000);
    return () => clearTimeout(t);
  }, [error]);

  function isAssistantStreaming(message: Message) {
    return message.role === "assistant" && !message.content && loading;
  }

  async function handleAnalyzeWebsite() {
    if (!websiteUrl.trim()) {
      return;
    }

    setError("");
    setLoading(true);
    try {
      await runWebsiteAnalysis(websiteUrl.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to analyze website.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip To Main Content
      </a>

      <aside className="sidebar">
        <div className="sidebar-top">
          <button className="new-chat-button" type="button" onClick={startNewChat}>
            <span className="brand-mark" aria-hidden="true">
              VC
            </span>
            <span className="new-chat-copy">
              <strong>New Chat</strong>
              <small>{currentModelDefinition?.label ?? selectedModel}</small>
            </span>
          </button>

          <div className="sidebar-controls">
            <label htmlFor="provider-select">
              Provider
              <select
                id="provider-select"
                name="provider"
                value={selectedProvider}
                onChange={(event) => {
                  const provider = event.target.value as ProviderId;
                  setSelectedProvider(provider);
                  const nextModel = models.find((item) => item.provider === provider);
                  if (nextModel) {
                    setSelectedModel(nextModel.id);
                  }
                  clearComposerContext();
                }}
              >
                <option value="openai">OpenAI</option>
                <option value="gemini">Google Gemini</option>
                <option value="anthropic">Anthropic</option>
                <option value="deepseek">DeepSeek</option>
                <option value="ollama">Ollama</option>
                <option value="qwen-local">Qwen Local</option>
                <option value="flux-local">FLUX Local</option>
                <option value="huggingface">Hugging Face API</option>
              </select>
            </label>

            <label htmlFor="model-select">
              Model
              <select
                id="model-select"
                name="model"
                value={selectedModel}
                onChange={(event) => {
                  setSelectedModel(event.target.value);
                  clearComposerContext();
                }}
              >
                {filteredModels.map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="toggle" htmlFor="streaming-toggle">
              <span>Stream</span>
              <input
                id="streaming-toggle"
                name="streaming"
                type="checkbox"
                checked={streaming}
                onChange={(event) => setStreaming(event.target.checked)}
                disabled={supportsImageGeneration || supportsLocalImageLayering || supportsFluxLocal}
              />
            </label>
          </div>
        </div>

        <section className="history-panel" aria-labelledby="recent-conversations-title">
          <div className="sidebar-section-title">
            <span id="recent-conversations-title">Chats</span>
            <small>{conversations.length}</small>
          </div>

          <div className="history-list">
            {conversations.map((conversation) => (
              <div key={conversation.id} className={`history-item-wrap ${conversation.id === activeConversation?.id ? "active" : ""}`}>
                <button
                  type="button"
                  className="history-item"
                onClick={() => {
                  setActiveConversationId(conversation.id);
                  setSelectedProvider(conversation.provider);
                  setSelectedModel(conversation.model);
                  setAnalysis(null);
                  clearComposerContext();
                }}
                >
                  <strong>{conversation.title}</strong>
                  <span>{conversation.preview || "Empty chat"}</span>
                  <small>{formatTimestamp(conversation.updatedAt)}</small>
                </button>
                <button
                  type="button"
                  className="history-delete"
                  title="Delete conversation"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDeleteConversation(conversation.id);
                  }}
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        </section>
      </aside>

      <main id="main-content" className="main-panel">
        <section className="chat-panel" aria-labelledby="chat-title">
          <header className="chat-panel-header">
            <div className="chat-panel-copy">
              <h1 id="chat-title">{activeConversationLabel}</h1>
              <span>{lastUpdated ? `Updated ${lastUpdated}` : currentModelDefinition?.label ?? selectedModel}</span>
            </div>

            <div className="header-pills" aria-label="Current context">
              {capabilities.map((capability) => (
                <span key={capability} className="chip">
                  {capability}
                </span>
              ))}
              {hasPendingContext ? <span className="chip chip-active">context</span> : null}
              {analysis ? <span className="chip chip-active">analysis</span> : null}
            </div>
          </header>

          <div className="thread" ref={threadRef}>
            {error ? (
              <div className="error-banner" role="status" aria-live="polite">
                {error}
              </div>
            ) : null}
            {visibleMessages.length === 0 ? (
              <div className="empty-thread">
                <div className="empty-thread-inner">
                  <h2>How can I help?</h2>
                  <div className="quick-prompts">
                    <button
                      type="button"
                      onClick={() => setDraft("Review this interface and suggest the next usability improvement.")}
                    >
                      Review UI
                    </button>
                    <button
                      type="button"
                      onClick={() => setDraft("Summarize the attached file and point out the main issues.")}
                    >
                      Review File
                    </button>
                    <button type="button" onClick={() => setDraft("/analyze https://example.com")}>
                      Analyze Website
                    </button>
                  </div>
                </div>
              </div>
            ) : null}

            {visibleMessages.map((message) => (
              <article key={message.id} className={`message-row ${message.role}`}>
                <div className="message-avatar" aria-hidden="true">
                  {message.role === "user" ? "U" : "AI"}
                </div>
                <div className={`message ${message.role}`}>
                  <div className="message-meta">
                    <strong>{message.role === "user" ? "You" : currentModelDefinition?.label ?? "Assistant"}</strong>
                    <span>{formatTimestamp(message.createdAt)}</span>
                  </div>

                  {message.replyToId ? (
                    <div className="reply-pill">
                      Replying to{" "}
                      {activeConversation?.messages.find((candidate) => candidate.id === message.replyToId)?.content}
                    </div>
                  ) : null}

                  <div className="message-content">
                    {message.content ? (
                      <MarkdownContent content={message.content} />
                    ) : isAssistantStreaming(message) ? (
                      <span className="streaming-dots"><span /><span /><span /></span>
                    ) : null}
                  </div>

                  {message.images?.length ? (
                    <div className="message-images">
                      {message.images.map((image, index) => (
                        <img
                          key={`${message.id}-${index}`}
                          src={`data:${image.mimeType};base64,${image.data}`}
                          alt={`Generated result ${index + 1}`}
                          className="generated-image"
                          loading="lazy"
                          width={1024}
                          height={1024}
                        />
                      ))}
                    </div>
                  ) : null}

                  <div className="message-footer">
                    {message.role === "user" ? (
                      <div className="message-actions">
                        <button type="button" onClick={() => setReplyToId(message.id)} title="Reply to this message">
                          Reply
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDraft(message.content);
                            setEditingMessageId(message.id);
                          }}
                          title="Edit this message"
                        >
                          Edit
                        </button>
                      </div>
                    ) : message.content ? (
                      <div className="message-actions">
                        <button type="button" onClick={() => handleCopy(message.content, message.id)} title="Copy message">
                          {copiedId === message.id ? "Copied" : "Copy"}
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
              </article>
            ))}
          </div>

          <div className="utility-bar">
            <div className="utility-left">
              <div className="utility-label">
                <strong>Analyze website</strong>
                <span>Paste a URL to inspect layout, sections, and navigation.</span>
              </div>
              <label className="analyze-inline" htmlFor="website-url">
                <input
                  id="website-url"
                  name="websiteUrl"
                  type="url"
                  inputMode="url"
                  autoComplete="off"
                  spellCheck={false}
                  value={websiteUrl}
                  onChange={(event) => setWebsiteUrl(event.target.value)}
                  placeholder="Paste a website URL…"
                />
              </label>
              <button className="secondary-button" type="button" onClick={handleAnalyzeWebsite} disabled={loading}>
                Run
              </button>
            </div>

            <div className="utility-right">
              <button className="secondary-button" type="button" onClick={handleRegenerate}>
                Regenerate
              </button>
              <button className="secondary-button" type="button" onClick={handleDeleteLastUserMessage}>
                Delete Last
              </button>
            </div>
          </div>

          {analysis ? (
            <section className="analysis-drawer">
              <div className="analysis-copy">
                <strong>Page Analysis</strong>
                <span>{analysis.cookieBannerClosed ? "Cookie banner closed" : "Cookie banner still visible"}</span>
              </div>
              <div className="analysis-summary">
                <p>{analysis.layoutDescription}</p>
                <div className="analysis-tags">
                  {analysis.menuItems.slice(0, 6).map((item) => (
                    <span key={item} className="chip">
                      {item}
                    </span>
                  ))}
                </div>
              </div>
            </section>
          ) : null}

          <form className="composer" onSubmit={handleSubmit}>
            <div className="composer-shell">
              {replyToId ? (
                <div className="composer-banner">
                  <span>Replying</span>
                  <button type="button" onClick={() => setReplyToId(undefined)}>
                    Clear
                  </button>
                </div>
              ) : null}

              {editingMessageId ? (
                <div className="composer-banner">
                  <span>Editing</span>
                  <button type="button" onClick={() => setEditingMessageId(undefined)}>
                    Cancel
                  </button>
                </div>
              ) : null}

              {inputImage || inputFile ? (
                <div className="attachment-list">
                  {inputImage ? (
                    <div className="attachment-pill">
                      <div className="attachment-pill-copy">
                        <strong>Image</strong>
                        <span>{inputImageName}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setInputImage(undefined);
                          setInputImageName("");
                        }}
                      >
                        Remove
                      </button>
                    </div>
                  ) : null}

                  {inputFile ? (
                    <div className="attachment-pill">
                      <div className="attachment-pill-copy">
                        <strong>File</strong>
                        <span>{inputFile.name}</span>
                      </div>
                      <button type="button" onClick={() => setInputFile(undefined)}>
                        Remove
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div className="composer-main">
                <div className="composer-input-wrap">
                  <label className="sr-only" htmlFor="prompt-input">
                    Prompt
                  </label>
                  <textarea
                    id="prompt-input"
                    name="prompt"
                    ref={textareaRef}
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    placeholder="Message VibeCode…"
                    rows={1}
                    autoComplete="off"
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        handleSubmit();
                      }
                    }}
                  />
                  <div className="composer-toolbar-inline">
                    <div className="composer-tools-left">
                      {supportsVisionInput ? (
                        <label className={`attachment-select ${inputImage ? "active" : ""}`}>
                          <input
                            type="file"
                            name="reference-image"
                            accept="image/png,image/jpeg,image/webp"
                            onChange={handleFileChange}
                          />
                          <span>{inputImage ? "Image selected" : "Add image"}</span>
                        </label>
                      ) : null}

                      {supportsFileInput ? (
                        <label className={`attachment-select ${inputFile ? "active" : ""}`}>
                          <input
                            type="file"
                            name="context-file"
                            accept=".txt,.md,.json,.js,.jsx,.ts,.tsx,.css,.html,.py,.java,.c,.cpp,.cs,.php,.rb,.go,.rs,.sql,.xml,.yaml,.yml,.pdf,text/plain,text/markdown,application/json,application/pdf"
                            onChange={handleDocumentChange}
                          />
                          <span>{inputFile ? "File selected" : "Add file"}</span>
                        </label>
                      ) : null}
                    </div>

                    <div className="composer-tools-right">
                      <span className="composer-status-text">
                        {streaming ? "Streaming enabled" : "Streaming disabled"}
                      </span>
                      <button className="primary-button send-button" type="submit" disabled={loading}>
                        {loading ? "Working…" : editingMessageId ? "Save" : "Send"}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </form>

        </section>
      </main>
    </div>
  );
}
