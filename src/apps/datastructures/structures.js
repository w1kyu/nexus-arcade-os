// @ts-check

// ─── 1. Dynamic Array ──────────────────────────────────────────────────────────
export class DynamicArrayModel {
  constructor(initialCapacity = 4) {
    this.capacity = initialCapacity;
    /** @type {Array<number|null>} */
    this.data = new Array(this.capacity).fill(null);
    this.size = 0;
  }

  *insert(val, index = this.size) {
    yield { type: 'highlight', line: 1, message: 'steps.insertAt', vars: { val, index } };
    if (this.size >= this.capacity) {
      yield {
        type: 'highlight',
        line: 2,
        message: 'steps.arrayFull',
        vars: { size: this.size, capacity: this.capacity },
      };
      const newCap = this.capacity * 2;
      const newData = new Array(newCap).fill(null);
      for (let i = 0; i < this.size; i++) {
        newData[i] = this.data[i];
      }
      this.capacity = newCap;
      this.data = newData;
      yield { type: 'resize', capacity: newCap, message: 'steps.resized', vars: { capacity: newCap } };
    }

    const targetIdx = Math.max(0, Math.min(this.size, index));
    // Shift elements right
    for (let i = this.size; i > targetIdx; i--) {
      this.data[i] = this.data[i - 1];
      yield { type: 'shift', from: i - 1, to: i, line: 3 };
    }
    this.data[targetIdx] = val;
    this.size++;
    yield {
      type: 'set',
      index: targetIdx,
      value: val,
      line: 4,
      message: 'steps.placed',
      vars: { val, index: targetIdx },
    };
  }

  *delete(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.size) {
      yield { type: 'error', message: 'steps.outOfBounds' };
      return;
    }
    yield { type: 'highlight', line: 1, message: 'steps.deleteAt', vars: { index } };
    const val = this.data[index];
    for (let i = index; i < this.size - 1; i++) {
      this.data[i] = this.data[i + 1];
      yield { type: 'shift', from: i + 1, to: i, line: 2 };
    }
    this.data[this.size - 1] = null;
    this.size--;
    yield { type: 'finish', message: 'steps.deletedSize', vars: { val, size: this.size } };
  }

  *search(val) {
    yield { type: 'highlight', line: 1, message: 'steps.searching', vars: { val } };
    for (let i = 0; i < this.size; i++) {
      yield {
        type: 'compare',
        index: i,
        line: 2,
        message: 'steps.checkingIndex',
        vars: { index: i, value: this.data[i] },
      };
      if (this.data[i] === val) {
        yield { type: 'found', index: i, line: 3, message: 'steps.foundAtIndex', vars: { val, index: i } };
        return i;
      }
    }
    yield { type: 'notFound', line: 4, message: 'steps.notInArray', vars: { val } };
    return -1;
  }
}

// ─── 2. Stack & Queue & Circular Buffer ───────────────────────────────────────
export class StackModel {
  constructor() {
    /** @type {number[]} */
    this.items = [];
  }

  *push(val) {
    yield { type: 'highlight', line: 1, message: 'steps.push', vars: { val } };
    this.items.push(val);
    yield { type: 'push', value: val, line: 2, message: 'steps.pushed', vars: { val, top: val } };
  }

  *pop() {
    if (this.items.length === 0) {
      yield { type: 'error', message: 'steps.stackEmpty' };
      return null;
    }
    yield { type: 'highlight', line: 1, message: 'steps.pop' };
    const val = this.items.pop();
    yield { type: 'pop', value: val, line: 2, message: 'steps.popped', vars: { val } };
    return val;
  }
}

export class QueueModel {
  constructor() {
    /** @type {number[]} */
    this.items = [];
  }

  *enqueue(val) {
    yield { type: 'highlight', line: 1, message: 'steps.enqueue', vars: { val } };
    this.items.push(val);
    yield { type: 'enqueue', value: val, line: 2, message: 'steps.enqueued', vars: { val } };
  }

  *dequeue() {
    if (this.items.length === 0) {
      yield { type: 'error', message: 'steps.queueEmpty' };
      return null;
    }
    yield { type: 'highlight', line: 1, message: 'steps.dequeue' };
    const val = this.items.shift();
    yield { type: 'dequeue', value: val, line: 2, message: 'steps.dequeued', vars: { val } };
    return val;
  }
}

