// @ts-check

export const EPSILON = 'ε';

/**
 * @typedef {object} AutomatonState
 * @property {string} id
 * @property {string} label
 * @property {boolean} isStart
 * @property {boolean} isAccepting
 * @property {number} [x]
 * @property {number} [y]
 */

/**
 * @typedef {object} AutomatonTransition
 * @property {string} id
 * @property {string} from
 * @property {string} to
 * @property {string} symbol - Single character or 'ε'
 */

/**
 * @typedef {object} Automaton
 * @property {boolean} isDfa
 * @property {string[]} alphabet
 * @property {AutomatonState[]} states
 * @property {AutomatonTransition[]} transitions
 */

/** @param {string} symbol */
const isEpsilon = (symbol) => !symbol || symbol === EPSILON || symbol === 'eps';

/** The symbols of the transitions, without epsilon. @param {AutomatonTransition[]} transitions */
const symbolsOf = (transitions) =>
  Array.from(new Set(transitions.map((t) => t.symbol).filter((s) => !isEpsilon(s)))).sort();

/** @param {Automaton} aut */
export const hasEpsilon = (aut) => aut.transitions.some((t) => isEpsilon(t.symbol));

/** Whether each state has at most one next state per symbol, and no epsilon transitions. @param {Automaton} aut */
export function isDeterministic(aut) {
  const targets = new Map();
  for (const { from, symbol, to } of aut.transitions) {
    const key = JSON.stringify([from, symbol]);
    if (isEpsilon(symbol) || (targets.get(key) ?? to) !== to) return false;
    targets.set(key, to);
  }
  return true;
}

/** The ids of the states that some word can reach. @param {Automaton} aut */
function reachableStates(aut) {
  const reachable = new Set(aut.states.filter((s) => s.isStart).map((s) => s.id));
  // A Set also visits what is added while it is read.
  for (const id of reachable) for (const tr of aut.transitions) if (tr.from === id) reachable.add(tr.to);
  return reachable;
}

/**
 * The same language as a DFA with exactly one transition per state and symbol.
 * @param {Automaton} aut
 * @returns {Automaton}
 */
function completeDfa(aut) {
  const dfa = isDeterministic(aut) ? aut : convertNfaToDfa(aut);
  if (!dfa.states.some((s) => s.isStart)) throw new Error('steps.noStart');
  const alphabet = symbolsOf(dfa.transitions);
  let trap = 'trap';
  while (dfa.states.some((s) => s.id === trap)) trap += "'";
  const missing = [...dfa.states.map((s) => s.id), trap].flatMap((from) =>
    alphabet
      .filter((symbol) => !dfa.transitions.some((t) => t.from === from && t.symbol === symbol))
      .map((symbol) => ({ id: `${from}-${symbol}-${trap}`, from, to: trap, symbol })),
  );
  if (missing.length === alphabet.length) return { ...dfa, isDfa: true, alphabet }; // only the trap itself
  const y = Math.max(...dfa.states.map((s) => s.y ?? 100)) + 100;
  return {
    isDfa: true,
    alphabet,
    states: [...dfa.states, { id: trap, label: '∅', isStart: false, isAccepting: false, x: 140, y }],
    transitions: [...dfa.transitions, ...missing],
  };
}

/**
 * Computes epsilon-closure of a set of states.
 * @param {Set<string>} stateIds
 * @param {AutomatonTransition[]} transitions
 * @returns {Set<string>}
 */
export function getEpsilonClosure(stateIds, transitions) {
  const closure = new Set(stateIds);
  const stack = Array.from(stateIds);

  while (stack.length > 0) {
    const curr = stack.pop();
    for (const tr of transitions) {
      if (tr.from === curr && isEpsilon(tr.symbol)) {
        if (!closure.has(tr.to)) {
          closure.add(tr.to);
          stack.push(tr.to);
        }
      }
    }
  }
  return closure;
}

/**
 * Moves from a set of states using a symbol, then returns epsilon-closure.
 * @param {Set<string>} currentStates
 * @param {string} symbol
 * @param {AutomatonTransition[]} transitions
 */
export function transitionStep(currentStates, symbol, transitions) {
  const nextStates = new Set();
  for (const s of currentStates) {
    for (const tr of transitions) {
      if (tr.from === s && tr.symbol === symbol) {
        nextStates.add(tr.to);
      }
    }
  }
  return getEpsilonClosure(nextStates, transitions);
}

