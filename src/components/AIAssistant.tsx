import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Check,
  Copy,
  FilePlus2,
  ImagePlus,
  Loader2,
  PlusSquare,
  RotateCcw,
  Send,
  Square,
  X,
} from 'lucide-react';
import { MathRichText } from '../lib/mathRenderer';
import { parseJsonResponse } from '../lib/safeApi';

export interface AssistantChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  imagePreviewUrl?: string;
}

export interface ActiveSlideContextInfo {
  deckTitle: string;
  slideNumber: number;
  slideTitle: string;
  slideContent: string;
}

interface AIAssistantProps {
  isInEditor: boolean;
  activeSlideContext: ActiveSlideContextInfo | null;
  onInsertIntoActiveSlide?: (text: string) => void;
  onCreateSlideFromAnswer?: (text: string) => void;
}

function readCompactImageDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
    reader.onload = () => {
      const rawUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        const maxDim = 1200;
        let { width, height } = img;
        if (width <= maxDim && height <= maxDim && file.size <= 500 * 1024) {
          resolve(rawUrl);
          return;
        }
        const ratio = Math.min(1, maxDim / Math.max(width, height));
        width = Math.max(1, Math.round(width * ratio));
        height = Math.max(1, Math.round(height * ratio));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawUrl);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => resolve(rawUrl);
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