export class CircularBufferModel {
  constructor(capacity = 6) {
    this.capacity = capacity;
    /** @type {Array<number|null>} */
    this.buffer = new Array(capacity).fill(null);
    this.head = 0;
    this.tail = 0;
    this.count = 0;
  }

  *enqueue(val) {
    if (this.count >= this.capacity) {
      yield { type: 'error', message: 'steps.bufferFull' };
      return;
    }
    yield { type: 'highlight', line: 1, message: 'steps.enqueueIndex', vars: { val, index: this.tail } };
    this.buffer[this.tail] = val;
    this.tail = (this.tail + 1) % this.capacity;
    this.count++;
    yield { type: 'set', line: 2, message: 'steps.stored', vars: { val, head: this.head, tail: this.tail } };
  }

  *dequeue() {
    if (this.count === 0) {
      yield { type: 'error', message: 'steps.bufferEmpty' };
      return null;
    }
    yield { type: 'highlight', line: 1, message: 'steps.dequeueIndex', vars: { index: this.head } };
    const val = this.buffer[this.head];
    this.buffer[this.head] = null;
    this.head = (this.head + 1) % this.capacity;
    this.count--;
    yield { type: 'finish', message: 'steps.removed', vars: { val, head: this.head, tail: this.tail } };
    return val;
  }
}

// ─── 3. Linked Lists ──────────────────────────────────────────────────────────
export class LinkedListModel {
  constructor(isDoubly = false) {
    this.isDoubly = isDoubly;
    /** @type {Array<{ val: number, id: string }>} */
    this.nodes = [];
  }

  *insertHead(val) {
    yield { type: 'highlight', line: 1, message: 'steps.insertHead', vars: { val } };
    this.nodes.unshift({ val, id: `n_${Date.now()}_${Math.random()}` });
    yield { type: 'finish', line: 2, message: 'steps.nowHead', vars: { val } };
  }

  *insertTail(val) {
    yield { type: 'highlight', line: 1, message: 'steps.insertTail', vars: { val } };
    this.nodes.push({ val, id: `n_${Date.now()}_${Math.random()}` });
    yield { type: 'finish', line: 2, message: 'steps.appended', vars: { val } };
  }

  *delete(val) {
    yield { type: 'highlight', line: 1, message: 'steps.searchDelete', vars: { val } };
    for (let i = 0; i < this.nodes.length; i++) {
      yield { type: 'compare', index: i, line: 2, message: 'steps.checkingNode', vars: { val: this.nodes[i].val } };
      if (this.nodes[i].val === val) {
        this.nodes.splice(i, 1);
        yield { type: 'finish', line: 3, message: 'steps.deletedNode', vars: { val } };
        return true;
      }
    }
    yield { type: 'notFound', line: 4, message: 'steps.valueNotFound', vars: { val } };
    return false;
  }

  *search(val) {
    yield { type: 'highlight', line: 1, message: 'steps.traverse', vars: { val } };
    for (let i = 0; i < this.nodes.length; i++) {
      yield {
        type: 'compare',
        index: i,
        line: 2,
        message: 'steps.inspecting',
        vars: { pos: i, val: this.nodes[i].val },
      };
      if (this.nodes[i].val === val) {
        yield { type: 'found', index: i, line: 3, message: 'steps.foundAtPosition', vars: { val, pos: i } };
        return i;
      }
    }
    yield { type: 'notFound', line: 4, message: 'steps.notInList', vars: { val } };
    return -1;
  }
}

// ─── 4. BST & AVL Tree ────────────────────────────────────────────────────────
export class TreeNode {
  constructor(val) {
    this.val = val;
    this.left = null;
    this.right = null;
    this.height = 1;
  }
}

export class TreeModel {
  constructor(isAvl = false) {
    this.isAvl = isAvl;
    /** @type {TreeNode | null} */
    this.root = null;
  }

  getHeight(node) {
    return node ? node.height : 0;
  }

  getBalance(node) {
    return node ? this.getHeight(node.left) - this.getHeight(node.right) : 0;
  }

  updateHeight(node) {
    if (node) {
      node.height = 1 + Math.max(this.getHeight(node.left), this.getHeight(node.right));
    }
  }

  rotateRight(y) {
    const x = y.left;
    const T2 = x.right;
    x.right = y;
    y.left = T2;
    this.updateHeight(y);
    this.updateHeight(x);
    return x;
  }