/**
 * Simulates word step by step as a generator.
 * @param {Automaton} aut
 * @param {string} word
 */
export function* simulateWord(aut, word) {
  if (word === EPSILON) word = ''; // the usual way to write the empty word
  const startState = aut.states.find((s) => s.isStart);
  if (!startState) {
    yield { type: 'error', message: 'steps.noStart' };
    return false;
  }

  const labels = new Map(aut.states.map((s) => [s.id, s.label || s.id]));
  const names = () => Array.from(activeStates, (id) => labels.get(id) ?? id).join(', ');
  let activeStates = getEpsilonClosure(new Set([startState.id]), aut.transitions);
  yield {
    type: 'step',
    charIndex: -1,
    char: null,
    activeStates: Array.from(activeStates),
    message: 'steps.initial',
    vars: { states: names() },
  };

  for (let i = 0; i < word.length; i++) {
    const ch = word[i];
    activeStates = transitionStep(activeStates, ch, aut.transitions);
    yield {
      type: 'step',
      charIndex: i,
      char: ch,
      activeStates: Array.from(activeStates),
      message: 'steps.read',
      vars: { char: ch, states: names() },
    };
    if (activeStates.size === 0) {
      yield { type: 'rejected', message: 'steps.stuck', vars: { char: ch } };
      return false;
    }
  }

  const acceptingSet = new Set(aut.states.filter((s) => s.isAccepting).map((s) => s.id));
  const accepted = Array.from(activeStates).some((s) => acceptingSet.has(s));

  yield {
    type: accepted ? 'accepted' : 'rejected',
    activeStates: Array.from(activeStates),
    accepted,
    message: accepted ? 'steps.accepted' : 'steps.rejected',
    vars: { word: word || EPSILON },
  };
  return accepted;
}

/**
 * Batch test multiple words against an automaton.
 * @param {Automaton} aut
 * @param {string[]} words
 */
export function batchTestWords(aut, words) {
  return words.map((w) => {
    const word = w.trim();
    const gen = simulateWord(aut, word);
    let last = null;
    let step = gen.next();
    while (!step.done) {
      last = step.value;
      step = gen.next();
    }
    return { word, accepted: Boolean(last && last.accepted) };
  });
}

/**
 * Validates automaton: checks alphabet, completeness (if DFA), unreachable states.
 * @param {Automaton} aut
 */
export function validateAutomaton(aut) {
  const alphabet = symbolsOf(aut.transitions);

  const startState = aut.states.find((s) => s.isStart);
  const reachable = reachableStates(aut);
  const unreachable = aut.states.filter((s) => !reachable.has(s.id)).map((s) => s.label || s.id);

  // Check DFA completeness
  let isCompleteDfa = true;
  for (const s of aut.states) {
    for (const a of alphabet) {
      const count = aut.transitions.filter((t) => t.from === s.id && t.symbol === a).length;
      if (count !== 1) {
        isCompleteDfa = false;
        break;
      }
    }
    // Check for epsilon transitions
    if (aut.transitions.some((t) => t.from === s.id && isEpsilon(t.symbol))) {
      isCompleteDfa = false;
    }
  }

  return {
    alphabet,
    hasStart: Boolean(startState),
    hasAccepting: aut.states.some((s) => s.isAccepting),
    unreachable,
    isCompleteDfa,
  };
}

/**
 * Converts an NFA to a DFA using Subset Construction.
 * @param {Automaton} nfa
 * @returns {Automaton}
 */
