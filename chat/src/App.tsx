import { useState, useRef, useEffect, useCallback } from 'react';
import { I18nProvider, useI18n } from './i18n';
import './App.css';

// ============================================================
// Types
// ============================================================
interface Attachment {
  id: number;
  file: File;
  name: string;
  type: string;
  size: number;
  preview?: string;
  base64?: string;
  textContent?: string;
}

interface ChatMessage {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  thinking?: string;
  thinkingDuration?: string;
  thinkingCollapsed?: boolean;
  isStreaming?: boolean;
  error?: string;
  attachments?: Attachment[];
}

// ============================================================
// Constants
// ============================================================
const SKILLS = [
  'analyze', 'generate', 'bugfix', 'review', 'refactor',
  'document', 'test', 'security', 'performance', 'architecture',
  'translate', 'explain', 'commit', 'pr', 'config',
] as const;

const SKILL_ICONS: Record<string, string> = {
  analyze: '\u{1F50D}', generate: '\u2728', bugfix: '\u{1F41B}', review: '\u{1F440}',
  refactor: '\u267B\uFE0F', document: '\u{1F4DD}', test: '\u{1F9EA}', security: '\u{1F512}',
  performance: '\u26A1', architecture: '\u{1F3D7}\uFE0F', translate: '\u{1F310}', explain: '\u{1F4A1}',
  commit: '\u{1F4C7}', pr: '\u{1F504}', config: '\u2699\uFE0F',
};

const SUGGESTION_KEYS = [
  { icon: '\u{1F4A1}', titleKey: 'suggest.explain.title', descKey: 'suggest.explain.desc' },
  { icon: '\u{1F9D1}\u200D\u{1F4BB}', titleKey: 'suggest.code.title', descKey: 'suggest.code.desc' },
  { icon: '\u{1F50D}', titleKey: 'suggest.debug.title', descKey: 'suggest.debug.desc' },
  { icon: '\u{1F4D0}', titleKey: 'suggest.arch.title', descKey: 'suggest.arch.desc' },
];

// ============================================================
// Markdown renderer
// ============================================================
function renderMarkdown(text: string): string {
  let html = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');

  html = html.replace(/```(\w*)\n?([\s\S]*?)```/g, (_, lang, code) =>
    `<pre><code class="lang-${lang}">${code.trim()}</code></pre>`);
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/\*(.+?)\*/g, '<em>$1</em>');
  html = html.replace(/^### (.+)$/gm, '<h4 style="margin:12px 0 6px;font-size:14px;font-weight:600">$1</h4>');
  html = html.replace(/^## (.+)$/gm, '<h3 style="margin:14px 0 8px;font-size:16px;font-weight:600">$1</h3>');
  html = html.replace(/^# (.+)$/gm, '<h2 style="margin:16px 0 8px;font-size:18px;font-weight:600">$1</h2>');
  html = html.replace(/^&gt; (.+)$/gm, '<blockquote style="border-left:3px solid var(--accent);padding-left:12px;color:var(--text-secondary);margin:8px 0">$1</blockquote>');
  html = html.replace(/^- (.+)$/gm, '<li style="margin-left:16px;list-style:disc">$1</li>');
  html = html.replace(/^\d+\. (.+)$/gm, '<li style="margin-left:16px;list-style:decimal">$1</li>');
  html = html.replace(/\|(.+)\|/g, (match) => {
    const cells = match.split('|').filter(c => c.trim());
    if (cells.every(c => /^[\s\-:]+$/.test(c))) return '';
    const tds = cells.map(c => `<td style="padding:6px 12px;border:1px solid var(--border-color)">${c.trim()}</td>`).join('');
    return `<tr>${tds}</tr>`;
  });
  html = html.replace(/((<tr>.*<\/tr>\s*)+)/g, '<table style="border-collapse:collapse;margin:8px 0;font-size:13px">$1</table>');
  html = html.replace(/\n\n/g, '<br><br>');
  html = html.replace(/\n/g, '<br>');
  return html;
}

// ============================================================
// File utilities
// ============================================================
function isImageFile(file: File): boolean {
  return file.type.startsWith('image/');
}

function isTextFile(file: File): boolean {
  return file.type.startsWith('text/') ||
    /\.(txt|md|json|js|ts|tsx|jsx|css|html|xml|yaml|yml|py|java|c|cpp|h|go|rs|rb|php|sql|sh|bash|zsh|log|csv|toml|ini|cfg|conf|env|dockerfile|makefile)$/i.test(file.name);
}

function readFileAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsText(file);
  });
}

