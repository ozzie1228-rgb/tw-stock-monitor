// node tests/parity.js <price.json> <bench.json> -> 輸出 JSON 結果供 test_parity.py 比對
const fs = require('fs'); require('../site/assets/engine.js');
const p = JSON.parse(fs.readFileSync(process.argv[2])), b = JSON.parse(fs.readFileSync(process.argv[3]));
const rs = Engine.rows(Engine.compute(p, b));
const out = { score: rs.map(r => Number.isNaN(r.score) ? null : r.score), bt: {} };
for (const [n, a, g] of [['v2', true, true], ['legacy', false, false], ['kd_low', false, false], ['breakout', true, true], ['ma_cross', false, false]])
  out.bt[n] = Engine.backtest(rs, n, {}, { atrExit: a, regime: g }).trades.map(t => [t.in, t.out, +t.ret.toFixed(8)]);
console.log(JSON.stringify(out));
