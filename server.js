'use strict';

const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { URL } = require('node:url');

const APP = 'TERMUX//NAV';
const VERSION = '3.0.0';
const HOST = process.env.TERMUX_NAV_HOST || '127.0.0.1';
const PORT = boundedInt(process.env.PORT, 1, 65535, 3000);
const HOME = path.resolve(process.env.HOME || '/data/data/com.termux/files/home');
const PUBLIC_DIR = path.join(__dirname, 'public');
const STATE_DIR = path.join(HOME, '.termux-nav');
const TRASH_DIR = path.join(STATE_DIR, 'trash');
const MAX_JSON = boundedInt(process.env.TERMUX_NAV_MAX_JSON, 64 * 1024, 32 * 1024 * 1024, 8 * 1024 * 1024);
const MAX_PREVIEW = boundedInt(process.env.TERMUX_NAV_MAX_PREVIEW, 64 * 1024, 32 * 1024 * 1024, 4 * 1024 * 1024);
const MAX_UPLOAD = boundedInt(process.env.TERMUX_NAV_MAX_UPLOAD, 1024 * 1024, 2 * 1024 * 1024 * 1024, 256 * 1024 * 1024);
const MAX_SEARCH_RESULTS = boundedInt(process.env.TERMUX_NAV_MAX_SEARCH_RESULTS, 20, 1000, 200);
const MAX_SEARCH_NODES = boundedInt(process.env.TERMUX_NAV_MAX_SEARCH_NODES, 1000, 250000, 30000);
const READ_ONLY = process.env.TERMUX_NAV_READ_ONLY === '1';
const SESSION_TOKEN = crypto.randomBytes(24).toString('base64url');

const STATIC_MIME = new Map([
  ['.html', 'text/html; charset=utf-8'], ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'], ['.json', 'application/json; charset=utf-8'],
  ['.webmanifest', 'application/manifest+json; charset=utf-8'], ['.svg', 'image/svg+xml; charset=utf-8'],
  ['.png', 'image/png'], ['.ico', 'image/x-icon'], ['.txt', 'text/plain; charset=utf-8']
]);

const FILE_MIME = new Map([
  ['.txt', 'text/plain; charset=utf-8'], ['.md', 'text/markdown; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'], ['.mjs', 'text/javascript; charset=utf-8'],
  ['.cjs', 'text/javascript; charset=utf-8'], ['.ts', 'text/plain; charset=utf-8'],
  ['.tsx', 'text/plain; charset=utf-8'], ['.jsx', 'text/plain; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'], ['.html', 'text/html; charset=utf-8'],
  ['.htm', 'text/html; charset=utf-8'], ['.css', 'text/css; charset=utf-8'],
  ['.xml', 'application/xml; charset=utf-8'], ['.csv', 'text/csv; charset=utf-8'],
  ['.yaml', 'text/yaml; charset=utf-8'], ['.yml', 'text/yaml; charset=utf-8'],
  ['.sh', 'text/x-shellscript; charset=utf-8'], ['.bash', 'text/x-shellscript; charset=utf-8'],
  ['.zsh', 'text/x-shellscript; charset=utf-8'], ['.py', 'text/x-python; charset=utf-8'],
  ['.java', 'text/x-java-source; charset=utf-8'], ['.c', 'text/x-c; charset=utf-8'],
  ['.h', 'text/x-c; charset=utf-8'], ['.cpp', 'text/x-c++; charset=utf-8'],
  ['.hpp', 'text/x-c++; charset=utf-8'], ['.rs', 'text/plain; charset=utf-8'],
  ['.go', 'text/plain; charset=utf-8'], ['.sql', 'application/sql; charset=utf-8'],
  ['.log', 'text/plain; charset=utf-8'], ['.conf', 'text/plain; charset=utf-8'],
  ['.ini', 'text/plain; charset=utf-8'], ['.env', 'text/plain; charset=utf-8'],
  ['.png', 'image/png'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'],
  ['.gif', 'image/gif'], ['.webp', 'image/webp'], ['.svg', 'image/svg+xml'],
  ['.bmp', 'image/bmp'], ['.ico', 'image/x-icon'], ['.avif', 'image/avif'],
  ['.mp3', 'audio/mpeg'], ['.wav', 'audio/wav'], ['.ogg', 'audio/ogg'],
  ['.m4a', 'audio/mp4'], ['.flac', 'audio/flac'], ['.aac', 'audio/aac'],
  ['.mp4', 'video/mp4'], ['.webm', 'video/webm'], ['.mov', 'video/quicktime'],
  ['.mkv', 'video/x-matroska'], ['.pdf', 'application/pdf'],
  ['.zip', 'application/zip'], ['.gz', 'application/gzip'], ['.tar', 'application/x-tar'],
  ['.apk', 'application/vnd.android.package-archive'], ['.wasm', 'application/wasm']
]);

const roots = buildRoots();
let canonicalRootsCache;

function boundedInt(value, min, max, fallback) {
  const number = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
}

function buildRoots() {
  const requested = String(process.env.TERMUX_NAV_ROOTS || '')
    .split(path.delimiter).map((value) => value.trim()).filter(Boolean);
  const candidates = [
    HOME,
    path.join(HOME, 'storage', 'shared'),
    path.join(HOME, 'storage', 'downloads'),
    path.join(HOME, 'storage', 'dcim'),
    path.join(HOME, 'storage', 'pictures'),
    path.join(HOME, 'storage', 'music'),
    path.join(HOME, 'storage', 'movies'),
    ...requested
  ];
  const seen = new Set();
  const output = [];
  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    if (seen.has(resolved)) continue;
    seen.add(resolved);
    try {
      if (!fs.statSync(resolved).isDirectory()) continue;
      output.push({ path: resolved, label: resolved === HOME ? 'Home' : rootLabel(resolved), protected: true });
    } catch (_) {}
  }
  return output.length ? output : [{ path: HOME, label: 'Home', protected: true }];
}

