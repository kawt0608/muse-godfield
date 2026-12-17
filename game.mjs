import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const url = 'https://godfield.net/';
const viewport = { width: 1200, height: 900 };
const board = { left: 60, right: 1140, top: 38, bottom: 698 };

async function labelPoint(page, text, timeout = 3000) {
  const label = page.getByText(text, { exact: true }).filter({ visible: true });
  const rect = await label.boundingBox({ timeout });
  if (!rect) throw new Error(`Visible label unavailable: ${text}`);
  return [Math.round(rect.x + rect.width / 2), Math.round(rect.y + rect.height / 2)];
}

async function hand(page) {
  return page.evaluate(() => {
    // A face-up card has a positioned 80px by 100px wrapper in the hand row.
    const wrappers = document.querySelectorAll('div[style*="width: 80px"][style*="height: 100px"]');
    return Array.from(wrappers).flatMap((card) => {
      if (card.style.top !== '88px' || !card.children.length) return [];
      const rect = card.getBoundingClientRect();
      const x = Math.round(rect.x + rect.width / 2);
      const y = Math.round(rect.y + 35);
      // Ignore the same component elsewhere in the UI and any covered card.
      if (x < 70 || x > 806 || y < 505 || y > 575) return [];
      if (!card.contains(document.elementFromPoint(x, y))) return [];
      return [{ x, y, summary: card.innerText.trim() }];
    }).sort((a, b) => a.x - b.x);
  });
}

async function confirmationPoint(page) {
  return page.evaluate(() => {
    // The printed action labels sit below the click areas in this game.
    const targets = Array.from(document.querySelectorAll('div[style*="cursor: pointer"]')).flatMap((element) => {
      const rect = element.getBoundingClientRect();
      if (rect.y !== 93 || rect.width !== 310 || rect.height !== 300) return [];
      const x = Math.round(rect.x + rect.width / 2);
      const y = Math.round(rect.y + rect.height / 2);
      return element.contains(document.elementFromPoint(x, y)) ? [{ x, y }] : [];
    });
    return targets.length === 1 ? targets[0] : null;
  });
}

async function ensureMatch(page) {
  const title = page.getByText('修行', { exact: true }).filter({ visible: true });
  const turn = page.getByText(/^G\.F\.\s*\d+$/).filter({ visible: true });
  if (page.url() !== url || await title.count() !== 1 || !await turn.count()) {
    throw new Error('The active 修行 match is no longer visible. Inspect the screen and stop the session.');
  }
}

function ensureBoardPoint(x, y) {
  if (!Number.isInteger(x) || !Number.isInteger(y)
      || x < board.left || x >= board.right || y < board.top || y >= board.bottom) {
    throw new Error('Use integer coordinates inside the match board (x 60–1139, y 38–697).');
  }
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
    const report = resolve(directory, 'screen.png');
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.getByText('生誕する', { exact: true }).waitFor();
    await page.locator('input[type="text"]:visible').fill('Muse');

    for (const text of ['生誕する', '修行', '戦いを始める']) {
      await page.mouse.click(...await labelPoint(page, text, 10000), { delay: 80 });
    }

    await page.getByText(/^G\.F\.\s*\d+$/).first().waitFor({ timeout: 15000 });
    await ensureMatch(page);

    async function observe() {
      const cards = await hand(page);
      const text = await page.locator('body').innerText();
      const confirmation = await confirmationPoint(page);
      await page.screenshot({ path: report, timeout: 5000 });
      return { screenshot: report, viewport, text, confirmation, hand: cards.map((card, i) => ({ number: i + 1, ...card })) };
    }

    return {
      close: () => browser.close(),
      async run({ command, x, y, label, number }) {
        if (command === 'observe') return observe();
        if (!['click', 'hover', 'label', 'card', 'pick', 'confirm'].includes(command)) throw new Error('Unknown command.');
        await ensureMatch(page);

        if (command === 'label') [x, y] = await labelPoint(page, label);
        if (command === 'confirm') {
          const target = await confirmationPoint(page);
          if (!target) throw new Error('No unique confirmation area is active. Inspect the screenshot.');
          ({ x, y } = target);
        }
        if (command === 'card' || command === 'pick') {
          const target = (await hand(page))[number - 1];
          if (!target) throw new Error('That hand position is unavailable. Observe the board again.');
          ({ x, y } = target);
        }

        ensureBoardPoint(x, y);
        if (command === 'hover' || command === 'card') await page.mouse.move(x, y);
        else await page.mouse.click(x, y, { delay: 80 });
        await delay(350);
        return observe();
      },
    };
  } catch (error) {
    await browser.close();
    throw error;
  }
}
