import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { createServer, request as httpRequest } from 'node:http';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { attachGame, readRules, startGame } from './game.mjs';
import { startupTimeout } from './settings.mjs';

const script = fileURLToPath(import.meta.url);
const directory = fileURLToPath(new URL('./.godfield/', import.meta.url));
const stateFile = fileURLToPath(new URL('./.godfield/session.json', import.meta.url));
const idleMs = 15 * 60 * 1000;
const help = `Usage: node godfield.mjs <command>
  start        Start one CPU match in 修行
  attach [URL] Connect to an active match in an existing local Chromium browser
  observe      Read the visible board and save screen.png
  hand         Read names, effects, and costs for the current hand
  card N       Read the Nth card's details (leftmost is 1)
  rules [TAB]  Read a section of the official rulebook in a separate browser
  pick N       Click the Nth card (leftmost is 1)
  target NAME  Select an available player by exact name or #number
  confirm      Click the active move confirmation area
  finish       Leave the result screen after recording the outcome
  label TEXT   Click a unique visible label within the match board
  click X Y    Click a pixel within the match board
  hover X Y    Hover a pixel within the match board
  stop         End the harness session`;

async function readSession() {
  try {
    return JSON.parse(await readFile(stateFile, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

async function updateSession(state) {
  const temporary = `${stateFile}.${state.token.slice(0, 12)}.tmp`;
  await writeFile(temporary, JSON.stringify(state), { mode: 0o600 });
  await rename(temporary, stateFile);
}

function reply(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}

async function serve() {
  const state = await readSession();
  if (!state || state.token !== process.env.GODFIELD_SESSION) return;

  let game;
  try {
    const endpoint = process.env.GODFIELD_CDP_ENDPOINT;
    game = endpoint ? await attachGame(directory, endpoint) : await startGame(directory, state.startupDeadline);
  } catch (error) {
    await updateSession({ ...state, error: error.message });
    return;
  }

  let timer;
  let busy = false;
  let closing = false;
  async function close() {
    if (closing) return;
    closing = true;
    clearTimeout(timer);
    server.close();
    try {
      await game.close();
    } finally {
      if ((await readSession())?.token === state.token) await rm(stateFile, { force: true });
    }
  }
  function refreshTimer() {
    clearTimeout(timer);
    timer = setTimeout(() => void close(), idleMs);
  }

  const server = createServer({ requestTimeout: 5000 }, async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/' || req.headers.origin
        || req.headers.authorization !== `Bearer ${state.token}`) {
      reply(res, 403, { error: 'Access denied.' });
      return;
    }
    if (busy || closing) {
      reply(res, 409, { error: 'Session busy. Wait and observe again.' });
      return;
    }

    busy = true;
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 2048) throw new Error('Command is too large.');
        chunks.push(chunk);
      }
      const message = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      refreshTimer();
      if (message.command === 'stop') {
        await close();
        reply(res, 200, { stopped: true });
      } else {
        reply(res, 200, await game.run(message));
      }
    } catch (error) {
      reply(res, 400, { error: error.message });
    } finally {
      busy = false;
    }
  });

  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    await updateSession({ ...state, port: server.address().port });
    refreshTimer();
    process.once('SIGTERM', () => void close());
    process.once('SIGINT', () => void close());
  } catch (error) {
    await close();
    if (!await readSession()) await updateSession({ ...state, error: error.message });
  }
}