export function convertNfaToDfa(nfa) {
  const startState = nfa.states.find((s) => s.isStart);
  if (!startState) throw new Error('steps.noStart');

  const alphabet = symbolsOf(nfa.transitions);
  const labels = new Map(nfa.states.map((s) => [s.id, s.label || s.id]));
  const labelOf = (/** @type {string[]} */ subset) => `{${subset.map((id) => labels.get(id) ?? id).join(',')}}`;
  const acceptingSet = new Set(nfa.states.filter((s) => s.isAccepting).map((s) => s.id));
  const q0Closure = Array.from(getEpsilonClosure(new Set([startState.id]), nfa.transitions)).sort();

  function stateKey(arr) {
    return arr.slice().sort().join(',');
  }

  const dfaStateMap = new Map();
  const queue = [q0Closure];
  const q0Key = stateKey(q0Closure);
  dfaStateMap.set(q0Key, {
    id: `q_0`,
    label: labelOf(q0Closure),
    isStart: true,
    isAccepting: q0Closure.some((s) => acceptingSet.has(s)),
  });

  const dfaTransitions = [];
  let stateIdCounter = 1;

  while (queue.length > 0) {
    const currentSubset = queue.shift();
    if (!currentSubset) break;
    const currKey = stateKey(currentSubset);
    const currDfaState = dfaStateMap.get(currKey);

    for (const a of alphabet) {
      const nextSubset = Array.from(transitionStep(new Set(currentSubset), a, nfa.transitions)).sort();
      if (nextSubset.length === 0) continue; // Trap state omitted or created
      const nextKey = stateKey(nextSubset);

      if (!dfaStateMap.has(nextKey)) {
        dfaStateMap.set(nextKey, {
          id: `q_${stateIdCounter++}`,
          label: labelOf(nextSubset),
          isStart: false,
          isAccepting: nextSubset.some((s) => acceptingSet.has(s)),
        });
        queue.push(nextSubset);
      }

      const nextDfaState = dfaStateMap.get(nextKey);
      dfaTransitions.push({
        id: `tr_${dfaTransitions.length + 1}`,
        from: currDfaState.id,
        to: nextDfaState.id,
        symbol: a,
      });
    }
  }

  // Layout states in grid/circle
  const dfaStates = Array.from(dfaStateMap.values()).map((s, idx) => ({
    ...s,
    x: 140 + (idx % 4) * 140,
    y: 100 + Math.floor(idx / 4) * 110,
  }));

  return {
    isDfa: true,
    alphabet,
    states: dfaStates,
    transitions: dfaTransitions,
  };
}

/**
 * Minimizes a DFA using the Table-Filling (Myhill-Nerode) algorithm.
 * @param {Automaton} dfa
 * @returns {Automaton}
 */
export function minimizeDfa(dfa) {
  const total = completeDfa(dfa);
  const reachable = reachableStates(total);
  const states = total.states.filter((s) => reachable.has(s.id));
  const transitions = total.transitions.filter((tr) => reachable.has(tr.from));
  const n = states.length;
  const alphabet = symbolsOf(transitions);

  // Step 1: transition table delta[stateId][char]
  const delta = new Map();
  for (const s of states) delta.set(s.id, new Map());
  for (const tr of transitions) {
    delta.get(tr.from)?.set(tr.symbol, tr.to);
  }

  // Step 2: Table filling distinguishable matrix
  const marked = Array.from({ length: n }, () => new Array(n).fill(false));
  const acceptingSet = new Set(states.filter((s) => s.isAccepting).map((s) => s.id));

  // Mark pairs where one is accepting and the other is not
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < i; j++) {
      const a = acceptingSet.has(states[i].id);
      const b = acceptingSet.has(states[j].id);
      if (a !== b) {
        marked[i][j] = true;
      }
    }
  }

  // Iterate until fixed point
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < i; j++) {
        if (!marked[i][j]) {
          for (const ch of alphabet) {
            const nextI = delta.get(states[i].id)?.get(ch);
            const nextJ = delta.get(states[j].id)?.get(ch);
            const idxI = states.findIndex((s) => s.id === nextI);
            const idxJ = states.findIndex((s) => s.id === nextJ);
            if (marked[Math.max(idxI, idxJ)][Math.min(idxI, idxJ)]) {
              marked[i][j] = true;
              changed = true;
              break;
            }
          }
        }
      }
    }
  }

  // Step 3: Group equivalent states
  const parent = new Map();
  for (const s of states) parent.set(s.id, s.id);
  function find(i) {
    if (parent.get(i) === i) return i;
    const r = find(parent.get(i));
    parent.set(i, r);
    return r;
  }
  function union(i, j) {
    parent.set(find(i), find(j));
  }

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < i; j++) {
      if (!marked[i][j]) {
        union(states[i].id, states[j].id);
      }
    }
  }

  const groups = new Map();
  for (const s of states) {
    const root = find(s.id);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root)?.push(s);
  }

  const minStates = [];
  const minTransitions = [];
  let gIdx = 0;
  const oldToNewState = new Map();

  for (const group of groups.values()) {
    const newId = `m_${gIdx++}`;
    for (const s of group) oldToNewState.set(s.id, newId);
    minStates.push({
      id: newId,
      label: group.map((s) => s.label || s.id).join(','),
      isStart: group.some((s) => s.isStart),
      isAccepting: group.some((s) => s.isAccepting),
      x: 120 + ((gIdx - 1) % 4) * 140,
      y: 100 + Math.floor((gIdx - 1) / 4) * 110,
    });
  }

  const seenTransitions = new Set();
  for (const tr of transitions) {
    const fromNew = oldToNewState.get(tr.from);
    const toNew = oldToNewState.get(tr.to);
    const key = `${fromNew}->${toNew}:${tr.symbol}`;
    if (!seenTransitions.has(key)) {
      seenTransitions.add(key);
      minTransitions.push({
        id: `mtr_${minTransitions.length + 1}`,
        from: fromNew,
        to: toNew,
        symbol: tr.symbol,
      });
    }
  }

  return {
    isDfa: true,
    alphabet,
    states: minStates,
    transitions: minTransitions,
  };
}

