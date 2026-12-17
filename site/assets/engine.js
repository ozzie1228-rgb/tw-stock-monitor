/* 指標、評分、回測引擎 —— 與 pipeline/indicators.py、strategy.py、backtest.py 一一對應。
   修改時兩邊同步，並執行 tests/test_parity.py。 */
(function (root) {
  const NaNs = (n) => new Array(n).fill(NaN);
  const ok = (x) => x !== undefined && x !== null && !Number.isNaN(x);

  function sma(a, n) { // 每個視窗直接加總，避免累加誤差（與 pandas 結果一致）
    const o = NaNs(a.length);
    for (let i = n - 1; i < a.length; i++) {
      let s = 0, good = true;
      for (let j = i - n + 1; j <= i; j++) { if (!ok(a[j])) { good = false; break; } s += a[j]; }
      if (good) o[i] = s / n;
    }
    return o;
  }
  function ema(a, n) {
    const o = NaNs(a.length), k = 2 / (n + 1); let e = NaN;
    for (let i = 0; i < a.length; i++) { e = Number.isNaN(e) ? a[i] : a[i] * k + e * (1 - k); o[i] = e; }
    return o;
  }
  function rollExt(a, n, minp, fn, shift = 0) {
    const o = NaNs(a.length);
    for (let i = 0; i < a.length; i++) {
      const end = i - shift; if (end < 0) continue;
      const st = Math.max(0, end - n + 1); if (end - st + 1 < minp) continue;
      let v = a[st]; for (let j = st + 1; j <= end; j++) v = fn(v, a[j]); o[i] = v;
    }
    return o;
  }
  const pct = (a, n) => a.map((x, i) => (i >= n ? x / a[i - n] - 1 : NaN));

  function compute(p, bench) {
    const n = p.c.length, c = p.c, h = p.h, l = p.l, v = p.v;
    const R = { d: p.d, o: p.o, h, l, c, v };
    for (const m of [5, 10, 20, 60, 120]) R['ma' + m] = sma(c, m);
    R.ma60_prev5 = R.ma60.map((_, i) => (i >= 5 ? R.ma60[i - 5] : NaN));
    R.ma20_prev5 = R.ma20.map((_, i) => (i >= 5 ? R.ma20[i - 5] : NaN));
    const e12 = ema(c, 12), e26 = ema(c, 26);
    R.macd = c.map((_, i) => e12[i] - e26[i]);
    R.macd_sig = ema(R.macd, 9);
    R.macd_hist = R.macd.map((x, i) => x - R.macd_sig[i]);
    const lo9 = rollExt(l, 9, 9, Math.min), hi9 = rollExt(h, 9, 9, Math.max);
    R.k = NaNs(n); R.d2 = NaNs(n);
    let pk = 50, pd = 50;
    for (let i = 0; i < n; i++) {
      const rng = hi9[i] - lo9[i];
      const rsv = ok(rng) && rng !== 0 ? ((c[i] - lo9[i]) / rng) * 100 : 50;
      pk = (pk * 2) / 3 + rsv / 3; pd = (pd * 2) / 3 + pk / 3; R.k[i] = pk; R.d2[i] = pd;
    }
    const up = NaNs(n), dn = NaNs(n);
    for (let i = 1; i < n; i++) { const df = c[i] - c[i - 1]; up[i] = Math.max(df, 0); dn[i] = Math.max(-df, 0); }
    const au = sma(up, 14), ad = sma(dn, 14);
    R.rsi = au.map((u, i) => (!ok(u) ? NaN : ad[i] === 0 ? 100 : 100 - 100 / (1 + u / ad[i])));
    const tr = c.map((_, i) => (i === 0 ? h[i] - l[i] : Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]))));
    R.atr = sma(tr, 14);
    R.vol5 = sma(v, 5); R.vol20 = sma(v, 20);
    R.vr = R.vol5.map((x, i) => x / R.vol20[i]);
    R.vday = v.map((x, i) => x / R.vol20[i]);
    R.hi20_prev = rollExt(h, 20, 20, Math.max, 1);
    R.hi52 = rollExt(h, 250, 60, Math.max); R.lo52 = rollExt(l, 250, 60, Math.min);
    R.pos52 = c.map((x, i) => { const r = R.hi52[i] - R.lo52[i]; return r ? (x - R.lo52[i]) / r : NaN; });
    R.bias20 = c.map((x, i) => x / R.ma20[i] - 1);
    R.ret20 = pct(c, 20); R.ret60 = pct(c, 60);
    R.turnover20 = R.vol20.map((x, i) => x * R.ma20[i]);
    R.rs60 = NaNs(n); R.bench_ok = new Array(n).fill(true);
    if (bench) {
      const bm = new Map(bench.d.map((d, i) => [d, i]));
      const bma60 = sma(bench.c, 60);
      const bc = []; let last = NaN;
      for (let i = 0; i < n; i++) {
        const j = bm.get(p.d[i]);
        if (j !== undefined) { last = bench.c[j]; R.bench_ok[i] = bench.c[j] > bma60[j]; }
        bc.push(last);
      }
      const br60 = pct(bc, 60);
      R.rs60 = R.ret60.map((x, i) => x - br60[i]);
    } else R.rs60 = R.rs60.map(() => 0);
    const r8 = (x) => (ok(x) ? Math.round(x * 1e8) / 1e8 : x);
    for (const k in R) if (!['d', 'o', 'h', 'l', 'c', 'v', 'bench_ok'].includes(k)) R[k] = R[k].map(r8);
    return R;
  }

  function row(R, i) {
    const r = {};
    for (const k in R) if (Array.isArray(R[k])) r[k] = R[k][i];
    r.d = R.d2[i]; r.date = R.d[i];
    r.c_prev = i ? R.c[i - 1] : NaN; r.macd_hist_prev = i ? R.macd_hist[i - 1] : NaN;
    r.k_prev = i ? R.k[i - 1] : undefined; r.d_prev = i ? R.d2[i - 1] : undefined;
    return r;
  }

  function score(r) {
    if (![r.ma20, r.ma60, r.atr, r.rsi].every(ok)) return [NaN, []];
    let s = 0; const why = []; const c = r.c;
    if (c > r.ma20) { s += 10; why.push('站上月線'); }
    if (r.ma20 > r.ma60) { s += 10; why.push('月線在季線之上（多頭排列）'); }
    if (ok(r.ma60_prev5) && r.ma60 > r.ma60_prev5) { s += 8; why.push('季線上彎'); }
    if (ok(r.ma120) && c > r.ma120) s += 7;
    const rs = ok(r.rs60) ? r.rs60 : 0;
    s += Math.max(0, Math.min(1, (rs + 0.1) / 0.2)) * 15;
    if (rs > 0.05) why.push(`近 60 日強於大盤 ${(rs * 100).toFixed(1)}pp`);
    if (ok(r.macd_hist) && ok(r.macd_hist_prev) && r.macd_hist > 0 && r.macd_hist > r.macd_hist_prev) { s += 10; why.push('MACD 柱狀體翻紅擴大'); }
    if (ok(r.vr) && ok(r.c_prev)) {
      if (r.vr >= 1.1 && r.vr <= 3.5 && c > r.c_prev) { s += 15; why.push(`價漲量增（5/20 日量比 ${r.vr.toFixed(2)}）`); }
      else if (r.vr > 1) s += 7;
    }
    const b = r.bias20;
    if (ok(b) && b >= -0.03 && b <= 0.08) { s += 10; why.push('距月線不遠，非追高位置'); }
    if (r.rsi >= 45 && r.rsi <= 70) s += 8;
    if (ok(r.pos52) && r.pos52 >= 0.3 && r.pos52 <= 0.9) s += 7;
    if (ok(b) && b > 0.15) { s -= 15; why.push(`⚠ 乖離月線 ${(b * 100).toFixed(0)}% 過熱`); }
    if (r.rsi > 80) { s -= 10; why.push('⚠ RSI>80 超買'); }
    return [Math.max(0, Math.min(100, s)), why];
  }

  const DEFAULTS = { threshold: 65, stop_atr: 2, tp_atr: 4, trail_atr: 3, max_hold: 30, regime: true, min_turnover: 2e7, fee: 0.001425 * 0.6, tax: 0.003 };

  function entry(name, r, p, P) {
    if (!ok(r.ma60) || !ok(r.atr)) return false;
    switch (name) {
      case 'v2': return ok(r.score) && r.score >= P.threshold && (!ok(p.score) || p.score < P.threshold);
      case 'legacy': return ok(p.macd) && p.macd <= p.macd_sig && r.macd > r.macd_sig && r.k < 80;
      case 'ma_cross': return ok(p.ma5) && p.ma5 <= p.ma20 && r.ma5 > r.ma20;
      case 'kd_low': return (p.k ?? 99) <= (p.d ?? 0) && r.k > r.d && r.k < 30;
      case 'breakout': return ok(r.hi20_prev) && r.c > r.hi20_prev && ok(r.vday) && r.vday > 1.5;
    }
    return false;
  }
  function ruleExit(name, r) {
    if (name === 'v2' || name === 'breakout') return r.c < r.ma20 && r.ma20 < (ok(r.ma20_prev5) ? r.ma20_prev5 : r.ma20);
    if (name === 'legacy') return r.c < r.ma20;
    if (name === 'ma_cross') return r.ma5 < r.ma20;
    if (name === 'kd_low') return r.k < r.d && r.k > 70;
    return false;
  }

  function rows(R) {
    const out = [];
    for (let i = 0; i < R.c.length; i++) { const r = row(R, i); [r.score, r.why] = score(r); out.push(r); }
    return out;
  }

  function backtest(rs, name, params = {}, opt = {}) {
    const P = { ...DEFAULTS, ...params };
    const atrExit = opt.atrExit ?? true, regime = opt.regime ?? P.regime;
    const tax = opt.isEtf ? 0.001 : P.tax, fee = P.fee;
    const trades = [], equity = []; let pos = null, pendE = null, pendX = null, cash = 1;
    const close = (px, date, why) => {
      const buy = pos.entry * (1 + fee), sell = px * (1 - fee - tax);
      trades.push({ in: pos.date, out: date, entry: pos.entry, exit: px, ret: sell / buy - 1, why });
      cash *= 1 + trades[trades.length - 1].ret; pos = null;
    };
    for (let i = 1; i < rs.length; i++) {
      const r = rs[i], p = rs[i - 1];
      const inR = (!opt.start || r.date >= opt.start) && (!opt.end || r.date <= opt.end);
      if (pos && pendX) close(r.o, r.date, pendX);
      pendX = null;
      if (!pos && pendE !== null && inR) {
        const a = pendE;
        pos = { entry: r.o, date: r.date, i, atr: a, stop: atrExit ? r.o - P.stop_atr * a : r.o * 0.9,
                tp: atrExit ? r.o + P.tp_atr * a : Infinity, maxc: r.o };
      }
      pendE = null;
      if (pos) {
        let ex = null;
        if (r.o <= pos.stop) ex = [r.o, '停損(跳空)'];
        else if (r.l <= pos.stop) ex = [pos.stop, '停損'];
        else if (r.o >= pos.tp) ex = [r.o, '停利(跳空)'];
        else if (r.h >= pos.tp) ex = [pos.tp, '停利'];
        if (ex) close(ex[0], r.date, ex[1]);
      }
      if (pos) {
        pos.maxc = Math.max(pos.maxc, r.c);
        const held = i - pos.i + 1;
        if (atrExit) {
          const trail = pos.maxc - P.trail_atr * pos.atr;
          if (pos.maxc > pos.entry + pos.atr && r.c < trail) pendX = '移動停利';
          else if (held >= P.max_hold) pendX = '時間出場';
        } else {
          if (ruleExit(name, r, p)) pendX = '規則出場';
          else if (held >= P.max_hold * 2) pendX = '時間出場';
        }
        if (opt.end && r.date >= opt.end && !pendX) pendX = '回測結束';
      } else if (inR && entry(name, r, p, P)) {
        const liquid = (r.turnover20 || 0) >= P.min_turnover;
        if (liquid && (!regime || r.bench_ok)) pendE = r.atr;
      }
      if (inR) equity.push([r.date, pos ? cash * (r.c / pos.entry) : cash]);
    }
    if (pos) { const last = rs[rs.length - 1]; close(last.c, last.date, '持有中'); trades[trades.length - 1].open = true; }
    return { trades, equity, metrics: metrics(trades, equity) };
  }

  function metrics(trades, equity) {
    const rets = trades.filter((t) => !t.open).map((t) => t.ret);
    const m = { n: rets.length };
    if (rets.length) {
      const w = rets.filter((x) => x > 0), L = rets.filter((x) => x <= 0);
      const sum = (a) => a.reduce((s, x) => s + x, 0);
      m.win_rate = w.length / rets.length; m.avg = sum(rets) / rets.length;
      m.avg_win = w.length ? sum(w) / w.length : 0; m.avg_loss = L.length ? sum(L) / L.length : 0;
      m.pf = sum(L) < 0 ? sum(w) / -sum(L) : Infinity; m.expectancy = m.avg;
    }
    if (equity && equity.length > 1) {
      const eq = equity.map((e) => e[1]); let pk = -Infinity, mdd = 0;
      for (const x of eq) { pk = Math.max(pk, x); mdd = Math.min(mdd, x / pk - 1); }
      m.mdd = mdd; m.total = eq[eq.length - 1] / eq[0] - 1;
      const yrs = Math.max(eq.length / 245, 1e-9);
      m.cagr = eq[eq.length - 1] > 0 ? Math.pow(eq[eq.length - 1] / eq[0], 1 / yrs) - 1 : -1;
      const dr = eq.slice(1).map((x, i) => x / eq[i] - 1);
      const mu = dr.reduce((s, x) => s + x, 0) / dr.length;
      const sd = Math.sqrt(dr.reduce((s, x) => s + (x - mu) ** 2, 0) / dr.length);
      m.sharpe = sd > 0 ? (mu / sd) * Math.sqrt(245) : 0;
    }
    return m;
  }

  root.Engine = { compute, rows, score, backtest, metrics, DEFAULTS, sma };
})(typeof window !== 'undefined' ? window : globalThis);
