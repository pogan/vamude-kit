const test = require('node:test');
const assert = require('node:assert');
const { startApp, BROWSER } = require('./support/helpers');

const ADMIN = { ...BROWSER, 'x-admin': '1' };
const unescapeAttr = (v) => v.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));

test('bez zalogowanego admina: HTML przekierowuje do /kierownik, JSON 401', async (t) => {
  const a = await startApp();
  t.after(a.close);
  const html = await a.get('/kierownik/stats?okres=7d');
  assert.equal(html.status, 303);
  assert.equal(html.headers.get('location'), '/kierownik?next=%2Fkierownik%2Fstats%3Fokres%3D7d');
  assert.equal((await a.get('/kierownik/stats.json')).status, 401);
  // Stary adres i stare hasło już nie działają.
  process.env.STATS_PASSWORD = 'stare';
  t.after(() => delete process.env.STATS_PASSWORD);
  assert.equal((await a.get('/stats', { authorization: 'Bearer stare' })).status, 404);
});

test('zalogowany admin widzi panel i JSON', async (t) => {
  const a = await startApp();
  t.after(a.close);
  await a.get('/');
  await a.settle();

  const panel = await a.get('/kierownik/stats', ADMIN);
  assert.equal(panel.status, 200);
  assert.equal(panel.headers.get('x-robots-tag'), 'noindex');
  assert.match(panel.headers.get('content-security-policy'), /style-src 'unsafe-inline'/);
  const html = await panel.text();
  assert.match(html, /Unikalne osoby/);
  assert.match(html, /href="\/kierownik">← Kierownik/);

  const json = await a.get('/kierownik/stats.json?from=2026-11-16&to=2026-11-16', { 'x-admin': '1' });
  assert.equal(json.status, 200);
  const s = await json.json();
  assert.equal(s.pageviews, 1);
  assert.equal(s.from, '2026-11-16');

  // Wejścia do panelu i ruch admina nie są odsłonami strony.
  await a.get('/', ADMIN);
  await a.settle();
  assert.equal(a.rows().length, 1);
});

test('własny guard i adres panelu', async (t) => {
  const a = await startApp({ guard: (req) => req.get('x-szef') === '1', panelPath: '/kierownik/odwiedziny' });
  t.after(a.close);
  assert.equal((await a.get('/kierownik/odwiedziny')).status, 303);
  assert.equal((await a.get('/kierownik/odwiedziny', { ...BROWSER, 'x-szef': '1' })).status, 200);
});

test('okresy: domyślnie 30 dni, własny zakres, błędny zakres ignorowany', async (t) => {
  const a = await startApp();
  t.after(a.close);
  const range = async (q) => {
    const s = await (await a.get(`/kierownik/stats.json${q}`, { 'x-admin': '1' })).json();
    return [s.from, s.to];
  };
  assert.deepEqual(await range(''), ['2026-10-18', '2026-11-16']);
  assert.deepEqual(await range('?okres=poprzedni'), ['2026-10-01', '2026-10-31']);
  assert.deepEqual(await range('?okres=rok'), ['2026-01-01', '2026-11-16']);
  assert.deepEqual(await range('?from=2026-11-01&to=2026-11-05'), ['2026-11-01', '2026-11-05']);
  assert.deepEqual(await range('?from=2026-11-05&to=2026-11-01'), ['2026-10-18', '2026-11-16']);
});

test('panel nadpisuje restrykcyjne CSP aplikacji (helmet przed panelem)', async (t) => {
  const express = require('express');
  const Database = require('better-sqlite3');
  const { createStats } = require('..');
  const app = express();
  app.use((req, res, next) => {
    res.set('Content-Security-Policy', "default-src 'self'");
    res.locals.isAdmin = true;
    next();
  });
  app.use(createStats({ db: new Database(':memory:') }).panel);
  app.get('/', (req, res) => res.send('<p>start</p>'));
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const panel = await fetch(`${base}/kierownik/stats`);
  assert.equal(panel.status, 200);
  assert.match(panel.headers.get('content-security-policy'), /^default-src 'none'; script-src 'self'; style-src 'unsafe-inline'/);
  assert.equal((await fetch(`${base}/`)).headers.get('content-security-policy'), "default-src 'self'");
});