async function request(session, message) {
  // This is local IPC even when Node's global HTTP agent is configured to use a proxy.
  return new Promise((resolve, reject) => {
    const req = httpRequest({
      host: '127.0.0.1', port: session.port, path: '/', method: 'POST', agent: false,
      headers: { Authorization: `Bearer ${session.token}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(message.command === 'finish' ? 27_000 : 15_000),
    }, async (res) => {
      try {
        const chunks = [];
        for await (const chunk of res) chunks.push(chunk);
        const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (res.statusCode !== 200) throw new Error(data.error || `Harness HTTP ${res.statusCode}`);
        resolve(data);
      } catch (error) {
        reject(error);
      }
    });
    req.on('error', reject);
    req.end(JSON.stringify(message));
  });
}

async function start(endpoint = '') {
  const startupDeadline = Date.now() + (endpoint ? 70_000 : startupTimeout());
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const state = { token: randomBytes(32).toString('hex'), startupDeadline };
  try {
    await writeFile(stateFile, JSON.stringify(state), { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    throw new Error('A session already exists. Run observe to resume or stop to clear it.');
  }

  const env = { ...process.env, GODFIELD_SESSION: state.token, GODFIELD_CDP_ENDPOINT: endpoint };
  if (endpoint) {
    const configuredBypass = (env.no_proxy || env.NO_PROXY || '').trim();
    const bypass = configuredBypass === '*' ? '*' : [configuredBypass, 'localhost', '127.0.0.1', '[::1]'].filter(Boolean).join(',');
    env.NO_PROXY = bypass;
    env.no_proxy = bypass;
  }
  const child = spawn(process.execPath, [script, '_serve'], {
    detached: true, stdio: 'ignore', windowsHide: true,
    env,
  });
  try {
    await new Promise((resolve, reject) => {
      child.once('spawn', resolve);
      child.once('error', reject);
    });
    child.unref();
    const deadline = startupDeadline + 8_000;
    while (Date.now() < deadline) {
      const current = await readSession();
      if (!current || current.token !== state.token) throw new Error('Session ended during startup.');
      if (current.error) throw new Error(current.error);
      if (current.port) return await request(current, { command: 'observe' });
      if (child.exitCode !== null || child.signalCode !== null) throw new Error('Game process exited during startup.');
      await delay(200);
    }
    throw new Error(endpoint ? 'Timed out attaching to the match.' : 'Timed out starting 修行. Increase GODFIELD_START_TIMEOUT_MS and retry.');
  } catch (error) {
    child.kill();
    if ((await readSession())?.token === state.token) await rm(stateFile, { force: true });
    throw error;
  }
}

function parseCommand(command, args) {
  if (['observe', 'hand', 'confirm', 'finish', 'stop'].includes(command) && args.length === 0) return { command };
  if (['click', 'hover'].includes(command) && args.length === 2 && args.every((arg) => /^\d+$/.test(arg))) {
    return { command, x: Number(args[0]), y: Number(args[1]) };
  }
  if (['card', 'pick'].includes(command) && args.length === 1 && /^[1-9]\d*$/.test(args[0])) {
    return { command, number: Number(args[0]) };
  }
  if (['label', 'target'].includes(command) && args.length > 0 && args.join(' ').length <= 80) {
    return { command, label: args.join(' ') };
  }
  throw new Error(help);
}

async function main([command, ...args]) {
  if (!command || ['help', '-h', '--help'].includes(command)) return console.log(help);
  if (command === '_serve') return serve();
  if (command === 'rules' && args.length <= 1) return console.log(JSON.stringify(await readRules(args[0]), null, 2));
  if (command === 'start' && !args.length) return console.log(JSON.stringify(await start(), null, 2));
  if (command === 'attach' && args.length <= 1) {
    const endpoint = new URL(args[0] || 'http://127.0.0.1:9222');
    if (!['http:', 'ws:'].includes(endpoint.protocol)
        || !['127.0.0.1', 'localhost', '[::1]'].includes(endpoint.hostname)
        || endpoint.username || endpoint.password || endpoint.hash || endpoint.search) {
      throw new Error('Use the local Chromium DevTools HTTP or WebSocket URL.');
    }
    return console.log(JSON.stringify(await start(endpoint.href), null, 2));
  }

  const message = parseCommand(command, args);
  const session = await readSession();
  if (session?.port) {
    try {
      return console.log(JSON.stringify(await request(session, message), null, 2));
    } catch (error) {
      if (error.code !== 'ECONNREFUSED') throw error;
    }
  }

  if (command === 'stop') {
    if (session && !session.port && !session.error
        && Date.now() < (session.startupDeadline ?? (await stat(stateFile)).mtimeMs + 75_000) + 8_000) {
      throw new Error('Session is starting. Wait for start to finish before stopping.');
    }
    await rm(stateFile, { force: true });
    return console.log(JSON.stringify({ stopped: true }));
  }
  throw new Error('No running game. Run stop to clear stale state, then start.');
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
