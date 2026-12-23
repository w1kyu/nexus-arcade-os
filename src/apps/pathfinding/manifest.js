// @ts-check
/** @type {import('../../kernel/types').AppManifest} */
export default {
  id: 'nexus.pathfinding',
  name: { en: 'Pathfinding & Maze Lab', de: 'Pfadfindungs- & Labyrinth-Labor' },
  description: {
    en: 'Generate mazes and watch pathfinding algorithms solve them',
    de: 'Labyrinthe erzeugen und zusehen, wie Wegfindungs-Algorithmen sie lösen',
  },
  version: '1.0.0',
  icon: 'target',
  category: 'study',
  keywords: ['pathfinding', 'maze', 'bfs', 'dfs', 'dijkstra', 'astar', 'grid', 'algorithm', 'graph', 'informatik'],
  window: { width: 1040, height: 720, minWidth: 600, minHeight: 440 },
  permissions: ['clipboard', 'vfs', 'intents'],
  commands: [
    {
      id: 'pathfinding.open',
      title: { en: 'Open Pathfinding & Maze Lab', de: 'Pfadfindungs-Labor öffnen' },
      icon: 'target',
    },
  ],
  terminal: [
    {
      name: 'pathfind',
      description: {
        en: 'Run pathfinding or open pathfinding lab',
        de: 'Pfadfindung ausführen oder Labor öffnen',
      },
      usage: 'pathfind [bfs|dfs|dijkstra|astar|greedy|bidirectional]',
    },
  ],
  messages: { en: () => import('./i18n/en.json'), de: () => import('./i18n/de.json') },
  help: () => import('./help.md?raw'),
  changelog: () => import('./changelog.md?raw'),
  load: () => import('./index.js'),
};