  rotateLeft(x) {
    const y = x.right;
    const T2 = y.left;
    y.left = x;
    x.right = T2;
    this.updateHeight(x);
    this.updateHeight(y);
    return y;
  }

  *insert(val) {
    yield { type: 'highlight', line: 1, message: 'steps.insertTree', vars: { val, type: this.isAvl ? 'AVL' : 'BST' } };
    const self = this;

    function* insertNode(node, v) {
      if (!node) {
        yield { type: 'createNode', value: v, message: 'steps.created', vars: { val: v } };
        return new TreeNode(v);
      }

      yield { type: 'compare', nodeVal: node.val, message: 'steps.compare', vars: { a: v, b: node.val } };
      if (v < node.val) {
        node.left = yield* insertNode(node.left, v);
      } else if (v > node.val) {
        node.right = yield* insertNode(node.right, v);
      } else {
        yield { type: 'error', message: 'steps.exists', vars: { val: v } };
        return node;
      }

      self.updateHeight(node);
      const balance = self.getBalance(node);

      if (self.isAvl) {
        // LL Case
        if (balance > 1 && v < node.left.val) {
          yield {
            type: 'rotate',
            rotation: 'Right (LL)',
            nodeVal: node.val,
            message: 'steps.rotateLL',
            vars: { node: node.val },
          };
          return self.rotateRight(node);
        }
        // RR Case
        if (balance < -1 && v > node.right.val) {
          yield {
            type: 'rotate',
            rotation: 'Left (RR)',
            nodeVal: node.val,
            message: 'steps.rotateRR',
            vars: { node: node.val },
          };
          return self.rotateLeft(node);
        }
        // LR Case
        if (balance > 1 && v > node.left.val) {
          yield {
            type: 'rotate',
            rotation: 'Left-Right (LR)',
            nodeVal: node.val,
            message: 'steps.rotateLR',
            vars: { node: node.val },
          };
          node.left = self.rotateLeft(node.left);
          return self.rotateRight(node);
        }
        // RL Case
        if (balance < -1 && v < node.right.val) {
          yield {
            type: 'rotate',
            rotation: 'Right-Left (RL)',
            nodeVal: node.val,
            message: 'steps.rotateRL',
            vars: { node: node.val },
          };
          node.right = self.rotateRight(node.right);
          return self.rotateLeft(node);
        }
      }

      return node;
    }

    this.root = yield* insertNode(this.root, val);
    yield { type: 'finish', message: 'steps.inserted', vars: { val } };
  }

  *search(val) {
    yield { type: 'highlight', line: 1, message: 'steps.searchTree', vars: { val } };
    let curr = this.root;
    while (curr) {
      yield { type: 'compare', nodeVal: curr.val, message: 'steps.visiting', vars: { val: curr.val } };
      if (curr.val === val) {
        yield { type: 'found', nodeVal: curr.val, message: 'steps.found', vars: { val } };
        return curr;
      }
      if (val < curr.val) curr = curr.left;
      else curr = curr.right;
    }
    yield { type: 'notFound', message: 'steps.notInTree', vars: { val } };
    return null;
  }

  *delete(val) {
    yield { type: 'highlight', line: 1, message: 'steps.deleteTree', vars: { val } };
    const self = this;

    function* deleteNode(node, v) {
      if (!node) {
        yield { type: 'notFound', message: 'steps.notFoundToDelete', vars: { val: v } };
        return null;
      }

      yield { type: 'compare', nodeVal: node.val, message: 'steps.compare', vars: { a: v, b: node.val } };
      if (v < node.val) {
        node.left = yield* deleteNode(node.left, v);
      } else if (v > node.val) {
        node.right = yield* deleteNode(node.right, v);
      } else {
        // Node with 0 or 1 child
        if (!node.left || !node.right) {
          const temp = node.left || node.right;
          yield { type: 'removeNode', nodeVal: v, message: 'steps.removingNode', vars: { val: v } };
          return temp;
        }
        // Node with 2 children: find in-order successor (smallest in right subtree)
        let succ = node.right;
        while (succ.left) succ = succ.left;
        yield { type: 'successor', nodeVal: succ.val, message: 'steps.successor', vars: { val: succ.val } };
        node.val = succ.val;
        node.right = yield* deleteNode(node.right, succ.val);
      }

      self.updateHeight(node);
      const balance = self.getBalance(node);

      if (self.isAvl) {
        if (balance > 1 && self.getBalance(node.left) >= 0) return self.rotateRight(node);
        if (balance > 1 && self.getBalance(node.left) < 0) {
          node.left = self.rotateLeft(node.left);
          return self.rotateRight(node);
        }
        if (balance < -1 && self.getBalance(node.right) <= 0) return self.rotateLeft(node);
        if (balance < -1 && self.getBalance(node.right) > 0) {
          node.right = self.rotateRight(node.right);
          return self.rotateLeft(node);
        }
      }

      return node;
    }

    this.root = yield* deleteNode(this.root, val);
    yield { type: 'finish', message: 'steps.deletedTree', vars: { val } };
  }
}

