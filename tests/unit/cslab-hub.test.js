// @ts-check
import { describe, expect, it } from 'vitest';
import { CSLAB_TOOLS, SYLLABUS_TOPICS, terminal } from '../../src/apps/cslab/index.js';
import { appI18n } from '../helpers/i18n.js';

describe('CS Lab Hub Module', () => {
  it('registers all 8 core computer science educational tools', () => {
    const expectedIds = [
      'nexus.sorting',
      'nexus.pathfinding',
      'nexus.graphlab',
      'nexus.datastructures',
      'nexus.automata',
      'nexus.turing',
      'nexus.circuits',
      'nexus.archlab',
    ];

    expect(CSLAB_TOOLS.length).toBe(8);
    for (const id of expectedIds) {
      const tool = CSLAB_TOOLS.find((t) => t.id === id);
      expect(tool).toBeDefined();
      expect(tool?.name.en).toBeTruthy();
      expect(tool?.name.de).toBeTruthy();
      expect(tool?.description.en).toBeTruthy();
      expect(tool?.description.de).toBeTruthy();
      expect(tool?.badge).toBeTruthy();
      expect(tool?.keywords.length).toBeGreaterThan(0);
    }
  });

  it('provides syllabus topics tracking key exam competencies', () => {
    expect(SYLLABUS_TOPICS.length).toBeGreaterThanOrEqual(8);
    for (const s of SYLLABUS_TOPICS) {
      expect(s.id).toBeTruthy();
      expect(s.text.en).toBeTruthy();
      expect(s.text.de).toBeTruthy();
    }
  });

  it('runs terminal command cslab list with outputs', async () => {
    let out = '';
    const io = {
      args: ['list'],
      out: (msg) => (out += msg),
      err: () => {},
    };

    const code = await terminal.cslab({ i18n: await appI18n('cslab') }, io);
    expect(code).toBe(0);
    expect(out).toContain('nexus.sorting');
    expect(out).toContain('nexus.archlab');
    expect(out).toContain('nexus.circuits');
  });
});
