// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  GRAPH_ALGORITHMS,
  bellmanFord,
  bfs,
  bipartiteCheck,
  cycleDetection,
  dfs,
  dijkstra,
  floydWarshall,
  kruskal,
  maxFlow,
  prim,
  tarjanScc,
  topologicalSort,
} from '../../src/apps/graphlab/algorithms.js';
import {
  exportToAdjacencyList,
  exportToAdjacencyMatrix,
  exportToDot,
  parseDot,
} from '../../src/apps/graphlab/formats.js';
import { GRAPH_PRESETS } from '../../src/apps/graphlab/presets.js';

describe('Graph Algorithms & Formats', () => {
  const k5 = GRAPH_PRESETS.k5;
  const dag = GRAPH_PRESETS.dag;
  const bipartite = GRAPH_PRESETS.bipartite;
  const negPreset = GRAPH_PRESETS.negative;

  function runGen(gen) {
    let step = gen.next();
    let last = null;
    let count = 0;
    while (!step.done && count < 2000) {
      last = step.value;
      step = gen.next();
      count++;
    }
    return last;
  }

  it('runs BFS and DFS on K5', () => {
    const bfsRes = runGen(bfs(k5.nodes, k5.edges, false, '1'));
    expect(bfsRes).not.toBeNull();
    expect(bfsRes.visited.length).toBe(5);

    const dfsRes = runGen(dfs(k5.nodes, k5.edges, false, '1'));
    expect(dfsRes).not.toBeNull();
    expect(Object.keys(dfsRes.d).length).toBe(5);
    expect(Object.keys(dfsRes.f).length).toBe(5);
  });

  it('runs Dijkstra and Bellman-Ford shortest paths', () => {
    const dijRes = runGen(dijkstra(k5.nodes, k5.edges, false, '1'));
    expect(dijRes.dist['1']).toBe(0);
    expect(dijRes.dist['2']).toBeGreaterThan(0);

    const bfRes = runGen(bellmanFord(k5.nodes, k5.edges, false, '1'));
    expect(bfRes.dist['1']).toBe(0);
    expect(bfRes.hasNegCycle).toBe(false);

    // Negative cycle detection
    const negRes = runGen(bellmanFord(negPreset.nodes, negPreset.edges, true, '1'));
    expect(negRes.hasNegCycle).toBe(true);
  });

  it('runs Floyd-Warshall all-pairs shortest paths', () => {
    const fwRes = runGen(floydWarshall(dag.nodes, dag.edges, true));
    expect(fwRes.matrix.length).toBe(5);
    // Distance from A to itself is 0
    expect(fwRes.matrix[0][0]).toBe(0);
    // Distance from A (idx 0) to E (idx 4): A->C->E = 3+1 = 4, A->D->E = 2+5 = 7 => min is 4
    expect(fwRes.matrix[0][4]).toBe(4);
  });

  it('runs Prim and Kruskal MST', () => {
    const primRes = runGen(prim(k5.nodes, k5.edges, false, '1'));
    expect(primRes.mstEdges.length).toBe(4); // |V| - 1 = 4

    const kruskalRes = runGen(kruskal(k5.nodes, k5.edges));
    expect(kruskalRes.mstEdges.length).toBe(4);
  });

  it('runs Topological Sort on DAG', () => {
    const topRes = runGen(topologicalSort(dag.nodes, dag.edges));
    expect(topRes.hasCycle).toBe(false);
    expect(topRes.order.length).toBe(5);
    // A and B must come before C, D, E
    expect(topRes.order.indexOf('E')).toBe(4);
  });

  it('checks Bipartition on K3,3', () => {
    const bipRes = runGen(bipartiteCheck(bipartite.nodes, bipartite.edges, false));
    expect(bipRes.isBipartite).toBe(true);

    // K5 is odd cycle / clique, not bipartite
    const k5Res = runGen(bipartiteCheck(k5.nodes, k5.edges, false));
    expect(k5Res.isBipartite).toBe(false);
  });

  it('detects cycles in graphs', () => {
    const cycleRes = runGen(cycleDetection(k5.nodes, k5.edges, false));
    expect(cycleRes.hasCycle).toBe(true);

    const dagCycleRes = runGen(cycleDetection(dag.nodes, dag.edges, true));
    expect(dagCycleRes.hasCycle).toBe(false);
  });

  it('computes Tarjan SCC', () => {
    const sccRes = runGen(tarjanScc(dag.nodes, dag.edges, true));
    // In a DAG, every node is its own SCC (5 SCCs)
    expect(sccRes.sccs.length).toBe(5);
  });

  it('computes Edmonds-Karp Max Flow', () => {
    const flowRes = runGen(maxFlow(dag.nodes, dag.edges, true, 'A', 'E'));
    // Flow from A: cap(A->C)=3, cap(A->D)=2. cap(C->E)=1, cap(D->E)=5 => max flow = min(3,1) + min(2,5) = 1 + 2 = 3
    expect(flowRes.maxFlow).toBe(3);
  });

  // Regression: the app calls every generator as (nodes, edges, isDirected, startNodeId); max flow
  // took the third argument as the source, so a directed graph gave 0 and the start node was the sink.
  it('runs max flow from the start node, called the way the app calls it', () => {
    const run = (directed, start) => runGen(GRAPH_ALGORITHMS.maxFlow.generator(dag.nodes, dag.edges, directed, start));
    expect(run(true, 'A').maxFlow).toBe(3);
    // From B only B->D->E: min(4, 5).
    expect(run(true, 'B').maxFlow).toBe(4);
    // Undirected: every edge carries flow both ways.
    const line = {
      nodes: [{ id: 'A' }, { id: 'B' }, { id: 'C' }],
      edges: [
        { from: 'B', to: 'A', weight: 4 },
        { from: 'C', to: 'B', weight: 2 },
      ],
    };
    expect(runGen(GRAPH_ALGORITHMS.maxFlow.generator(line.nodes, line.edges, false, 'A')).maxFlow).toBe(2);
    expect(runGen(GRAPH_ALGORITHMS.maxFlow.generator(line.nodes, line.edges, true, 'A')).maxFlow).toBe(0);
  });

  it('exports and parses DOT and matrices correctly', () => {
    const dot = exportToDot(k5.nodes, k5.edges, false);
    expect(dot).toContain('graph G {');
    expect(dot).toContain('"1" -- "2"');

    const parsed = parseDot(dot);
    expect(parsed.nodes.length).toBe(5);
    expect(parsed.edges.length).toBe(10);

    const adjList = exportToAdjacencyList(k5.nodes, k5.edges, false);
    expect(adjList).toContain('1:');

    const matrix = exportToAdjacencyMatrix(k5.nodes, k5.edges, false);
    expect(matrix).toContain('1');
  });

  it('reads back its own DOT text and one with plain names, chains and default attributes', () => {
    const nodes = [
      { id: 'n1', label: 'The "A"', x: 0, y: 0 },
      { id: 'n2', label: 'Alone', x: 0, y: 0 },
    ];
    expect(parseDot(exportToDot(nodes, [], true))).toMatchObject({
      directed: true,
      nodes: nodes.map(({ id, label }) => ({ id, label })),
    });

    const parsed = parseDot('strict digraph Map {\n  rankdir=LR; node [shape=box];\n  a -> b -> c [weight=4]; d }');
    expect(parsed.directed).toBe(true);
    expect(parsed.nodes.map((n) => n.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(parsed.edges.map((e) => `${e.from}${e.to}${e.weight}`)).toEqual(['ab4', 'bc4']);
    expect(parseDot('hello world').nodes).toEqual([]);
  });

  it('has complete metadata for all graph algorithms', () => {
    for (const [, meta] of Object.entries(GRAPH_ALGORITHMS)) {
      expect(meta.name.en).toBeTruthy();
      expect(meta.name.de).toBeTruthy();
      expect(meta.pseudocode.en.length).toBeGreaterThan(0);
      expect(meta.pseudocode.de.length).toBeGreaterThan(0);
    }
  });

  const chain = (/** @type {string} */ ids) => [...ids].map((id) => ({ id, label: id }));
  /** 'AB3 BC-1' */
  const weighted = (/** @type {string} */ list) =>
    list.split(' ').map((e, i) => ({ id: `e${i}`, from: e[0], to: e[1], weight: Number(e.slice(2)) }));

  it('dijkstra stops at a negative weight, also in a negative cycle', () => {
    const steps = [];
    for (const step of dijkstra(chain('ABC'), weighted('AB1 BC-3 CB1'), true, 'A')) {
      if (steps.push(step) > 100) break;
    }
    expect(steps.at(-1).type).toBe('negWeight');
  });

  it('floyd-warshall reports a negative cycle', () => {
    const run = (/** @type {string} */ list) => runGen(floydWarshall(chain('ABC'), weighted(list), true));
    expect(run('AB1 BC-3 CB1').hasNegCycle).toBe(true);
    expect(run('AB1 BC-3 CB4').hasNegCycle).toBe(false);
  });

  it('ignores the direction of the edges in the bipartite check', () => {
    const run = (/** @type {string} */ list) =>
      runGen(GRAPH_ALGORITHMS.bipartite.generator(chain('ABC'), weighted(list), true)).isBipartite;
    expect([run('BA1 CB1'), run('BA1 CA1 CB1')]).toEqual([true, false]);
  });

  it('sends nothing through an edge with capacity 0', () => {
    expect(runGen(GRAPH_ALGORITHMS.maxFlow.generator(chain('AB'), weighted('AB0'), true, 'A')).maxFlow).toBe(0);
  });

  it('marks only lines that the pseudocode has', () => {
    const line = (key, type) => {
      const { generator, pseudocode } = GRAPH_ALGORITHMS[key];
      const step = [...generator(k5.nodes, k5.edges, false, '1')].find((s) => s.type === type);
      return pseudocode.en[step.line - 1];
    };
    expect(line('cycle', 'cycleFound')).toContain('cycle!');
    expect(line('bipartite', 'conflict')).toContain('not bipartite');
    expect(line('dijkstra', 'relax')).toContain('relax');
    expect(line('kruskal', 'addMstEdge')).toContain('union');
    expect(line('prim', 'addMstEdge')).toContain('mstEdges.add');
  });

  it('reads DOT with tight edges, short numbers and marks inside of quotes', () => {
    const parsed = parseDot('graph { a--b[weight=.5]; b -- c [weight=1e-7] // a -- c\n "x]" [label="1 // [2] /* 3"] }');
    expect(parsed.edges.map(({ from, to, weight }) => [from, to, weight])).toEqual([
      ['a', 'b', 0.5],
      ['b', 'c', 1e-7],
    ]);
    expect(parsed.nodes.map((n) => n.label)).toEqual(['a', 'b', 'c', '1 // [2] /* 3']);
  });
});