function rootLabel(rootPath) {
  const name = path.basename(rootPath);
  const labels = {
    shared: 'Shared', downloads: 'Downloads', dcim: 'DCIM',
    pictures: 'Pictures', music: 'Music', movies: 'Movies'
  };
  return labels[name.toLowerCase()] || name || rootPath;
}

async function canonicalRoots() {
  if (!canonicalRootsCache) {
    canonicalRootsCache = Promise.all(roots.map(async (root) => ({
      ...root,
      real: await fsp.realpath(root.path).catch(() => root.path)
    })));
  }
  return canonicalRootsCache;
}

function within(candidate, root) {
  return candidate === root || candidate.startsWith(root + path.sep);
}

function lexicalPath(raw) {
  const source = raw == null || raw === '' ? HOME : String(raw);
  return path.resolve(path.isAbsolute(source) ? source : path.join(HOME, source));
}

async function nearestExisting(candidate) {
  let cursor = candidate;
  while (true) {
    try {
      return await fsp.realpath(cursor);
    } catch (error) {
      if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error;
      const parent = path.dirname(cursor);
      if (parent === cursor) throw error;
      cursor = parent;
    }
  }
}

async function guardPath(raw, options = {}) {
  const {
    mustExist = true,
    follow = true,
    allowRoot = true,
    requireDirectory = false,
    requireFile = false
  } = options;
  const candidate = lexicalPath(raw);
  const allowed = await canonicalRoots();

  if (!allowed.some((root) => within(candidate, root.path) || within(candidate, root.real))) {
    throw httpError(403, 'Path outside allowed roots');
  }
  if (within(candidate, STATE_DIR)) {
    throw httpError(403, 'TERMUX//NAV internal state is not directly browsable');
  }

  const realCheck = mustExist && follow
    ? await fsp.realpath(candidate)
    : await nearestExisting(mustExist ? path.dirname(candidate) : candidate);

  if (!allowed.some((root) => within(realCheck, root.real))) {
    throw httpError(403, 'Path escapes an allowed root through a symbolic link');
  }

  let stat = null;
  if (mustExist) {
    stat = follow ? await fsp.stat(candidate) : await fsp.lstat(candidate);
    if (requireDirectory && !stat.isDirectory()) throw httpError(400, 'Path is not a directory');
    if (requireFile && !stat.isFile()) throw httpError(400, 'Path is not a regular file');
  }
  if (!allowRoot && isProtectedRoot(candidate)) throw httpError(403, 'Refusing to modify an allowed root');
  return { path: candidate, stat };
}

function isProtectedRoot(candidate) {
  const resolved = path.resolve(candidate);
  return roots.some((root) => root.path === resolved);
}

function httpError(status, message, code) {
  const error = new Error(message);
  error.status = status;
  if (code) error.code = code;
  return error;
}

function cleanName(name) {
  if (typeof name !== 'string') throw httpError(400, 'A name is required');
  const value = name.trim();
  if (!value || value === '.' || value === '..') throw httpError(400, 'Invalid name');
  if (value.includes('/') || value.includes('\\') || value.includes('\0')) {
    throw httpError(400, 'Name must not contain path separators');
  }
  if (/[\u0000-\u001f\u007f]/u.test(value)) throw httpError(400, 'Name contains control characters');
  return value;
}

function displayPath(absolutePath) {
  if (absolutePath === HOME) return '~';
  if (absolutePath.startsWith(HOME + path.sep)) return '~/' + absolutePath.slice(HOME.length + 1);
  return absolutePath;
}

function versionFor(stat) {
  return `${Math.trunc(stat.mtimeMs)}:${stat.size}:${stat.ino || 0}`;
}

function modeString(mode) {
  return (mode & 0o7777).toString(8).padStart(4, '0');
}

function entryType(stat) {
  if (stat.isDirectory()) return 'directory';
  if (stat.isSymbolicLink()) return 'symlink';
  if (stat.isFile()) return 'file';
  if (stat.isSocket()) return 'socket';
  if (stat.isFIFO()) return 'fifo';
  if (stat.isCharacterDevice()) return 'character-device';
  if (stat.isBlockDevice()) return 'block-device';
  return 'other';
}

