import { createContext, useContext, useState, useCallback, ReactNode, useMemo } from 'react';

export type Lang = 'en' | 'zh';

const en: Record<string, string> = {
  'header.title': 'AI Agent',
  'header.subtitle': 'Claude-Powered Assistant',
  'header.newChat': 'New Chat',
  'welcome.title': 'How can I help you today?',
  'welcome.desc': "I'm an AI assistant with deep thinking capabilities. Ask me anything.",
  'input.placeholder': 'Type your message... (type / for skills)',
  'input.hint': 'Press Enter to send, Shift+Enter for new line',
  'input.stop': 'Stop generating',
  'thinking.label': 'Thinking...',
  'thinking.done': 'Thought for {time}',
  'action.copy': 'Copy',
  'action.copied': 'Copied!',
  'dropzone.text': 'Drop files here to attach',
  'suggest.explain.title': 'Explain a concept',
  'suggest.explain.desc': 'Help me understand how async/await works in JavaScript',
  'suggest.code.title': 'Write code',
  'suggest.code.desc': 'Build a REST API with authentication using Node.js',
  'suggest.debug.title': 'Debug an issue',
  'suggest.debug.desc': 'My React component keeps re-rendering, how to fix it?',
  'suggest.arch.title': 'Design architecture',
  'suggest.arch.desc': 'Design a microservices architecture for an e-commerce system',
  'skill.title': 'Skills',
  'skill.analyze': 'Code Analysis',
  'skill.analyze.desc': 'Analyze code quality and structure',
  'skill.analyze.prompt': 'Please analyze the following code for quality, patterns, and potential issues:\n\n',
  'skill.generate': 'Code Generation',
  'skill.generate.desc': 'Generate code from requirements',
  'skill.generate.prompt': 'Please generate code based on the following requirements:\n\n',
  'skill.bugfix': 'Bug Fix',
  'skill.bugfix.desc': 'Identify and fix bugs',
  'skill.bugfix.prompt': 'Please help me identify and fix bugs in the following code:\n\n',
  'skill.review': 'Code Review',
  'skill.review.desc': 'Review for best practices',
  'skill.review.prompt': 'Please review the following code for best practices and suggest improvements:\n\n',
  'skill.refactor': 'Refactor',
  'skill.refactor.desc': 'Suggest refactoring improvements',
  'skill.refactor.prompt': 'Please suggest refactoring improvements for the following code:\n\n',
  'skill.document': 'Documentation',
  'skill.document.desc': 'Generate documentation',
  'skill.document.prompt': 'Please generate documentation for the following code:\n\n',
  'skill.test': 'Testing',
  'skill.test.desc': 'Generate test cases',
  'skill.test.prompt': 'Please generate comprehensive test cases for the following code:\n\n',
  'skill.security': 'Security Audit',
  'skill.security.desc': 'Check for security issues',
  'skill.security.prompt': 'Please perform a security audit on the following code:\n\n',
  'skill.performance': 'Performance',
  'skill.performance.desc': 'Optimize performance',
  'skill.performance.prompt': 'Please analyze and optimize the performance of the following code:\n\n',
  'skill.architecture': 'Architecture',
  'skill.architecture.desc': 'Design system architecture',
  'skill.architecture.prompt': 'Please design a system architecture based on the following requirements:\n\n',
  'skill.translate': 'Code Translation',
  'skill.translate.desc': 'Translate code between languages',
  'skill.translate.prompt': 'Please translate the following code to the specified language:\n\n',
  'skill.explain': 'Explain Code',
  'skill.explain.desc': 'Explain how code works',
  'skill.explain.prompt': 'Please explain how the following code works in detail:\n\n',
  'skill.commit': 'Git Commit',
  'skill.commit.desc': 'Generate commit message',
  'skill.commit.prompt': 'Please analyze the following changes and generate a git commit message:\n\n',
  'skill.pr': 'PR Review',
  'skill.pr.desc': 'Review pull request',
  'skill.pr.prompt': 'Please review the following pull request changes:\n\n',
  'skill.config': 'Config Update',
  'skill.config.desc': 'Update project configuration',
  'skill.config.prompt': 'Please help me update the project configuration based on the following requirements:\n\n',
  'error.api': 'API Error: {error}',
  'error.stream': 'Error: {error}',
  'error.stopped': '[Generation stopped]',
  'error.imageFailed': 'Image processing failed',
  'error.imageTooLarge': 'Image too large (max 4MB after compression)',
  'lang.toggle': '中文',
  // History
  'history.title': 'Chat History',
  'history.empty': 'No conversations yet',
  'history.new': 'New Chat',
  'history.delete': 'Delete',
  'history.today': 'Today',
  'history.yesterday': 'Yesterday',
  'history.older': 'Older',
  'history.untitled': 'New Conversation',
};

