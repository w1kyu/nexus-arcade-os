// @ts-check

/** More variables than this make a table that nobody can read and that blocks the page. */
const MAX_VARIABLES = 10;

/**
 * Standardizes boolean expression symbols into JavaScript operators.
 * @param {string} expr
 */
export function standardizeExpression(expr) {
  return expr
    .trim()
    .replace(/\btrue\b/gi, '1')
    .replace(/\bfalse\b/gi, '0')
    .replace(/∧|·|\*|&+|\band\b/gi, ' && ')
    .replace(/∨|\+|\|+|\bor\b/gi, ' || ')
    .replace(/¬|!|~|\bnot\b/gi, ' ! ')
    .replace(/⊕|\^|\bxor\b/gi, ' !== ');
}

/**
 * Extracts unique variable names sorted alphabetically. A name is one letter with optional digits
 * (A, B, C1), so that AB means A AND B.
 * @param {string} expr
 * @returns {string[]}
 */
export function extractVariables(expr) {
  return Array.from(new Set(standardizeExpression(expr).match(/[A-Za-z][0-9_]*/g) || [])).sort();
}

/**
 * Evaluates expression with variable assignments using a safe recursive descent parser.
 * Throws when the expression has an error.
 * @param {string} expr
 * @param {Record<string, number>} vars
 */