async function describe(fullPath, name) {
  try {
    const stat = await fsp.lstat(fullPath);
    const isSymlink = stat.isSymbolicLink();
    let targetType = null;
    let broken = false;
    if (isSymlink) {
      try {
        const realTarget = await fsp.realpath(fullPath);
        const allowed = await canonicalRoots();
        if (allowed.some((root) => within(realTarget, root.real))) {
          targetType = entryType(await fsp.stat(fullPath));
        } else {
          targetType = 'outside-root';
        }
      } catch (_) {
        broken = true;
      }
    }
    return {
      name: name || path.basename(fullPath),
      path: fullPath,
      display: displayPath(fullPath),
      type: entryType(stat),
      targetType,
      broken,
      isDir: stat.isDirectory() || targetType === 'directory',
      isFile: stat.isFile() || targetType === 'file',
      isSymlink,
      size: stat.size,
      mtime: stat.mtimeMs,
      ctime: stat.ctimeMs,
      mode: modeString(stat.mode),
      executable: Boolean(stat.mode & 0o111)
    };
  } catch (error) {
    return {
      name: name || path.basename(fullPath), path: fullPath, display: displayPath(fullPath),
      type: 'unreadable', targetType: null, broken: true, isDir: false, isFile: false,
      isSymlink: false, size: 0, mtime: 0, ctime: 0, mode: '0000', executable: false,
      error: error.code || error.message
    };
  }
}

async function mapLimit(values, limit, mapper) {
  const output = new Array(values.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, values.length) }, async () => {
    while (true) {
      const index = cursor++;
      if (index >= values.length) break;
      output[index] = await mapper(values[index], index);
    }
  });
  await Promise.all(workers);
  return output;
}

function sortEntries(entries, sort, order) {
  const multiplier = order === 'desc' ? -1 : 1;
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  entries.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    let value = 0;
    if (sort === 'size') value = a.size - b.size;
    else if (sort === 'mtime') value = a.mtime - b.mtime;
    else if (sort === 'type') value = collator.compare(extensionOf(a.name), extensionOf(b.name));
    else value = collator.compare(a.name, b.name);
    return value === 0 ? collator.compare(a.name, b.name) : value * multiplier;
  });
  return entries;
}

function extensionOf(name) {
  return path.extname(name).slice(1).toLowerCase() || '—';
}

function queryBool(url, key, fallback = false) {
  const value = url.searchParams.get(key);
  return value == null ? fallback : ['1', 'true', 'yes'].includes(value);
}

function queryInt(url, key, min, max, fallback) {
  return boundedInt(url.searchParams.get(key), min, max, fallback);
}

function securityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'", "script-src 'self'", "style-src 'self'",
    "img-src 'self' blob: data:", "media-src 'self' blob:", "object-src 'self'",
    "connect-src 'self'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'"
  ].join('; '));
}

function validateHost(req) {
  const raw = req.headers.host || '';
  const hostname = raw.startsWith('[') ? raw.slice(1, raw.indexOf(']')) : raw.split(':')[0];
  if (!['127.0.0.1', 'localhost', '::1'].includes(hostname)) {
    throw httpError(403, 'Only loopback access is allowed');
  }
}

function validateMutation(req) {
  if (READ_ONLY) throw httpError(403, 'TERMUX//NAV is running in read-only mode');
  if (req.headers['x-termux-nav-token'] !== SESSION_TOKEN) throw httpError(403, 'Invalid session token');
  const origin = req.headers.origin;
  if (origin) {
    const parsed = new URL(origin);
    if (!['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname)) {
      throw httpError(403, 'Invalid request origin');
    }
  }
}

function sendJson(res, status, value, headers = {}) {
  const body = Buffer.from(JSON.stringify(value));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    ...headers
  });
  res.end(body);
}

function sendText(res, status, value, type = 'text/plain; charset=utf-8') {
  const body = Buffer.from(String(value));
  res.writeHead(status, {
    'Content-Type': type,
    'Content-Length': body.length,
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_JSON) throw httpError(413, `JSON body exceeds ${MAX_JSON} bytes`);
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch (_) {
    throw httpError(400, 'Malformed JSON body');
  }
}

async function containingRoot(candidate) {
  const allowed = await canonicalRoots();
  const matches = allowed.filter((root) => within(candidate, root.path) || within(candidate, root.real));
  if (!matches.length) throw httpError(403, 'Path outside allowed roots');
  matches.sort((a, b) => b.path.length - a.path.length);
  return matches[0];
}

function mimeFor(filePath) {
  return FILE_MIME.get(path.extname(filePath).toLowerCase()) || 'application/octet-stream';
}

function previewCategory(mime, filePath) {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('video/')) return 'video';
  if (mime === 'application/pdf') return 'pdf';
  if (mime.startsWith('text/') || /\.(json|xml|js|mjs|cjs|ts|tsx|jsx|css|html?|md|csv|ya?ml|sh|bash|zsh|py|java|c|h|cpp|hpp|rs|go|sql|log|conf|ini|env)$/i.test(filePath)) {
    return 'text';
  }
  return 'binary';
}

function looksBinary(buffer) {
  const sample = buffer.subarray(0, Math.min(buffer.length, 8192));
  if (!sample.length) return false;
  if (sample.includes(0)) return true;
  let suspicious = 0;
  for (const byte of sample) {
    if (byte < 7 || (byte > 13 && byte < 32)) suspicious++;
  }
  return suspicious / sample.length > 0.12;
}

function decodeText(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return { content: buffer.subarray(3).toString('utf8'), encoding: 'utf-8-bom' };
  }
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return { content: buffer.subarray(2).toString('utf16le'), encoding: 'utf-16le' };
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    const swapped = Buffer.allocUnsafe(buffer.length - 2);
    for (let index = 2; index + 1 < buffer.length; index += 2) {
      swapped[index - 2] = buffer[index + 1];
      swapped[index - 1] = buffer[index];
    }
    return { content: swapped.toString('utf16le'), encoding: 'utf-16be' };
  }
  if (looksBinary(buffer)) return null;
  return { content: buffer.toString('utf8'), encoding: 'utf-8' };
}