export const AIAssistant: React.FC<AIAssistantProps> = ({
  isInEditor,
  activeSlideContext,
  onInsertIntoActiveSlide,
  onCreateSlideFromAnswer,
}) => {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<AssistantChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [attachedImage, setAttachedImage] = useState<string>('');
  const [includeSlideContext, setIncludeSlideContext] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [insertedId, setInsertedId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending, open]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const handleStop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setSending(false);
  };

  const handleAttachPhoto = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(file.type.toLowerCase())) {
      setError('Please select a PNG, JPEG, or WebP photo.');
      return;
    }
    setError(null);
    try {
      const compact = await readCompactImageDataUrl(file);
      setAttachedImage(compact);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to attach image.');
    }
  };

  const handleSend = async (customPrompt?: string) => {
    const text = (customPrompt ?? input).trim();
    if ((!text && !attachedImage) || sending) return;

    const imageSnapshot = attachedImage;
    const userMsg: AssistantChatMessage = {
      id: `msg_${Date.now().toString(36)}_u`,
      role: 'user',
      text: text || 'Solve and explain the math problem in this photo.',
      imagePreviewUrl: imageSnapshot || undefined,
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    if (!customPrompt) setInput('');
    setAttachedImage('');
    setError(null);
    setSending(true);

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          message: userMsg.text,
          history: messages.slice(-8).map((m) => ({ role: m.role, text: m.text })),
          imageDataUrl: imageSnapshot || undefined,
          slideContext:
            isInEditor && includeSlideContext && activeSlideContext
              ? {
                  deckTitle: activeSlideContext.deckTitle,
                  slideTitle: activeSlideContext.slideTitle,
                  slideContent: activeSlideContext.slideContent,
                }
              : undefined,
        }),
      });

      const payload = await parseJsonResponse<{
        reply?: string;
        model?: string;
        error?: string;
      }>(res);

      if (!res.ok) {
        throw new Error(payload.error || 'AI Assistant could not respond right now.');
      }

      const replyText = (payload.reply || '').trim();
      if (!replyText) {
        throw new Error('Empty response received from AI Assistant.');
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `msg_${Date.now().toString(36)}_a`,
          role: 'assistant',
          text: replyText,
        },
      ]);
    } catch (err) {
      if ((err instanceof DOMException || err instanceof Error) && err.name === 'AbortError') {
        return;
      }
      setError(err instanceof Error ? err.message : 'Could not reach AI Assistant.');
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setSending(false);
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const starterPrompts = isInEditor
    ? [
        'Solve the problem on my active slide step-by-step in Bengali & English',
        'Create 2 HSC practice problems with LaTeX solutions on this topic',
        'এই অঙ্কটি সহজ ভাষায় ধাপে ধাপে বুঝিয়ে দাও',
      ]
    : [
        'এই অঙ্কটি ধাপে ধাপে বাংলায় বুঝিয়ে দাও',
        'Write 3 HSC Calculus integral problems in clean LaTeX',
        'Explain De Moivre’s Theorem with an example slide',
      ];

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open Free AI Math Assistant"
        className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 px-4 py-3 bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white text-xs font-semibold rounded-xl shadow-lg transition-colors whitespace-nowrap cursor-pointer"
      >
        <Bot className="w-4 h-4" />
        <span>AI Assistant</span>
      </button>
    );
  }

  return (
    <section
      aria-label="AI Math & Slide Assistant"
      className="fixed bottom-4 right-4 z-50 w-[calc(100vw-2rem)] sm:w-[440px] h-[min(640px,calc(100vh-5rem))] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
    >
      {/* Drawer Header */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-indigo-700 dark:bg-indigo-600 text-white flex items-center justify-center shrink-0">
            <Bot className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate font-display">
              AI Math &amp; Slide Assistant
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              Free Gemini · বাংলা, English &amp; KaTeX Math
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                handleStop();
                setMessages([]);
                setError(null);
              }}
              title="Clear chat"
              aria-label="Clear conversation"
              className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setOpen(false)}
            title="Minimize assistant"
            aria-label="Close AI Assistant"
            className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Optional Active Slide Context Bar */}
      {isInEditor && activeSlideContext && (
        <div className="px-4 py-2 border-b border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-2 text-xs shrink-0">
          <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer select-none min-w-0">
            <input
              type="checkbox"
              checked={includeSlideContext}
              onChange={(e) => setIncludeSlideContext(e.target.checked)}
              className="accent-indigo-700 dark:accent-indigo-500 rounded"
            />
            <span className="truncate font-medium tabular-nums">
              Use Slide {activeSlideContext.slideNumber} context
            </span>
          </label>
          <span className="text-[11px] text-slate-400 dark:text-slate-500 truncate max-w-[160px]">
            {activeSlideContext.slideTitle}
          </span>
        </div>
      )}

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto thin-scroll p-4 space-y-3.5 bg-slate-50/50 dark:bg-slate-950/40">
        {messages.length === 0 ? (
          <div className="space-y-4 py-2">
            <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              যেকোনো গণিত বা বিজ্ঞানের প্রশ্ন বাংলা বা ইংরেজিতে জিজ্ঞেস করুন, অথবা অঙ্কের ছবি অ্যাটাচ করুন।
              উত্তরগুলো সরাসরি স্লাইডে যুক্ত করতে পারবেন।
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Try asking:
              </p>
              <div className="space-y-1.5">
                {starterPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void handleSend(prompt)}
                    className="w-full text-left px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-400 dark:hover:border-indigo-600 hover:bg-indigo-50/40 dark:hover:bg-indigo-950/30 rounded-xl transition-colors cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const isUser = msg.role === 'user';
            return (
              <div key={msg.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                <div
                  className={`max-w-[92%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                    isUser
                      ? 'bg-indigo-700 dark:bg-indigo-600 text-white'
                      : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100'
                  }`}
                >
                  {msg.imagePreviewUrl && (
                    <img
                      src={msg.imagePreviewUrl}
                      alt="Attached math problem"
                      className="max-h-36 rounded-lg mb-2 border border-white/20 object-contain bg-white"
                    />
                  )}
                  {isUser ? (
                    <div className="whitespace-pre-wrap">{msg.text}</div>
                  ) : (
                    <div className="text-[13px] leading-relaxed">
                      <MathRichText content={msg.text} mode="mixed" />
                    </div>
                  )}
                </div>

                {!isUser && (
                  <div className="mt-1.5 flex items-center flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleCopy(msg.id, msg.text)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {copiedId === msg.id ? (
                        <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                    </button>

                    {isInEditor && onInsertIntoActiveSlide && (
                      <button
                        type="button"
                        onClick={() => {
                          onInsertIntoActiveSlide(msg.text);
                          setInsertedId(`blk_${msg.id}`);
                          window.setTimeout(() => setInsertedId(null), 1800);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-900 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        {insertedId === `blk_${msg.id}` ? (
                          <Check className="w-3 h-3" />
                        ) : (
                          <PlusSquare className="w-3 h-3" />
                        )}
                        <span>{insertedId === `blk_${msg.id}` ? 'Added' : 'Add to Slide'}</span>
                      </button>
                    )}

                    {isInEditor && onCreateSlideFromAnswer && (
                      <button
                        type="button"
                        onClick={() => {
                          onCreateSlideFromAnswer(msg.text);
                          setInsertedId(`sld_${msg.id}`);
                          window.setTimeout(() => setInsertedId(null), 1800);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-900 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        {insertedId === `sld_${msg.id}` ? (
                          <Check className="w-3 h-3" />
                        ) : (
                          <FilePlus2 className="w-3 h-3" />
                        )}
                        <span>{insertedId === `sld_${msg.id}` ? 'Created' : '+ New Slide'}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}

        {sending && (
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-700 dark:text-indigo-400" />
            <span>Thinking with Gemini...</span>
          </div>
        )}

        {error && (
          <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <div ref={scrollEndRef} />
      </div>

      {/* Composer */}
      <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2 shrink-0">
        {attachedImage && (
          <div className="flex items-center justify-between gap-2 p-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl">
            <div className="flex items-center gap-2 min-w-0">
              <img
                src={attachedImage}
                alt="Attached preview"
                className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
              />
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300 truncate">
                Problem photo attached
              </span>
            </div>
            <button
              type="button"
              onClick={() => setAttachedImage('')}
              aria-label="Remove attached photo"
              className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className="flex items-end gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              void handleAttachPhoto(e.target.files);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={sending}
            title="Attach math photo"
            aria-label="Attach math problem photo"
            className="p-2.5 text-slate-600 dark:text-slate-300 hover:text-indigo-700 dark:hover:text-indigo-400 bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded-xl transition-colors shrink-0 cursor-pointer disabled:opacity-50"
          >
            <ImagePlus className="w-4 h-4" />
          </button>

          <textarea
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
            placeholder="প্রশ্ন লিখুন (বাংলা / English / LaTeX)..."
            className="flex-1 px-3 py-2 text-xs sm:text-sm bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600 dark:focus:ring-indigo-500 resize-none max-h-28"
          />

          {sending ? (
            <button
              type="button"
              onClick={handleStop}
              title="Stop response"
              aria-label="Cancel AI response"
              className="p-2.5 bg-red-600 hover:bg-red-700 text-white rounded-xl transition-colors shrink-0 cursor-pointer"
            >
              <Square className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleSend()}
              disabled={!input.trim() && !attachedImage}
              title="Send message"
              aria-label="Send message to AI Assistant"
              className="p-2.5 bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 text-white rounded-xl transition-colors shrink-0 cursor-pointer disabled:cursor-not-allowed"
            >
              <Send className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </section>
  );
};
