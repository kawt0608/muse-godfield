const defaultStartupMs = 180_000;

export function startupTimeout(env = process.env) {
  const value = env.GODFIELD_START_TIMEOUT_MS?.trim();
  const timeout = value ? Number(value) : defaultStartupMs;
  if ((value && !/^\d+$/.test(value)) || !Number.isSafeInteger(timeout) || timeout < 1 || timeout > 2_147_000_000) {
    throw new Error('GODFIELD_START_TIMEOUT_MS must be a positive millisecond duration.');
  }
  return timeout;
}

export function browserSettings(env = process.env) {
  const setting = env.GODFIELD_PROXY?.trim();
  const proxyUrl = setting || env.https_proxy || env.HTTPS_PROXY || env.http_proxy || env.HTTP_PROXY || env.all_proxy || env.ALL_PROXY;
  const direct = proxyUrl?.trim().toLowerCase() === 'direct';
  let proxy;
  if (proxyUrl?.trim() && !direct) {
    try {
      const raw = proxyUrl.trim();
      const parsed = new URL(raw.includes('://') ? raw : `http://${raw}`);
      if (!['http:', 'https:', 'socks4:', 'socks5:'].includes(parsed.protocol)
          || !parsed.hostname || !['/', ''].includes(parsed.pathname) || parsed.search || parsed.hash) throw new Error();
      proxy = { server: `${parsed.protocol}//${parsed.host}` };
      if (parsed.username || parsed.password) {
        proxy.username = decodeURIComponent(parsed.username);
        proxy.password = decodeURIComponent(parsed.password);
      }
      const bypass = (env.no_proxy || env.NO_PROXY)?.trim();
      if (bypass) proxy.bypass = bypass;
    } catch {
      throw new Error('Invalid proxy URL. Set GODFIELD_PROXY to a valid HTTP(S) or SOCKS URL, or to direct.');
    }
  }

  const tls = env.GODFIELD_IGNORE_HTTPS_ERRORS?.trim().toLowerCase() || 'false';
  if (!['0', '1', 'false', 'true'].includes(tls)) {
    throw new Error('GODFIELD_IGNORE_HTTPS_ERRORS must be 0, 1, false, or true.');
  }

  return {
    launch: {
      channel: env.GODFIELD_BROWSER_CHANNEL || undefined,
      executablePath: env.GODFIELD_BROWSER_PATH || undefined,
      proxy,
      args: direct ? ['--no-proxy-server'] : undefined,
    },
    context: { ignoreHTTPSErrors: tls === 'true' || tls === '1' },
  };
}