function encodeText(content, encoding) {
  if (encoding === 'utf-8-bom') return Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(content, 'utf8')]);
  if (encoding === 'utf-16le') return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(content, 'utf16le')]);
  if (encoding === 'utf-16be') {
    const little = Buffer.from(content, 'utf16le');
    const big = Buffer.allocUnsafe(little.length + 2);
    big[0] = 0xfe;
    big[1] = 0xff;
    for (let index = 0; index + 1 < little.length; index += 2) {
      big[index + 2] = little[index + 1];
      big[index + 3] = little[index];
    }
    return big;
  }
  return Buffer.from(content, 'utf8');
}

function detectEol(content) {
  if (content.includes('\r\n')) return 'CRLF';
  if (content.includes('\r')) return 'CR';
  return 'LF';
}

function countLines(content) {
  if (!content.length) return 0;
  let count = 1;
  for (let index = 0; index < content.length; index++) if (content.charCodeAt(index) === 10) count++;
  return count;
}

async function streamFile(req, res, filePath, stat, download) {
  const mime = mimeFor(filePath);
  const safeName = path.basename(filePath).replace(/["\r\n]/g, '_');
  const headers = {
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=0, must-revalidate',
    'Content-Security-Policy': "sandbox; default-src 'none'; img-src data: blob:; media-src data: blob:; style-src 'unsafe-inline'",
    'Content-Type': mime,
    'Last-Modified': stat.mtime.toUTCString(),
    'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`
  };
  const range = req.headers.range;
  if (!range) {
    res.writeHead(200, { ...headers, 'Content-Length': stat.size });
    fs.createReadStream(filePath).on('error', (error) => res.destroy(error)).pipe(res);
    return;
  }
  const match = /^bytes=(\d*)-(\d*)$/u.exec(range);
  if (!match) {
    res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
    return res.end();
  }
  let start = match[1] ? Number(match[1]) : null;
  let end = match[2] ? Number(match[2]) : null;
  if (start == null) {
    const suffix = end || 0;
    start = Math.max(0, stat.size - suffix);
    end = stat.size - 1;
  } else {
    end = end == null ? stat.size - 1 : Math.min(end, stat.size - 1);
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start > end || start >= stat.size) {
    res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
    return res.end();
  }
  res.writeHead(206, {
    ...headers,
    'Content-Range': `bytes ${start}-${end}/${stat.size}`,
    'Content-Length': end - start + 1
  });
  fs.createReadStream(filePath, { start, end }).on('error', (error) => res.destroy(error)).pipe(res);
}

function fuzzyScore(text, query) {
  const source = text.toLowerCase();
  const needle = query.toLowerCase();
  if (source === needle) return 3000;
  const direct = source.indexOf(needle);
  if (direct !== -1) {
    const boundary = direct === 0 || /[\/._\-\s]/u.test(source[direct - 1]) ? 250 : 0;
    return 2200 + boundary - direct - source.length * 0.03;
  }
  let cursor = 0;
  let score = 0;
  let streak = 0;
  for (const char of needle) {
    const found = source.indexOf(char, cursor);
    if (found === -1) return -Infinity;
    const adjacent = found === cursor;
    streak = adjacent ? streak + 1 : 0;
    const boundary = found === 0 || /[\/._\-\s]/u.test(source[found - 1]);
    score += 10 + streak * 8 + (boundary ? 18 : 0) - (found - cursor) * 0.6;
    cursor = found + 1;
  }
  return score - source.length * 0.05;
}

function ignoredDirectory(name, includeIgnored) {
  return !includeIgnored && ['node_modules', '.git', '.cache', '.npm', '.gradle', 'dist', 'build', '__pycache__'].includes(name);
}

async function searchTree(req, rootPath, query, options) {
  const needle = query.toLowerCase();
  const queue = [{ directory: rootPath, depth: 0 }];
  const matches = [];
  let scanned = 0;
  let truncated = false;
  let aborted = false;
  req.on('close', () => { aborted = true; });

  while (queue.length && scanned < MAX_SEARCH_NODES && !aborted) {
    const current = queue.shift();
    let entries;
    try {
      entries = await fsp.readdir(current.directory, { withFileTypes: true });
    } catch (_) {
      continue;
    }
    for (const dirent of entries) {
      if (aborted) break;
      if (!options.includeHidden && dirent.name.startsWith('.')) continue;
      if (dirent.isDirectory() && ignoredDirectory(dirent.name, options.includeIgnored)) continue;
      scanned++;
      if (scanned >= MAX_SEARCH_NODES) {
        truncated = true;
        break;
      }
      const fullPath = path.join(current.directory, dirent.name);
      const relative = path.relative(rootPath, fullPath);
      let score = Math.max(fuzzyScore(dirent.name, needle) + 120, fuzzyScore(relative, needle));
      let snippet = '';
      let contentMatch = false;

      if (options.includeContent && !dirent.isDirectory() && score === -Infinity) {
        try {
          const stat = await fsp.stat(fullPath);
          if (stat.isFile() && stat.size <= Math.min(MAX_PREVIEW, 1024 * 1024) && previewCategory(mimeFor(fullPath), fullPath) === 'text') {
            const buffer = await fsp.readFile(fullPath);
            if (!looksBinary(buffer)) {
              const content = decodeText(buffer).content;
              const index = content.toLowerCase().indexOf(needle);
              if (index !== -1) {
                contentMatch = true;
                score = 900 - Math.min(index, 500) * 0.1;
                snippet = content.slice(Math.max(0, index - 80), Math.min(content.length, index + needle.length + 120))
                  .replace(/\s+/gu, ' ').trim();
              }
            }
          }
        } catch (_) {}
      }

      if (score !== -Infinity) {
        matches.push({
          ...(await describe(fullPath, dirent.name)),
          relative,
          score: Math.round(score * 100) / 100,
          contentMatch,
          snippet
        });
      }
      if (dirent.isDirectory() && current.depth < options.maxDepth) {
        queue.push({ directory: fullPath, depth: current.depth + 1 });
      }
    }
  }

  if (queue.length) truncated = true;
  matches.sort((a, b) => b.score - a.score || a.relative.localeCompare(b.relative));
  return {
    results: matches.slice(0, options.limit),
    scanned,
    truncated: truncated || matches.length > options.limit,
    aborted
  };
}

function watchDirectory(req, res, directory) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store',
    Connection: 'keep-alive'
  });
  res.write(`event: ready\ndata: ${JSON.stringify({ path: directory })}\n\n`);
  let timer;
  let closed = false;
  const watcher = fs.watch(directory, { persistent: false }, (eventType, filename) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!closed) res.write(`event: change\ndata: ${JSON.stringify({ eventType, filename: filename ? String(filename) : null, at: Date.now() })}\n\n`);
    }, 140);
  });
  const keepAlive = setInterval(() => {
    if (!closed) res.write(': ping\n\n');
  }, 20000);
  const cleanup = () => {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    clearInterval(keepAlive);
    watcher.close();
  };
  watcher.on('error', (error) => {
    if (!closed) res.write(`event: fault\ndata: ${JSON.stringify({ error: error.message })}\n\n`);
    cleanup();
    res.end();
  });
  req.on('close', cleanup);
}