/** The message key of the error for a regular expression that cannot be read. */
const BAD_REGEX = 'prompts.badRegex';

/**
 * Converts regular expression to epsilon-NFA using Thompson's Construction.
 * Supports: letters/digits, '|' (union), '.' (concatenation implicit or explicit), '*' (Kleene), '+' (plus), '?' (optional), '()'
 * @param {string} regex
 * @returns {Automaton}
 */
export function regexToNfa(regex) {
  let stateCounter = 0;
  function newState() {
    return `q${stateCounter++}`;
  }

  // Insert explicit concatenation operators '.'
  const formatted = [];
  for (let i = 0; i < regex.length; i++) {
    const c1 = regex[i];
    formatted.push(c1);
    if (i + 1 < regex.length) {
      const c2 = regex[i + 1];
      if (!'(|.'.includes(c1) && !')|.*+?'.includes(c2)) {
        formatted.push('.');
      }
    }
  }

  // Shunting-yard to convert infix regex to postfix
  const prec = { '|': 1, '.': 2, '*': 3, '+': 3, '?': 3 };
  const postfix = [];
  const opStack = [];

  for (const token of formatted) {
    if (token === '(') {
      opStack.push(token);
    } else if (token === ')') {
      while (opStack.length > 0 && opStack[opStack.length - 1] !== '(') {
        postfix.push(opStack.pop());
      }
      if (opStack.pop() !== '(') throw new Error(BAD_REGEX);
    } else if (prec[token]) {
      while (
        opStack.length > 0 &&
        opStack[opStack.length - 1] !== '(' &&
        prec[opStack[opStack.length - 1]] >= prec[token]
      ) {
        postfix.push(opStack.pop());
      }
      opStack.push(token);
    } else {
      postfix.push(token);
    }
  }
  if (opStack.includes('(')) throw new Error(BAD_REGEX);
  while (opStack.length > 0) postfix.push(opStack.pop());

  // Build Thompson fragments
  const stack = [];
  const popFragment = () => {
    const frag = stack.pop();
    if (!frag) throw new Error(BAD_REGEX);
    return frag;
  };
  /** @type {AutomatonTransition[]} */
  const allTransitions = [];
  let trId = 1;

  for (const token of postfix) {
    if (token === '*') {
      const frag = popFragment();
      const s = newState();
      const a = newState();
      allTransitions.push({ id: `t${trId++}`, from: s, to: frag.start, symbol: EPSILON });
      allTransitions.push({ id: `t${trId++}`, from: s, to: a, symbol: EPSILON });
      allTransitions.push({ id: `t${trId++}`, from: frag.accept, to: frag.start, symbol: EPSILON });
      allTransitions.push({ id: `t${trId++}`, from: frag.accept, to: a, symbol: EPSILON });
      stack.push({ start: s, accept: a });
    } else if (token === '+') {
      const frag = popFragment();
      const s = newState();
      const a = newState();
      allTransitions.push({ id: `t${trId++}`, from: s, to: frag.start, symbol: EPSILON });
      allTransitions.push({ id: `t${trId++}`, from: frag.accept, to: frag.start, symbol: EPSILON });
      allTransitions.push({ id: `t${trId++}`, from: frag.accept, to: a, symbol: EPSILON });
      stack.push({ start: s, accept: a });
    } else if (token === '?') {
      const frag = popFragment();
      const s = newState();
      const a = newState();
      allTransitions.push({ id: `t${trId++}`, from: s, to: frag.start, symbol: EPSILON });
      allTransitions.push({ id: `t${trId++}`, from: s, to: a, symbol: EPSILON });
      allTransitions.push({ id: `t${trId++}`, from: frag.accept, to: a, symbol: EPSILON });
      stack.push({ start: s, accept: a });
    } else if (token === '|') {
      const f2 = popFragment();
      const f1 = popFragment();
      const s = newState();
      const a = newState();
      allTransitions.push({ id: `t${trId++}`, from: s, to: f1.start, symbol: EPSILON });
      allTransitions.push({ id: `t${trId++}`, from: s, to: f2.start, symbol: EPSILON });
      allTransitions.push({ id: `t${trId++}`, from: f1.accept, to: a, symbol: EPSILON });
      allTransitions.push({ id: `t${trId++}`, from: f2.accept, to: a, symbol: EPSILON });
      stack.push({ start: s, accept: a });
    } else if (token === '.') {
      const f2 = popFragment();
      const f1 = popFragment();
      allTransitions.push({ id: `t${trId++}`, from: f1.accept, to: f2.start, symbol: EPSILON });
      stack.push({ start: f1.start, accept: f2.accept });
    } else {
      // Literal character
      const s = newState();
      const a = newState();
      allTransitions.push({ id: `t${trId++}`, from: s, to: a, symbol: token });
      stack.push({ start: s, accept: a });
    }
  }

  const finalFrag = popFragment();
  if (stack.length > 0) throw new Error(BAD_REGEX);
  const allStateIds = new Set();
  for (const tr of allTransitions) {
    allStateIds.add(tr.from);
    allStateIds.add(tr.to);
  }
  allStateIds.add(finalFrag.start);
  allStateIds.add(finalFrag.accept);

  const states = Array.from(allStateIds).map((id, i) => ({
    id,
    label: id,
    isStart: id === finalFrag.start,
    isAccepting: id === finalFrag.accept,
    x: 80 + (i % 6) * 90,
    y: 80 + Math.floor(i / 6) * 90,
  }));

  const alphabet = Array.from(new Set(allTransitions.map((t) => t.symbol).filter((s) => s !== EPSILON))).sort();

  return {
    isDfa: false,
    alphabet,
    states,
    transitions: allTransitions,
  };
}

