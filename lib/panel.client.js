// Wykresy panelu /kierownik/stats (Chart.js, serwowany z vamude-kit).
// Każdy <canvas data-vk-chart="{...}"> opisuje jeden wykres (chartCard
// w lib/statsPanel.js). Kolory ze zmiennych CSS panelu (jasny i ciemny motyw).
// Bez JavaScriptu zostają tabele pod „Tabela”.
(function () {
  'use strict';
  if (!window.Chart) return;
  var nf = new Intl.NumberFormat('pl-PL');
  var pln = new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN', maximumFractionDigits: 2 });
  var plnShort = new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN', maximumFractionDigits: 0 });
  var DAY = /^\d{4}-\d{2}-\d{2}$/;
  var charts = [];

  function css(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }

  function short(text, max) {
    text = String(text);
    return text.length > max ? text.slice(0, max - 1) + '…' : text;
  }

  // 2026-11-24 -> 24.11 (na osi; pełna data w podpowiedzi).
  function axisLabel(label) {
    if (!DAY.test(label)) return short(label, 24);
    var p = label.split('-');
    return p[2] + '.' + p[1];
  }

  function theme() {
    var c = { fg: css('--fg'), muted: css('--muted'), line: css('--line'), bg: css('--bg') };
    c.series = [css('--s1'), css('--s2'), css('--s3')];
    Chart.defaults.font.family = 'system-ui, sans-serif';
    Chart.defaults.font.size = 12;
    Chart.defaults.color = c.muted;
    Chart.defaults.borderColor = c.line;
    return c;
  }

  function build(el, c) {
    var cfg = JSON.parse(el.getAttribute('data-vk-chart'));
    var kind = cfg.kind;
    var horizontal = kind === 'bars';
    var money = cfg.unit === 'pln';
    var value = function (v) { return money ? pln.format(v) : nf.format(v); };
    var tick = function (v) { return money ? plnShort.format(v) : nf.format(v); };
    var multi = cfg.series.length > 1;
    var single = cfg.labels.length < 2;
    // Tylko daty wolno przerzedzać na osi; przedziały i nazwy zawsze wszystkie.
    var dates = cfg.labels.every(function (l) { return DAY.test(l); });

    var datasets = cfg.series.map(function (s, i) {
      var color = c.series[i] || c.series[0];
      var ds = { label: s.label, data: s.data, borderColor: color, backgroundColor: color };
      if (kind === 'lines') {
        Object.assign(ds, {
          borderWidth: 2,
          pointRadius: single ? 4 : 0,
          pointHoverRadius: 5,
          pointBorderColor: c.bg,
          pointBorderWidth: 2,
          cubicInterpolationMode: 'monotone',
        });
      } else {
        Object.assign(ds, {
          borderRadius: 4,
          borderSkipped: 'start',
          maxBarThickness: horizontal ? 16 : 24,
          categoryPercentage: 0.8,
          barPercentage: 0.9,
          // 2px odstępu między sąsiednimi słupkami w kolorze tła.
          borderWidth: multi ? { top: 0, bottom: 0, left: 1, right: 1 } : 0,
        });
        if (multi) ds.borderColor = c.bg;
      }
      return ds;
    });

    var valueAxis = {
      beginAtZero: true,
      ticks: { precision: 0, callback: tick },
    };
    var labelAxis = {
      grid: { display: false },
      ticks: {
        color: horizontal ? c.fg : c.muted,
        autoSkip: dates,
        maxRotation: 0,
        autoSkipPadding: 16,
        callback: function (v) { return axisLabel(cfg.labels[v]); },
      },
    };
    if (horizontal) valueAxis.position = 'top';

    return new Chart(el, {
      type: kind === 'lines' ? 'line' : 'bar',
      data: { labels: cfg.labels, datasets: datasets },
      options: {
        indexAxis: horizontal ? 'y' : 'x',
        maintainAspectRatio: false,
        interaction: { mode: 'index', axis: horizontal ? 'y' : 'x', intersect: false },
        scales: horizontal ? { x: valueAxis, y: labelAxis } : { x: labelAxis, y: valueAxis },
        plugins: {
          legend: {
            display: multi,
            position: 'top',
            align: 'start',
            labels: { usePointStyle: true, pointStyle: 'circle', boxWidth: 8, boxHeight: 8, color: c.fg },
          },
          tooltip: {
            backgroundColor: c.bg,
            titleColor: c.fg,
            bodyColor: c.fg,
            borderColor: c.line,
            borderWidth: 1,
            padding: 10,
            boxPadding: 4,
            usePointStyle: true,
            displayColors: multi,
            callbacks: {
              title: function (items) { return cfg.labels[items[0].dataIndex]; },
              label: function (item) { return item.dataset.label + ': ' + value(horizontal ? item.parsed.x : item.parsed.y); },
              afterBody: function (items) {
                return (cfg.extra && cfg.extra[items[0].dataIndex]) || [];
              },
            },
          },
        },
      },
    });
  }

  function draw() {
    charts.forEach(function (ch) { ch.destroy(); });
    charts = [];
    var c = theme();
    document.querySelectorAll('canvas[data-vk-chart]').forEach(function (el) {
      try {
        charts.push(build(el, c));
      } catch (err) {
        if (window.console) console.error('[vk] wykres:', err);
      }
    });
  }

  draw();
  // Zmiana motywu systemu: nowe kolory z CSS.
  if (window.matchMedia) {
    var mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (mq.addEventListener) mq.addEventListener('change', draw);
  }
})();