// ============================================================
// ChatApp Component
// ============================================================
function ChatApp() {
  const { t, toggleLang } = useI18n();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [showSkills, setShowSkills] = useState(false);
  const [skillsFilter, setSkillsFilter] = useState('');

  const abortControllerRef = useRef<AbortController | null>(null);
  const chatAreaRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const nextIdRef = useRef(0);
  const nextAttachIdRef = useRef(0);
  const messagesRef = useRef<ChatMessage[]>(messages);
  messagesRef.current = messages;
  const dragCounterRef = useRef(0);

  // ---- Scroll ----
  const scrollToBottom = useCallback(() => {
    requestAnimationFrame(() => {
      if (chatAreaRef.current) {
        chatAreaRef.current.scrollTop = chatAreaRef.current.scrollHeight;
      }
    });
  }, []);

  useEffect(() => { scrollToBottom(); }, [messages, scrollToBottom]);

  // ---- Textarea auto-resize ----
  const autoResize = useCallback(() => {
    const ta = textareaRef.current;
    if (ta) {
      ta.style.height = 'auto';
      ta.style.height = Math.min(ta.scrollHeight, 150) + 'px';
    }
  }, []);

  // ---- File processing ----
  const processFile = useCallback(async (file: File): Promise<Attachment> => {
    const attach: Attachment = {
      id: nextAttachIdRef.current++,
      file, name: file.name, type: file.type, size: file.size,
    };
    if (isImageFile(file)) {
      const dataUrl = await readFileAsDataURL(file);
      attach.preview = dataUrl;
      attach.base64 = dataUrl.split(',')[1];
    } else if (isTextFile(file)) {
      attach.textContent = await readFileAsText(file);
    }
    return attach;
  }, []);

  const addFiles = useCallback(async (files: FileList | File[]) => {
    const newAttachments: Attachment[] = [];
    for (const file of Array.from(files)) {
      if (file.size > 20 * 1024 * 1024) continue;
      newAttachments.push(await processFile(file));
    }
    setAttachments(prev => [...prev, ...newAttachments]);
  }, [processFile]);

  const removeAttachment = useCallback((id: number) => {
    setAttachments(prev => prev.filter(a => a.id !== id));
  }, []);

  // ---- Drag & drop ----
  const handleDragEnter = useCallback((e: React.DragEvent) => {
    e.preventDefault(); e.stopPropagation();
    dragCounterRef.current++;
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault(); e.stopPropagation();
    dragCounterRef.current--;
    if (dragCounterRef.current === 0) setIsDragging(false);
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault(); e.stopPropagation();
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault(); e.stopPropagation();
    dragCounterRef.current = 0;
    setIsDragging(false);
    if (e.dataTransfer.files.length > 0) addFiles(e.dataTransfer.files);
  }, [addFiles]);

  // ---- Build multi-modal content ----
  const buildMessageContent = useCallback((text: string, attachList: Attachment[]) => {
    if (attachList.length === 0) return text;
    const parts: any[] = [];

    // Images first
    for (const att of attachList) {
      if (att.base64 && att.preview) {
        parts.push({
          type: 'image',
          source: { type: 'base64', media_type: att.type, data: att.base64 },
        });
      }
    }

    // Text content
    let textContent = text;
    for (const att of attachList) {
      if (att.textContent) {
        textContent += `\n\n--- File: ${att.name} ---\n${att.textContent}\n--- End of ${att.name} ---`;
      } else if (!att.base64) {
        textContent += `\n\n[Attached: ${att.name} (${att.type}, ${(att.size / 1024).toFixed(1)}KB)]`;
      }
    }
    if (textContent) {
      parts.push({ type: 'text', text: textContent });
    }
    return parts;
  }, []);

  // ---- Chat actions ----
  const clearChat = useCallback(() => {
    setMessages([]);
    setAttachments([]);
  }, []);

  const stopGeneration = useCallback(() => {
    if (abortControllerRef.current) abortControllerRef.current.abort();
    setIsGenerating(false);
    abortControllerRef.current = null;
  }, []);

  const sendMessage = useCallback(async (overrideText?: string) => {
    const content = (overrideText ?? inputValue).trim();
    if ((!content && attachments.length === 0) || isGenerating) return;

    setInputValue('');
    setShowSkills(false);
    setSkillsFilter('');
    if (textareaRef.current) textareaRef.current.style.height = 'auto';

    const currentAttachments = [...attachments];
    setAttachments([]);

    const userMsg: ChatMessage = {
      id: nextIdRef.current++, role: 'user', content, attachments: currentAttachments,
    };
    const assistantMsg: ChatMessage = {
      id: nextIdRef.current++, role: 'assistant', content: '', thinking: '', isStreaming: true,
    };

    const prevMessages = messagesRef.current;
    setMessages([...prevMessages, userMsg, assistantMsg]);
    setIsGenerating(true);

    const abortController = new AbortController();
    abortControllerRef.current = abortController;
    const assistantId = assistantMsg.id;
    let thinkingText = '';
    let responseText = '';
    let phase: 'idle' | 'thinking' | 'text' = 'idle';
    const startTime = Date.now();

    const updateAssistant = (updates: Partial<ChatMessage>) => {
      setMessages(prev => prev.map(m => m.id === assistantId ? { ...m, ...updates } : m));
    };

    try {
      const allMessages = [...prevMessages, userMsg].map(m => ({
        role: m.role,
        content: m.attachments && m.attachments.length > 0
          ? buildMessageContent(m.content, m.attachments)
          : m.content,
      }));

      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: allMessages }),
        signal: abortController.signal,
      });

      if (!res.ok) {
        const errText = await res.text();
        updateAssistant({ error: t('error.api', { error: errText }), isStreaming: false });
        setIsGenerating(false);
        abortControllerRef.current = null;
        return;
      }

      const reader = res.body!.getReader();
      const decoder = new TextDecoder();
      let sseBuffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        sseBuffer += decoder.decode(value, { stream: true });
        const lines = sseBuffer.split('\n');
        sseBuffer = lines.pop() || '';

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            const jsonStr = line.slice(6).trim();
            if (jsonStr === '[DONE]') continue;
            let event: any;
            try { event = JSON.parse(jsonStr); } catch { continue; }
            const { type } = event;

            if (type === 'content_block_start' && event.content_block?.type === 'thinking') {
              phase = 'thinking';
            }
            if (type === 'content_block_delta' && event.delta?.type === 'thinking_delta') {
              thinkingText += event.delta.thinking;
              updateAssistant({ thinking: thinkingText });
            }
            if (type === 'content_block_start' && event.content_block?.type === 'text') {
              if (phase === 'thinking') {
                const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
                updateAssistant({ thinkingDuration: elapsed + 's', thinkingCollapsed: true });
              }
              phase = 'text';
              updateAssistant({ content: '' });
            }
            if (type === 'content_block_delta' && event.delta?.type === 'text_delta') {
              responseText += event.delta.text;
              updateAssistant({ content: responseText });
            }
          }
        }
      }
    } catch (err: any) {
      if (err.name === 'AbortError') {
        if (responseText) {
          responseText += '\n\n*' + t('error.stopped') + '*';
          updateAssistant({ content: responseText });
        }
      } else {
        console.error('Stream error:', err);
        updateAssistant({ error: t('error.stream', { error: err.message }) });
      }
    }

    if (phase === 'thinking' && !responseText) {
      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
      updateAssistant({ thinkingDuration: elapsed + 's', thinkingCollapsed: true, content: '' });
    }
    if (phase === 'idle' && !thinkingText) {
      updateAssistant({ thinking: undefined });
    }

    updateAssistant({ isStreaming: false });
    setIsGenerating(false);
    abortControllerRef.current = null;
  }, [inputValue, isGenerating, attachments, buildMessageContent, t]);

  // ---- Input handlers ----
  const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
    if (e.key === '/' && !inputValue) {
      setShowSkills(true);
    }
    if (e.key === 'Escape') {
      setShowSkills(false);
    }
  }, [sendMessage, inputValue]);

  const handleInputChange = useCallback((e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInputValue(e.target.value);
    autoResize();
    if (!e.target.value.startsWith('/')) {
      setShowSkills(false);
    } else {
      setShowSkills(true);
      setSkillsFilter(e.target.value.slice(1).toLowerCase());
    }
  }, [autoResize]);

  // ---- Skills ----
  const selectSkill = useCallback((skillId: string) => {
    const prompt = t(`skill.${skillId}.prompt`);
    setInputValue(prompt);
    setShowSkills(false);
    setSkillsFilter('');
    textareaRef.current?.focus();
    autoResize();
  }, [t, autoResize]);

  const toggleThinking = useCallback((id: number) => {
    setMessages(prev => prev.map(m =>
      m.id === id ? { ...m, thinkingCollapsed: !m.thinkingCollapsed } : m
    ));
  }, []);

  const copyMessage = useCallback((id: number, text: string) => {
    navigator.clipboard.writeText(text).then(() => {
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1500);
    });
  }, []);

  const showWelcome = messages.length === 0;

  const filteredSkills = SKILLS.filter(s =>
    !skillsFilter ||
    t(`skill.${s}`).toLowerCase().includes(skillsFilter) ||
    t(`skill.${s}.desc`).toLowerCase().includes(skillsFilter)
  );

  return (
    <div className="app-container"
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}>

      {/* Drag overlay */}
      {isDragging && (
        <div className="dropzone-overlay">
          <div className="dropzone-content">
            <div className="dropzone-icon">{'\u{1F4CE}'}</div>
            <div className="dropzone-text">{t('dropzone.text')}</div>
          </div>
        </div>
      )}

      {/* Header */}
      <header className="header">
        <div className="header-left">
          <div className="header-logo">AI</div>
          <div>
            <div className="header-title">{t('header.title')}</div>
            <div className="header-subtitle">{t('header.subtitle')}</div>
          </div>
        </div>
        <div className="header-actions">
          <button className="header-btn lang-btn" onClick={toggleLang}>
            {t('lang.toggle')}
          </button>
          <button className="header-btn" onClick={clearChat}>{t('header.newChat')}</button>
        </div>
      </header>

      {/* Chat Area */}
      <div className="chat-area" ref={chatAreaRef}>
        {showWelcome ? (
          <div className="welcome">
            <div className="welcome-icon">AI</div>
            <h2>{t('welcome.title')}</h2>
            <p>{t('welcome.desc')}</p>
            <div className="welcome-suggestions">
              {SUGGESTION_KEYS.map((s, i) => (
                <div key={i} className="suggestion-card" onClick={() => sendMessage(t(s.descKey))}>
                  <div className="card-icon">{s.icon}</div>
                  <div className="card-title">{t(s.titleKey)}</div>
                  <div className="card-desc">{t(s.descKey)}</div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          messages.map(msg => (
            <div key={msg.id} className="message-row">
              <div className={`message-avatar ${msg.role === 'user' ? 'avatar-user' : 'avatar-assistant'}`}>
                {msg.role === 'user' ? 'U' : 'AI'}
              </div>
              <div className="message-content">
                <div className="message-name">{msg.role === 'user' ? 'You' : 'AI Agent'}</div>

                {/* User attachments in message */}
                {msg.role === 'user' && msg.attachments && msg.attachments.length > 0 && (
                  <div className="message-attachments">
                    {msg.attachments.map(att => (
                      <div key={att.id} className="message-attachment">
                        {att.preview ? (
                          <img src={att.preview} alt={att.name} className="attachment-thumb" />
                        ) : (
                          <span className="attachment-file-icon">{'\u{1F4C4}'}</span>
                        )}
                        <span className="attachment-name">{att.name}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Thinking block */}
                {msg.role === 'assistant' && msg.thinking !== undefined && (
                  <div className="thinking-block">
                    <div className="thinking-header" onClick={() => toggleThinking(msg.id)}>
                      <span className={`thinking-icon ${msg.thinkingCollapsed ? 'collapsed' : ''}`}>&#9660;</span>
                      <span className="thinking-label">
                        {msg.isStreaming && !msg.content
                          ? t('thinking.label')
                          : t('thinking.done', { time: msg.thinkingDuration || '...' })}
                      </span>
                      {msg.thinkingDuration && (
                        <span className="thinking-duration">{msg.thinkingDuration}</span>
                      )}
                    </div>
                    <div className={`thinking-body ${msg.thinkingCollapsed ? 'collapsed' : ''}`}>
                      {msg.thinking}
                    </div>
                  </div>
                )}

                {/* Message bubble */}
                <div className={`message-bubble ${msg.role === 'user' ? 'bubble-user' : 'bubble-assistant'}`}>
                  {msg.error ? (
                    <span style={{ color: 'var(--danger)' }}>{msg.error}</span>
                  ) : msg.role === 'user' ? (
                    msg.content
                  ) : msg.isStreaming && !msg.content ? (
                    <div className="typing-indicator">
                      <div className="dot"></div><div className="dot"></div><div className="dot"></div>
                    </div>
                  ) : msg.content ? (
                    <div dangerouslySetInnerHTML={{ __html: renderMarkdown(msg.content) }} />
                  ) : null}
                </div>

                {/* Actions */}
                {msg.role === 'assistant' && !msg.isStreaming && msg.content && (
                  <div className="message-actions always-visible">
                    <button className="msg-action-btn" onClick={() => copyMessage(msg.id, msg.content)}>
                      {copiedId === msg.id ? t('action.copied') : t('action.copy')}
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Stop Button */}
      {isGenerating && (
        <button className="stop-btn" onClick={stopGeneration}>
          <div className="stop-icon"></div>
          {t('input.stop')}
        </button>
      )}

      {/* Input Area */}
      <div className="input-area">
        <div className="input-wrapper">
          {/* Attachment previews */}
          {attachments.length > 0 && (
            <div className="attachment-previews">
              {attachments.map(att => (
                <div key={att.id} className="attachment-preview">
                  {att.preview ? (
                    <img src={att.preview} alt={att.name} className="preview-thumb" />
                  ) : (
                    <div className="preview-file">
                      <span className="preview-file-icon">{'\u{1F4C4}'}</span>
                      <span className="preview-file-name">{att.name}</span>
                    </div>
                  )}
                  <button className="preview-remove" onClick={() => removeAttachment(att.id)}>&times;</button>
                </div>
              ))}
            </div>
          )}

          {/* Skills panel */}
          {showSkills && (
            <div className="skills-panel">
              <div className="skills-header">{t('skill.title')}</div>
              <div className="skills-list">
                {filteredSkills.map(s => (
                  <div key={s} className="skill-item" onClick={() => selectSkill(s)}>
                    <span className="skill-icon">{SKILL_ICONS[s]}</span>
                    <div className="skill-info">
                      <div className="skill-name">{t(`skill.${s}`)}</div>
                      <div className="skill-desc">{t(`skill.${s}.desc`)}</div>
                    </div>
                  </div>
                ))}
                {filteredSkills.length === 0 && (
                  <div className="skill-empty">No matching skills</div>
                )}
              </div>
            </div>
          )}

          <div className="input-container">
            {/* File attach button */}
            <button className="attach-btn" onClick={() => fileInputRef.current?.click()} title="Attach file">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21.44 11.05l-9.19 9.19a6 6 0 01-8.49-8.49l9.19-9.19a4 4 0 015.66 5.66l-9.2 9.19a2 2 0 01-2.83-2.83l8.49-8.48" />
              </svg>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*,.txt,.md,.json,.js,.ts,.tsx,.jsx,.css,.html,.xml,.yaml,.yml,.py,.java,.c,.cpp,.h,.go,.rs,.rb,.php,.sql,.sh,.log,.csv,.toml,.ini,.cfg,.conf,.env"
              style={{ display: 'none' }}
              onChange={e => { if (e.target.files) addFiles(e.target.files); e.target.value = ''; }}
            />
            <textarea
              ref={textareaRef}
              value={inputValue}
              onChange={handleInputChange}
              onKeyDown={handleKeyDown}
              placeholder={t('input.placeholder')}
              rows={1}
            />
            <button
              className="send-btn"
              onClick={() => sendMessage()}
              disabled={isGenerating || (!inputValue.trim() && attachments.length === 0)}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="22" y1="2" x2="11" y2="13"></line>
                <polygon points="22 2 15 22 11 13 2 9 22 2"></polygon>
              </svg>
            </button>
          </div>
          <div className="input-hint">{t('input.hint')}</div>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// Root App with I18n
// ============================================================
export default function App() {
  return (
    <I18nProvider>
      <ChatApp />
    </I18nProvider>
  );
}