// ─── 5. Binary Heap ───────────────────────────────────────────────────────────
export class BinaryHeapModel {
  /**
   * @param {'max' | 'min'} type
   */
  constructor(type = 'max') {
    this.type = type;
    /** @type {number[]} */
    this.heap = [];
  }

  isBetter(a, b) {
    return this.type === 'max' ? a > b : a < b;
  }

  *insert(val) {
    yield { type: 'highlight', line: 1, message: 'steps.insertHeap', vars: { val } };
    this.heap.push(val);
    let i = this.heap.length - 1;
    yield { type: 'set', index: i, value: val, message: 'steps.addedAt', vars: { val, index: i } };

    // Bubble up
    while (i > 0) {
      const parent = Math.floor((i - 1) / 2);
      yield {
        type: 'compare',
        indices: [i, parent],
        message: 'steps.compareParent',
        vars: { child: this.heap[i], parent: this.heap[parent] },
      };
      if (this.isBetter(this.heap[i], this.heap[parent])) {
        yield {
          type: 'swap',
          indices: [i, parent],
          message: 'steps.swap',
          vars: { a: this.heap[i], b: this.heap[parent] },
        };
        const tmp = this.heap[i];
        this.heap[i] = this.heap[parent];
        this.heap[parent] = tmp;
        i = parent;
      } else {
        break;
      }
    }
    yield { type: 'finish', message: 'steps.heapRestored' };
  }

  *extract() {
    if (this.heap.length === 0) {
      yield { type: 'error', message: 'steps.heapEmpty' };
      return null;
    }
    const rootVal = this.heap[0];
    yield { type: 'highlight', line: 1, message: 'steps.extractRoot', vars: { val: rootVal } };
    const last = this.heap.pop();
    if (this.heap.length === 0) {
      yield { type: 'finish', message: 'steps.extractedLast', vars: { val: rootVal } };
      return rootVal;
    }

    this.heap[0] = last;
    yield { type: 'set', index: 0, value: last, message: 'steps.movedLast', vars: { val: last } };

    // Sink down
    let i = 0;
    const n = this.heap.length;
    while (true) {
      let target = i;
      const left = 2 * i + 1;
      const right = 2 * i + 2;

      if (left < n) {
        yield { type: 'compare', indices: [left, target] };
        if (this.isBetter(this.heap[left], this.heap[target])) target = left;
      }
      if (right < n) {
        yield { type: 'compare', indices: [right, target] };
        if (this.isBetter(this.heap[right], this.heap[target])) target = right;
      }

      if (target !== i) {
        yield {
          type: 'swap',
          indices: [i, target],
          message: 'steps.swapChild',
          vars: { val: this.heap[i], child: this.heap[target] },
        };
        const tmp = this.heap[i];
        this.heap[i] = this.heap[target];
        this.heap[target] = tmp;
        i = target;
      } else {
        break;
      }
    }

    yield { type: 'finish', message: 'steps.extracted', vars: { val: rootVal } };
    return rootVal;
  }
}

// ─── 6. Hash Table ────────────────────────────────────────────────────────────
export class HashTableModel {
  /**
   * @param {'chaining' | 'linear' | 'quadratic'} mode
   * @param {number} capacity
   */
  constructor(mode = 'chaining', capacity = 7) {
    this.mode = mode;
    this.capacity = capacity;
    /** @type {any[]} */
    this.buckets = Array.from({ length: capacity }, () => (mode === 'chaining' ? [] : null));
    this.count = 0;
  }

  hash(val) {
    const num =
      typeof val === 'number'
        ? val
        : String(val)
            .split('')
            .reduce((acc, c) => acc + c.charCodeAt(0), 0);
    return Math.abs(num) % this.capacity;
  }

  getLoadFactor() {
    return Math.round((this.count / this.capacity) * 100) / 100;
  }