async function atomicWrite(filePath, content, originalMode) {
  const tempPath = path.join(path.dirname(filePath), `.${path.basename(filePath)}.termux-nav-${process.pid}-${crypto.randomBytes(5).toString('hex')}`);
  try {
    await fsp.writeFile(tempPath, content, { mode: originalMode & 0o777 });
    await fsp.rename(tempPath, filePath);
  } catch (error) {
    await fsp.rm(tempPath, { force: true }).catch(() => {});
    throw error;
  }
}

async function receiveUpload(req, destination, overwrite) {
  if (!overwrite) await ensureAbsent(destination);
  const tempPath = path.join(path.dirname(destination), `.${path.basename(destination)}.upload-${process.pid}-${crypto.randomBytes(5).toString('hex')}`);
  const handle = await fsp.open(tempPath, 'wx', 0o600);
  let size = 0;
  try {
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_UPLOAD) throw httpError(413, `Upload exceeds ${MAX_UPLOAD} bytes`);
      await handle.write(chunk);
    }
    await handle.sync();
    await handle.close();
    if (overwrite) await fsp.rm(destination, { recursive: true, force: true });
    await fsp.rename(tempPath, destination);
    return { path: destination, size };
  } catch (error) {
    await handle.close().catch(() => {});
    await fsp.rm(tempPath, { force: true }).catch(() => {});
    throw error;
  }
}