/**
 * Computes complement automaton (Sigma* \ L). An NFA becomes a DFA first, and missing transitions
 * lead to a trap state: only then do swapped final states accept exactly the other words.
 * @param {Automaton} aut
 */
export function complementDfa(aut) {
  const dfa = completeDfa(aut);
  return { ...dfa, states: dfa.states.map((s) => ({ ...s, isAccepting: !s.isAccepting })) };
}

/**
 * Computes product automaton for Union or Intersection.
 * @param {Automaton} a1
 * @param {Automaton} a2
 * @param {'union' | 'intersection'} op
 */
export function productAutomaton(a1, a2, op = 'union') {
  const alphabet = Array.from(new Set([...a1.alphabet, ...a2.alphabet])).sort();
  const prodStates = [];
  const prodTransitions = [];
  let trId = 1;

  for (const s1 of a1.states) {
    for (const s2 of a2.states) {
      const isAccepting = op === 'union' ? s1.isAccepting || s2.isAccepting : s1.isAccepting && s2.isAccepting;
      prodStates.push({
        id: `(${s1.id},${s2.id})`,
        label: `${s1.label || s1.id},${s2.label || s2.id}`,
        isStart: s1.isStart && s2.isStart,
        isAccepting,
      });
    }
  }

  for (const s1 of a1.states) {
    for (const s2 of a2.states) {
      const fromId = `(${s1.id},${s2.id})`;
      for (const a of alphabet) {
        const tr1 = a1.transitions.find((t) => t.from === s1.id && t.symbol === a);
        const tr2 = a2.transitions.find((t) => t.from === s2.id && t.symbol === a);
        if (tr1 && tr2) {
          prodTransitions.push({
            id: `ptr_${trId++}`,
            from: fromId,
            to: `(${tr1.to},${tr2.to})`,
            symbol: a,
          });
        }
      }
    }
  }

  return {
    isDfa: true,
    alphabet,
    states: prodStates,
    transitions: prodTransitions,
  };
}
