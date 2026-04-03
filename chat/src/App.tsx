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

// Serialized message for localStorage (no base64/File)
interface SerializedMessage {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  thinking?: string;
  thinkingDuration?: string;
  attachmentNames?: string[];
}

interface Conversation {
  id: string;
  title: string;
  messages: SerializedMessage[];
  createdAt: number;
  updatedAt: number;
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
  analyze: '\u{1F52C}', generate: '\u{2728}', bugfix: '\u{1F41B}', review: '\u{1F4AB}',
  refactor: '\u{1F504}', document: '\u{1F4D3}', test: '\u{1F9EA}', security: '\u{1F6E1}\uFE0F',
  performance: '\u{26A1}', architecture: '\u{1F3D7}\uFE0F', translate: '\u{1F310}', explain: '\u{1F4A1}',
  commit: '\u{1F4C8}', pr: '\u{1F381}', config: '\u{1F527}',
};

const SUGGESTION_KEYS = [
  { icon: '\u{1F31F}', titleKey: 'suggest.explain.title', descKey: 'suggest.explain.desc' },
  { icon: '\u{1F4BB}', titleKey: 'suggest.code.title', descKey: 'suggest.code.desc' },
  { icon: '\u{1F50D}', titleKey: 'suggest.debug.title', descKey: 'suggest.debug.desc' },
  { icon: '\u{1F4D0}', titleKey: 'suggest.arch.title', descKey: 'suggest.arch.desc' },
];

const MAX_IMAGE_DIM = 1568;
const JPEG_QUALITY = 0.7;
const MAX_HISTORY = 50;

// ============================================================
// History persistence
// ============================================================
const HISTORY_KEY = 'chat-history';

function loadConversations(): Conversation[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

function saveConversations(convs: Conversation[]) {
  try {
    // Keep only last N conversations
    const trimmed = convs.slice(0, MAX_HISTORY);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(trimmed));
  } catch (e) {
    // localStorage quota exceeded - remove oldest conversations
    console.warn('History save failed, trimming old conversations');
    try {
      const trimmed = convs.slice(0, 10);
      localStorage.setItem(HISTORY_KEY, JSON.stringify(trimmed));
    } catch {
      // Give up
    }
  }
}

function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function serializeMessages(msgs: ChatMessage[]): SerializedMessage[] {
  return msgs.map(m => ({
    id: m.id,
    role: m.role,
    content: m.content,
    thinking: m.thinking,
    thinkingDuration: m.thinkingDuration,
    attachmentNames: m.attachments?.map(a => a.name),
  }));
}

function deserializeMessages(msgs: SerializedMessage[]): ChatMessage[] {
  return msgs.map(m => ({
    id: m.id,
    role: m.role,
    content: m.content,
    thinking: m.thinking,
    thinkingDuration: m.thinkingDuration,
    thinkingCollapsed: !!m.thinking,
  }));
}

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
  html = html.replace(/^### (.+)$/gm, '<h4 style="margin:12px 0 6px;font-size:14px;font-weight:700;color:var(--text-primary)">$1</h4>');
  html = html.replace(/^## (.+)$/gm, '<h3 style="margin:14px 0 8px;font-size:16px;font-weight:700;color:var(--text-primary)">$1</h3>');
  html = html.replace(/^# (.+)$/gm, '<h2 style="margin:16px 0 8px;font-size:18px;font-weight:700;color:var(--text-primary)">$1</h2>');
  html = html.replace(/^&gt; (.+)$/gm, '<blockquote style="border-left:3px solid var(--accent-light);padding-left:12px;color:var(--text-secondary);margin:8px 0">$1</blockquote>');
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

function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsText(file);
  });
}

// Compress image: resize to max dimension and convert to JPEG
function compressImage(file: File): Promise<{ dataUrl: string; base64: string }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(url);

      let { width, height } = img;
      if (width > MAX_IMAGE_DIM || height > MAX_IMAGE_DIM) {
        const ratio = Math.min(MAX_IMAGE_DIM / width, MAX_IMAGE_DIM / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0, width, height);

      const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
      const base64 = dataUrl.split(',')[1];

      // Check size (base64 string length * 0.75 ≈ actual bytes)
      const sizeBytes = base64.length * 0.75;
      if (sizeBytes > 4 * 1024 * 1024) {
        // Try lower quality
        const dataUrl2 = canvas.toDataURL('image/jpeg', 0.4);
        const base64_2 = dataUrl2.split(',')[1];
        const sizeBytes2 = base64_2.length * 0.75;
        if (sizeBytes2 > 4 * 1024 * 1024) {
          reject(new Error('Image too large after compression'));
          return;
        }
        resolve({ dataUrl: dataUrl2, base64: base64_2 });
        return;
      }

      resolve({ dataUrl, base64 });
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to load image'));
    };

    img.src = url;
  });
}

