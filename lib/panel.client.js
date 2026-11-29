// Wykresy panelu /kierownik/stats (Chart.js, serwowany z vamude-kit).
// Dane bierze z <script type="application/json" id="vk-stats">, kolory
// z zmiennych CSS panelu (jasny i ciemny motyw). Bez JavaScriptu zostają tabele.
(function () {
  'use strict';
  var dataEl = document.getElementById('vk-stats');
  if (!dataEl || !window.Chart) return;
  var data = JSON.parse(dataEl.textContent);
  var nf = new Intl.NumberFormat('pl-PL');
  var charts = [];

  function css(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }

  function short(text, max) {
    text = String(text);
    return text.length > max ? text.slice(0, max - 1) + '…' : text;
  }

  function dayLabel(day) {
    var p = day.split('-');
    return p[2] + '.' + p[1];
  }

  function base() {
    var c = { fg: css('--fg'), muted: css('--muted'), line: css('--line'), bg: css('--bg') };
    Chart.defaults.font.family = 'system-ui, sans-serif';
    Chart.defaults.font.size = 12;
    Chart.defaults.color = c.muted;
    Chart.defaults.borderColor = c.line;
    return c;
  }

  function tooltip(c) {
    return {
      backgroundColor: c.bg,
      titleColor: c.fg,
      bodyColor: c.fg,
      borderColor: c.line,
      borderWidth: 1,
      padding: 10,
      boxPadding: 4,
      usePointStyle: true,
    };
  }

  function dailyChart(c) {
    var el = document.getElementById('vk-daily');
    if (!el) return;
    var d = data.daily;
    var series = [
      ['Odsłony', 'pageviews', css('--s1')],
      ['Wizyty', 'visits', css('--s2')],
      ['Osoby', 'visitors', css('--s3')],
    ];
    var single = d.days.length < 2;
    charts.push(
      new Chart(el, {
        type: 'line',
        data: {
          labels: d.days,
          datasets: series.map(function (s) {
            return {
              label: s[0],
              data: d[s[1]],
              borderColor: s[2],
              backgroundColor: s[2],
              borderWidth: 2,
              pointRadius: single ? 4 : 0,
              pointHoverRadius: 5,
              pointBorderColor: c.bg,
              pointBorderWidth: 2,
              cubicInterpolationMode: 'monotone',
            };
          }),
        },
        options: {
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          scales: {
            x: {
              grid: { display: false },
              ticks: { maxRotation: 0, autoSkipPadding: 16, callback: function (v) { return dayLabel(d.days[v]); } },
            },
            y: { beginAtZero: true, ticks: { precision: 0, callback: function (v) { return nf.format(v); } } },
          },
          plugins: {
            legend: { position: 'top', align: 'start', labels: { usePointStyle: true, pointStyle: 'circle', boxWidth: 8, boxHeight: 8, color: c.fg } },
            tooltip: Object.assign(tooltip(c), {
              callbacks: {
                title: function (items) { return d.days[items[0].dataIndex]; },
                label: function (item) { return ' ' + item.dataset.label + ': ' + nf.format(item.parsed.y); },
              },
            }),
          },
        },
      })
    );
  }

  function rankingChart(c, el) {
    var r = data.rankings[el.getAttribute('data-ranking')];
    if (!r || !r.rows.length) return;
    var rows = r.rows;
    charts.push(
      new Chart(el, {
        type: 'bar',
        data: {
          labels: rows.map(function (x) { return x.name; }),
          datasets: [
            {
              label: 'Osoby',
              data: rows.map(function (x) { return x.visitors; }),
              backgroundColor: css('--s1'),
              borderRadius: 4,
              borderSkipped: 'start',
              maxBarThickness: 16,
              categoryPercentage: 0.8,
              barPercentage: 0.9,
            },
          ],
        },
        options: {
          indexAxis: 'y',
          maintainAspectRatio: false,
          interaction: { mode: 'index', axis: 'y', intersect: false },
          scales: {
            x: { beginAtZero: true, position: 'top', ticks: { precision: 0, callback: function (v) { return nf.format(v); } } },
            y: {
              grid: { display: false },
              ticks: { color: c.fg, autoSkip: false, callback: function (v) { return short(rows[v].name, 24); } },
            },
          },
          plugins: {
            legend: { display: false },
            tooltip: Object.assign(tooltip(c), {
              displayColors: false,
              callbacks: {
                title: function (items) { return rows[items[0].dataIndex].name; },
                label: function (item) {
                  var x = rows[item.dataIndex];
                  var out = ['Osoby: ' + nf.format(x.visitors)];
                  if (r.total) out.push('Udział: ' + Math.round((x.visitors / r.total) * 100) + '%');
                  out.push('Odsłony: ' + nf.format(x.pageviews));
                  return out;
                },
              },
            }),
          },
        },
      })
    );
  }

  function draw() {
    charts.forEach(function (ch) { ch.destroy(); });
    charts = [];
    var c = base();
    dailyChart(c);
    document.querySelectorAll('canvas[data-ranking]').forEach(function (el) { rankingChart(c, el); });
  }

  draw();
  // Zmiana motywu systemu: nowe kolory z CSS.
  if (window.matchMedia) {
    var mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (mq.addEventListener) mq.addEventListener('change', draw);
  }
})();
