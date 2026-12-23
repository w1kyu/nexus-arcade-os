// @ts-check
// Helpers for Nexus Code: project folder tree, cross-file search, and web preview bundling.

/**
 * @typedef {object} TreeNode
 * @property {string} path
 * @property {string} name
 * @property {'file' | 'folder'} type
 * @property {number} [size]
 * @property {TreeNode[]} [children]
 */

/**
 * Recursively builds a folder tree for the given VFS path.
 * @param {any} fs
 * @param {string} rootPath
 * @returns {Promise<TreeNode>}
 */
export async function buildTree(fs, rootPath) {
  const stat = await fs.stat(rootPath);
  const name = rootPath.split('/').filter(Boolean).pop() || rootPath;
  if (!stat || stat.type !== 'folder') {
    return { path: rootPath, name, type: 'file', size: stat?.size ?? 0 };
  }

  const entries = await fs.list(rootPath).catch(() => []);
  const children = [];

  for (const entry of entries) {
    if (entry.type === 'folder') {
      children.push(await buildTree(fs, entry.path));
    } else {
      children.push({
        path: entry.path,
        name: entry.name,
        type: 'file',
        size: entry.size ?? 0,
      });
    }
  }

  // Sort folders first, then files alphabetically
  children.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });

  return {
    path: rootPath,
    name,
    type: 'folder',
    children,
  };
}

/**
 * Flattens tree into list of all file paths.
 * @param {TreeNode} node
 * @returns {string[]}
 */
export function flattenFilePaths(node) {
  if (node.type === 'file') return [node.path];
  const list = [];
  if (node.children) {
    for (const child of node.children) {
      list.push(...flattenFilePaths(child));
    }
  }
  return list;
}

/**
 * @typedef {object} SearchResultItem
 * @property {string} filePath
 * @property {string} fileName
 * @property {number} line
 * @property {number} column
 * @property {string} lineText
 * @property {string} matchText
 */

/**
 * Searches across text files in a project.
 * @param {any} fs
 * @param {string} rootPath
 * @param {string} query
 * @param {{ matchCase?: boolean, matchWholeWord?: boolean, useRegex?: boolean }} [options]
 * @returns {Promise<SearchResultItem[]>}
 */
export async function searchFiles(fs, rootPath, query, options = {}) {
  if (!query || !query.trim()) return [];

  const tree = await buildTree(fs, rootPath);
  const files = flattenFilePaths(tree);
  const results = [];

  let regex;
  try {
    let pattern = options.useRegex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (options.matchWholeWord) {
      pattern = `\\b${pattern}\\b`;
    }
    const flags = options.matchCase ? 'g' : 'gi';
    regex = new RegExp(pattern, flags);
  } catch {
    return [];
  }

  for (const file of files) {
    // Only search files with likely text extensions
    if (/\.(png|jpe?g|gif|webp|ico|woff2?|ttf|eot|zip|wasm|bin)$/i.test(file)) continue;

    try {
      const content = await fs.readFile(file, { as: 'text' });
      if (typeof content !== 'string') continue;

      const lines = content.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        regex.lastIndex = 0;
        let match;
        while ((match = regex.exec(line)) !== null) {
          results.push({
            filePath: file,
            fileName: file.split('/').pop() || file,
            line: i + 1,
            column: match.index + 1,
            lineText: line.trim(),
            matchText: match[0],
          });
          if (!regex.global) break;
        }
      }
    } catch {
      // Skip files that cannot be read
    }
  }

  return results;
}

/** @param {Blob} blob */
async function dataUrl(blob) {
  let binary = '';
  for (const byte of new Uint8Array(await blob.arrayBuffer())) binary += String.fromCharCode(byte);
  return `data:${blob.type};base64,${btoa(binary)}`;
}

/**
 * Bundles a web project from VFS into one executable HTML document.
 * @param {any} fs
 * @param {string} rootPath
 * @returns {Promise<string>}
 */
export async function bundleWebProject(fs, rootPath) {
  const tree = await buildTree(fs, rootPath);
  const files = flattenFilePaths(tree);

  const rootIndex = `${rootPath}/index.html`;
  const indexPath = files.includes(rootIndex) ? rootIndex : files.find((f) => f.endsWith('/index.html'));
  if (!indexPath) {
    throw Object.assign(new Error('No index.html found in project folder'), { code: 'NO_INDEX' });
  }

  let indexContent = await fs.readFile(indexPath, { as: 'text' });
  if (typeof indexContent !== 'string') {
    indexContent = '';
  }

  // Links count from the folder of the page.
  const baseDir = indexPath.slice(0, -'index.html'.length);

  // The preview frame has its own origin, which may not load blob: URLs of this page: the assets
  // go into the document as data: URLs.
  for (const file of files) {
    if (file === indexPath || !file.startsWith(baseDir)) continue;
    const rel = file.slice(baseDir.length).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const link = new RegExp(`(src|href)=["'](?:\\./)?${rel}["']`, 'g');
    if (!link.test(indexContent)) continue;
    try {
      const url = await dataUrl(await fs.readFile(file, { as: 'blob' }));
      indexContent = indexContent.replace(link, `$1="${url}"`);
    } catch {
      // Ignore unreadable assets
    }
  }

  // Inject console interceptor
  const interceptor =
    `
  <script>
    (function() {
      function send(type, args) {
        window.parent.postMessage({
          source: 'nexus-preview',
          type: type,
          args: args.map(a => {
            try { return typeof a === 'object' ? JSON.stringify(a) : String(a); }
            catch(e) { return String(a); }
          })
        }, '*');
      }
      var log = console.log, warn = console.warn, err = console.error;
      console.log = function() { send('log', Array.from(arguments)); log.apply(console, arguments); };
      console.warn = function() { send('warn', Array.from(arguments)); warn.apply(console, arguments); };
      console.error = function() { send('error', Array.from(arguments)); err.apply(console, arguments); };
      window.onerror = function(msg, url, line) {
        send('error', [msg + (line ? ' (line ' + line + ')' : '')]);
      };
    })();
  <` + `/script>`;

  if (indexContent.includes('<head>')) {
    indexContent = indexContent.replace('<head>', `<head>${interceptor}`);
  } else {
    indexContent = `${interceptor}\n${indexContent}`;
  }

  return indexContent;
}
