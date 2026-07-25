'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');

const PROJECT = path.resolve(__dirname, '..');

async function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close((error) => error ? reject(error) : resolve(port));
    });
  });
}

async function waitForSession(baseUrl, child) {
  const deadline = Date.now() + 8000;
  let lastError;
  while (Date.now() < deadline) {
    if (child.exitCode != null) throw new Error(`Server exited with code ${child.exitCode}`);
    try {
      const response = await fetch(`${baseUrl}/api/session`);
      if (response.ok) return response.json();
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 80));
  }
  throw lastError || new Error('Server did not become ready');
}

test('critical file workstation contracts', async (t) => {
  const home = await fsp.mkdtemp(path.join(os.tmpdir(), 'termux-nav-test-'));
  const outside = await fsp.mkdtemp(path.join(os.tmpdir(), 'termux-nav-outside-'));
  const port = await freePort();
  const baseUrl = `http://127.0.0.1:${port}`;

  await fsp.mkdir(path.join(home, 'alpha', 'nested'), { recursive: true });
  await fsp.writeFile(path.join(home, 'alpha', 'hello.js'), 'console.log("hello");\n', 'utf8');
  await fsp.writeFile(path.join(home, 'alpha', 'notes.txt'), 'Termux navigation content needle\n', 'utf8');
  await fsp.writeFile(path.join(outside, 'secret.txt'), 'outside\n', 'utf8');
  await fsp.symlink(outside, path.join(home, 'escape'));

  const child = spawn(process.execPath, ['server.js'], {
    cwd: PROJECT,
    env: { ...process.env, HOME: home, PORT: String(port), NODE_ENV: 'test' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr += chunk; });

  t.after(async () => {
    child.kill('SIGTERM');
    await Promise.race([
      new Promise((resolve) => child.once('exit', resolve)),
      new Promise((resolve) => setTimeout(resolve, 1200))
    ]);
    if (child.exitCode == null) child.kill('SIGKILL');
    await fsp.rm(home, { recursive: true, force: true });
    await fsp.rm(outside, { recursive: true, force: true });
  });

  const session = await waitForSession(baseUrl, child);
  const token = session.token;
  const jsonHeaders = { 'Content-Type': 'application/json', 'X-Termux-Nav-Token': token };
  const mutation = (method, body) => ({ method, headers: jsonHeaders, body: JSON.stringify(body) });

  await t.test('static shell and session', async () => {
    const shell = await fetch(`${baseUrl}/`);
    assert.equal(shell.status, 200);
    assert.match(await shell.text(), /TERMUX\/\/NAV/);
    assert.equal(session.home, home);
    assert.equal(session.version, '3.0.0');
  });

  await t.test('browse and hidden internal state', async () => {
    const response = await fetch(`${baseUrl}/api/browse?path=${encodeURIComponent(home)}&hidden=1`);
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.ok(data.items.some((item) => item.name === 'alpha' && item.isDir));
    assert.ok(!data.items.some((item) => item.name === '.termux-nav'));
  });

  await t.test('path traversal and symlink escape are rejected', async () => {
    const outsideResponse = await fetch(`${baseUrl}/api/preview?path=${encodeURIComponent('/etc/passwd')}`);
    assert.equal(outsideResponse.status, 403);

    const symlinkResponse = await fetch(`${baseUrl}/api/preview?path=${encodeURIComponent(path.join(home, 'escape', 'secret.txt'))}`);
    assert.equal(symlinkResponse.status, 403);
  });

  let createdPath;
  let initialVersion;

  await t.test('create, preview, write, and stale-write conflict', async () => {
    const create = await fetch(`${baseUrl}/api/create`, mutation('POST', {
      parent: path.join(home, 'alpha'),
      name: 'created.txt',
      kind: 'file'
    }));
    assert.equal(create.status, 201);
    createdPath = (await create.json()).item.path;

    const preview = await fetch(`${baseUrl}/api/preview?path=${encodeURIComponent(createdPath)}`);
    assert.equal(preview.status, 200);
    const previewData = await preview.json();
    initialVersion = previewData.version;
    assert.equal(previewData.category, 'text');

    const write = await fetch(`${baseUrl}/api/write`, mutation('PUT', {
      path: createdPath,
      content: 'first revision\n',
      encoding: 'utf-8',
      expectedVersion: initialVersion
    }));
    assert.equal(write.status, 200);

    const stale = await fetch(`${baseUrl}/api/write`, mutation('PUT', {
      path: createdPath,
      content: 'stale revision\n',
      encoding: 'utf-8',
      expectedVersion: initialVersion
    }));
    assert.equal(stale.status, 409);
    assert.equal((await stale.json()).code, 'STALE_WRITE');
  });

  await t.test('UTF-16 BOM is previewed and preserved on save', async () => {
    const utf16Path = path.join(home, 'alpha', 'utf16.txt');
    await fsp.writeFile(utf16Path, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('hello utf16\n', 'utf16le')]));

    const preview = await fetch(`${baseUrl}/api/preview?path=${encodeURIComponent(utf16Path)}`);
    const data = await preview.json();
    assert.equal(data.encoding, 'utf-16le');
    assert.equal(data.content, 'hello utf16\n');

    const write = await fetch(`${baseUrl}/api/write`, mutation('PUT', {
      path: utf16Path,
      content: 'updated utf16\n',
      encoding: data.encoding,
      expectedVersion: data.version
    }));
    assert.equal(write.status, 200);
    const bytes = await fsp.readFile(utf16Path);
    assert.deepEqual([...bytes.subarray(0, 2)], [0xff, 0xfe]);
    assert.equal(bytes.subarray(2).toString('utf16le'), 'updated utf16\n');
  });

  await t.test('fuzzy and content search', async () => {
    const fuzzy = await fetch(`${baseUrl}/api/search?path=${encodeURIComponent(home)}&q=hjs&depth=5`);
    const fuzzyData = await fuzzy.json();
    assert.ok(fuzzyData.results.some((item) => item.name === 'hello.js'));

    const content = await fetch(`${baseUrl}/api/search?path=${encodeURIComponent(home)}&q=needle&content=1&depth=5`);
    const contentData = await content.json();
    assert.ok(contentData.results.some((item) => item.name === 'notes.txt' && item.contentMatch));
  });

  let uploadedPath;

  await t.test('stream upload and HTTP byte ranges', async () => {
    const payload = Buffer.from('0123456789abcdef');
    const response = await fetch(`${baseUrl}/api/upload?dir=${encodeURIComponent(path.join(home, 'alpha'))}&name=upload.bin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', 'X-Termux-Nav-Token': token },
      body: payload
    });
    assert.equal(response.status, 201);
    uploadedPath = (await response.json()).item.path;

    const range = await fetch(`${baseUrl}/api/raw?path=${encodeURIComponent(uploadedPath)}`, {
      headers: { Range: 'bytes=4-9' }
    });
    assert.equal(range.status, 206);
    assert.equal(await range.text(), '456789');
    assert.equal(range.headers.get('content-range'), 'bytes 4-9/16');
  });

  let copiedPath;

  await t.test('copy transfer allocates destination safely', async () => {
    const response = await fetch(`${baseUrl}/api/transfer`, mutation('POST', {
      sources: [uploadedPath],
      destination: path.join(home, 'alpha', 'nested'),
      mode: 'copy',
      strategy: 'rename'
    }));
    assert.equal(response.status, 200);
    copiedPath = (await response.json()).results[0].destination;
    assert.equal(await fsp.readFile(copiedPath, 'utf8'), '0123456789abcdef');
  });

  await t.test('trash and restore round trip', async () => {
    const trash = await fetch(`${baseUrl}/api/trash`, mutation('POST', { paths: [copiedPath] }));
    assert.equal(trash.status, 200);
    const trashData = await trash.json();
    assert.equal(fs.existsSync(copiedPath), false);

    const list = await fetch(`${baseUrl}/api/trash`);
    const listData = await list.json();
    assert.ok(listData.items.some((item) => item.id === trashData.results[0].id));

    const restore = await fetch(`${baseUrl}/api/trash/restore`, mutation('POST', { id: trashData.results[0].id }));
    assert.equal(restore.status, 200);
    assert.equal(fs.existsSync(copiedPath), true);
  });

  await t.test('mutations require the process token', async () => {
    const response = await fetch(`${baseUrl}/api/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ parent: home, name: 'unauthorized.txt', kind: 'file' })
    });
    assert.equal(response.status, 403);
  });

  assert.equal(stderr, '');
});
