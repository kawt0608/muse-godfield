import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { readBattleScreen } from './battle-ui.mjs';

const url = 'https://godfield.net/';
const viewport = { width: 1200, height: 900 };

async function labelPoint(page, text, timeout = 3000) {
  const label = page.getByText(text, { exact: true }).filter({ visible: true });
  const rect = await label.boundingBox({ timeout });
  if (!rect) throw new Error(`Visible label unavailable: ${text}`);
  return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
}

function isGodField(page) {
  const current = new URL(page.url());
  return current.origin === new URL(url).origin && current.pathname === '/';
}

function ensureBoardPoint({ x, y }, { board, viewport: size }) {
  if (!Number.isInteger(x) || !Number.isInteger(y)
      || x < Math.max(0, board.left) || x >= Math.min(size.width, board.right)
      || y < Math.max(0, board.top) || y >= Math.min(size.height, board.bottom)) {
    throw new Error('Use integer coordinates within the visible match board.');
  }
}

function playerPoint(players, selector) {
  const number = selector?.match(/^#(\d+)$/)?.[1];
  const matches = number
    ? players.filter((player) => player.number === Number(number))
    : players.filter((player) => player.name === selector);
  if (matches.length !== 1) throw new Error('Use a unique player name or a sidebar number such as #2.');
  if (!matches[0].selectable) throw new Error('That player is not currently selectable. Observe the board again.');
  return matches[0];
}

function gameSession(browser, page, directory) {
  const screenshot = resolve(directory, 'screen.png');

  async function read() {
    if (page.isClosed() || !isGodField(page)) throw new Error('The original God Field tab is no longer available.');
    return page.evaluate(readBattleScreen);
  }

  async function observe() {
    const state = await read();
    await page.screenshot({ path: screenshot, scale: 'css', timeout: 5000 });
    return { ...state, screenshot };
  }

  return {
    close: () => browser.close(),
    async run({ command, x, y, label, number }) {
      if (command === 'observe') return observe();
      if (!['click', 'hover', 'label', 'card', 'pick', 'target', 'confirm', 'finish'].includes(command)) {
        throw new Error('Unknown command.');
      }
      const state = await read();
      if (command === 'finish') {
        if (state.phase !== 'finished') throw new Error('The result screen is not visible yet.');
        const point = await labelPoint(page, '戦いを終わる');
        ensureBoardPoint(point, state);
        await page.mouse.click(point.x, point.y, { delay: 80 });
        await delay(300);
        return observe();
      }
      if (state.phase !== 'battle') throw new Error('There is no active battle. Observe the result or end the session.');

      let point = { x, y };
      if (command === 'label') point = await labelPoint(page, label);
      if (command === 'target') point = playerPoint(state.players, label);
      if (command === 'confirm') {
        point = state.confirmation;
        if (!point) throw new Error('No unique confirmation area is active. Inspect the screenshot.');
      }
      if (command === 'card' || command === 'pick') {
        point = state.hand[number - 1];
        if (!point) throw new Error('That hand position is unavailable. Observe the board again.');
      }

      ensureBoardPoint(point, state);
      // A timed turn can end while an exact-text locator is being resolved.
      if (command === 'label') {
        const current = await read();
        if (current.phase !== 'battle' || current.turn !== state.turn) throw new Error('The board changed. Observe before acting.');
      }
      if (command === 'hover' || command === 'card') await page.mouse.move(point.x, point.y);
      else await page.mouse.click(point.x, point.y, { delay: 80 });
      await delay(300);
      return observe();
    },
  };
}

export async function startGame(directory) {
  const browser = await chromium.launch({
    channel: process.env.GODFIELD_BROWSER_CHANNEL || undefined,
    executablePath: process.env.GODFIELD_BROWSER_PATH || undefined,
  });
  try {
    const context = await browser.newContext({ viewport, locale: 'ja-JP', deviceScaleFactor: 1 });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.getByText('生誕する', { exact: true }).waitFor();
    await page.locator('input[type="text"]:visible').fill('Muse');

    for (const text of ['生誕する', '修行', '戦いを始める']) {
      const { x, y } = await labelPoint(page, text, 10000);
      await page.mouse.click(x, y, { delay: 80 });
    }

    const game = gameSession(browser, page, directory);
    await page.getByText(/^G\.F\.\s*\d+$/).first().waitFor({ timeout: 15000 });
    if ((await page.evaluate(readBattleScreen)).phase !== 'battle') throw new Error('The 修行 match did not open.');
    return game;
  } catch (error) {
    await browser.close();
    throw error;
  }
}

export async function attachGame(directory, endpoint) {
  const browser = await chromium.connectOverCDP(endpoint, { timeout: 10000, noDefaults: true });
  try {
    const pages = browser.contexts().flatMap((context) => context.pages()).filter(isGodField);
    const boards = await Promise.all(pages.map(async (page) => ({ page, state: await page.evaluate(readBattleScreen) })));
    const active = boards.filter(({ state }) => state.phase === 'battle');
    const matches = active.length ? active : boards.filter(({ state }) => state.phase === 'finished');
    if (matches.length !== 1) {
      throw new Error(matches.length ? 'More than one God Field battle tab matches. Leave only the intended tab open.'
        : 'No active God Field battle in the connected browser. Start the match in the Japanese desktop UI first.');
    }
    return gameSession(browser, matches[0].page, directory);
  } catch (error) {
    await browser.close();
    throw error;
  }
}