  *insert(val) {
    const h = this.hash(val);
    yield {
      type: 'highlight',
      line: 1,
      message: 'steps.hashCapacity',
      vars: { val, hash: h, capacity: this.capacity },
    };

    if (this.mode === 'chaining') {
      this.buckets[h].push(val);
      this.count++;
      yield { type: 'set', bucket: h, value: val, message: 'steps.chained', vars: { val, index: h } };
    } else {
      // Open addressing
      let i = 0;
      while (i < this.capacity) {
        const idx = (h + (this.mode === 'quadratic' ? i * i : i)) % this.capacity;
        yield { type: 'probe', index: idx, probeCount: i, message: 'steps.probe', vars: { count: i, index: idx } };
        if (this.buckets[idx] === null) {
          this.buckets[idx] = val;
          this.count++;
          yield { type: 'set', bucket: idx, value: val, message: 'steps.storedSlot', vars: { val, slot: idx } };
          return;
        }
        i++;
      }
      yield { type: 'error', message: 'steps.tableFull' };
    }

    if (this.getLoadFactor() > 0.75) {
      yield { type: 'rehash', message: 'steps.loadFactor', vars: { factor: this.getLoadFactor() } };
    }
  }

  *search(val) {
    const h = this.hash(val);
    yield { type: 'highlight', line: 1, message: 'steps.hash', vars: { val, hash: h } };

    if (this.mode === 'chaining') {
      const chain = this.buckets[h] || [];
      for (let i = 0; i < chain.length; i++) {
        yield { type: 'compare', bucket: h, chainIndex: i, message: 'steps.checkingItem', vars: { val: chain[i] } };
        if (chain[i] === val) {
          yield { type: 'found', bucket: h, message: 'steps.foundBucket', vars: { val, bucket: h } };
          return true;
        }
      }
    } else {
      let i = 0;
      while (i < this.capacity) {
        const idx = (h + (this.mode === 'quadratic' ? i * i : i)) % this.capacity;
        yield { type: 'probe', index: idx, message: 'steps.checkingSlot', vars: { slot: idx } };
        if (this.buckets[idx] === val) {
          yield { type: 'found', bucket: idx, message: 'steps.foundSlot', vars: { val, slot: idx } };
          return true;
        }
        if (this.buckets[idx] === null) break;
        i++;
      }
    }
    yield { type: 'notFound', message: 'steps.notFound', vars: { val } };
    return false;
  }
}

// ─── 7. Trie ──────────────────────────────────────────────────────────────────
export class TrieNode {
  constructor() {
    /** @type {Record<string, TrieNode>} */
    this.children = {};
    this.isEndOfWord = false;
  }
}

export class TrieModel {
  constructor() {
    this.root = new TrieNode();
  }

  *insert(word) {
    const w = String(word).toLowerCase();
    yield { type: 'highlight', line: 1, message: 'steps.insertWord', vars: { word: w } };
    // From the root each time: a step back replaces the nodes by copies.
    const chars = [...w];
    const nodeAt = (/** @type {number} */ depth) =>
      chars.slice(0, depth).reduce((node, char) => node.children[char], this.root);
    for (let i = 0; i < chars.length; i++) {
      const char = chars[i];
      yield { type: 'char', char, index: i, message: 'steps.processChar', vars: { char } };
      if (!nodeAt(i).children[char]) {
        nodeAt(i).children[char] = new TrieNode();
        yield { type: 'addNode', char, message: 'steps.createdBranch', vars: { char } };
      }
    }
    nodeAt(chars.length).isEndOfWord = true;
    yield { type: 'finish', message: 'steps.markedEnd', vars: { word: w } };
  }

  *search(word) {
    const w = String(word).toLowerCase();
    yield { type: 'highlight', line: 1, message: 'steps.searchWord', vars: { word: w } };
    let curr = this.root;
    for (let i = 0; i < w.length; i++) {
      const char = w[i];
      yield { type: 'char', char, index: i, message: 'steps.followBranch', vars: { char } };
      if (!curr.children[char]) {
        yield { type: 'notFound', message: 'steps.branchMissing', vars: { char } };
        return false;
      }
      curr = curr.children[char];
    }
    if (curr.isEndOfWord) {
      yield { type: 'found', message: 'steps.wordFound', vars: { word: w } };
      return true;
    }
    yield { type: 'notFound', message: 'steps.prefixOnly', vars: { word: w } };
    return false;
  }
}
