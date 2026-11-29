// Panel statystyk (HTML) i to samo w JSON (np. dla przyszłego dashboardu).
// Dostęp ma każdy zalogowany administrator (`/kierownik`, lib/admin.js):
// domyślnie `res.locals.isAdmin`, który ustawia admin.middleware albo własne
// logowanie aplikacji (bdik, bookowska). Aplikacja może podać własny `guard`.
// Bez uprawnień: HTML przekierowuje do logowania, JSON zwraca 401.
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const fs = require('node:fs');
const path = require('node:path');
const KIT_VERSION = require('../package.json').version;
// Panel ładuje tylko własne skrypty (Chart.js i wykresy) z tego samego adresu.
const PANEL_CSP =
  "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

// Pliki wczytywane leniwie, raz na proces.
let assets;
function loadAssets() {
  if (!assets) {
    const chartDir = path.dirname(require.resolve('chart.js'));
    assets = {
      'chart.js': fs.readFileSync(path.join(chartDir, 'chart.umd.min.js')),
      'panel.js': fs.readFileSync(path.join(__dirname, 'panel.client.js')),
    };
  }
  return assets;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

// --- Daty (RRRR-MM-DD, liczone w UTC, bo to tylko kalendarz) ---------------
function addDays(day, n) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function periods(today, firstDay) {
  const month = today.slice(0, 7);
  const prevMonthEnd = addDays(`${month}-01`, -1);
  return [
    { key: 'dzis', label: 'Dziś', from: today, to: today },
    { key: '7d', label: '7 dni', from: addDays(today, -6), to: today },
    { key: '30d', label: '30 dni', from: addDays(today, -29), to: today },
    { key: 'miesiac', label: 'Ten miesiąc', from: `${month}-01`, to: today },
    { key: 'poprzedni', label: 'Poprzedni miesiąc', from: `${prevMonthEnd.slice(0, 7)}-01`, to: prevMonthEnd },
    { key: 'rok', label: 'Ten rok', from: `${today.slice(0, 4)}-01-01`, to: today },
    { key: 'wszystko', label: 'Wszystko', from: firstDay || today, to: today },
  ];
}

function resolveRange(query, today, firstDay) {
  const list = periods(today, firstDay);
  if (DAY_RE.test(query.from || '') && DAY_RE.test(query.to || '') && query.from <= query.to) {
    return { from: query.from, to: query.to, key: null, list, firstDay };
  }
  const p = list.find((x) => x.key === query.okres) || list[2];
  return { from: p.from, to: p.to, key: p.key, list, firstDay };
}

// --- HTML -----------------------------------------------------------------
const STYLE = `
  :root { color-scheme: light dark; --fg:#1d1d1f; --muted:#6e6e73; --bg:#fff; --line:#e5e5ea; --card:#fafafa;
          --s1:#2a78d6; --s2:#eb6834; --s3:#1baf7a; --bar:var(--s1); }
  @media (prefers-color-scheme: dark) { :root { --fg:#f2f2f7; --muted:#a1a1a6; --bg:#1c1c1e; --line:#3a3a3c; --card:#232325;
          --s1:#3987e5; --s2:#d95926; --s3:#199e70; } }
  * { box-sizing: border-box; }
  body { margin:0; padding:24px 16px 48px; font:15px/1.45 system-ui, sans-serif; color:var(--fg); background:var(--bg); }
  main { max-width: 1000px; margin: 0 auto; }
  h1 { font-size: 1.4rem; margin: 0 0 4px; } h2 { font-size: 1.05rem; margin: 28px 0 8px; }
  .muted { color: var(--muted); font-size: .85rem; }
  nav { display:flex; flex-wrap:wrap; gap:6px; margin:16px 0 8px; }
  nav a { padding:4px 10px; border:1px solid var(--line); border-radius:999px; color:inherit; text-decoration:none; font-size:.85rem; }
  nav a.on { background: var(--fg); color: var(--bg); border-color: var(--fg); }
  form.range { display:flex; flex-wrap:wrap; gap:6px; align-items:center; font-size:.85rem; }
  input, button { font: inherit; padding: 4px 8px; }
  .tiles { display:grid; grid-template-columns:repeat(auto-fill, minmax(150px, 1fr)); gap:10px; margin-top:16px; }
  .tile { border:1px solid var(--line); border-radius:10px; padding:10px 12px; }
  .tile small { display:block; font-size:.72rem; color: var(--muted); margin-top:2px; }
  .tile b { display:block; font-size:1.5rem; font-variant-numeric: tabular-nums; }
  .tile span { font-size:.8rem; color: var(--muted); }
  .grid { display:grid; grid-template-columns:repeat(auto-fit, minmax(300px, 1fr)); gap: 0 24px; }
  table { width:100%; border-collapse:collapse; font-size:.85rem; }
  th, td { text-align:left; padding:4px 6px; border-bottom:1px solid var(--line); vertical-align: top; }
  td.n, th.n { text-align:right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  td.name { word-break: break-all; }
  .scroll { overflow-x: auto; }
  .bar { height:8px; background:var(--bar); border-radius:4px; min-width:1px; }
  .card { border:1px solid var(--line); border-radius:12px; padding:4px 14px 10px; margin-top:16px; background:var(--card); min-width:0; }
  .card h2 { margin:10px 0 6px; }
  .grid.cards { gap:0 16px; grid-template-columns:repeat(auto-fit, minmax(min(100%, 340px), 1fr)); }
  .chart { position:relative; }
  details { margin-top:6px; } summary { cursor:pointer; color:var(--muted); font-size:.8rem; }
  details table { margin-top:6px; }
  dl { font-size:.8rem; color: var(--muted); } dt { font-weight:600; display:inline; } dd { display:inline; margin:0; } dd::after { content:''; display:block; }
`;

function page(title, body) {
  return `<!doctype html><html lang="pl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title><style>${STYLE}</style></head><body><main>${body}</main></body></html>`;
}

const fmt = (n) => Number(n || 0).toLocaleString('pl-PL');

const pct = (part, total) => (total ? `${Math.round((part / total) * 100)}%` : '—');

// total (opcjonalnie): liczba osób w okresie - wtedy kolumna z udziałem.
function table(rows, nameLabel, total) {
  if (!rows.length) return '<p class="muted">Brak danych.</p>';
  const share = total !== undefined;
  return `<table><thead><tr><th>${nameLabel}</th><th class="n">Osoby</th>${share ? '<th class="n">Udział</th>' : ''}<th class="n">Odsłony</th></tr></thead><tbody>${rows
    .map(
      (r) =>
        `<tr><td class="name">${escapeHtml(r.name ?? '—')}</td><td class="n">${fmt(r.visitors)}</td>${share ? `<td class="n">${pct(r.visitors, total)}</td>` : ''}<td class="n">${fmt(r.pageviews)}</td></tr>`
    )
    .join('')}</tbody></table>`;
}

// Pierwsze 10 wierszy na wierzchu, reszta po rozwinięciu.
function combosTable(rows, total) {
  if (!rows.length) return '<p class="muted">Brak danych.</p>';
  const head =
    '<thead><tr><th>Urządzenie</th><th>System</th><th>Przeglądarka</th><th>Szerokość okna</th><th class="n">Osoby</th><th class="n">Udział</th><th class="n">Odsłony</th></tr></thead>';
  const tr = (r) =>
    `<tr><td>${escapeHtml(r.device ?? '—')}</td><td>${escapeHtml(r.os ?? '—')}</td><td>${escapeHtml(r.browser ?? '—')}</td><td>${escapeHtml(r.viewport)}</td><td class="n">${fmt(r.visitors)}</td><td class="n">${pct(r.visitors, total)}</td><td class="n">${fmt(r.pageviews)}</td></tr>`;
  const top = `<div class="scroll"><table>${head}<tbody>${rows.slice(0, 10).map(tr).join('')}</tbody></table></div>`;
  if (rows.length <= 10) return top;
  return `${top}<details><summary>Pokaż wszystkie (${rows.length})</summary><div class="scroll"><table>${head}<tbody>${rows
    .slice(10)
    .map(tr)
    .join('')}</tbody></table></div></details>`;
}

// Dni bez ruchu też na wykresie (zapytanie zwraca tylko dni z odsłonami).
function fillDays(daily, from, to) {
  const byDay = new Map(daily.map((d) => [d.day, d]));
  const days = [];
  for (let d = from; d <= to && days.length < 3700; d = addDays(d, 1)) days.push(d);
  const pick = (k) => days.map((d) => (byDay.get(d) ? byDay.get(d)[k] || 0 : 0));
  return { days, pageviews: pick('pageviews'), visits: pick('visits'), visitors: pick('visitors') };
}

// --- Wykresy (Chart.js w przeglądarce, lib/panel.client.js) -----------------
// chartCard rysuje kartę z wykresem i tabelą pod „Tabela”. Używa jej panel
// i sekcje aplikacji (opcja `sections`), np. sprzedaż w bdik.
//   kind: 'bars' (poziome słupki, ranking), 'columns' (pionowe), 'lines' (linie)
//   labels: podpisy (daty RRRR-MM-DD na osi pokazywane jako DD.MM)
//   series: [{ label, data: [liczby] }], kolory w stałej kolejności
//   unit: 'count' albo 'pln' (złote, np. 1234.5)
//   extra: dla każdego punktu lista dodatkowych linii podpowiedzi
//   table: HTML tabeli (zaufany; dane z zewnątrz przez escapeHtml)
const CHART_KINDS = new Set(['bars', 'columns', 'lines']);
const MAX_SERIES = 3; // więcej serii = słabo rozróżnialne kolory; wtedy osobne wykresy

function chartCard({ title, kind = 'bars', labels = [], series = [], unit = 'count', extra, table: tableHtml, note, height }) {
  if (!CHART_KINDS.has(kind)) throw new Error(`chartCard: nieznany rodzaj ${kind}`);
  if (series.length > MAX_SERIES) throw new Error(`chartCard: najwyżej ${MAX_SERIES} serie`);
  const head = `<section class="card"><h2>${escapeHtml(title)}</h2>${note ? `<p class="muted">${note}</p>` : ''}`;
  const hasData = labels.length && series.some((x) => x.data.some((v) => v));
  if (!hasData) return `${head}<p class="muted">Brak danych.</p></section>`;
  const h = height || (kind === 'bars' ? labels.length * 24 + 34 : 260);
  const config = {
    kind,
    unit,
    labels: labels.map((l) => String(l ?? '—')),
    series: series.map((x) => ({ label: String(x.label), data: x.data.map((v) => Number(v) || 0) })),
    extra: extra || null,
  };
  return `${head}<div class="chart" style="height:${h}px"><canvas data-vk-chart="${escapeHtml(JSON.stringify(config))}" role="img" aria-label="${escapeHtml(title)}"></canvas></div>${
    tableHtml ? `<details><summary>Tabela</summary>${tableHtml}</details>` : ''
  }</section>`;
}

const RANKINGS = [
  ['pages', 'Strony', 'Ścieżka'],
  ['sources', 'Źródła wizyt', 'Źródło'],
  ['campaigns', 'Kampanie (utm_campaign)', 'Kampania'],
  ['devices', 'Urządzenia', 'Urządzenie', true],
  ['systems', 'Systemy', 'System', true],
  ['browsers', 'Przeglądarki', 'Przeglądarka', true],
  ['viewports', 'Szerokość okna', 'Szerokość (CSS px)', true],
  ['screens', 'Ekrany', 'Ekran (CSS px @ gęstość)', true],
];

function rankingCard(s, key) {
  const [, title, nameLabel, share] = RANKINGS.find((r) => r[0] === key);
  const rows = s[key];
  const total = share ? s.visitors : undefined;
  return chartCard({
    title,
    kind: 'bars',
    labels: rows.map((r) => r.name ?? '—'),
    series: [{ label: 'Osoby', data: rows.map((r) => r.visitors) }],
    extra: rows.map((r) => [...(share ? [`Udział: ${pct(r.visitors, total)}`] : []), `Odsłony: ${fmt(r.pageviews)}`]),
    table: table(rows, nameLabel, total),
  });
}

function dailyCard(s) {
  const d = fillDays(s.daily, s.from, s.to);
  return chartCard({
    title: 'Dzień po dniu',
    kind: 'lines',
    labels: d.days,
    series: [
      { label: 'Odsłony', data: d.pageviews },
      { label: 'Wizyty', data: d.visits },
      { label: 'Osoby', data: d.visitors },
    ],
    height: 280,
    table: `<table><thead><tr><th>Dzień</th><th class="n">Osoby</th><th class="n">Wizyty</th><th class="n">Odsłony</th></tr></thead><tbody>${s.daily
      .map((x) => `<tr><td>${x.day}</td><td class="n">${fmt(x.visitors)}</td><td class="n">${fmt(x.visits)}</td><td class="n">${fmt(x.pageviews)}</td></tr>`)
      .join('')}</tbody></table>`,
  });
}

function statsPage({ panelPath, loginPath, appName, s, range, extra = '' }) {
  // Dla całej historii każda osoba jest "nowa", więc powracających nie da się policzyć.
  const allTime = Boolean(range.firstDay) && s.from <= range.firstDay;
  const tiles = [
    ['Odsłony', s.pageviews],
    ['Wizyty', s.visits],
    ['Unikalne osoby', s.visitors],
    ['Nowe osoby', s.newVisitors],
    ['Powracające osoby', allTime ? '—' : s.returningVisitors, allTime ? 'nie dotyczy całej historii' : ''],
    ['Wróciły w okresie', s.repeatVisitors],
    ['Wizyty na osobę', s.visitsPerVisitor.toLocaleString('pl-PL')],
    ['Odsłony botów', s.botPageviews],
    ['Odsłony z pomiarem ekranu', pct(s.measuredPageviews, s.pageviews)],
  ];
  const nav = range.list
    .map(
      (p) =>
        `<a href="${escapeHtml(panelPath)}?okres=${p.key}"${p.key === range.key ? ' class="on"' : ''}>${escapeHtml(p.label)}</a>`
    )
    .join('');
  const asset = (name) => `${escapeHtml(panelPath)}/${name}?v=${KIT_VERSION}`;
  const card = (key) => rankingCard(s, key);
  return page(
    `Statystyki ${appName}`,
    `<div class="muted"><a href="${escapeHtml(loginPath)}">← Kierownik</a></div>
<h1>Statystyki ${escapeHtml(appName)}</h1>
<div class="muted">${escapeHtml(s.from)} – ${escapeHtml(s.to)} · ruch ludzi (boty liczone osobno)</div>
<nav>${nav}</nav>
<form class="range" method="get" action="${escapeHtml(panelPath)}">
  od <input type="date" name="from" value="${escapeHtml(s.from)}"> do <input type="date" name="to" value="${escapeHtml(s.to)}">
  <button>Pokaż</button> <a href="${escapeHtml(panelPath)}.json?from=${s.from}&amp;to=${s.to}">JSON</a>
</form>
<div class="tiles">${tiles.map(([l, v, note]) => `<div class="tile"><b>${typeof v === 'number' ? fmt(v) : v}</b><span>${l}</span>${note ? `<small>${note}</small>` : ''}</div>`).join('')}</div>
${extra}
${dailyCard(s)}
<div class="grid cards">${card('pages')}${card('sources')}${card('campaigns')}</div>
<section class="card"><h2>Na czym oglądają stronę</h2>
<p class="muted">Urządzenie, system, przeglądarka i szerokość okna razem; udział liczony od wszystkich osób w okresie.</p>
${combosTable(s.combos, s.visitors)}</section>
<div class="grid cards">${card('devices')}${card('systems')}${card('browsers')}${card('viewports')}${card('screens')}</div>
<script src="${asset('chart.js')}" defer></script>
<script src="${asset('panel.js')}" defer></script>
<h2>Jak liczymy</h2>
<dl>
  <dt>Osoba:</dt> <dd>ten sam adres IP i ta sama przeglądarka z systemem (bez ciasteczek, więc w przybliżeniu).</dd>
  <dt>Wizyta:</dt> <dd>ciąg odsłon jednej osoby; po 30 minutach przerwy zaczyna się nowa.</dd>
  <dt>Nowe osoby:</dt> <dd>pierwszy raz na stronie w tym okresie.</dd>
  <dt>Powracające osoby:</dt> <dd>były na stronie już przed tym okresem.</dd>
  <dt>Wróciły w okresie:</dt> <dd>miały w tym okresie co najmniej dwie wizyty.</dd>
  <dt>Źródło wizyty:</dt> <dd>utm_source z linku, a gdy go brak, strona, z której przyszła osoba.</dd>
  <dt>Ekran i okno:</dt> <dd>mierzy je mały skrypt strony po wczytaniu (bez ciasteczek); „brak pomiaru” to stare dane, boty i przeglądarki bez JavaScriptu. iPad z Safari udaje Maca - rozpoznajemy go po ekranie dotykowym.</dd>
  <dt>Przeglądarka w aplikacji:</dt> <dd>strona otwarta z linku w Facebooku, Instagramie, TikToku itp. - osobna pozycja, nie Safari ani Chrome.</dd>
  <dt>Wszystko:</dt> <dd>cała historia; każda osoba jest w niej „nowa”, więc powracających nie liczymy. Pomiar ekranu działa od wersji 2.2.0, więc jego udział w długich okresach jest niższy.</dd>
  <dt>Udział:</dt> <dd>część wszystkich osób w okresie; osoba, która obróciła telefon albo zmieniła rozmiar okna, trafia do dwóch wierszy, więc udziały w tabelach okna i kombinacji mogą dać w sumie trochę ponad 100%.</dd>
  <dt>Boty:</dt> <dd>znane roboty (User-Agent), klienci bez nagłówka języka i przeglądarki sprzed lat (iOS 13, stary Chrome - typowe dla scraperów); nie wchodzą do pozostałych liczb.</dd>
</dl>`
  );
}

// --- Middleware -----------------------------------------------------------
const ASSET_NAMES = new Set(['chart.js', 'panel.js']);
const defaultGuard = (req, res) => Boolean(res.locals && res.locals.isAdmin);

// Sekcje aplikacji (np. lejek sprzedaży): sections({ req, from, to }) zwraca HTML
// wstawiany pod kafelkami. HTML jest zaufany (kod aplikacji): dane z zewnątrz
// aplikacja musi sama przepuścić przez escapeHtml. Bez skryptów inline (CSP panelu).
function renderSections(sections, ctx) {
  if (!sections) return '';
  try {
    return String(sections(ctx) || '');
  } catch (err) {
    console.error('[stats] sekcja aplikacji w panelu:', err.message);
    return '<h2>Sekcje aplikacji</h2><p class="muted">Nie udało się policzyć (szczegóły w logu).</p>';
  }
}

function createPanel({ panelPath, loginPath, guard = defaultGuard, sections, queries, today }) {
  return function statsPanel(req, res, next) {
    const isJson = req.path === `${panelPath}.json`;
    const assetName = req.path.startsWith(`${panelPath}/`) ? req.path.slice(panelPath.length + 1) : null;
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (assetName && ASSET_NAMES.has(assetName)) {
      // Kod biblioteki i wykresów, bez danych: bez logowania, z pamięcią podręczną (adres ma ?v=wersja).
      res.set('Content-Type', 'text/javascript; charset=utf-8');
      res.set('Cache-Control', 'public, max-age=604800, immutable');
      res.set('X-Content-Type-Options', 'nosniff');
      return res.send(loadAssets()[assetName]);
    }
    if (req.path !== panelPath && !isJson) return next();
    if (req.method !== 'GET') return next();
    res.set('Cache-Control', 'no-store');
    res.set('X-Robots-Tag', 'noindex');
    // Własna polityka panelu zamiast CSP aplikacji (helmet), która zwykle
    // blokuje style inline: panel ładuje tylko własne skrypty, nic z zewnątrz.
    res.set('Content-Security-Policy', PANEL_CSP);
    try {
      if (!guard(req, res)) {
        if (isJson) return res.status(401).json({ error: 'unauthorized' });
        return res.redirect(303, `${loginPath}?next=${encodeURIComponent(req.originalUrl)}`);
      }
      const range = resolveRange(req.query || {}, today(), queries.firstDay());
      const s = queries.summary({ from: range.from, to: range.to });
      if (isJson) return res.json(s);
      const appName = req.app?.locals?.appVersion?.name || req.hostname;
      const extra = renderSections(sections, { req, from: range.from, to: range.to });
      return res.type('html').send(statsPage({ panelPath, loginPath, appName, s, range, extra }));
    } catch (err) {
      return next(err);
    }
  };
}

module.exports = { createPanel, addDays, fillDays, chartCard, page, escapeHtml, table, combosTable, pct, fmt, STYLE };
