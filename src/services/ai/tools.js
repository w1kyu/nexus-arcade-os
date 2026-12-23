// @ts-check
// OS Tools exposed to AI models for tool calling (Notes, Tasks, Calendar, Focus, Apps, System).

import { formatLocalDate } from '../../ui/dates.js';
import { THEMES } from '../theme/themes.js';

/**
 * @typedef {object} ToolDeclaration
 * @property {string} name
 * @property {string} description
 * @property {boolean} isReadOnly
 * @property {object} parameters  JSON schema
 */

/** @type {ToolDeclaration[]} */
export const TOOL_DECLARATIONS = [
  {
    name: 'create_note',
    description: 'Create a new markdown note in the user notes folder',
    isReadOnly: false,
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Title of the note (will be used as filename)' },
        content: { type: 'string', description: 'Markdown content of the note' },
        tags: { type: 'array', items: { type: 'string' }, description: 'Optional tags for categorization' },
      },
      required: ['title', 'content'],
    },
  },
  {
    name: 'append_to_note',
    description: 'Append text to an existing note file in Notes',
    isReadOnly: false,
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Path to the note file in the Notes folder (e.g. Ideas.md)' },
        content: { type: 'string', description: 'Content to append to the note' },
      },
      required: ['path', 'content'],
    },
  },
  {
    name: 'search_notes',
    description: 'Search for notes containing specific text or keywords (read-only)',
    isReadOnly: true,
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Keyword or search phrase to look for in notes' },
      },
      required: ['query'],
    },
  },
  {
    name: 'create_task',
    description: 'Create a new task in Tasks',
    isReadOnly: false,
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Title or description of the task' },
        priority: { type: 'string', enum: ['low', 'medium', 'high'], description: 'Priority level' },
        dueDate: { type: 'string', format: 'date', description: 'Optional due date in YYYY-MM-DD format' },
      },
      required: ['title'],
    },
  },
  {
    name: 'list_today_tasks',
    description: 'List open tasks that are due today or overdue (read-only)',
    isReadOnly: true,
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'create_calendar_event',
    description: 'Create an event in the Calendar',
    isReadOnly: false,
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Title of the event' },
        date: { type: 'string', format: 'date', description: 'Event date in YYYY-MM-DD format' },
        time: { type: 'string', format: 'time', description: 'Event time in HH:MM format (optional)' },
        duration: { type: 'number', minimum: 1, description: 'Duration in minutes (default 60)' },
      },
      required: ['title', 'date'],
    },
  },
  {
    name: 'start_focus_session',
    description: 'Start a Pomodoro or focus timer session',
    isReadOnly: false,
    parameters: {
      type: 'object',
      properties: {
        durationMinutes: {
          type: 'number',
          minimum: 1,
          maximum: 120,
          description: 'Duration of focus session in minutes (e.g. 25)',
        },
        taskTitle: { type: 'string', description: 'Name of the task to focus on' },
      },
    },
  },
  {
    name: 'open_app',
    description: 'Launch an application in Nexus Arcade OS',
    isReadOnly: false,
    parameters: {
      type: 'object',
      properties: {
        appId: { type: 'string', description: 'ID of the app (e.g. nexus.notes, nexus.code, nexus.terminal)' },
      },
      required: ['appId'],
    },
  },
  {
    name: 'set_theme_or_wallpaper',
    description: 'Change the system theme or wallpaper',
    isReadOnly: false,
    parameters: {
      type: 'object',
      properties: {
        theme: { type: 'string', enum: ['auto', 'schedule', ...THEMES.map((t) => t.id)], description: 'Theme id' },
        wallpaper: {
          type: 'string',
          description: 'live:<name>, gradient:<name> (e.g. live:grid, gradient:sunset) or image:<path>',
        },
      },
    },
  },
  {
    name: 'create_flashcards',
    description: 'Create a deck of study flashcards in Flashcards app',
    isReadOnly: false,
    parameters: {
      type: 'object',
      properties: {
        deck: { type: 'string', description: 'Name of the deck' },
        cards: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            properties: {
              front: { type: 'string', description: 'Question or prompt' },
              back: { type: 'string', description: 'Answer or explanation' },
            },
            required: ['front', 'back'],
          },
          description: 'List of flashcards to add',
        },
      },
      required: ['deck', 'cards'],
    },
  },
];