// ============================================================
// Date formatting
// ============================================================
function getRelativeDate(timestamp: number, t: (key: string) => string): string {
  const now = new Date();
  const date = new Date(timestamp);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today.getTime() - 86400000);
  const dateDay = new Date(date.getFullYear(), date.getMonth(), date.getDate());

  if (dateDay.getTime() === today.getTime()) return t('history.today');
  if (dateDay.getTime() === yesterday.getTime()) return t('history.yesterday');
  return t('history.older');
}

function formatTime(timestamp: number): string {
  const d = new Date(timestamp);
  const hh = d.getHours().toString().padStart(2, '0');
  const mm = d.getMinutes().toString().padStart(2, '0');
  return `${hh}:${mm}`;
}

// ============================================================
// ChatApp Component
// ============================================================
function ChatApp() {
  const { t, lang, toggleLang } = useI18n();

  // Conversation state
  const [conversations, setConversations] = useState<Conversation[]>(() => loadConversations());
  const [currentConvId, setCurrentConvId] = useState<string | null>(null);

  // Chat state
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [showSkills, setShowSkills] = useState(false);
  const [skillsFilter, setSkillsFilter] = useState('');
  const [showSidebar, setShowSidebar] = useState(false);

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

  // ---- Auto-save conversation when messages change ----
  const saveCurrentConversation = useCallback((msgs: ChatMessage[], convId: string | null) => {
    if (msgs.length === 0 || !convId) return;

    const completedMsgs = msgs.filter(m => !m.isStreaming);
    if (completedMsgs.length === 0) return;

    const title = msgs.find(m => m.role === 'user')?.content.slice(0, 50) || t('history.untitled');

    setConversations(prev => {
      const existing = prev.findIndex(c => c.id === convId);
      const conv: Conversation = {
        id: convId,
        title,
        messages: serializeMessages(completedMsgs),
        createdAt: existing >= 0 ? prev[existing].createdAt : Date.now(),
        updatedAt: Date.now(),
      };

      let next: Conversation[];
      if (existing >= 0) {
        next = [...prev];
        next[existing] = conv;
      } else {
        next = [conv, ...prev];
      }

      // Sort by updatedAt descending
      next.sort((a, b) => b.updatedAt - a.updatedAt);
      saveConversations(next);
      return next;
    });
  }, [t]);

  // Debounced save
  useEffect(() => {
    if (messages.length === 0 || !currentConvId) return;
    const timer = setTimeout(() => {
      saveCurrentConversation(messages, currentConvId);
    }, 500);
    return () => clearTimeout(timer);
  }, [messages, currentConvId, saveCurrentConversation]);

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
      try {
        const { dataUrl, base64 } = await compressImage(file);
        attach.preview = dataUrl;
        attach.base64 = base64;
        // Update type to jpeg since we compress to JPEG
        attach.type = 'image/jpeg';
      } catch (e) {
        // Fallback: try reading as-is
        console.warn('Image compression failed, trying raw read:', e);
        try {
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.onerror = reject;
            reader.readAsDataURL(file);
          });
          attach.preview = dataUrl;
          attach.base64 = dataUrl.split(',')[1];
        } catch {
          // Can't process this image
          attach.textContent = `[Image: ${file.name} - could not process]`;
        }
      }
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

    for (const att of attachList) {
      if (att.base64 && att.preview) {
        parts.push({
          type: 'image',
          source: { type: 'base64', media_type: att.type, data: att.base64 },
        });
      }
    }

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

  // ---- Conversation actions ----
  const startNewChat = useCallback(() => {
    // Save current conversation first
    if (messages.length > 0 && currentConvId) {
      saveCurrentConversation(messages, currentConvId);
    }
    setMessages([]);
    setAttachments([]);
    setCurrentConvId(null);
    setInputValue('');
    setShowSkills(false);
  }, [messages, currentConvId, saveCurrentConversation]);

  const loadConversation = useCallback((convId: string) => {
    const conv = conversations.find(c => c.id === convId);
    if (!conv) return;

    // Save current first
    if (messages.length > 0 && currentConvId) {
      saveCurrentConversation(messages, currentConvId);
    }

    const loaded = deserializeMessages(conv.messages);
    setMessages(loaded);
    setCurrentConvId(convId);
    setAttachments([]);
    setInputValue('');
    setShowSidebar(false);

    // Ensure nextIdRef is higher than any loaded message id
    const maxId = Math.max(...loaded.map(m => m.id), 0);
    nextIdRef.current = maxId + 1;
  }, [conversations, messages, currentConvId, saveCurrentConversation]);

  const deleteConversation = useCallback((convId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setConversations(prev => {
      const next = prev.filter(c => c.id !== convId);
      saveConversations(next);
      return next;
    });
    if (currentConvId === convId) {
      setMessages([]);
      setCurrentConvId(null);
    }
  }, [currentConvId]);

  const stopGeneration = useCallback(() => {
    if (abortControllerRef.current) abortControllerRef.current.abort();
    setIsGenerating(false);
    abortControllerRef.current = null;
  }, []);

  // ---- Send message ----
  const sendMessage = useCallback(async (overrideText?: string) => {
    const content = (overrideText ?? inputValue).trim();
    if ((!content && attachments.length === 0) || isGenerating) return;

    setInputValue('');
    setShowSkills(false);
    setSkillsFilter('');
    if (textareaRef.current) textareaRef.current.style.height = 'auto';

    const currentAttachments = [...attachments];
    setAttachments([]);

    // Create new conversation if needed
    let convId = currentConvId;
    if (!convId) {
      convId = generateId();
      setCurrentConvId(convId);
    }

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
        let errorMsg = errText;
        try {
          const errJson = JSON.parse(errText);
          errorMsg = errJson.hint || errJson.error || errText;
        } catch { /* use raw text */ }
        updateAssistant({ error: t('error.api', { error: errorMsg }), isStreaming: false });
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
  }, [inputValue, isGenerating, attachments, buildMessageContent, currentConvId, t]);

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

  // Group conversations by date
  const groupedConversations = (() => {
    const groups: { label: string; items: Conversation[] }[] = [];
    const groupMap = new Map<string, Conversation[]>();

    for (const conv of conversations) {
      const label = getRelativeDate(conv.updatedAt, t);
      if (!groupMap.has(label)) groupMap.set(label, []);
      groupMap.get(label)!.push(conv);
    }

    for (const [label, items] of groupMap) {
      groups.push({ label, items });
    }

    return groups;
  })();

  return (
    <div className="app-layout">
      {/* Sidebar */}
      <aside className={`sidebar ${showSidebar ? 'open' : ''}`}>
        <div className="sidebar-header">
          <h3 className="sidebar-title">{t('history.title')}</h3>
          <div className="sidebar-header-actions">
            <button className="sidebar-new-btn" onClick={startNewChat}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                <line x1="12" y1="5" x2="12" y2="19"></line>
                <line x1="5" y1="12" x2="19" y2="12"></line>
              </svg>
              {t('history.new')}
            </button>
            <button className="sidebar-close-btn" onClick={() => setShowSidebar(false)}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="15 18 9 12 15 6"></polyline>
              </svg>
            </button>
          </div>
        </div>

        <div className="sidebar-list">
          {conversations.length === 0 ? (
            <div className="sidebar-empty">{t('history.empty')}</div>
          ) : (
            groupedConversations.map(group => (
              <div key={group.label}>
                <div className="sidebar-group-label">{group.label}</div>
                {group.items.map(conv => (
                  <div
                    key={conv.id}
                    className={`sidebar-item ${conv.id === currentConvId ? 'active' : ''}`}
                    onClick={() => loadConversation(conv.id)}
                  >
                    <div className="sidebar-item-content">
                      <div className="sidebar-item-title">{conv.title}</div>
                      <div className="sidebar-item-time">{formatTime(conv.updatedAt)}</div>
                    </div>
                    <button
                      className="sidebar-item-delete"
                      onClick={(e) => deleteConversation(conv.id, e)}
                      title={t('history.delete')}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="3 6 5 6 21 6"></polyline>
                        <path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"></path>
                      </svg>
                    </button>
                  </div>
                ))}
              </div>
            ))
          )}
        </div>
      </aside>

      {/* Sidebar overlay for mobile */}
      {showSidebar && <div className="sidebar-overlay" onClick={() => setShowSidebar(false)} />}

      {/* Main Area */}
      <div className="main-area"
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
            <button className="header-btn sidebar-toggle" onClick={() => setShowSidebar(!showSidebar)}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="3" y1="6" x2="21" y2="6"></line>
                <line x1="3" y1="12" x2="21" y2="12"></line>
                <line x1="3" y1="18" x2="21" y2="18"></line>
              </svg>
            </button>
            <div className="header-logo">{'\u{1F916}'}</div>
            <div>
              <div className="header-title">{t('header.title')}</div>
              <div className="header-subtitle">{t('header.subtitle')}</div>
            </div>
          </div>
          <div className="header-actions">
            <button className="header-btn lang-btn" onClick={toggleLang}>
              {t('lang.toggle')}
            </button>
            <button className="header-btn" onClick={startNewChat}>
              {'\u2795'} {t('header.newChat')}
            </button>
          </div>
        </header>

        {/* Chat Area */}
        <div className="chat-area" ref={chatAreaRef}>
          {showWelcome ? (
            <div className="welcome">
              <div className="welcome-icon">{'\u{1F916}'}</div>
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
                  {msg.role === 'user' ? '\u{1F464}' : '\u{1F916}'}
                </div>
                <div className="message-content">
                  <div className="message-name">{msg.role === 'user' ? (lang === 'zh' ? '\u4F60' : 'You') : 'AI Agent'}</div>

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

                  {msg.role === 'assistant' && !msg.isStreaming && msg.content && (
                    <div className="message-actions always-visible">
                      <button className="msg-action-btn" onClick={() => copyMessage(msg.id, msg.content)}>
                        {copiedId === msg.id ? '\u2705 ' + t('action.copied') : '\u{1F4CB} ' + t('action.copy')}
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
