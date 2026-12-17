// This function can also be passed directly to a browser's read-only evaluate tool.
export function readBattleScreen() {
  const modes = ['修行', '隠れ乱闘', '真剣タイマン'];
  const text = document.body.innerText;
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  const frames = document.querySelectorAll('div[style*="width: 1080px"][style*="height: 720px"]');
  const visible = (element) => element.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible';
  let frame;
  let header;
  let mode;

  for (const candidate of frames) {
    if (!visible(candidate)) continue;
    const top = candidate.getBoundingClientRect().top;
    const bar = Array.from(candidate.children).find((element) =>
      element.style.height === '30px' && element.getBoundingClientRect().top === top);
    const kind = bar?.innerText.split('\n').find((line) => modes.includes(line.trim()));
    if (kind) {
      frame = candidate;
      header = bar;
      mode = kind.trim();
      break;
    }
  }

  const turn = header?.innerText.match(/(?:^|\n)G\.F\.\s*(\d+)(?:\s*\/\s*\d+)?(?=\n|$)/)?.[1];
  if (!frame || turn === undefined) {
    return {
      phase: 'outside-battle', mode: mode ?? null, turn: null, viewport, board: null, text,
      self: null, actor: null, targets: [], hand: [], cardDetail: null, players: [], actions: [], confirmation: null,
    };
  }

  const frameRect = frame.getBoundingClientRect();
  const sx = frameRect.width / 1080;
  const sy = frameRect.height / 720;
  const at = (x, y) => ({ x: Math.round(frameRect.left + x * sx), y: Math.round(frameRect.top + y * sy) });
  const board = { left: at(0, 30).x, top: at(0, 30).y, right: at(1080, 690).x, bottom: at(1080, 690).y };
  const layout = (element) => {
    const rect = element.getBoundingClientRect();
    return { rect, left: Math.round((rect.left - frameRect.left) / sx), top: Math.round((rect.top - frameRect.top) / sy) };
  };
  const hit = (element, point) => element.contains(document.elementFromPoint(point.x, point.y));
  const center = (rect) => ({ x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) });
  const icon = (element) => element.querySelector('img')?.getAttribute('src') ?? null;

  const cardPositions = new Map();
  for (const card of frame.querySelectorAll('div[style*="width: 80px"][style*="height: 100px"]')) {
    if (!visible(card) || !card.children.length) continue;
    const { left, top } = layout(card);
    if (left < 10 || left > 700 || top < 445 || top > 570) continue;
    const point = at(left + 40, top + 35);
    const front = document.elementFromPoint(point.x, point.y);
    if (!front || !card.contains(front)) continue;
    const key = `${point.x},${point.y}`;
    if (!cardPositions.has(key)) {
      cardPositions.set(key, { ...point, summary: card.innerText.trim(), icon: icon(card), selectable: getComputedStyle(front).cursor === 'pointer' });
    }
  }
  const hand = Array.from(cardPositions.values()).sort((a, b) => a.x - b.x || a.y - b.y);

  const actions = Array.from(frame.querySelectorAll('div[style*="cursor: pointer"]')).flatMap((element) => {
    if (!visible(element)) return [];
    const { rect, left, top } = layout(element);
    const point = center(rect);
    if (left < 0 || top < 30 || top >= 690 || !hit(element, point)) return [];
    return [{ ...point, left, top, width: Math.round(rect.width / sx), height: Math.round(rect.height / sy), label: element.innerText.trim() }];
  });

  const spans = Array.from(frame.querySelectorAll('span'));
  const confirmAreas = actions.filter((point) => point.top === 85 && point.width === 310 && point.height === 300);
  let confirmation = null;
  if (confirmAreas.length === 1) {
    const [area] = confirmAreas;
    const caption = spans.find((element) => {
      if (!visible(element) || !element.innerText.trim()) return false;
      const { rect, top } = layout(element);
      return top === 395 && Math.round(rect.height / sy) === 40 && Math.abs(center(rect).x - area.x) <= 2;
    });
    area.label = caption?.innerText.trim() || area.label;
    confirmation = { x: area.x, y: area.y, label: area.label };
  }

  const detailsPanel = Array.from(frame.querySelectorAll('div[style*="left: 770px"][style*="top: 420px"][style*="width: 300px"]'))
    .find((element) => visible(element) && element.innerText.trim());
  let cardDetail = null;
  if (detailsPanel) {
    const text = detailsPanel.innerText.trim();
    const [name, ...lines] = text.split('\n');
    const price = lines.at(-1)?.match(/^[¥￥]\s*(\d+)$/u);
    if (price) lines.pop();
    const mp = lines.at(-2) === '消費' ? lines.at(-1)?.match(/^MP\s*(\d+)$/u) : null;
    if (mp) lines.splice(-2);
    const elementLabels = { fire: '火', water: '水', wood: '木', stone: '土', light: '光', darkness: '闇' };
    const attributes = Array.from(detailsPanel.querySelectorAll('img')).flatMap((image) => {
      const key = image.getAttribute('src')?.match(/\/images\/elements\/(\w+)\./)?.[1];
      return visible(image) && elementLabels[key] ? [elementLabels[key]] : [];
    });
    cardDetail = {
      name, effect: lines.join('\n'), price: price ? Number(price[1]) : null,
      mpCost: mp ? Number(mp[1]) : null, attributes: [...new Set(attributes)], text, icon: icon(detailsPanel),
    };
  }

  const players = spans.flatMap((element) => {
    if (element.textContent.trim() !== 'HP' || !visible(element) || layout(element).left < 680) return [];
    for (let row = element.parentElement; row && row !== frame; row = row.parentElement) {
      const { rect, left } = layout(row);
      if (left < 675) break;
      const details = row.innerText.trim().match(/^([^\n]+)\nHP\s*([+-]?\d+)\s*MP\s*([+-]?\d+)\s*[¥￥]\s*([+-]?\d+)$/u);
      if (!details) continue;
      const point = center(rect);
      const selectable = actions.some((action) => action.x === point.x && action.y === point.y && action.width === 340);
      return [{ name: details[1], hp: Number(details[2]), mp: Number(details[3]), money: Number(details[4]), ...point, selectable }];
    }
    return [];
  }).sort((a, b) => a.y - b.y);

  const footer = Array.from(frame.children).find((element) => layout(element).top === 690);
  const finishLabel = frame.innerText.split('\n').includes('戦いを終わる');
  const names = new Set(players.map((player) => player.name));
  const topNames = spans.flatMap((element) => {
    const name = element.innerText.trim();
    if (!names.has(name) || !visible(element)) return [];
    const { left, top } = layout(element);
    return left < 650 && top >= 38 && top < 80 ? [{ name, left }] : [];
  }).sort((a, b) => a.left - b.left);

  return {
    phase: finishLabel ? 'finished' : 'battle', mode, turn: Number(turn), viewport, board, text,
    self: footer?.querySelector('span')?.innerText.trim() ?? null,
    actor: topNames[0]?.name ?? null,
    targets: topNames.slice(1).map((target) => target.name),
    hand: hand.map((card, i) => ({ number: i + 1, ...card })),
    cardDetail,
    players: players.map((player, i) => ({ number: i + 1, ...player })),
    actions: actions.map(({ x, y, label }) => ({ x, y, label })),
    confirmation,
  };
}
