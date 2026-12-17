/* 共用：資料載入、格式、儲存、圖表、個股抽屜 */
(() => {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const ok = (x) => x !== null && x !== undefined && !Number.isNaN(x) && x !== Infinity && x !== -Infinity;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- 資料 ----------
  const cache = {};
  const get = (name) => fetch(`data/${name}.json`, { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error(`${name} ${r.status}`); return r.json(); });
  const J = (name) => (cache[name] ||= get(name).catch((e) => {
    const m = name.match(/^prices\/([^_].*)$/);
    if (!m) { delete cache[name]; throw e; }
    return J(`prices/_b${m[1][0]}`).then((b) => { if (!b[m[1]]) throw e; return b[m[1]]; });
  }));

  // ---------- 格式 ----------
  const F = {
    pct: (x, d = 2, sign = true) => (ok(x) ? `${sign && x > 0 ? '+' : ''}${(x * 100).toFixed(d)}%` : '—'),
    pp: (x, d = 1) => (ok(x) ? `${x > 0 ? '+' : ''}${(+x).toFixed(d)}%` : '—'),
    num: (x, d = 2) => (ok(x) ? Number(x).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—'),
    int: (x) => (ok(x) ? Math.round(x).toLocaleString('en-US') : '—'),
    bp: (x) => (ok(x) ? `${x > 0 ? '+' : ''}${(x * 100).toFixed(0)}bp` : '—'),
    px: (x) => (!ok(x) ? '—' : Math.abs(x) >= 1000 ? F.num(x, 0) : Math.abs(x) >= 100 ? F.num(x, 1) : F.num(x, 2)),
    cls: (x) => (!ok(x) ? '' : x > 0 ? 'up' : x < 0 ? 'dn' : ''),
    arw: (x) => (!ok(x) ? '' : x > 0 ? '▲' : x < 0 ? '▼' : ''),
    chg: (x, d = 2) => `<span class="n ${F.cls(x)}">${F.arw(x)} ${F.pct(x, d)}</span>`,
    delta: (x, d = 2) => `<span class="delta ${F.cls(x)}">${F.pct(x, d)}</span>`,
    lots: (x) => (ok(x) ? `${x > 0 ? '+' : ''}${Math.round(x / 1000).toLocaleString()}` : '—'),
    yi: (x) => (ok(x) ? `${x > 0 ? '+' : ''}${(x / 1e8).toFixed(1)} 億` : '—'),
    ntd: (x) => (ok(x) ? `${x < 0 ? '−' : ''}NT$${Math.abs(Math.round(x)).toLocaleString()}` : '—'),
    sc: (s) => (ok(s) ? `<span class="sc ${s >= 65 ? 'hi' : s < 35 ? 'lo' : ''}"><span><i style="width:${s}%"></i></span><b>${(+s).toFixed(0)}</b></span>` : '<span class="t3">—</span>'),
    spark: (arr, w = 68, h = 26, col) => {
      if (!arr || arr.length < 2) return '';
      const a = arr.filter(ok); const mn = Math.min(...a), mx = Math.max(...a), r = mx - mn || 1;
      const pts = arr.map((v, i) => `${((i / (arr.length - 1)) * w).toFixed(1)},${(h - 2 - ((v - mn) / r) * (h - 4)).toFixed(1)}`).join(' ');
      const c = col || (arr[arr.length - 1] >= arr[0] ? 'var(--up)' : 'var(--dn)');
      return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" style="width:${w}px;height:${h}px"><polyline points="${pts}" fill="none" stroke="${c}" stroke-width="1.5"/></svg>`;
    },
  };

  // ---------- 本機儲存 ----------
  const LS = { get: (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
  const WL = {
    base: [],
    list() { const add = LS.get('wl_add', []), rm = new Set(LS.get('wl_rm', [])); const m = new Map(this.base.map((x) => [x.code, x])); add.forEach((x) => m.set(x.code, x)); return [...m.values()].filter((x) => !rm.has(x.code)); },
    has(c) { return this.list().some((x) => x.code === c); },
    add(code, name) { const a = LS.get('wl_add', []).filter((x) => x.code !== code); a.push({ code, name }); LS.set('wl_add', a); LS.set('wl_rm', LS.get('wl_rm', []).filter((x) => x !== code)); },
    remove(code) { LS.set('wl_add', LS.get('wl_add', []).filter((x) => x.code !== code)); const r = new Set(LS.get('wl_rm', [])); r.add(code); LS.set('wl_rm', [...r]); },
    toggle(code, name) { this.has(code) ? this.remove(code) : this.add(code, name); },
  };
  const PF = {
    get() { return LS.get('pf', { cash: 0, positions: [] }); },
    save(p) { LS.set('pf', p); },
    upsert(pos) { const p = this.get(); p.positions = p.positions.filter((x) => x.code !== pos.code); p.positions.push(pos); this.save(p); },
    remove(code) { const p = this.get(); p.positions = p.positions.filter((x) => x.code !== code); this.save(p); },
  };

  // ---------- 圖表 ----------
  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  const PAL = () => ['--c1', '--c2', '--c3', '--c4', '--c5', '--c6'].map(css);
  let charts = [];
  const ro = new ResizeObserver(() => charts.forEach((c) => !c.isDisposed() && c.resize()));
  function ec(el, opt) {
    if (typeof el === 'string') el = $(el);
    if (!el) return null;
    const old = echarts.getInstanceByDom(el); if (old) old.dispose();
    const c = echarts.init(el, null, { renderer: 'canvas' });
    const t2 = css('--tx3'), bd = css('--bd');
    const base = {
      backgroundColor: 'transparent', animationDuration: 400, textStyle: { fontFamily: css('--font'), color: t2, fontSize: 11 },
      grid: { left: 50, right: 16, top: 30, bottom: 26 },
      tooltip: { trigger: 'axis', backgroundColor: css('--s2'), borderColor: css('--bd2'), borderWidth: 1, padding: [8, 10], textStyle: { color: css('--tx'), fontSize: 12 }, axisPointer: { type: 'line', lineStyle: { color: css('--tx3'), type: 'dashed' } }, extraCssText: 'box-shadow:0 8px 24px rgba(0,0,0,.35);border-radius:8px' },
      legend: { textStyle: { color: css('--tx2'), fontSize: 11.5 }, top: 0, right: 0, itemWidth: 12, itemHeight: 3, icon: 'rect' },
    };
    const axis = (a) => ({ axisLine: { lineStyle: { color: bd } }, axisTick: { show: false }, axisLabel: { color: t2, fontSize: 10.5, hideOverlap: true }, splitLine: { lineStyle: { color: bd, opacity: 0.7 } }, ...a });
    const o = { ...base, ...opt };
    if (opt.legend) o.legend = { ...base.legend, ...opt.legend };
    if (opt.tooltip) o.tooltip = { ...base.tooltip, ...opt.tooltip };
    ['xAxis', 'yAxis'].forEach((k) => { if (o[k]) o[k] = Array.isArray(o[k]) ? o[k].map(axis) : axis(o[k]); });
    c.setOption(o); charts.push(c); ro.observe(el);
    return c;
  }
  const disposeAll = (root) => { charts = charts.filter((c) => { if (c.isDisposed()) return false; if (!root || root.contains(c.getDom())) { c.dispose(); return false; } return true; }); };
  const ln = (name, data, color, extra = {}) => ({ name, type: 'line', data, showSymbol: false, lineStyle: { width: 1.8, color }, itemStyle: { color }, emphasis: { disabled: true }, ...extra });
  const hline = (y, color) => ({ symbol: 'none', silent: true, label: { show: false }, lineStyle: { color: color || css('--tx3'), type: 'dashed', width: 1 }, data: [{ yAxis: y }] });

  function candle(el, p, opt = {}) {
    const up = css('--up'), dn = css('--dn'), P = PAL();
    const ma = (m) => (opt.R ? opt.R['ma' + m] : Engine.sma(p.c, m)).map((x) => (ok(x) ? +x.toFixed(2) : null));
    const hasS = !!opt.score;
    const grids = [{ left: 56, right: 56, top: 28, bottom: hasS ? '38%' : '24%' }, { left: 56, right: 56, height: hasS ? '11%' : '14%', bottom: hasS ? '22%' : '6%' }];
    if (hasS) grids.push({ left: 56, right: 56, height: '11%', bottom: '6%' });
    const xa = grids.map((_, i) => ({ type: 'category', data: p.d, gridIndex: i, boundaryGap: true, axisLabel: { show: i === grids.length - 1 }, splitLine: { show: false } }));
    const ya = [{ scale: true, gridIndex: 0, splitNumber: 4, position: 'right' }, { gridIndex: 1, splitNumber: 1, position: 'right', axisLabel: { formatter: (v) => (v >= 1e8 ? (v / 1e8).toFixed(0) + '億' : v >= 1e4 ? (v / 1e4).toFixed(0) + '萬' : v) } }];
    if (hasS) ya.push({ gridIndex: 2, min: 0, max: 100, splitNumber: 1, position: 'right' });
    const series = [
      { name: 'K', type: 'candlestick', data: p.d.map((_, i) => [p.o[i], p.c[i], p.l[i], p.h[i]]), itemStyle: { color: up, color0: dn, borderColor: up, borderColor0: dn },
        markPoint: opt.marks ? { data: opt.marks, symbolSize: 30, label: { fontSize: 10, color: '#fff' } } : undefined,
        markLine: opt.levels ? { symbol: 'none', data: opt.levels, label: { position: 'insideStartTop', fontSize: 10.5 } } : undefined },
      ln('MA20', ma(20), P[0], { lineStyle: { width: 1.3, color: P[0] } }), ln('MA60', ma(60), P[1], { lineStyle: { width: 1.3, color: P[1] } }),
      { name: '量', type: 'bar', xAxisIndex: 1, yAxisIndex: 1, data: p.v.map((v, i) => ({ value: v, itemStyle: { color: p.c[i] >= p.o[i] ? up : dn, opacity: 0.5 } })) },
    ];
    if (hasS) series.push(ln('評分', opt.score, P[2], { xAxisIndex: 2, yAxisIndex: 2, areaStyle: { opacity: 0.12 }, markLine: hline(65) }));
    const n = p.d.length, start = Math.max(0, 100 - ((opt.days || 160) / n) * 100);
    return ec(el, {
      legend: { data: ['MA20', 'MA60'], left: 56, right: 'auto' }, grid: grids, xAxis: xa, yAxis: ya, series,
      axisPointer: { link: [{ xAxisIndex: 'all' }] }, dataZoom: [{ type: 'inside', xAxisIndex: grids.map((_, i) => i), start, end: 100 }],
      tooltip: { trigger: 'axis', axisPointer: { type: 'cross', lineStyle: { color: css('--tx3') }, crossStyle: { color: css('--tx3') }, label: { backgroundColor: css('--s3') } },
        formatter: (ps) => { const i = ps[0].dataIndex, c = p.c[i], pc = p.c[i - 1];
          return `<b>${p.d[i]}</b><br>開 ${F.px(p.o[i])}　高 ${F.px(p.h[i])}<br>低 ${F.px(p.l[i])}　收 <b>${F.px(c)}</b> ${pc ? F.chg(c / pc - 1) : ''}<br>量 ${F.int(p.v[i] / 1000)} 張${hasS && ok(opt.score[i]) ? `<br>評分 <b>${opt.score[i].toFixed(0)}</b>` : ''}`; } },
    });
  }

  // ---------- 元件 ----------
  const card = (title, body, { sub = '', right = '', cls = '', flush = false, id = '' } = {}) =>
    `<div class="card ${cls}" ${id ? `id="${id}"` : ''}><div class="hd"><h3>${title}</h3>${sub ? `<span class="s">${sub}</span>` : ''}${right ? `<div class="r">${right}</div>` : ''}</div><div class="bd ${flush ? 'flush' : ''}">${body}</div></div>`;
  const kpi = (l, v, d = '', sp = '', title = '') => `<div class="kpi" title="${esc(title)}"><div class="l"><span>${l}</span></div><div class="v">${v}</div><div class="d">${d}</div>${sp}</div>`;
  const met = (l, v) => `<div class="met"><div class="l">${l}</div><div class="v">${v}</div></div>`;
  const disc = () => '<div class="disc">本站內容由量化規則自動產生，僅供研究與教育用途，不構成投資建議或買賣邀約。歷史回測與過去績效不代表未來結果；投資前請自行評估風險，必要時諮詢合格之投資顧問。</div>';
  const tileColor = (v, maxA) => { if (!ok(v)) return 'var(--s2)'; const a = Math.min(Math.abs(v) / maxA, 1) * 62 + 8; return `color-mix(in srgb, var(${v >= 0 ? '--up' : '--dn'}) ${a}%, var(--s1))`; };

  // ---------- 個股抽屜 ----------
  let drawerCode = null;
  async function openStock(code, tab = 'tech') {
    const dr = $('#drawer'); drawerCode = code;
    dr.innerHTML = '<div class="loading"><i></i>載入中</div>'; dr.classList.add('on'); $('#scrim').classList.add('on');
    try {
      const [p, bench, rows, meta] = await Promise.all([J(`prices/${code}`), J('prices/_TAIEX'), J('screener'), J('meta')]);
      const s = rows.find((r) => r.code === code) || { code, name: code, why: [], bear: [] };
      const R = Engine.compute(p, bench), rs = Engine.rows(R), L = rs[rs.length - 1];
      const chg1 = s.chg1 ?? L.c / rs[rs.length - 2].c - 1;
      const on = WL.has(code);
      const tabs = [['tech', '技術分析'], ['fund', '基本面'], ['chip', '籌碼'], ['risk', '風險'], ['peer', '同業比較'], ['bt', '策略回測']];
      dr.innerHTML = `<div class="dh"><div class="row"><button class="ib" id="dx" aria-label="關閉"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
          <div><h2>${esc(s.name)} <span class="code" style="font-size:14px">${esc(code)}</span></h2><div class="sm t3">${esc(s.ind || '')}${s.cross_today ? ' · <span class="tag ac">今日新多訊號</span>' : ''}</div></div>
          <div class="px"><b>${F.px(L.c)}</b>${F.chg(chg1)}</div></div>
        <div class="strip">${[['評分', F.sc(L.score)], ['本益比', F.num(s.pe, 1)], ['殖利率', ok(s.dy) ? F.num(s.dy, 2) + '%' : '—'], ['營收年增', F.pp(s.rev_yoy)], ['RS60', F.pct(L.rs60, 1)], ['Beta', F.num(s.beta)], ['52週位階', F.pct(L.pos52, 0, false)], ['ATR 停損', F.px(L.c - 2 * L.atr)]]
          .map(([a, b]) => `<div>${a}<b>${b}</b></div>`).join('')}</div>
        <div class="bar" style="margin-top:4px"><div class="tabs" id="dtabs">${tabs.map(([k, l]) => `<button data-t="${k}" class="${k === tab ? 'on' : ''}">${l}</button>`).join('')}</div><div class="sp" style="flex:1"></div>
          <button class="btn sm ${on ? '' : 'pri'}" id="dwl">${on ? '★ 已追蹤' : '☆ 加入追蹤'}</button><button class="btn sm" id="dpf">＋ 加入投組</button></div></div>
        <div class="dbody" id="dbody"></div>`;
      const ctx = { code, s, p, R, rs, L, rows, meta, bench };
      const show = (t) => { $$('#dtabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === t)); disposeAll($('#dbody')); TABS[t](ctx, $('#dbody')); };
      $$('#dtabs button').forEach((b) => b.onclick = () => show(b.dataset.t));
      $('#dx').onclick = closeDrawer;
      $('#dwl').onclick = () => { WL.toggle(code, s.name); openStock(code, $('#dtabs .on').dataset.t); };
      $('#dpf').onclick = () => { closeDrawer(); location.hash = `portfolio`; setTimeout(() => { const i = $('#pf-code'); if (i) { i.value = code; $('#pf-sh').focus(); } }, 400); };
      show(tab);
    } catch (e) { console.error(e); dr.innerHTML = `<div class="dh"><div class="row"><button class="ib" id="dx">✕</button><h2>${esc(code)}</h2></div></div><div class="dbody"><div class="banner warn">找不到此標的的價格資料。</div></div>`; $('#dx').onclick = closeDrawer; }
  }
  const TABS = {
    tech({ p, R, rs, L, s }, el) {
      const st = L.c - 2 * L.atr, tg = L.c + 4 * L.atr;
      el.innerHTML = `${card('日 K 線 · 均線 · 多因子評分', '<div class="chart ch-xl" id="d-k"></div>', { right: '<span class="t3 sm">滾輪縮放</span>' })}
        <div class="g mt"><div class="c6">${card('多因子評分理由', `<div>${(L.why || []).map((w) => `<div class="drv"><span class="k ${/⚠/.test(w) ? '空' : '多'}">${/⚠/.test(w) ? '扣' : '加'}</span>${esc(w.replace('⚠ ', ''))}</div>`).join('') || '<div class="t3">條件不足</div>'}
          ${(s.bear || []).map((f) => `<div class="drv"><span class="k 空">空</span>${esc(f)}</div>`).join('')}</div>`, { right: F.sc(L.score) })}</div>
          <div class="c6">${card('技術指標', `<div class="mets">${[['RSI(14)', F.num(L.rsi, 0)], ['K / D', `${F.num(L.k, 0)} / ${F.num(L.d, 0)}`], ['MACD 柱', F.num(L.macd_hist)], ['量比 5/20', F.num(L.vr)], ['月線乖離', F.pct(L.bias20, 1)], ['季線', F.px(L.ma60)], ['ATR(14)', F.num(L.atr)], ['停損 −2ATR', `<span class="dn">${F.px(st)}</span>`], ['目標 +4ATR', `<span class="up">${F.px(tg)}</span>`]].map(([a, b]) => met(a, b)).join('')}</div>`)}</div></div>`;
      candle('#d-k', p, { R, score: rs.map((r) => (ok(r.score) ? +r.score.toFixed(1) : null)), days: 200,
        levels: [{ yAxis: +st.toFixed(2), lineStyle: { color: css('--dn'), type: 'dashed' }, label: { formatter: '停損 {c}', color: css('--dn') } }, { yAxis: +tg.toFixed(2), lineStyle: { color: css('--up'), type: 'dashed' }, label: { formatter: '目標 {c}', color: css('--up') } }] });
    },
    fund({ s, rows, meta }, el) {
      const peers = rows.filter((r) => r.ind === s.ind);
      const med = (k) => { const a = peers.map((r) => r[k]).filter((x) => ok(x) && x > 0).sort((a, b) => a - b); return a.length ? a[Math.floor(a.length / 2)] : null; };
      const cmp = [['本益比', s.pe, med('pe'), 1, '低於同業較便宜'], ['股價淨值比', s.pb, med('pb'), 2, ''], ['殖利率 %', s.dy, med('dy'), 2, '高於同業較佳'], ['月營收年增 %', s.rev_yoy, med('rev_yoy'), 1, ''], ['累計營收年增 %', s.rev_cum_yoy, med('rev_cum_yoy'), 1, '']];
      el.innerHTML = `${meta.demo ? '<div class="banner warn"><b>示範資料</b>　預覽模式的營收、殖利率為合成值；部署後改用證交所／櫃買中心公告。</div>' : ''}
        <div class="g"><div class="c6">${card('估值與獲利', `<div class="mets">${[['本益比', F.num(s.pe, 1)], ['EPS（近四季，推算）', F.num(s.eps)], ['股價淨值比', F.num(s.pb)], ['殖利率', ok(s.dy) ? F.num(s.dy) + '%' : '—'], ['產業本益比中位', F.num(s.ind_pe, 1)], ['52 週區間', `${F.px(s.lo52)}–${F.px(s.hi52)}`]].map(([a, b]) => met(a, b)).join('')}</div>`)}</div>
        <div class="c6">${card('月營收', `<div class="mets">${[['資料月份', esc(s.rev_month || '—')], ['月增率', `<span class="${F.cls(s.rev_mom)}">${F.pp(s.rev_mom)}</span>`], ['年增率', `<span class="${F.cls(s.rev_yoy)}">${F.pp(s.rev_yoy)}</span>`], ['累計年增', `<span class="${F.cls(s.rev_cum_yoy)}">${F.pp(s.rev_cum_yoy)}</span>`]].map(([a, b]) => met(a, b)).join('')}</div>`)}</div></div>
        ${card(`與「${esc(s.ind)}」同業中位數比較`, `<table><thead><tr><th class="l">指標</th><th>本股</th><th>同業中位數</th><th class="l">差異</th></tr></thead><tbody>${cmp.map(([l, a, b, d, n]) => `<tr><td class="l">${l}</td><td class="n">${F.num(a, d)}</td><td class="n">${F.num(b, d)}</td><td class="l t3">${ok(a) && ok(b) ? (a > b ? '高於' : '低於') + '同業' + (n ? '（' + n + '）' : '') : '—'}</td></tr>`).join('')}</tbody></table>`, { cls: 'mt', flush: true, sub: `${peers.length} 檔` })}`;
    },
    chip({ s, p }, el) {
      const av = Engine.sma(p.v, 20).slice(-1)[0];
      const pctv = (x) => (ok(x) && av ? F.pct(x / (av * 5), 1) : '—');
      el.innerHTML = `<div class="g"><div class="c12">${card('法人近 5 日買賣超', `<div class="mets">${[['外資（張）', `<span class="${F.cls(s.foreign5)}">${F.lots(s.foreign5)}</span>`], ['投信（張）', `<span class="${F.cls(s.trust5)}">${F.lots(s.trust5)}</span>`], ['外資佔 5 日成交量', pctv(s.foreign5)], ['投信佔 5 日成交量', pctv(s.trust5)], ['外資金額（估）', F.yi(ok(s.foreign5) ? s.foreign5 * s.c : null)], ['投信金額（估）', F.yi(ok(s.trust5) ? s.trust5 * s.c : null)]].map(([a, b]) => met(a, b)).join('')}</div>
        <div class="sm t3" style="margin-top:10px">外資＋投信同步買超且佔成交量比重高，代表籌碼集中；投信連續買超的中小型股常有作帳行情。融資、借券個股明細可於後續版本加入。</div>`)}</div>
        <div class="c12 mt">${card('成交量與 20 日均量', '<div class="chart ch-s" id="d-vol"></div>')}</div></div>`;
      const n = 120, d = p.d.slice(-n), v = p.v.slice(-n), m = Engine.sma(p.v, 20).slice(-n);
      ec('#d-vol', { xAxis: { type: 'category', data: d }, yAxis: { axisLabel: { formatter: (x) => (x / 1000).toFixed(0) + '張' } }, legend: { data: ['成交量', '20 日均量'] },
        series: [{ name: '成交量', type: 'bar', data: v.map((x, i) => ({ value: x, itemStyle: { color: p.c[p.c.length - n + i] >= p.o[p.o.length - n + i] ? css('--up') : css('--dn'), opacity: 0.6 } })) }, ln('20 日均量', m.map((x) => (ok(x) ? Math.round(x) : null)), PAL()[0])] });
    },
    risk({ s, p, bench, rows }, el) {
      const n = Math.min(250, p.c.length), d = p.d.slice(-n), c0 = p.c[p.c.length - n];
      const bm = new Map(bench.d.map((x, i) => [x, bench.c[i]])); const b0 = bm.get(d[0]);
      const sec = rows.filter((r) => r.ind === s.ind && r.code !== s.code);
      el.innerHTML = `<div class="g"><div class="c12">${card('風險指標（近一年）', `<div class="mets">${[['Beta（對加權）', F.num(s.beta)], ['與大盤相關', F.num(s.corr)], ['年化波動（60 日）', F.pct(s.vol60, 1, false)], ['一年最大回撤', `<span class="dn">${F.pct(s.mdd250, 1)}</span>`], ['一年報酬', `<span class="${F.cls(s.ret250)}">${F.pct(s.ret250, 1)}</span>`], ['ATR / 股價', F.pct(s.atr / s.c, 2, false)], ['同業平均波動', F.pct(avg(sec.map((r) => r.vol60)), 1, false)], ['同業平均 Beta', F.num(avg(sec.map((r) => r.beta)))]].map(([a, b]) => met(a, b)).join('')}</div>
        <div class="sm t3" style="margin-top:10px">部位建議：以「可承受虧損 ÷（進場價 − 停損價）」決定股數。例如帳戶 100 萬、單筆風險 1%、停損距離 2 ATR = ${F.px(2 * s.atr)} 元，可買約 ${F.int(10000 / (2 * s.atr))} 股。</div>`)}</div>
        <div class="c12 mt">${card('相對表現（起點 = 100）', '<div class="chart ch-m" id="d-rel"></div>', { sub: '本股 vs 加權指數' })}</div>
        <div class="c12 mt">${card('回撤走勢', '<div class="chart ch-s" id="d-dd"></div>')}</div></div>`;
      ec('#d-rel', { xAxis: { type: 'category', data: d }, yAxis: { scale: true }, legend: { data: [s.name, '加權指數'] },
        series: [ln(s.name, p.c.slice(-n).map((x) => +(x / c0 * 100).toFixed(2)), PAL()[0]), ln('加權指數', d.map((x) => (bm.has(x) ? +(bm.get(x) / b0 * 100).toFixed(2) : null)), css('--tx3'), { connectNulls: true, lineStyle: { width: 1.4, type: 'dashed', color: css('--tx3') } })] });
      let pk = -Infinity; const dd = p.c.slice(-n).map((x) => { pk = Math.max(pk, x); return +((x / pk - 1) * 100).toFixed(2); });
      ec('#d-dd', { xAxis: { type: 'category', data: d }, yAxis: { axisLabel: { formatter: (v) => v + '%' } }, series: [ln('回撤', dd, css('--dn'), { areaStyle: { opacity: 0.15 } })] });
    },
    peer({ s, rows }, el) {
      const peers = rows.filter((r) => r.ind === s.ind).sort((a, b) => (b.turnover20 || 0) - (a.turnover20 || 0)).slice(0, 15);
      el.innerHTML = card(`${esc(s.ind)} · 成交值前 15`, `<div class="tw"><table><thead><tr><th class="l">標的</th><th>收盤</th><th>漲跌</th><th>20 日</th><th>本益比</th><th>殖利率</th><th>營收年增</th><th>Beta</th><th>評分</th></tr></thead><tbody>
        ${peers.map((r) => `<tr class="ck ${r.code === s.code ? 'hl' : ''}" data-code="${r.code}"><td class="l"><span class="nm">${esc(r.name)}</span> <span class="code">${r.code}</span></td><td class="n">${F.px(r.c)}</td><td>${F.chg(r.chg1)}</td><td class="n ${F.cls(r.ret20)}">${F.pct(r.ret20, 1)}</td><td class="n">${F.num(r.pe, 1)}</td><td class="n">${ok(r.dy) ? F.num(r.dy) + '%' : '—'}</td><td class="n ${F.cls(r.rev_yoy)}">${F.pp(r.rev_yoy)}</td><td class="n">${F.num(r.beta)}</td><td>${F.sc(r.score)}</td></tr>`).join('')}</tbody></table></div>`, { flush: true });
      $$('tr[data-code]', el).forEach((tr) => tr.onclick = () => tr.dataset.code !== s.code && openStock(tr.dataset.code, 'peer'));
    },
    bt({ code, rs }, el) {
      const lbl = { v2: 'v2 多因子（ATR＋濾網）', legacy: '原 Excel 規則代理', ma_cross: '均線交叉', kd_low: 'KD 低檔', breakout: '20 日突破（ATR＋濾網）' };
      const cfg = { v2: [true, true], legacy: [false, false], ma_cross: [false, false], kd_low: [false, false], breakout: [true, true] };
      const res = Object.entries(cfg).map(([k, [a, g]]) => [k, Engine.backtest(rs, k, {}, { atrExit: a, regime: g, isEtf: code.startsWith('00') })]);
      const bh = rs[rs.length - 1].c / rs[1].c - 1;
      el.innerHTML = card('近兩年策略比較（含交易成本）', `<table><thead><tr><th class="l">策略</th><th>交易數</th><th>勝率</th><th>每筆平均</th><th>獲利因子</th><th>總報酬</th><th>最大回撤</th></tr></thead><tbody>
        ${res.map(([k, r]) => { const m = r.metrics; return `<tr><td class="l">${lbl[k]}</td><td class="n">${m.n}</td><td class="n">${F.pct(m.win_rate, 1, false)}</td><td class="n ${F.cls(m.avg)}">${F.pct(m.avg)}</td><td class="n">${F.num(m.pf)}</td><td class="n ${F.cls(m.total)}">${F.pct(m.total, 1)}</td><td class="n dn">${F.pct(m.mdd, 1)}</td></tr>`; }).join('')}
        <tr><td class="l t3">買進持有</td><td></td><td></td><td></td><td></td><td class="n ${F.cls(bh)}">${F.pct(bh, 1)}</td><td></td></tr></tbody></table>`, { flush: true, right: `<a href="#backtest" id="d-bt">進階回測 →</a>` })
        + `<div class="mt">${card('v2 策略權益曲線 vs 買進持有', '<div class="chart ch-m" id="d-eq"></div>')}</div>`;
      const r = res[0][1]; const b0 = rs.find((x) => x.date === r.equity[0]?.[0])?.c;
      if (r.equity.length) ec('#d-eq', { xAxis: { type: 'category', data: r.equity.map((e) => e[0]) }, yAxis: { scale: true }, legend: { data: ['v2 策略', '買進持有'] },
        series: [ln('v2 策略', r.equity.map((e) => +e[1].toFixed(4)), PAL()[0]), ln('買進持有', rs.filter((x) => x.date >= r.equity[0][0]).map((x) => +(x.c / b0).toFixed(4)), css('--tx3'), { lineStyle: { width: 1.3, type: 'dashed', color: css('--tx3') } })] });
      $('#d-bt').onclick = () => { LS.set('bt_code', code); closeDrawer(); };
    },
  };
  const avg = (a) => { const b = a.filter(ok); return b.length ? b.reduce((s, x) => s + x, 0) / b.length : null; };
  function closeDrawer() { $('#drawer').classList.remove('on'); $('#scrim').classList.remove('on'); disposeAll($('#drawer')); drawerCode = null; }

  window.UI = { $, $$, ok, esc, J, F, LS, WL, PF, css, PAL, ec, ln, hline, candle, card, kpi, met, disc, tileColor, openStock, closeDrawer, disposeAll, avg };
})();