/**
 * Returns OpenAI-format tool definitions for chat completions.
 */
export function getOpenAiToolDefinitions() {
  return TOOL_DECLARATIONS.map((t) => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    },
  }));
}

/**
 * Checks arguments against the declared schema. Models leave out fields and invent formats.
 * @param {any} schema
 * @param {any} value
 * @param {string} name
 * @returns {string | null} what is wrong, or null
 */
function findProblem(schema, value, name) {
  const { type, format } = schema;
  const actual = Array.isArray(value) ? 'array' : typeof value;
  if (value === null || actual !== type) return `"${name}" must be of type ${type}`;
  if (schema.enum && !schema.enum.includes(value)) return `"${name}" must be one of ${schema.enum.join(', ')}`;
  if (type === 'number' && !(value >= (schema.minimum ?? -Infinity) && value <= (schema.maximum ?? Infinity)))
    return `"${name}" must be ${schema.maximum ? `${schema.minimum} to ${schema.maximum}` : `${schema.minimum} or more`}`;
  // 30 February rolls over to March, so the day does not come back the same.
  if (format === 'date' && !(/^\d{4}-\d\d-\d\d$/.test(value) && formatLocalDate(new Date(`${value}T12:00`)) === value))
    return `"${name}" must be a date like 2026-11-14`;
  if (format === 'time' && !/^([01]?\d|2[0-3]):[0-5]\d$/.test(value)) return `"${name}" must be a time like 07:00`;
  if (type === 'array') {
    if (value.length < (schema.minItems ?? 0)) return `"${name}" is empty`;
    for (const item of value) {
      const problem = findProblem(schema.items, item, name);
      if (problem) return problem;
    }
  }
  if (type === 'object') {
    for (const [key, field] of Object.entries(schema.properties)) {
      if (!isGiven(value[key])) {
        if (schema.required?.includes(key)) return `"${key}" is missing`;
      } else {
        const problem = findProblem(field, value[key], key);
        if (problem) return problem;
      }
    }
  }
  return null;
}

/**
 * Models also send numbers and booleans as text ("5", "true"). Other text stays, and findProblem refuses it.
 * @param {any} schema
 * @param {any} value
 * @returns {any}
 */
function fromText(schema, value) {
  if (schema?.type === 'object' && value && typeof value === 'object' && !Array.isArray(value))
    return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, fromText(schema.properties[key], v)]));
  if (typeof value !== 'string') return value;
  if (schema?.type === 'number' && /^-?\d+(\.\d+)?$/.test(value)) return Number(value);
  if (schema?.type === 'boolean' && /^(true|false)$/.test(value)) return value === 'true';
  return value;
}

/** Models send null or an empty text for an optional field that they do not use. @param {unknown} value */
const isGiven = (value) => value !== undefined && value !== null && value !== '';

/**
 * @param {string} toolName
 * @param {any} rawArgs
 * @returns {{ args: any, problem: string | null }} the given arguments only
 */
function checkArguments(toolName, rawArgs) {
  const decl = TOOL_DECLARATIONS.find((t) => t.name === toolName);
  if (!decl) return { args: rawArgs, problem: `Unknown tool: ${toolName}` };
  const args = fromText(decl.parameters, rawArgs);
  const problem = findProblem(decl.parameters, args, 'arguments');
  if (problem) return { args, problem };
  const given = Object.fromEntries(Object.entries(args).filter(([, value]) => isGiven(value)));
  if (toolName === 'set_theme_or_wallpaper' && !given.theme && !given.wallpaper)
    return { args, problem: '"theme" or "wallpaper" is missing' };
  return { args: given, problem: null };
}

/**
 * Formats a user-facing summary of the proposed action for confirmation.
 * @param {string} toolName
 * @param {any} rawArgs
 * @param {(key: string, vars?: Record<string, unknown>) => string} t system messages
 * @returns {{ title: string, summary: string, details: string, isReadOnly: boolean }}
 */
