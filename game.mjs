import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { readBattleScreen } from './battle-ui.mjs';
import { browserSettings, startupTimeout } from './settings.mjs';

const url = 'https://godfield.net/';
const viewport = { width: 1200, height: 900 };
const ruleSections = ['属性', '災い', '取引', '武器', '防具', '雑貨', '奇跡', '悪魔', '守護神', '超常現象'];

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

function handSignature(state) {
  return JSON.stringify([state.phase, state.turn, state.actor, state.hand.map(({ x, y, icon, summary }) => [x, y, icon, summary])]);
}

function hoveredDetail(card, state) {
  const detail = state.cardDetail;
  return card.icon && detail?.icon === card.icon ? detail : null;
}

function gameSession(browser, page, directory) {
  const screenshot = resolve(directory, 'screen.png');

  async function read() {
    if (page.isClosed() || !isGodField(page)) throw new Error('The original God Field tab is no longer available.');
    return page.evaluate(readBattleScreen);
  }

  async function snapshot(state) {
    await page.screenshot({ path: screenshot, scale: 'css', timeout: 5000 });
    return { ...state, screenshot };
  }

  async function scanHand(state) {
    const signature = handSignature(state);
    const hand = [];
    let current = state;
    for (const card of state.hand) {
      ensureBoardPoint(card, state);
      await page.mouse.move(card.x, card.y);
      await delay(75);
      current = await read();
      if (handSignature(current) !== signature) return snapshot({ ...current, handScan: 'changed' });
      const detail = hoveredDetail(card, current);
      hand.push({ ...card, summary: card.summary || detail?.effect || detail?.name || '', detail });
    }
    return snapshot({ ...current, hand, handScan: 'complete' });
  }

  return {
    close: () => browser.close(),
    async run({ command, x, y, label, number }) {
      if (!['observe', 'hand', 'click', 'hover', 'label', 'card', 'pick', 'target', 'confirm', 'finish'].includes(command)) {
        throw new Error('Unknown command.');
      }
      const state = await read();
      if (command === 'observe') return snapshot(state);
      if (command === 'finish') {
        if (state.phase !== 'finished') throw new Error('The result screen is not visible yet.');
        const point = await labelPoint(page, '戦いを終わる');
        ensureBoardPoint(point, state);
        await page.mouse.click(point.x, point.y, { delay: 80 });
        const deadline = Date.now() + 15_000;
        while (Date.now() < deadline) {
          const current = await read();
          if (current.phase === 'outside-battle') return snapshot(current);
          await delay(150);
        }
        await snapshot(await read());
        throw new Error(`Finish was not confirmed within 15 seconds. Observe the current screen at ${screenshot}.`);
      }
      if (state.phase !== 'battle') throw new Error('There is no active battle. Observe the result or end the session.');
      if (command === 'hand') return scanHand(state);

      let point = { x, y };
      const namedConfirmation = command === 'label' && state.confirmation?.label === label;
      if (command === 'label' && !namedConfirmation) point = await labelPoint(page, label);
      if (command === 'target') point = playerPoint(state.players, label);
      if (command === 'confirm' || namedConfirmation) {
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
        if (current.phase !== 'battle' || current.turn !== state.turn
            || (namedConfirmation && (current.confirmation?.label !== label || current.confirmation.x !== point.x))) {
          throw new Error('The board changed. Observe before acting.');
        }
      }
      if (command === 'hover' || command === 'card') await page.mouse.move(point.x, point.y);
      else await page.mouse.click(point.x, point.y, { delay: 80 });
      await delay(300);
      const current = await read();
      if (command === 'card') {
        const detail = handSignature(current) === handSignature(state) ? hoveredDetail(point, current) : null;
        if (detail) current.hand[number - 1] = { ...current.hand[number - 1], detail };
        current.cardDetail = detail;
      }
      return snapshot(current);
    },
  };
}

async function openGamePage(deadline) {
  const settings = browserSettings();
  const remaining = () => {
    const time = deadline - Date.now();
    if (time <= 0) throw new Error('God Field startup timed out. Increase GODFIELD_START_TIMEOUT_MS and retry.');
    return time;
  };
  const browser = await chromium.launch({ ...settings.launch, timeout: remaining() });
  try {
    const context = await browser.newContext({ ...settings.context, viewport, locale: 'ja-JP', deviceScaleFactor: 1 });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    await page.goto(`${url}?lang=ja`, { waitUntil: 'domcontentloaded', timeout: remaining() });
    return { browser, page, remaining };
  } catch (error) {
    await browser.close();
    throw error;
  }
}

export async function startGame(directory, deadline = Date.now() + startupTimeout()) {
  const { browser, page, remaining } = await openGamePage(deadline);
  try {
    await page.getByText('生誕する', { exact: true }).waitFor({ timeout: remaining() });
    await page.locator('input[type="text"]:visible').fill('Muse', { timeout: remaining() });

    for (const text of ['生誕する', '修行', '戦いを始める']) {
      const { x, y } = await labelPoint(page, text, remaining());
      await page.mouse.click(x, y, { delay: 80 });
    }

    const game = gameSession(browser, page, directory);
    await page.getByText(/^G\.F\.\s*[1-9]\d*$/).first().waitFor({ timeout: remaining() });
    if ((await page.evaluate(readBattleScreen)).phase !== 'battle') throw new Error('The 修行 match did not open.');
    return game;
  } catch (error) {
    await browser.close();
    throw error;
  }
}

export async function readRules(section) {
  if (section && !ruleSections.includes(section)) throw new Error(`Unknown rule section. Available: ${ruleSections.join('、')}`);
  const { browser, page, remaining } = await openGamePage(Date.now() + startupTimeout());
  try {
    const open = await labelPoint(page, '教典', remaining());
    await page.mouse.click(open.x, open.y, { delay: 80 });
    const panel = page.locator('div[style*="width: 820px"][style*="height: 660px"]:visible');
    const sections = [];
    for (const title of section ? [section] : ['属性', '災い', '取引', '奇跡', '守護神', '超常現象']) {
      const tab = await labelPoint(page, title, remaining());
      await page.mouse.click(tab.x, tab.y, { delay: 80 });
      const text = (await panel.innerText({ timeout: remaining() })).trim();
      sections.push({ title, text, ...(text ? {} : { visualCatalog: true }) });
    }
    return { source: `${url}?lang=ja`, title: '教典', availableSections: ruleSections, sections };
  } finally {
    await browser.close();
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
