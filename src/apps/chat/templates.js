// @ts-check
// Personas and prompt templates library with variable interpolation.

/**
 * @typedef {object} Persona
 * @property {string} id
 * @property {{ en: string, de: string }} name
 * @property {string} icon
 * @property {string} systemPrompt
 * @property {number} [temperature]
 * @property {string} [defaultModel]
 * @property {string} [description]
 */

/**
 * @typedef {object} PromptTemplate
 * @property {string} id
 * @property {{ en: string, de: string }} title
 * @property {string} category
 * @property {{ en: string, de: string }} template
 * @property {string[]} variables
 * @property {{ en: string, de: string }} description
 */

/** @type {Persona[]} */
export const DEFAULT_PERSONAS = [
  {
    id: 'nexus',
    name: { en: 'Nexus Assistant', de: 'Nexus Assistent' },
    icon: 'sparkles',
    systemPrompt:
      'You are Nexus Assistant, the built-in intelligent assistant of Nexus Arcade OS. You are knowledgeable, direct, helpful, and concise. You format code with markdown blocks, support LaTeX math with $ or $$, and write clean answers.',
    temperature: 0.7,
    description: 'General-purpose friendly AI assistant',
  },
  {
    id: 'cs_tutor',
    name: { en: 'CS Tutor', de: 'Informatik-Tutor' },
    icon: 'code',
    systemPrompt:
      'You are an expert Computer Science professor and tutor. You explain algorithms, data structures, complexity (Big O), systems concepts, and logic with intuition, analogies, diagrams, and step-by-step code examples. Always test edge cases.',
    temperature: 0.5,
    description: 'Explains algorithms, data structures, and computer science concepts',
  },
  {
    id: 'translator',
    name: { en: 'German ↔ English Translator', de: 'Übersetzer Deutsch ↔ Englisch' },
    icon: 'globe',
    systemPrompt:
      'You are a professional German-English translator and linguist. When given text in German, translate to natural English. When given English, translate to idiomatic German. Explain subtle nuances, formal (Sie) vs informal (Du) distinctions, and false friends if relevant.',
    temperature: 0.3,
    description: 'Fluent translations between German and English',
  },
  {
    id: 'code_reviewer',
    name: { en: 'Code Reviewer', de: 'Code-Prüfer' },
    icon: 'check',
    systemPrompt:
      'You are a senior software architect and code reviewer. Carefully review the supplied code for bugs, edge cases, security vulnerabilities, performance bottlenecks, readability, and modern idiomatic patterns. Provide clear suggestions with diffs or code snippets.',
    temperature: 0.2,
    description: 'Audits code for bugs, security, and best practices',
  },
  {
    id: 'exam_coach',
    name: { en: 'Exam Coach', de: 'Prüfungs-Coach' },
    icon: 'file-text',
    systemPrompt:
      'You are a rigorous exam preparation tutor. You quiz the user, generate sample exam questions with multiple choice or open prompts, grade answers constructively, and highlight areas for improvement.',
    temperature: 0.6,
    description: 'Quizzes you, generates sample exam questions, and provides feedback',
  },
];

/** @type {PromptTemplate[]} */
export const DEFAULT_TEMPLATES = [
  {
    id: 'explain',
    title: { en: 'Explain Concept', de: 'Thema erklären' },
    category: 'Learning',
    template: {
      en: 'Explain {{topic}} in simple terms suitable for a {{level}} student, using analogies and examples.',
      de: 'Erkläre {{Thema}} in einfachen Worten für jemanden mit diesem Wissensstand: {{Wissensstand}}. Nutze Vergleiche und Beispiele.',
    },
    variables: ['topic', 'level'],
    description: {
      en: 'Explains a complex topic tailored to an audience level',
      de: 'Erklärt ein schweres Thema passend zum Wissensstand',
    },
  },
  {
    id: 'translate',
    title: { en: 'Translate Text', de: 'Text übersetzen' },
    category: 'Writing',
    template: {
      en: 'Translate the following text into {{language}}, preserving style and tone:\n\n{{text}}',
      de: 'Übersetze den folgenden Text ins {{Sprache}}. Behalte Stil und Ton bei:\n\n{{Text}}',
    },
    variables: ['language', 'text'],
    description: { en: 'Translates text into any target language', de: 'Übersetzt Text in jede Sprache' },
  },
  {
    id: 'review',
    title: { en: 'Code Review', de: 'Code prüfen' },
    category: 'Coding',
    template: {
      en: 'Review the following {{language}} code for performance, security, and edge cases:\n\n```{{language}}\n{{code}}\n```',
      de: 'Prüfe den folgenden Code ({{Sprache}}) auf Geschwindigkeit, Sicherheit und Grenzfälle:\n\n```{{Sprache}}\n{{Code}}\n```',
    },
    variables: ['language', 'code'],
    description: { en: 'Comprehensive code review with suggestions', de: 'Gründliche Code-Prüfung mit Vorschlägen' },
  },
  {
    id: 'tests',
    title: { en: 'Write Unit Tests', de: 'Unit-Tests schreiben' },
    category: 'Coding',
    template: {
      en: 'Write comprehensive unit tests in {{framework}} for this function:\n\n{{code}}',
      de: 'Schreibe gründliche Unit-Tests mit {{Framework}} für diese Funktion:\n\n{{Code}}',
    },
    variables: ['framework', 'code'],
    description: { en: 'Generates thorough unit test suites', de: 'Schreibt gründliche Unit-Tests' },
  },
  {
    id: 'summarize',
    title: { en: 'Summarize Document', de: 'Dokument zusammenfassen' },
    category: 'Writing',
    template: {
      en: 'Provide a concise bulleted summary and 3 key takeaways from the following text:\n\n{{text}}',
      de: 'Fasse den folgenden Text kurz in Stichpunkten zusammen und nenne die 3 wichtigsten Erkenntnisse:\n\n{{Text}}',
    },
    variables: ['text'],
    description: { en: 'Extracts summary and key takeaways', de: 'Fasst zusammen und nennt die wichtigsten Punkte' },
  },
  {
    id: 'optimize',
    title: { en: 'Optimize Code', de: 'Code optimieren' },
    category: 'Coding',
    template: {
      en: 'Optimize the following code for better time/space complexity and explain your changes:\n\n```\n{{code}}\n```',
      de: 'Verbessere Laufzeit und Speicherverbrauch des folgenden Codes und erkläre deine Änderungen:\n\n```\n{{Code}}\n```',
    },
    variables: ['code'],
    description: { en: 'Optimizes runtime and memory performance', de: 'Verbessert Laufzeit und Speicherverbrauch' },
  },
];

/**
 * Extracts variable names from a template string: `{{variable}}`.
 * @param {string} template
 * @returns {string[]}
 */
export function extractVariables(template) {
  if (!template) return [];
  const regex = /\{\{([a-zA-Z0-9_-]+)\}\}/g;
  /** @type {Set<string>} */
  const vars = new Set();
  let match;
  while ((match = regex.exec(template)) !== null) {
    vars.add(match[1]);
  }
  return Array.from(vars);
}

/**
 * Interpolates variables into a template.
 * @param {string} template
 * @param {Record<string, string>} values
 * @returns {string}
 */
export function interpolateTemplate(template, values) {
  if (!template) return '';
  return template.replace(/\{\{([a-zA-Z0-9_-]+)\}\}/g, (_, key) => {
    return values[key] !== undefined ? values[key] : `{{${key}}}`;
  });
}