const zh: Record<string, string> = {
  'header.title': 'AI 智能助手',
  'header.subtitle': '基于 Claude 的智能助手',
  'header.newChat': '新对话',
  'welcome.title': '今天我能帮您什么？',
  'welcome.desc': '我是一个具有深度思考能力的AI助手，可以回答任何问题。',
  'input.placeholder': '输入消息...（输入 / 查看技能）',
  'input.hint': '按 Enter 发送，Shift+Enter 换行',
  'input.stop': '停止生成',
  'thinking.label': '思考中...',
  'thinking.done': '思考了 {time}',
  'action.copy': '复制',
  'action.copied': '已复制！',
  'dropzone.text': '将文件拖放到此处附加',
  'suggest.explain.title': '解释概念',
  'suggest.explain.desc': '帮我理解 JavaScript 中的 async/await 是如何工作的',
  'suggest.code.title': '编写代码',
  'suggest.code.desc': '使用 Node.js 构建带身份验证的 REST API',
  'suggest.debug.title': '调试问题',
  'suggest.debug.desc': '我的 React 组件不断重新渲染，如何修复？',
  'suggest.arch.title': '设计架构',
  'suggest.arch.desc': '为电商系统设计微服务架构',
  'skill.title': '技能',
  'skill.analyze': '代码分析',
  'skill.analyze.desc': '分析代码质量和结构',
  'skill.analyze.prompt': '请分析以下代码的质量、模式和潜在问题：\n\n',
  'skill.generate': '代码生成',
  'skill.generate.desc': '根据需求生成代码',
  'skill.generate.prompt': '请根据以下需求生成代码：\n\n',
  'skill.bugfix': 'Bug 修复',
  'skill.bugfix.desc': '识别并修复 Bug',
  'skill.bugfix.prompt': '请帮我识别并修复以下代码中的 Bug：\n\n',
  'skill.review': '代码审查',
  'skill.review.desc': '审查代码最佳实践',
  'skill.review.prompt': '请审查以下代码的最佳实践并建议改进：\n\n',
  'skill.refactor': '重构',
  'skill.refactor.desc': '建议重构改进方案',
  'skill.refactor.prompt': '请建议以下代码的重构改进方案：\n\n',
  'skill.document': '文档生成',
  'skill.document.desc': '生成代码文档',
  'skill.document.prompt': '请为以下代码生成文档：\n\n',
  'skill.test': '测试',
  'skill.test.desc': '生成测试用例',
  'skill.test.prompt': '请为以下代码生成全面的测试用例：\n\n',
  'skill.security': '安全审计',
  'skill.security.desc': '检查安全问题',
  'skill.security.prompt': '请对以下代码进行安全审计：\n\n',
  'skill.performance': '性能优化',
  'skill.performance.desc': '优化性能表现',
  'skill.performance.prompt': '请分析并优化以下代码的性能：\n\n',
  'skill.architecture': '架构设计',
  'skill.architecture.desc': '设计系统架构',
  'skill.architecture.prompt': '请根据以下需求设计系统架构：\n\n',
  'skill.translate': '代码翻译',
  'skill.translate.desc': '在不同语言间翻译代码',
  'skill.translate.prompt': '请将以下代码翻译为指定语言：\n\n',
  'skill.explain': '代码解释',
  'skill.explain.desc': '解释代码工作原理',
  'skill.explain.prompt': '请详细解释以下代码的工作原理：\n\n',
  'skill.commit': 'Git 提交',
  'skill.commit.desc': '生成提交信息',
  'skill.commit.prompt': '请分析以下变更并生成 git 提交信息：\n\n',
  'skill.pr': 'PR 审查',
  'skill.pr.desc': '审查 Pull Request',
  'skill.pr.prompt': '请审查以下 Pull Request 变更：\n\n',
  'skill.config': '配置更新',
  'skill.config.desc': '更新项目配置',
  'skill.config.prompt': '请帮我根据以下需求更新项目配置：\n\n',
  'error.api': 'API 错误：{error}',
  'error.stream': '错误：{error}',
  'error.stopped': '[生成已停止]',
  'error.imageFailed': '图片处理失败',
  'error.imageTooLarge': '图片过大（压缩后最大4MB）',
  'lang.toggle': 'EN',
  'history.title': '聊天历史',
  'history.empty': '暂无对话',
  'history.new': '新对话',
  'history.delete': '删除',
  'history.today': '今天',
  'history.yesterday': '昨天',
  'history.older': '更早',
  'history.untitled': '新对话',
};

const allTranslations: Record<Lang, Record<string, string>> = { en, zh };

interface I18nContextType {
  lang: Lang;
  t: (key: string, params?: Record<string, string>) => string;
  toggleLang: () => void;
}

const I18nContext = createContext<I18nContextType>({
  lang: 'zh',
  t: (key) => key,
  toggleLang: () => {},
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Lang>(() => {
    const saved = localStorage.getItem('chat-lang');
    return (saved === 'en' || saved === 'zh') ? saved : 'zh';
  });

  const toggleLang = useCallback(() => {
    setLang(prev => {
      const next = prev === 'en' ? 'zh' : 'en';
      localStorage.setItem('chat-lang', next);
      return next;
    });
  }, []);

  const t = useCallback((key: string, params?: Record<string, string>) => {
    let text = allTranslations[lang][key] || key;
    if (params) {
      Object.entries(params).forEach(([k, v]) => {
        text = text.replace(`{${k}}`, v);
      });
    }
    return text;
  }, [lang]);

  const value = useMemo(() => ({ lang, t, toggleLang }), [lang, t, toggleLang]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  return useContext(I18nContext);
}