async function ensureAbsent(destination) {
  try {
    await fsp.lstat(destination);
    throw httpError(409, 'Destination already exists');
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
}

function parseMode(value) {
  const source = String(value ?? '');
  if (!/^[0-7]{3,4}$/u.test(source)) throw httpError(400, 'mode must be an octal value such as 0644 or 0755');
  return Number.parseInt(source, 8);
}

async function uniqueDestination(initial) {
  const directory = path.dirname(initial);
  const extension = path.extname(initial);
  const base = path.basename(initial, extension);
  for (let index = 2; index < 10000; index++) {
    const candidate = path.join(directory, `${base} (${index})${extension}`);
    if (!(await fsp.lstat(candidate).then(() => true, () => false))) return candidate;
  }
  throw httpError(409, 'Could not allocate a unique destination name');
}

async function transferOne(source, destinationDirectory, mode, strategy) {
  if (mode === 'move' && path.dirname(source) === destinationDirectory) {
    return { source, destination: source, mode, skipped: true };
  }
  let destination = path.join(destinationDirectory, path.basename(source));
  await guardPath(destination, { mustExist: false });
  const exists = await fsp.lstat(destination).then(() => true, () => false);
  if (exists) {
    if (strategy === 'skip') return { source, destination, skipped: true };
    if (strategy === 'overwrite') await fsp.rm(destination, { recursive: true, force: true });
    else destination = await uniqueDestination(destination);
  }

  if (mode === 'move') {
    try {
      await fsp.rename(source, destination);
    } catch (error) {
      if (error.code !== 'EXDEV') throw error;
      await fsp.cp(source, destination, { recursive: true, force: false, errorOnExist: true, verbatimSymlinks: true });
      await fsp.rm(source, { recursive: true, force: false });
    }
  } else {
    await fsp.cp(source, destination, { recursive: true, force: false, errorOnExist: true, verbatimSymlinks: true });
  }
  return { source, destination, mode, item: await describe(destination) };
}

async function ensureStateDirs() {
  await fsp.mkdir(TRASH_DIR, { recursive: true, mode: 0o700 });
}

function trashPaths(id) {
  return {
    payload: path.join(TRASH_DIR, `${id}.item`),
    metadata: path.join(TRASH_DIR, `${id}.json`)
  };
}

async function trashOne(source) {
  const id = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
  const paths = trashPaths(id);
  const metadata = { id, originalPath: source, name: path.basename(source), deletedAt: Date.now() };
  try {
    await fsp.rename(source, paths.payload);
  } catch (error) {
    if (error.code !== 'EXDEV') throw error;
    await fsp.cp(source, paths.payload, { recursive: true, force: false, errorOnExist: true, verbatimSymlinks: true });
    await fsp.rm(source, { recursive: true, force: false });
  }
  await fsp.writeFile(paths.metadata, JSON.stringify(metadata, null, 2), { mode: 0o600 });
  return metadata;
}

async function readTrashMetadata(id) {
  if (!/^[0-9]+-[a-f0-9]+$/u.test(String(id || ''))) throw httpError(400, 'Invalid trash id');
  const paths = trashPaths(id);
  const metadata = JSON.parse(await fsp.readFile(paths.metadata, 'utf8'));
  return { paths, metadata };
}

async function listTrash() {
  const names = await fsp.readdir(TRASH_DIR).catch(() => []);
  const items = [];
  for (const name of names.filter((value) => value.endsWith('.json'))) {
    try {
      const id = name.slice(0, -5);
      const { paths, metadata } = await readTrashMetadata(id);
      items.push({ ...metadata, item: await describe(paths.payload, metadata.name) });
    } catch (_) {}
  }
  items.sort((a, b) => b.deletedAt - a.deletedAt);
  return items;
}

async function restoreTrashItem(id, requestedDestination) {
  const { paths, metadata } = await readTrashMetadata(id);
  let destination = lexicalPath(requestedDestination || metadata.originalPath);
  await guardPath(destination, { mustExist: false });
  await fsp.mkdir(path.dirname(destination), { recursive: true });
  if (await fsp.lstat(destination).then(() => true, () => false)) destination = await uniqueDestination(destination);
  try {
    await fsp.rename(paths.payload, destination);
  } catch (error) {
    if (error.code !== 'EXDEV') throw error;
    await fsp.cp(paths.payload, destination, { recursive: true, force: false, errorOnExist: true, verbatimSymlinks: true });
    await fsp.rm(paths.payload, { recursive: true, force: false });
  }
  await fsp.rm(paths.metadata, { force: true });
  return destination;
}

async function deleteTrashItem(id) {
  const { paths } = await readTrashMetadata(id);
  await fsp.rm(paths.payload, { recursive: true, force: true });
  await fsp.rm(paths.metadata, { force: true });
}

async function emptyTrash() {
  const names = await fsp.readdir(TRASH_DIR).catch(() => []);
  await Promise.all(names.map((name) => fsp.rm(path.join(TRASH_DIR, name), { recursive: true, force: true })));
}

async function handleApi(req, res, url) {
  const route = `${req.method} ${url.pathname}`;

  if (route === 'GET /api/session') {
    return sendJson(res, 200, {
      app: APP,
      version: VERSION,
      token: SESSION_TOKEN,
      home: HOME,
      readOnly: READ_ONLY,
      limits: { preview: MAX_PREVIEW, upload: MAX_UPLOAD, searchResults: MAX_SEARCH_RESULTS },
      roots: roots.map((root) => ({ ...root, display: displayPath(root.path) }))
    });
  }

  if (route === 'GET /api/browse') {
    const guarded = await guardPath(url.searchParams.get('path'), { requireDirectory: true });
    const showHidden = queryBool(url, 'hidden');
    const sort = ['name', 'size', 'mtime', 'type'].includes(url.searchParams.get('sort'))
      ? url.searchParams.get('sort') : 'name';
    const order = url.searchParams.get('order') === 'desc' ? 'desc' : 'asc';
    const dirents = await fsp.readdir(guarded.path, { withFileTypes: true });
    const filtered = dirents.filter((entry) => {
      if (guarded.path === HOME && entry.name === path.basename(STATE_DIR)) return false;
      return showHidden || !entry.name.startsWith('.');
    });
    const items = await mapLimit(filtered, 32, (entry) => describe(path.join(guarded.path, entry.name), entry.name));
    sortEntries(items, sort, order);
    const currentRoot = await containingRoot(guarded.path);
    const parentCandidate = path.dirname(guarded.path);
    const parent = guarded.path !== currentRoot.path && within(parentCandidate, currentRoot.path) ? parentCandidate : null;
    const stat = await fsp.stat(guarded.path);
    return sendJson(res, 200, {
      current: guarded.path, display: displayPath(guarded.path), parent, root: currentRoot.path,
      count: items.length, mtime: stat.mtimeMs, items
    });
  }

  if (route === 'GET /api/stat') {
    const guarded = await guardPath(url.searchParams.get('path'), { follow: false });
    const item = await describe(guarded.path);
    if (item.isFile && !item.broken) {
      const stat = await fsp.stat(guarded.path);
      item.version = versionFor(stat);
      item.mime = mimeFor(guarded.path);
    }
    return sendJson(res, 200, item);
  }

  if (route === 'GET /api/preview') {
    const guarded = await guardPath(url.searchParams.get('path'), { requireFile: true });
    const stat = guarded.stat;
    const mime = mimeFor(guarded.path);
    const category = previewCategory(mime, guarded.path);
    const base = {
      path: guarded.path, display: displayPath(guarded.path), name: path.basename(guarded.path),
      size: stat.size, mtime: stat.mtimeMs, mode: modeString(stat.mode),
      version: versionFor(stat), mime, category
    };
    if (category !== 'text') return sendJson(res, 200, base);
    if (stat.size > MAX_PREVIEW) return sendJson(res, 200, { ...base, category: 'too-large', limit: MAX_PREVIEW });
    const buffer = await fsp.readFile(guarded.path);
    const text = decodeText(buffer);
    if (!text) return sendJson(res, 200, { ...base, category: 'binary' });
    return sendJson(res, 200, {
      ...base, content: text.content, encoding: text.encoding,
      eol: detectEol(text.content), lineCount: countLines(text.content)
    });
  }

  if (route === 'GET /api/raw') {
    const guarded = await guardPath(url.searchParams.get('path'), { requireFile: true });
    return streamFile(req, res, guarded.path, guarded.stat, queryBool(url, 'download'));
  }

  if (route === 'GET /api/search') {
    const guarded = await guardPath(url.searchParams.get('path'), { requireDirectory: true });
    const query = String(url.searchParams.get('q') || '').trim();
    if (!query) return sendJson(res, 200, { query, results: [], scanned: 0, truncated: false });
    const result = await searchTree(req, guarded.path, query, {
      maxDepth: queryInt(url, 'depth', 0, 20, 8),
      includeHidden: queryBool(url, 'hidden'),
      includeContent: queryBool(url, 'content'),
      includeIgnored: queryBool(url, 'ignored'),
      limit: queryInt(url, 'limit', 1, MAX_SEARCH_RESULTS, MAX_SEARCH_RESULTS)
    });
    return sendJson(res, 200, { query, ...result });
  }

  if (route === 'GET /api/watch') {
    const guarded = await guardPath(url.searchParams.get('path'), { requireDirectory: true });
    return watchDirectory(req, res, guarded.path);
  }

  if (route === 'GET /api/trash') {
    await ensureStateDirs();
    return sendJson(res, 200, { path: TRASH_DIR, items: await listTrash() });
  }

  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) validateMutation(req);

  if (route === 'POST /api/create') {
    const body = await readJson(req);
    const parent = await guardPath(body.parent, { requireDirectory: true });
    const name = cleanName(body.name);
    const destination = path.join(parent.path, name);
    await guardPath(destination, { mustExist: false });
    if (body.kind === 'directory') await fsp.mkdir(destination, { mode: 0o700 });
    else {
      const content = typeof body.content === 'string' ? body.content : '';
      if (Buffer.byteLength(content) > MAX_PREVIEW) throw httpError(413, 'Initial file content exceeds preview limit');
      await fsp.writeFile(destination, content, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    }
    return sendJson(res, 201, { ok: true, item: await describe(destination, name) });
  }

  if (route === 'PUT /api/write') {
    const body = await readJson(req);
    const guarded = await guardPath(body.path, { requireFile: true });
    if (typeof body.content !== 'string') throw httpError(400, 'content must be a string');
    const encoded = encodeText(body.content, body.encoding || 'utf-8');
    if (encoded.length > MAX_PREVIEW) {
      throw httpError(413, `Editor saves are limited to ${MAX_PREVIEW} bytes`);
    }
    const currentStat = await fsp.stat(guarded.path);
    const currentVersion = versionFor(currentStat);
    if (body.expectedVersion && body.expectedVersion !== currentVersion && !body.force) {
      throw httpError(409, 'File changed on disk since it was opened', 'STALE_WRITE');
    }
    await atomicWrite(guarded.path, encoded, currentStat.mode);
    const stat = await fsp.stat(guarded.path);
    return sendJson(res, 200, {
      ok: true, path: guarded.path, size: stat.size, mtime: stat.mtimeMs, version: versionFor(stat)
    });
  }

  if (route === 'POST /api/upload') {
    const directory = await guardPath(url.searchParams.get('dir'), { requireDirectory: true });
    const name = cleanName(url.searchParams.get('name'));
    const destination = path.join(directory.path, name);
    await guardPath(destination, { mustExist: false });
    const overwrite = queryBool(url, 'overwrite');
    if (overwrite) {
      const existing = await fsp.lstat(destination).catch(() => null);
      if (existing?.isDirectory()) throw httpError(409, 'Refusing to overwrite a directory with an uploaded file');
    }
    const result = await receiveUpload(req, destination, overwrite);
    return sendJson(res, 201, { ok: true, item: await describe(result.path, path.basename(result.path)) });
  }

  if (route === 'POST /api/rename') {
    const body = await readJson(req);
    const source = await guardPath(body.path, { follow: false, allowRoot: false });
    const name = cleanName(body.name);
    const destination = path.join(path.dirname(source.path), name);
    await guardPath(destination, { mustExist: false });
    await ensureAbsent(destination);
    await fsp.rename(source.path, destination);
    return sendJson(res, 200, { ok: true, item: await describe(destination, name) });
  }

  if (route === 'POST /api/chmod') {
    const body = await readJson(req);
    const guarded = await guardPath(body.path, { follow: false, allowRoot: false });
    await fsp.chmod(guarded.path, parseMode(body.mode));
    return sendJson(res, 200, { ok: true, item: await describe(guarded.path) });
  }

  if (route === 'POST /api/transfer') {
    const body = await readJson(req);
    const mode = body.mode === 'move' ? 'move' : 'copy';
    const strategy = ['rename', 'skip', 'overwrite'].includes(body.strategy) ? body.strategy : 'rename';
    if (!Array.isArray(body.sources) || !body.sources.length) throw httpError(400, 'sources must be a non-empty array');
    if (body.sources.length > 200) throw httpError(400, 'Too many sources in one operation');
    const destination = await guardPath(body.destination, { requireDirectory: true });
    const results = [];
    for (const rawSource of body.sources) {
      const source = await guardPath(rawSource, { follow: false, allowRoot: false });
      if (within(destination.path, source.path)) throw httpError(400, 'Cannot copy or move a directory into itself');
      results.push(await transferOne(source.path, destination.path, mode, strategy));
    }
    return sendJson(res, 200, { ok: true, results });
  }

  if (route === 'POST /api/trash') {
    const body = await readJson(req);
    if (!Array.isArray(body.paths) || !body.paths.length) throw httpError(400, 'paths must be a non-empty array');
    if (body.paths.length > 200) throw httpError(400, 'Too many paths in one operation');
    await ensureStateDirs();
    const results = [];
    for (const rawPath of body.paths) {
      const guarded = await guardPath(rawPath, { follow: false, allowRoot: false });
      results.push(await trashOne(guarded.path));
    }
    return sendJson(res, 200, { ok: true, results });
  }

  if (route === 'POST /api/trash/restore') {
    const body = await readJson(req);
    await ensureStateDirs();
    const restored = await restoreTrashItem(body.id, body.destination);
    return sendJson(res, 200, { ok: true, item: await describe(restored) });
  }

  if (route === 'DELETE /api/trash') {
    const body = await readJson(req);
    await ensureStateDirs();
    if (body.id) await deleteTrashItem(body.id);
    else if (body.empty === true) await emptyTrash();
    else throw httpError(400, 'Specify id or empty=true');
    return sendJson(res, 200, { ok: true });
  }

  if (route === 'DELETE /api/delete') {
    const body = await readJson(req);
    if (!Array.isArray(body.paths) || !body.paths.length) throw httpError(400, 'paths must be a non-empty array');
    if (body.paths.length > 200) throw httpError(400, 'Too many paths in one operation');
    for (const rawPath of body.paths) {
      const guarded = await guardPath(rawPath, { follow: false, allowRoot: false });
      await fsp.rm(guarded.path, { recursive: true, force: false });
    }
    return sendJson(res, 200, { ok: true });
  }

  throw httpError(404, 'API endpoint not found');
}

async function serveStatic(req, res, url) {
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === '/') pathname = '/index.html';
  const candidate = path.resolve(PUBLIC_DIR, pathname.replace(/^\/+/, ''));
  if (!within(candidate, PUBLIC_DIR)) throw httpError(403, 'Invalid static path');
  const stat = await fsp.stat(candidate).catch(() => null);
  if (!stat || !stat.isFile()) throw httpError(404, 'Not found');
  res.writeHead(200, {
    'Content-Type': STATIC_MIME.get(path.extname(candidate).toLowerCase()) || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': candidate.endsWith('index.html') ? 'no-cache' : 'public, max-age=3600',
    'Last-Modified': stat.mtime.toUTCString()
  });
  fs.createReadStream(candidate).on('error', (error) => res.destroy(error)).pipe(res);
}