test('sekcje aplikacji dla wybranego okresu; błąd sekcji nie psuje panelu', async (t) => {
  const seen = [];
  const a = await startApp({
    sections: ({ from, to }) => {
      seen.push([from, to]);
      return `<h2>Lejek</h2><p>${from}…${to}</p>`;
    },
  });
  t.after(a.close);
  const html = await (await a.get('/kierownik/stats?from=2026-11-01&to=2026-11-05', ADMIN)).text();
  assert.match(html, /<h2>Lejek<\/h2><p>2026-11-01…2026-11-05<\/p>/);
  assert.deepEqual(seen, [['2026-11-01', '2026-11-05']]);

  const b = await startApp({ sections: () => { throw new Error('baza'); } });
  t.after(b.close);
  const res = await b.get('/kierownik/stats', ADMIN);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Nie udało się policzyć/);
});

test('wykresy: dane w atrybutach, skrypty z vamude-kit bez logowania, dni bez ruchu jako zera', async (t) => {
  const a = await startApp();
  t.after(a.close);
  await a.get('/');
  a.clock.now += 2 * 86400000;
  await a.get('/o-nas');
  await a.settle();
  const html = await (await a.get('/kierownik/stats?from=2026-11-15&to=2026-11-18', ADMIN)).text();
  assert.match(html, /<script src="\/kierownik\/stats\/chart\.js\?v=[\d.]+" defer>/);
  const charts = [...html.matchAll(/data-vk-chart="([^"]*)"/g)].map((m) => JSON.parse(unescapeAttr(m[1])));
  const daily = charts.find((c) => c.kind === 'lines');
  assert.deepEqual(daily.labels, ['2026-11-15', '2026-11-16', '2026-11-17', '2026-11-18']);
  assert.deepEqual(daily.series[0], { label: 'Odsłony', data: [0, 1, 0, 1] });
  const pages = charts.find((c) => c.kind === 'bars' && c.labels.includes('/o-nas'));
  assert.deepEqual(pages.labels.sort(), ['/', '/o-nas']);

  for (const name of ['chart.js', 'panel.js']) {
    const res = await a.get(`/kierownik/stats/${name}`, {});
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /^text\/javascript/);
    assert.ok((await res.text()).length > 1000);
  }
  assert.equal((await a.get('/kierownik/stats/inny.js', {})).status, 404);
});

test('nazwa źródła z HTML nie wychodzi poza atrybut wykresu', async (t) => {
  const a = await startApp();
  t.after(a.close);
  a.app.get('/x', (req, res) => res.send('<p>x</p>'));
  await a.get('/?utm_source=%3C/script%3E%3Cb%3E');
  await a.settle();
  const html = await (await a.get('/kierownik/stats?okres=dzis', ADMIN)).text();
  assert.doesNotMatch(html, /<\/script><b>/);
});

test('Wszystko: powracające osoby jako „—”, bo cała historia to same nowe osoby', async (t) => {
  const a = await startApp();
  t.after(a.close);
  await a.get('/');
  await a.settle();
  const all = await (await a.get('/kierownik/stats?okres=wszystko', ADMIN)).text();
  assert.match(all, /<b>—<\/b><span>Powracające osoby<\/span><small>nie dotyczy całej historii/);
  // Okres zaczęty po pierwszym dniu danych: ta sama osoba wraca.
  a.clock.now += 2 * 86400000;
  await a.get('/');
  await a.settle();
  const later = await (await a.get('/kierownik/stats?from=2026-11-17&to=2026-11-18', ADMIN)).text();
  assert.match(later, /<b>1<\/b><span>Powracające osoby<\/span><\/div>/);
});

test('chartCard: wykres i tabela dla sekcji aplikacji, dane z zewnątrz escapowane', () => {
  const { chartCard } = require('..');
  const html = chartCard({
    title: 'Sprzedaż <b>',
    kind: 'columns',
    labels: ['2026-11-24', '"><script>'],
    series: [{ label: 'Brutto', data: [12.5, 0] }],
    unit: 'pln',
    table: '<table></table>',
  });
  assert.match(html, /<h2>Sprzedaż &#60;b&#62;<\/h2>/);
  assert.doesNotMatch(html, /"><script>/);
  const cfg = JSON.parse(unescapeAttr(html.match(/data-vk-chart="([^"]*)"/)[1]));
  assert.equal(cfg.unit, 'pln');
  assert.deepEqual(cfg.labels, ['2026-11-24', '"><script>']);
  assert.match(html, /<details><summary>Tabela<\/summary><table><\/table><\/details>/);
  assert.match(chartCard({ title: 'Pusto', labels: ['a'], series: [{ label: 'x', data: [0] }] }), /Brak danych/);
  assert.throws(() => chartCard({ title: 'x', kind: 'pie' }), /nieznany rodzaj/);
  assert.throws(() => chartCard({ title: 'x', series: [1, 2, 3, 4].map((i) => ({ label: `${i}`, data: [i] })) }), /najwyżej 3/);
});