export function formatToolConfirmation(toolName, rawArgs, t) {
  const joined = (/** @type {(string | false | undefined)[]} */ ...parts) => parts.filter(Boolean).join(' · ');
  const decl = TOOL_DECLARATIONS.find((t) => t.name === toolName);
  const isReadOnly = decl?.isReadOnly ?? false;
  const { args, problem } = checkArguments(toolName, rawArgs);
  if (problem) {
    return {
      title: t('ai.tools.execute', { name: toolName }),
      summary: problem,
      details: JSON.stringify(args, null, 2),
      isReadOnly,
    };
  }

  switch (toolName) {
    case 'create_note':
      return {
        title: t('ai.tools.createNote'),
        summary: t('ai.tools.createNoteText', { title: args.title }),
        details: joined(
          t('ai.tools.length', { count: (args.content || '').length }),
          args.tags?.length && t('ai.tools.tags', { tags: args.tags.join(', ') }),
        ),
        isReadOnly,
      };
    case 'append_to_note':
      return {
        title: t('ai.tools.appendNote'),
        summary: t('ai.tools.appendNoteText', { path: args.path }),
        details: t('ai.tools.appendNoteDetails', { count: (args.content || '').length }),
        isReadOnly,
      };
    case 'search_notes':
      return {
        title: t('ai.tools.searchNotes'),
        summary: t('ai.tools.searchNotesText', { query: args.query }),
        details: t('ai.tools.searchNotesDetails'),
        isReadOnly,
      };
    case 'create_task':
      return {
        title: t('ai.tools.createTask'),
        summary: t('ai.tools.createTaskText', { title: args.title }),
        details: joined(
          t(`ai.tools.priority.${args.priority || 'normal'}`),
          t('ai.tools.due', { date: args.dueDate || t('ai.tools.today') }),
        ),
        isReadOnly,
      };
    case 'list_today_tasks':
      return {
        title: t('ai.tools.listTasks'),
        summary: t('ai.tools.listTasksText'),
        details: t('ai.tools.listTasksDetails'),
        isReadOnly,
      };
    case 'create_calendar_event':
      return {
        title: t('ai.tools.createEvent'),
        summary: t('ai.tools.createEventText', { title: args.title, date: args.date }),
        details: joined(
          args.time ? t('ai.tools.at', { time: args.time }) : t('ai.tools.allDay'),
          args.duration && `${args.duration} min`,
        ),
        isReadOnly,
      };
    case 'start_focus_session':
      return {
        title: t('ai.tools.focus'),
        summary: t('ai.tools.focusText', { minutes: args.durationMinutes || 25 }),
        details: args.taskTitle ? t('ai.tools.focusTask', { title: args.taskTitle }) : t('ai.tools.focusGeneral'),
        isReadOnly,
      };
    case 'open_app':
      return {
        title: t('ai.tools.openApp'),
        summary: t('ai.tools.openAppText', { app: args.appId }),
        details: t('ai.tools.openAppDetails'),
        isReadOnly,
      };
    case 'set_theme_or_wallpaper':
      return {
        title: t('ai.tools.appearance'),
        summary: t('ai.tools.appearanceText'),
        details: joined(
          args.theme && t('ai.tools.theme', { theme: args.theme }),
          args.wallpaper && t('ai.tools.wallpaper', { wallpaper: args.wallpaper }),
        ),
        isReadOnly,
      };
    case 'create_flashcards':
      return {
        title: t('ai.tools.flashcards'),
        summary: t('ai.tools.flashcardsText', { count: (args.cards || []).length, deck: args.deck }),
        details: t('ai.tools.flashcardsDetails'),
        isReadOnly,
      };
    default:
      return { title: toolName, summary: '', details: '', isReadOnly }; // checkArguments refused it
  }
}

/**
 * Executes an OS tool call using AppContext.
 * @param {import('../../kernel/types').AppContext} ctx
 * @param {string} toolName
 * @param {any} rawArgs
 * @returns {Promise<{ success: boolean, output: string, data?: any }>}
 */