function evaluate(expr, vars) {
  const std = standardizeExpression(expr);
  let pos = 0;

  function skipWhitespace() {
    while (pos < std.length && /\s/.test(std[pos])) pos++;
  }

  function parsePrimary() {
    let value = parseOperand();
    skipWhitespace();
    // Postfix prime notation: A' -> !A, (A+B)' -> !(A+B)
    while (std[pos] === "'") {
      pos++;
      value = !value;
      skipWhitespace();
    }
    return value;
  }

  function parseOperand() {
    skipWhitespace();
    if (std[pos] === '(') {
      pos++; // consume '('
      const val = parseOr();
      skipWhitespace();
      if (std[pos] !== ')') throw new Error('Missing )');
      pos++; // consume ')'
      return val;
    }

    if (std[pos] === '!' && std[pos + 1] !== '=') {
      pos++;
      return !parsePrimary();
    }

    const [token] = std.slice(pos).match(/^(?:[A-Za-z][0-9_]*|[01])/) ?? [];
    if (!token) throw new Error(`Unexpected "${std[pos] ?? 'end'}"`);
    pos += token.length;
    return token === '1' || Boolean(vars[token]);
  }

  function parseAnd() {
    let left = parsePrimary();
    skipWhitespace();
    while (pos < std.length) {
      if (std.startsWith('&&', pos)) pos += 2;
      else if (!/^(?:[A-Za-z0-9(]|!(?!=))/.test(std.slice(pos))) break; // AB, A(B+C) and A !B are an AND
      const right = parsePrimary();
      left = left && right;
      skipWhitespace();
    }
    return left;
  }

  // XOR binds between AND and OR, as in JavaScript, C and Python: A | B ^ C is A | (B ^ C).
  function parseXor() {
    let left = parseAnd();
    skipWhitespace();
    while (std.startsWith('!==', pos)) {
      pos += 3;
      const right = parseAnd();
      left = left !== right;
      skipWhitespace();
    }
    return left;
  }

  function parseOr() {
    let left = parseXor();
    skipWhitespace();
    while (std.startsWith('||', pos)) {
      pos += 2;
      const right = parseXor();
      left = left || right;
      skipWhitespace();
    }
    return left;
  }

  const result = parseOr();
  if (pos < std.length) throw new Error(`Unexpected "${std[pos]}"`);
  return result ? 1 : 0;
}

/**
 * Evaluates expression with variable assignments. An expression with an error is 0.
 * @param {string} expr
 * @param {Record<string, number>} vars
 */
export function evaluateBoolean(expr, vars) {
  try {
    return evaluate(expr, vars);
  } catch {
    return 0;
  }
}

/** Can the expression be shown as a table? @param {string} expr */
export function isValidExpression(expr) {
  const count = extractVariables(expr).length;
  if (count === 0 || count > MAX_VARIABLES) return false;
  try {
    evaluate(expr, {});
    return true;
  } catch {
    return false;
  }
}

/**
 * Generates truth table for boolean expression.
 * @param {string} expr
 */
export function generateExpressionTruthTable(expr) {
  if (!isValidExpression(expr)) return null;
  const vars = extractVariables(expr);
  const n = vars.length;

  const numRows = Math.pow(2, n);
  const rows = [];
  let trueCount = 0;

  for (let r = 0; r < numRows; r++) {
    const assignment = {};
    for (let bit = 0; bit < n; bit++) {
      assignment[vars[bit]] = (r >> (n - 1 - bit)) & 1;
    }
    const val = evaluateBoolean(expr, assignment);
    if (val === 1) trueCount++;
    rows.push({ assignment, result: val });
  }

  const classification = trueCount === numRows ? 'tautology' : trueCount === 0 ? 'contradiction' : 'contingency';

  return {
    variables: vars,
    rows,
    classification,
    minterms: rows.map((r, i) => (r.result === 1 ? i : -1)).filter((i) => i >= 0),
  };
}

/**
 * Checks equivalence of two boolean expressions.
 * @param {string} expr1
 * @param {string} expr2
 */
export function checkEquivalence(expr1, expr2) {
  const vars = Array.from(new Set([...extractVariables(expr1), ...extractVariables(expr2)])).sort();
  const n = vars.length;
  const numRows = Math.pow(2, n);

  for (let r = 0; r < numRows; r++) {
    const assignment = {};
    for (let bit = 0; bit < n; bit++) {
      assignment[vars[bit]] = (r >> (n - 1 - bit)) & 1;
    }
    const val1 = evaluateBoolean(expr1, assignment);
    const val2 = evaluateBoolean(expr2, assignment);
    if (val1 !== val2) {
      return { equivalent: false, counterExample: assignment };
    }
  }
  return { equivalent: true, counterExample: null };
}

/**
 * Gray code order for Karnaugh maps.
 */
export const GRAY_2 = ['00', '01', '11', '10'];
export const GRAY_1 = ['0', '1'];

/**
 * Builds Karnaugh Map grid data for 2, 3, or 4 variables.
 * @param {string} expr
 */
export function buildKarnaughMap(expr) {
  const vars = extractVariables(expr);
  const n = vars.length;
  if (n < 2 || n > 4) return null;

  let rowVars = [];
  let colVars = [];
  let rowLabels = [];
  let colLabels = [];

  if (n === 2) {
    rowVars = [vars[0]];
    colVars = [vars[1]];
    rowLabels = GRAY_1;
    colLabels = GRAY_1;
  } else if (n === 3) {
    rowVars = [vars[0]];
    colVars = [vars[1], vars[2]];
    rowLabels = GRAY_1;
    colLabels = GRAY_2;
  } else if (n === 4) {
    rowVars = [vars[0], vars[1]];
    colVars = [vars[2], vars[3]];
    rowLabels = GRAY_2;
    colLabels = GRAY_2;
  }

  const grid = [];
  for (let r = 0; r < rowLabels.length; r++) {
    const row = [];
    for (let c = 0; c < colLabels.length; c++) {
      const assignment = {};
      const rowBits = rowLabels[r];
      const colBits = colLabels[c];

      rowVars.forEach((v, idx) => (assignment[v] = Number(rowBits[idx])));
      colVars.forEach((v, idx) => (assignment[v] = Number(colBits[idx])));

      const res = evaluateBoolean(expr, assignment);
      row.push({ assignment, result: res });
    }
    grid.push(row);
  }

  return {
    vars,
    rowVars: rowVars.join(''),
    colVars: colVars.join(''),
    rowLabels,
    colLabels,
    grid,
  };
}

/**
 * Finds prime implicants for a set of integer terms.
 * @param {number[]} terms
 * @param {number} n
 * @returns {string[]}
 */
export function findPrimeImplicants(terms, n) {
  if (terms.length === 0) return [];
  if (terms.length === Math.pow(2, n)) return ['-'.repeat(n)];

  function toBin(m) {
    return m.toString(2).padStart(n, '0');
  }

  function countOnes(str) {
    return str.split('').filter((c) => c === '1').length;
  }

  function combine(s1, s2) {
    let diff = 0;
    let res = '';
    for (let i = 0; i < s1.length; i++) {
      if (s1[i] !== s2[i]) {
        diff++;
        res += '-';
      } else {
        res += s1[i];
      }
    }
    return diff === 1 ? res : null;
  }

  let groups = new Map();
  for (const m of terms) {
    const bin = toBin(m);
    const ones = countOnes(bin);
    if (!groups.has(ones)) groups.set(ones, new Set());
    groups.get(ones)?.add(bin);
  }

  const primeImplicants = new Set();

  while (groups.size > 0) {
    const nextGroups = new Map();
    const used = new Set();
    const sortedCounts = Array.from(groups.keys()).sort((a, b) => a - b);

    for (let i = 0; i < sortedCounts.length - 1; i++) {
      const c1 = sortedCounts[i];
      const c2 = sortedCounts[i + 1];
      if (c2 - c1 !== 1) continue;

      const set1 = groups.get(c1);
      const set2 = groups.get(c2);

      for (const t1 of set1) {
        for (const t2 of set2) {
          const combined = combine(t1, t2);
          if (combined) {
            used.add(t1);
            used.add(t2);
            const ones = countOnes(combined.replace(/-/g, '0'));
            if (!nextGroups.has(ones)) nextGroups.set(ones, new Set());
            nextGroups.get(ones)?.add(combined);
          }
        }
      }
    }

    for (const groupTerms of groups.values()) {
      for (const t of groupTerms) {
        if (!used.has(t)) primeImplicants.add(t);
      }
    }

    groups = nextGroups;
  }

  return Array.from(primeImplicants);
}

/** Search steps for the smallest cover; enough for an exact answer with 4 variables and most larger ones. */
const COVER_STEPS = 20000;

/**
 * Picks the fewest prime implicants (then the fewest literals) that cover all terms.
 * shortcut: after COVER_STEPS the best cover so far counts, use a real set cover solver if 10 variables must be exact.
 * @param {string[]} primes
 * @param {number[]} terms
 * @param {number} n
 * @returns {string[]}
 */
function smallestCover(primes, terms, n) {
  const cost = (pi) => 1000 + pi.replace(/-/g, '').length;
  const covers = primes.map((pi) => {
    const care = parseInt(pi.replace(/[01]/g, '1').replace(/-/g, '0'), 2);
    const value = parseInt(pi.replace(/-/g, '0'), 2);
    return new Set(terms.filter((m) => (m & care) === value));
  });
  const candidates = new Map(terms.map((m) => [m, primes.map((_, i) => i).filter((i) => covers[i].has(m))]));

  let best = primes.map((_, i) => i);
  let bestCost = Infinity;
  let steps = 0;

  /** @param {number[]} open @param {number[]} chosen @param {number} spent */
  function search(open, chosen, spent) {
    if (open.length === 0) {
      if (spent < bestCost) [best, bestCost] = [chosen, spent];
      return;
    }
    if (bestCost < Infinity && (steps++ > COVER_STEPS || spent + 1000 >= bestCost)) return;
    // The term with the fewest choices first: an essential prime implicant has no alternative.
    const next = open.reduce((a, b) => (candidates.get(b).length < candidates.get(a).length ? b : a));
    const gain = (i) => open.filter((m) => covers[i].has(m)).length;
    const order = candidates.get(next).map((i) => ({ i, gain: gain(i) }));
    order.sort((a, b) => b.gain - a.gain || cost(primes[a.i]) - cost(primes[b.i]));
    for (const { i } of order) {
      search(
        open.filter((m) => !covers[i].has(m)),
        [...chosen, i],
        spent + cost(primes[i]),
      );
    }
  }
  search(terms, [], 0);

  return best.sort((a, b) => a - b).map((i) => primes[i]);
}

/**
 * Quine-McCluskey minimization algorithm
 * @param {number[]} minterms - List of integer minterms
 * @param {string[]} variables - Variable names
 */
export function quineMcCluskey(minterms, variables) {
  const n = variables.length;
  if (minterms.length === 0) return { dnf: '0', cnf: '0', primeImplicants: [] };
  if (minterms.length === Math.pow(2, n)) return { dnf: '1', cnf: '1', primeImplicants: ['1'] };

  const piList = findPrimeImplicants(minterms, n);

  // Form DNF expression
  const termsDnf = smallestCover(piList, minterms, n).map((pi) => {
    let term = '';
    for (let i = 0; i < pi.length; i++) {
      if (pi[i] === '1') term += variables[i];
      else if (pi[i] === '0') term += `${variables[i]}'`;
    }
    return term || '1';
  });

  const dnf = termsDnf.join(' + ') || '0';

  // Form CNF expression using maxterms
  const maxterms = [];
  const maxVal = Math.pow(2, n);
  for (let i = 0; i < maxVal; i++) {
    if (!minterms.includes(i)) maxterms.push(i);
  }

  const termsCnf = smallestCover(findPrimeImplicants(maxterms, n), maxterms, n)
    .map((pi) => {
      const parts = [];
      for (let i = 0; i < pi.length; i++) {
        if (pi[i] === '0') parts.push(variables[i]);
        else if (pi[i] === '1') parts.push(`${variables[i]}'`);
      }
      return parts.length > 0 ? `(${parts.join(' + ')})` : '';
    })
    .filter(Boolean);

  const cnf = termsCnf.join(' · ') || '1';

  return {
    dnf,
    cnf,
    primeImplicants: piList,
  };
}
