const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync(__dirname + '/account-usage-dashboard.user.js', 'utf8');
const calls = [], store = new Map();
const ctx = {
  window: {}, GM_xmlhttpRequest: options => { calls.push(options); },
  GM_getValue: (key, fallback) => store.has(key) ? store.get(key) : fallback, GM_setValue: (key, value) => store.set(key, value)
};
vm.runInNewContext(source.replace('  initialize();', '  globalThis.api = { estimateDailyApiEquivalent, parseStandardTable, online, syncPrices, readPriceCache, stopPriceRequest, priceControls };'), ctx);
const { estimateDailyApiEquivalent, parseStandardTable, online, syncPrices, readPriceCache, stopPriceRequest, priceControls } = ctx.api;
const cost = (...ids) => estimateDailyApiEquivalent({
  uncachedInputTokens: 1e6, cachedInputTokens: 1e6, outputTokens: 1e6, tokens: 3e6
}, { complete: true, rows: ids.map(model => ({model, sharePercent: 100 / ids.length})) }).valueUsd;
assert.equal(cost('gpt-6.3-astra'), 48.4);
assert.equal(cost('gpt-5.6-sol'), 35.5);
assert.equal(cost('gpt-6.3-astra', 'gpt-6.3-astra-wm'), null);
const sample = `Prices per 1M tokens.
Standard
### Standard pricing data
| Model | Short context input | Short context output | Short context cached input | Long context input |
| --- | --- | --- | --- | --- |
| gpt-6.3-astra | $7 | $35 | $0.35 | $14 |
| gpt-99-test | $3 | $12 | $0.2 | $6 |

### Fast pricing data
| gpt-99-test | $6 | $24 | $0.4 | $12 |`;
for (const bad of ['### Standard', '1M', '$7', 'Short context cached input']) {
  assert.equal(parseStandardTable(sample.replace(bad, '?')), null);
}
readPriceCache();
assert.equal(online.enabled, true);
syncPrices();
syncPrices();
assert.equal(calls.length, 1);
assert.equal(calls[0].anonymous, true);
assert.equal(calls[0].headers, undefined);
assert.equal(calls[0].url, 'https://developers.openai.com/api/docs/pricing.md');
calls[0].onload({status: 200, responseText: sample});
assert.equal(cost('gpt-99-test'), 15.2);
assert.equal(cost('gpt-6.3-astra'), 42.35);
assert.equal(cost('gpt-6.2-astra'), 48.4);
syncPrices();
assert.equal(calls.length, 1);
online.at -= 86400001;
syncPrices();
calls[1].ontimeout();
assert.equal(cost('gpt-99-test'), 15.2);
assert.ok(online.failed);
online.at = online.retry = 0;
syncPrices();
stopPriceRequest();
calls[2].onload({status: 200, responseText: sample});
assert.equal(cost('gpt-99-test'), null);
ctx.document = {createElement: () => ({
  setAttribute() {}, addEventListener(name, fn) { this[name] = fn; }
})};
function toggle() {
  priceControls({append(button) { button.click(); }});
}
toggle();
assert.equal(online.enabled, false);
online.enabled = true; // Simulate a fresh page with an explicit opt-out.
readPriceCache();
syncPrices();
assert.equal(online.enabled, false);
assert.equal(calls.length, 3);
toggle();
calls.at(-1).onload({status: 200, responseText: sample});
online.rates = null;
readPriceCache();
assert.equal(cost('gpt-99-test'), 15.2);
toggle();
assert.equal(cost('gpt-99-test'), null);
assert.equal(cost('gpt-6.3-astra'), 48.4);
console.log('Pricing regression checks passed');