export async function executeToolCall(ctx, toolName, rawArgs) {
  const { args, problem } = checkArguments(toolName, rawArgs);
  if (problem) return { success: false, output: problem };
  /** @type {any} */
  const fs = ctx.fs;
  try {
    switch (toolName) {
      case 'create_note': {
        const { title, content, tags } = args;
        const path = /** @type {string} */ (await ctx.commands.execute('notes.create', { title, content, tags }));
        return { success: true, output: `Note created at ${path}`, data: { path } };
      }

      case 'append_to_note': {
        const path = await ctx.commands.execute('notes.append', { path: args.path, content: args.content });
        return { success: true, output: `Content appended to ${path}` };
      }

      case 'search_notes': {
        const root = `${fs.home}/Documents/Notes`;
        const nodes = (await fs.exists(root)) ? /** @type {any[]} */ (await fs.walk(root)) : [];
        const query = args.query.toLowerCase();
        const matches = [];
        for (const node of nodes) {
          if (node.type !== 'file' || !node.name.endsWith('.md')) continue;
          const text = await fs.readFile(node.path, { as: 'text' });
          if (node.name.toLowerCase().includes(query) || text.toLowerCase().includes(query)) {
            matches.push({ path: node.path, name: node.name });
          }
        }
        return {
          success: true,
          output: `Found ${matches.length} matching note(s): ${matches.map((m) => m.path).join(', ') || 'None'}`,
          data: matches,
        };
      }

      case 'create_task': {
        const { title, priority, dueDate } = args;
        const task = /** @type {any} */ (await ctx.commands.execute('tasks.create', { title, priority, dueDate }));
        return { success: true, output: `Task "${title}" created, due ${task.dueDate}` };
      }

      case 'list_today_tasks': {
        // Tasks writes this file with every change; there is none before its first task.
        const file = `${fs.home}/.config/tasks-snapshot.json`;
        const { tasks } = (await fs.exists(file)) ? JSON.parse(await fs.readFile(file, { as: 'text' })) : { tasks: [] };
        const today = formatLocalDate();
        const due = tasks.filter((/** @type {any} */ t) => !t.completed && t.dueDate && t.dueDate <= today);
        const line = (/** @type {any} */ t) =>
          t.dueDate < today ? `${t.title} (overdue since ${t.dueDate})` : t.title;
        return {
          success: true,
          output: due.length ? `Open tasks (${due.length}): ${due.map(line).join('; ')}` : 'No open tasks for today.',
          data: due,
        };
      }

      case 'create_calendar_event': {
        const { title, date, time, duration } = args;
        await ctx.commands.execute('calendar.create', { title, date, time, duration });
        return {
          success: true,
          output: `Calendar event "${title}" created for ${date}${time ? ` at ${time}` : ', all day'}`,
        };
      }

      case 'start_focus_session': {
        const mins = Number(args.durationMinutes) || 25;
        await ctx.commands.execute('focus.start', { minutes: mins, taskTitle: args.taskTitle });
        return {
          success: true,
          output: `Started ${mins}-minute focus session${args.taskTitle ? ` for "${args.taskTitle}"` : ''}`,
        };
      }

      case 'open_app': {
        const id = await ctx.commands.execute('shell.launchApp', { appId: args.appId });
        if (!id) return { success: false, output: `Application ${args.appId} could not be opened` };
        return { success: true, output: `Application ${args.appId} opened` };
      }

      case 'set_theme_or_wallpaper': {
        // The wallpaper first: only its value can still be wrong here, and then nothing has changed.
        if (args.wallpaper) await ctx.commands.execute('system.wallpaper.set', args.wallpaper);
        if (args.theme) await ctx.commands.execute('system.theme.pick', args.theme);
        return { success: true, output: `Changed ${[args.theme, args.wallpaper].filter(Boolean).join(' and ')}` };
      }

      case 'create_flashcards': {
        await ctx.commands.execute('flashcards.create', { deck: args.deck, cards: args.cards });
        return {
          success: true,
          output: `${args.cards.length} cards added to the flashcard deck "${args.deck}"`,
        };
      }

      default:
        return { success: false, output: `Unknown tool: ${toolName}` };
    }
  } catch (err) {
    const error = /** @type {Error} */ (err);
    return { success: false, output: `Tool execution failed: ${error.message}` };
  }
}
