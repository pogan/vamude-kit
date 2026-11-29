const { readVersion } = require('./lib/version');
const { healthz } = require('./lib/healthz');
const { createStats } = require('./lib/stats');
const { createAdmin } = require('./lib/admin');
const { escapeHtml, chartCard, fillDays } = require('./lib/statsPanel');

module.exports = { readVersion, healthz, createStats, createAdmin, escapeHtml, chartCard, fillDays };