const server = http.createServer(async (req, res) => {
  securityHeaders(res);
  try {
    validateHost(req);
    const url = new URL(req.url, `http://${req.headers.host || `${HOST}:${PORT}`}`);
    if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
    else await serveStatic(req, res, url);
  } catch (error) {
    if (res.headersSent) {
      if (!res.writableEnded) res.destroy(error);
      return;
    }
    const status = error.status || (error.code === 'ENOENT' ? 404 : error.code === 'EACCES' ? 403 : 500);
    const payload = { error: error.message || 'Internal server error', code: error.code || undefined };
    if ((req.url || '').startsWith('/api/')) sendJson(res, status, payload);
    else sendText(res, status, status === 404 ? 'Not found' : payload.error);
    if (status >= 500) console.error(error);
  }
});

server.on('clientError', (error, socket) => {
  if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
  if (process.env.NODE_ENV !== 'test') console.warn('Client error:', error.message);
});

async function start() {
  await ensureStateDirs();
  server.listen(PORT, HOST, () => {
    console.log(`${APP} v${VERSION}`);
    console.log(`Open http://${HOST}:${PORT}`);
    console.log(`Home: ${HOME}`);
    console.log(`Roots: ${roots.map((root) => root.path).join(' | ')}`);
    console.log(`Mode: ${READ_ONLY ? 'read-only' : 'read/write'}`);
  });
}

if (require.main === module) {
  start().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

module.exports = { server, start, VERSION };
