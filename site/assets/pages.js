/* 各頁面 */
(() => {
  'use strict';
  const { $, $$, ok, esc, J, F, LS, WL, PF, css, PAL, ec, ln, hline, candle, card, kpi, met, disc, tileColor, openStock, avg } = UI;
  const view = () => $('#view');
  const demoBanner = (meta, txt) => (meta.demo ? `<div class="banner warn"><b>預覽模式</b><span>${esc((txt || meta.demo_note).replace(/^預覽模式：/, ''))}</span></div>` : '');
  const bindCodes = (root) => $$('[data-code]', root).forEach((t) => t.addEventListener('click', (e) => { if (e.target.closest('.star,button,input,a')) return; openStock(t.dataset.code); }));
  const hex = (h) => { h = h.replace('#', ''); if (h.length === 3) h = h.split('').map((x) => x + x).join(''); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); };
  const mix = (a, b, t) => { const A = hex(a), B = hex(b); return `rgb(${A.map((x, i) => Math.round(x + (B[i] - x) * t)).join(',')})`; };
  const divColor = (v, maxA) => (!ok(v) ? css('--s3') : mix(css('--s2'), css(v >= 0 ? '--up' : '--dn'), Math.min(Math.abs(v) / maxA, 1) * 0.85 + 0.1));
  const dayName = (d) => '日一二三四五六'[new Date(d + 'T00:00:00').getDay()];
  const daysTo = (d) => Math.round((new Date(d + 'T00:00:00') - new Date(new Date().toDateString())) / 864e5);
  const actCls = (a) => (/減碼|出場/.test(a) ? 'dn' : /不加碼|觀望/.test(a) ? '' : /加碼|偏多/.test(a) ? 'up' : '');
  const KIND = { fed: ['Fed', 'warn'], data: ['美國數據', 'ac'], tw: ['台股', ''], div: ['除權息', 'up'] };

  // =================================================================== 總覽
  async function overview() {
    const [a, m, M, secs, meta, alerts, cal, chips, rows] = await Promise.all([J('analyst'), J('market'), J('macro'), J('sectors'), J('meta'), J('alerts'), J('calendar'), J('chips'), J('screener')]);
    const t = m.taiex, k = M.kpi, rg = a.regime, se = m.sentiment, g = m.global;
    const fl = chips.flows.slice(-1)[0];
    const pos = ((rg.score + 100) / 200) * 100;
    view().innerHTML = `${demoBanner(meta)}
      <div class="kpis">
        ${kpi('加權指數', F.num(t.c, 0), `${F.delta(t.chg)}<span class="t3">RSI ${F.num(t.rsi, 0)}</span>`, F.spark(t.ohlc.c.slice(-60)))}
        ${m.otc ? kpi('櫃買指數', F.num(m.otc.c), F.delta(m.otc.chg), F.spark(m.otc.ohlc.c.slice(-60))) : ''}
        ${g['2330.TW'] ? kpi('台積電', F.num(g['2330.TW'].c, 0), F.delta(g['2330.TW'].chg), F.spark(g['2330.TW'].spark)) : ''}
        ${fl ? kpi('三大法人（今日）', `<span class="${F.cls(fl.total)}">${F.yi(fl.total)}</span>`, `<span class="t3">外資 ${F.yi(fl.foreign)}</span>`) : ''}
        ${kpi('市場情緒', `${se.score.toFixed(0)}`, `<span class="t2">${esc(se.label)}</span>`, F.spark(se.series.slice(-60).map((x) => x[1]), 68, 26, 'var(--c1)'))}
        ${kpi('10 年美債', `${F.num(k.dgs10)}%`, `<span class="${F.cls(k.chg30?.DGS10)}">月 ${F.bp(k.chg30?.DGS10)}</span>`, F.spark((M.series.DGS10 || []).slice(-60).map((x) => x[1]), 68, 26, 'var(--c2)'))}
        ${g['TWD=X'] ? kpi('美元/台幣', F.num(g['TWD=X'].c, 3), F.delta(g['TWD=X'].chg), F.spark(g['TWD=X'].spark)) : ''}
        ${g['^SOX'] ? kpi('費城半導體', F.num(g['^SOX'].c, 0), F.delta(g['^SOX'].chg), F.spark(g['^SOX'].spark)) : ''}
      </div>
      <div class="g mt">
        <div class="c8">${card('加權指數', '<div class="chart ch-l" id="o-k"></div>', { sub: `MA20 ${F.num(t.ma20, 0)} · MA60 ${F.num(t.ma60, 0)} · RSI ${F.num(t.rsi, 0)}`, right: '<div class="seg" id="o-rng"><button data-d="60">3M</button><button data-d="120" class="on">6M</button><button data-d="250">1Y</button><button data-d="500">2Y</button></div>' })}</div>
        <div class="c4">${card('大盤多空判定', `<div class="t3 xs">${esc(a.date)} 收盤後</div>
          <div class="rg-label ${rg.score >= 0 ? 'up' : 'dn'}">${esc(rg.label)}</div>
          <div class="meter"><i style="left:${pos}%"></i></div><div class="meter-l"><span>偏空 −100</span><span>0</span><span>偏多 +100</span></div>
          <div class="mets" style="margin:12px 0 10px;grid-template-columns:1fr 1fr">${met('多空分數', `${rg.score > 0 ? '+' : ''}${rg.score}`)}${met('建議持股水位', `<span class="ac">${esc(rg.exposure)}</span>`)}</div>
          ${rg.drivers.slice(0, 7).map((d) => `<div class="drv"><span class="k ${d.side}">${d.side}</span><span>${esc(d.text.split('：')[0])}</span></div>`).join('')}`)}</div>
      </div>
      <div class="g mt">
        <div class="c6">${card('分析師盤後觀點', `<div class="narr">${esc(a.llm || a.narrative).replace(/【(.+?)】/g, '<b>【$1】</b>')}</div>`, { right: `<span class="tag ${a.llm ? 'ac' : ''}">${a.llm ? 'AI 撰寫' : '規則產生'}</span>` })}</div>
        <div class="c3">${card('今日警示', alerts.length ? alerts.slice(0, 9).map((x) => `<div class="drv ${x.code ? 'ck' : ''}" ${x.code ? `data-code="${x.code}" style="cursor:pointer"` : ''}><span class="k ${x.level === 'high' ? '空' : x.level === 'med' ? '中' : '多'}">${x.src}</span><span>${esc(x.text)}</span></div>`).join('') : '<div class="empty">今日無警示</div>', { sub: `${alerts.length} 則` })}</div>
        <div class="c3">${card('近期行事曆', cal.events.slice(0, 9).map((e) => `<div class="drv"><span class="k 中 n" style="min-width:38px;text-align:center">${e.date.slice(5).replace('-', '/')}</span><span>${esc(e.title)}<span class="t3 xs"> · ${daysTo(e.date) === 0 ? '今天' : daysTo(e.date) + ' 天後'}</span></span></div>`).join('') || '<div class="empty">無</div>', { right: '<a href="#calendar">全部 →</a>' })}</div>
      </div>
      <div class="mt">${card('市場熱力圖', '<div class="chart" id="o-tm" style="height:480px"></div>', { sub: '面積 = 20 日均成交值；顏色 = 漲跌（紅漲綠跌）；點擊產業放大、點擊個股開啟', right: '<div class="seg" id="o-tmk"><button data-k="chg1" class="on">今日</button><button data-k="ret5">5 日</button><button data-k="ret20">20 日</button></div>' })}</div>
      <div class="g mt">
        <div class="c6">${card('利多觀察', miniTable(a.picks.bull.slice(0, 8), 'bull'), { flush: true, sub: `${a.picks.bull_total} 檔通過門檻`, right: '<a href="#picks">全部 →</a>' })}</div>
        <div class="c6">${card('利空警示', miniTable(a.picks.bear.slice(0, 8), 'bear'), { flush: true, sub: `${a.picks.bear_total} 檔`, right: '<a href="#picks">全部 →</a>' })}</div>
      </div>
      <div class="g mt">
        <div class="c4">${card('產業相對強弱', '<div class="chart" id="o-rs" style="height:360px"></div>', { sub: '近 20 日超額報酬' })}</div>
        <div class="c4">${card('市場廣度', `<div class="mets" style="grid-template-columns:repeat(4,1fr);margin-bottom:8px">${met('上漲', `<span class="up">${m.breadth.adv}</span>`)}${met('下跌', `<span class="dn">${m.breadth.dec}</span>`)}${met('新高', m.breadth.new_high)}${met('新低', m.breadth.new_low)}</div><div class="chart" id="o-br" style="height:290px"></div>`, { sub: '站上月線比例' })}</div>
        <div class="c4">${card('多空分數走勢', '<div class="chart" id="o-rg" style="height:360px"></div>', { sub: '技術面回推＋每日紀錄' })}</div>
      </div>${disc()}`;
    let days = 120;
    const drawK = () => candle('#o-k', t.ohlc, { days });
    drawK();
    $$('#o-rng button').forEach((b) => b.onclick = () => { $$('#o-rng button').forEach((x) => x.classList.toggle('on', x === b)); days = +b.dataset.d; drawK(); });
    const drawTM = (key) => {
      const max = { chg1: 0.04, ret5: 0.08, ret20: 0.15 }[key];
      const top = rows.filter((r) => r.turnover20 > 0).sort((x, y) => y.turnover20 - x.turnover20).slice(0, 360);
      const by = {}; top.forEach((r) => (by[r.ind] ||= []).push(r));
      const data = Object.entries(by).map(([ind, rs]) => ({ name: ind, children: rs.map((r) => ({ name: r.name, value: r.turnover20, code: r.code, v: r[key], itemStyle: { color: divColor(r[key], max) } })) }));
      const c = ec('#o-tm', { tooltip: { trigger: 'item', formatter: (p) => (p.data.code ? `<b>${esc(p.data.name)}</b> ${p.data.code}<br>${F.chg(p.data.v)}<br>20日均成交值 ${F.num(p.value / 1e8, 1)} 億` : `<b>${esc(p.name)}</b>`) },
        series: [{ type: 'treemap', data, roam: false, nodeClick: 'zoomToNode', breadcrumb: { show: true, bottom: 2, itemStyle: { color: css('--s2'), borderColor: css('--bd2') }, textStyle: { color: css('--tx2') } }, width: '100%', height: '92%', top: 0,
          upperLabel: { show: true, height: 18, color: css('--tx'), fontSize: 11, fontWeight: 600 }, label: { show: true, formatter: (p) => `${p.name}\n${F.pct(p.data.v, 1)}`, fontSize: 11, color: css('--tx'), lineHeight: 14 },
          levels: [{ itemStyle: { borderColor: css('--bg'), borderWidth: 2, gapWidth: 2 } }, { itemStyle: { borderColor: css('--bg'), borderWidth: 1, gapWidth: 1 } }] }] });
      c.on('click', (p) => { if (p.data && p.data.code) openStock(p.data.code); });
    };
    drawTM('chg1');
    $$('#o-tmk button').forEach((b) => b.onclick = () => { $$('#o-tmk button').forEach((x) => x.classList.toggle('on', x === b)); drawTM(b.dataset.k); });
    rsBars('#o-rs', secs);
    ec('#o-br', { grid: { left: 36, right: 10, top: 10, bottom: 24 }, xAxis: { type: 'category', data: m.breadth.series.map((x) => x[0]) }, yAxis: { min: 0, max: 100 },
      series: [ln('站上月線 %', m.breadth.series.map((x) => x[1]), PAL()[0], { areaStyle: { opacity: 0.1 }, markLine: hline(50) })] });
    const ts = rg.tech_series || [];
    ec('#o-rg', { grid: [{ left: 44, right: 10, top: 10, height: '42%' }, { left: 44, right: 10, top: '58%', bottom: 24 }],
      xAxis: [{ type: 'category', data: ts.map((x) => x[0]), gridIndex: 0, axisLabel: { show: false } }, { type: 'category', data: ts.map((x) => x[0]), gridIndex: 1 }],
      yAxis: [{ min: -100, max: 100, gridIndex: 0, splitNumber: 2 }, { scale: true, gridIndex: 1, splitNumber: 2 }], axisPointer: { link: [{ xAxisIndex: 'all' }] },
      series: [{ name: '多空分數', type: 'bar', data: ts.map((x) => ({ value: x[1], itemStyle: { color: x[1] >= 0 ? css('--up') : css('--dn'), opacity: 0.75 } })), barCategoryGap: '10%' },
        ln('加權指數', ts.map((x) => { const i = t.ohlc.d.indexOf(x[0]); return i >= 0 ? t.ohlc.c[i] : null; }), PAL()[0], { xAxisIndex: 1, yAxisIndex: 1, connectNulls: true })] });
    bindCodes(view());
  }
  const miniTable = (arr, side) => (!arr.length ? '<div class="empty">今日無符合條件標的</div>' : `<div class="tw"><table><thead><tr><th class="l">標的</th><th>收盤</th><th>漲跌</th><th class="l">${side === 'bull' ? '主要理由' : '警訊'}</th><th>${side === 'bull' ? '評級' : '評分'}</th></tr></thead><tbody>${arr.map((p) => `<tr class="ck" data-code="${p.code}">
      <td class="l"><span class="nm">${esc(p.name)}</span> <span class="code">${p.code}</span><div class="xs t3">${esc(p.ind)}</div></td><td class="n">${F.px(p.c)}</td><td>${F.chg(p.chg1)}</td>
      <td class="l" style="white-space:normal;max-width:260px;font-size:12px">${esc((side === 'bull' ? p.why : p.flags).slice(0, 2).join('、'))}</td>
      <td>${side === 'bull' ? `<span class="grade ${p.grade}">${p.grade}</span>` : F.sc(p.score)}</td></tr>`).join('')}</tbody></table></div>`);
  function rsBars(sel, secs) {
    const rs = [...secs].sort((a, b) => (a.rs20 ?? 0) - (b.rs20 ?? 0));
    ec(sel, { grid: { left: 86, right: 46, top: 4, bottom: 20 }, tooltip: { trigger: 'item', formatter: (p) => `${esc(p.name)}<br>超額報酬 ${F.pp(p.value)}` },
      xAxis: { type: 'value', axisLabel: { formatter: (v) => v + '%' } }, yAxis: { type: 'category', data: rs.map((s) => s.name), axisLabel: { fontSize: 11, color: css('--tx2') } },
      series: [{ type: 'bar', barWidth: '60%', data: rs.map((s) => { const v = +((s.rs20 || 0) * 100).toFixed(2); return { value: v, itemStyle: { color: v >= 0 ? css('--up') : css('--dn'), borderRadius: v >= 0 ? [0, 3, 3, 0] : [3, 0, 0, 3] } }; }),
        label: { show: true, position: 'right', formatter: (p) => F.pp(p.value), fontSize: 10, color: css('--tx3') } }] });
  }

  // =================================================================== 全球市場
  async function global() {
    const [G, meta] = await Promise.all([J('global'), J('meta')]);
    view().innerHTML = `${demoBanner(meta, '預覽模式：全球市場價格為示範資料；部署後由 Yahoo Finance 每日更新。')}
      <div class="g">${G.groups.map((g) => `<div class="c6">${card(g.group, `<div class="tw"><table><thead><tr><th class="l">商品</th><th>價格</th><th>日漲跌</th><th>5 日</th><th>20 日</th><th>今年</th><th>60 日走勢</th></tr></thead><tbody>
        ${g.items.map((x) => `<tr><td class="l"><span class="nm">${esc(x.name)}</span> <span class="code">${esc(x.sym)}</span></td><td class="n">${F.num(x.c, x.c > 1000 ? 0 : x.c > 20 ? 2 : 3)}</td><td>${F.chg(x.chg)}</td><td class="n ${F.cls(x.ret5)}">${F.pct(x.ret5, 1)}</td><td class="n ${F.cls(x.ret20)}">${F.pct(x.ret20, 1)}</td><td class="n ${F.cls(x.ytd)}">${F.pct(x.ytd, 1)}</td><td>${F.spark(x.spark, 90, 22)}</td></tr>`).join('')}</tbody></table></div>`, { flush: true })}</div>`).join('')}</div>
      <div class="g mt">
        <div class="c6">${card('台積電 ADR 溢價', `${G.adr ? `<div class="mets" style="grid-template-columns:1fr 1fr;margin-bottom:8px">${met('目前溢價', `<span class="${F.cls(G.adr.now)}">${F.pct(G.adr.now, 1)}</span>`)}${met('60 日平均', F.pct(G.adr.avg60, 1))}</div><div class="chart ch-m" id="g-adr"></div>` : '<div class="empty">無資料</div>'}`, { sub: 'TSM × 匯率 ÷ 5 ÷ 2330 − 1；溢價擴大常領先外資買盤' })}</div>
        <div class="c6">${card('跨市場相關係數（近 60 日報酬）', '<div class="chart" id="g-corr" style="height:420px"></div>')}</div>
      </div>${disc()}`;
    if (G.adr) ec('#g-adr', { xAxis: { type: 'category', data: G.adr.series.map((x) => x[0]) }, yAxis: { scale: true, axisLabel: { formatter: (v) => v + '%' } }, series: [ln('ADR 溢價', G.adr.series.map((x) => x[1]), PAL()[0], { areaStyle: { opacity: 0.08 }, markLine: hline(+(G.adr.avg60 * 100).toFixed(2)) })] });
    const K = G.corr.keys, Mx = G.corr.m, data = [];
    Mx.forEach((row, i) => row.forEach((v, j) => data.push([j, i, v])));
    ec('#g-corr', { grid: { left: 90, right: 20, top: 10, bottom: 80 }, tooltip: { trigger: 'item', formatter: (p) => `${esc(K[p.value[1]])} × ${esc(K[p.value[0]])}<br><b>${p.value[2].toFixed(2)}</b>` },
      xAxis: { type: 'category', data: K, axisLabel: { rotate: 40, fontSize: 10.5 }, splitLine: { show: false } }, yAxis: { type: 'category', data: K, inverse: true, splitLine: { show: false } },
      visualMap: { min: -1, max: 1, show: false, inRange: { color: [PAL()[0], css('--s3'), PAL()[1]] } },
      series: [{ type: 'heatmap', data, label: { show: true, formatter: (p) => p.value[2].toFixed(2), fontSize: 10, color: css('--tx') }, itemStyle: { borderColor: css('--s1'), borderWidth: 2 } }] });
  }

  // =================================================================== 籌碼與情緒
  async function chips() {
    const [C, m, meta] = await Promise.all([J('chips'), J('market'), J('meta')]);
    const se = m.sentiment, fl = C.flows, last = fl.slice(-1)[0] || {};
    const sum = (k, n) => fl.slice(-n).reduce((s, x) => s + (x[k] || 0), 0);
    const rankT = (arr, title, side) => card(title, arr.length ? `<div class="tw"><table><thead><tr><th class="l">標的</th><th>5 日（張）</th><th>金額</th><th>今日</th></tr></thead><tbody>${arr.slice(0, 12).map((r) => `<tr class="ck" data-code="${r.code}"><td class="l"><span class="nm">${esc(r.name)}</span> <span class="code">${r.code}</span></td><td class="n ${F.cls(r.lots)}">${F.lots(r.lots)}</td><td class="n ${F.cls(r.v)}">${F.yi(r.v)}</td><td>${F.chg(r.chg1)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">資料暫缺</div>', { flush: true, sub: side });
    view().innerHTML = `${demoBanner(meta, '預覽模式：法人、融資、期貨未平倉與 Put/Call 為示範資料；部署後改用證交所與期交所公開資料。')}
      <div class="g">
        <div class="c4">${card('市場情緒指數', `<div class="chart" id="c-g" style="height:200px"></div><div class="t3 xs" style="text-align:center">0 極度恐懼 · 50 中性 · 100 極度貪婪</div>`)}</div>
        <div class="c4">${card('情緒組成', se.components.map((c) => `<div class="hb"><span>${esc(c.name)}<div class="xs t3">${esc(c.value)}</div></span><div class="tr"><i style="width:${c.score ?? 0}%;background:${(c.score ?? 50) >= 55 ? 'var(--up)' : (c.score ?? 50) < 45 ? 'var(--dn)' : 'var(--tx3)'}"></i></div><b class="n" style="text-align:right">${ok(c.score) ? c.score.toFixed(0) : '—'}</b></div>`).join(''))}</div>
        <div class="c4">${card('情緒走勢', '<div class="chart" id="c-sh" style="height:236px"></div>', { sub: '動能＋廣度＋VIX 回推' })}</div>
      </div>
      <div class="kpis mt">
        ${kpi('三大法人（今日）', `<span class="${F.cls(last.total)}">${F.yi(last.total)}</span>`, `<span class="t3">${esc(last.date || '')}</span>`)}
        ${kpi('外資（今日）', `<span class="${F.cls(last.foreign)}">${F.yi(last.foreign)}</span>`, `<span class="t3">5 日 ${F.yi(sum('foreign', 5))}</span>`)}
        ${kpi('投信（今日）', `<span class="${F.cls(last.trust)}">${F.yi(last.trust)}</span>`, `<span class="t3">5 日 ${F.yi(sum('trust', 5))}</span>`)}
        ${kpi('自營商（今日）', `<span class="${F.cls(last.dealer)}">${F.yi(last.dealer)}</span>`, `<span class="t3">5 日 ${F.yi(sum('dealer', 5))}</span>`)}
        ${C.margin.length ? kpi('融資餘額', `${F.num(C.margin.slice(-1)[0].margin_amt / 1e5, 0)} 億`, `<span class="${F.cls(C.margin.slice(-1)[0].margin_amt - C.margin[0].margin_amt)}">${C.margin.length} 日 ${F.pct(C.margin.slice(-1)[0].margin_amt / C.margin[0].margin_amt - 1, 1)}</span>`) : ''}
        ${C.foi.length ? kpi('外資台指期淨未平倉', `<span class="${F.cls(C.foi.slice(-1)[0].net_oi)}">${F.int(C.foi.slice(-1)[0].net_oi)}</span>`, '<span class="t3">口</span>') : ''}
        ${C.pc.length ? kpi('Put/Call（未平倉）', `${F.num(C.pc.slice(-1)[0].pc_oi, 1)}%`, '<span class="t3">>100% 通常偏多解讀</span>') : ''}
      </div>
      <div class="g mt">
        <div class="c8">${card('三大法人買賣超（億元）', '<div class="chart ch-m" id="c-fl"></div>', { sub: `近 ${fl.length} 個交易日` })}</div>
        <div class="c4">${card('融資餘額（億元）', '<div class="chart ch-m" id="c-mg"></div>')}</div>
        <div class="c6">${card('外資台指期淨未平倉（口）', '<div class="chart ch-s" id="c-oi"></div>', { sub: '每日累積紀錄' })}</div>
        <div class="c6">${card('選擇權 Put/Call Ratio（%）', '<div class="chart ch-s" id="c-pc"></div>')}</div>
      </div>
      <div class="sec"><h2>法人買賣超排行</h2><p>近 5 個交易日，依金額排序（上市）</p></div>
      <div class="g"><div class="c6">${rankT(C.rank.foreign_buy, '外資買超', '金額')}</div><div class="c6">${rankT(C.rank.foreign_sell, '外資賣超', '金額')}</div><div class="c6">${rankT(C.rank.trust_buy, '投信買超', '金額')}</div><div class="c6">${rankT(C.rank.trust_sell, '投信賣超', '金額')}</div></div>${disc()}`;
    const P = PAL();
    ec('#c-g', { tooltip: { show: false }, series: [{ type: 'gauge', min: 0, max: 100, startAngle: 200, endAngle: -20, radius: '108%', center: ['50%', '68%'], splitNumber: 4,
      axisLine: { lineStyle: { width: 12, color: [[0.25, css('--dn')], [0.45, mix(css('--dn'), css('--s3'), 0.5)], [0.55, css('--s3')], [0.75, mix(css('--up'), css('--s3'), 0.5)], [1, css('--up')]] } },
      pointer: { width: 4, length: '50%', offsetCenter: [0, '-8%'], itemStyle: { color: css('--tx') } }, anchor: { show: true, size: 8, itemStyle: { color: css('--tx') } }, axisTick: { show: false }, splitLine: { show: false }, axisLabel: { show: false },
      title: { offsetCenter: [0, '52%'], color: css('--tx2'), fontSize: 13 }, detail: { offsetCenter: [0, '26%'], fontSize: 28, fontWeight: 700, color: css('--tx'), formatter: (v) => v.toFixed(0) },
      data: [{ value: se.score, name: se.label }] }] });
    ec('#c-sh', { grid: { left: 34, right: 10, top: 10, bottom: 24 }, xAxis: { type: 'category', data: se.series.map((x) => x[0]) }, yAxis: { min: 0, max: 100, splitNumber: 2 }, series: [ln('情緒', se.series.map((x) => x[1]), P[0], { areaStyle: { opacity: 0.1 }, markLine: hline(50) })] });
    const yi = (x) => +(x / 1e8).toFixed(1);
    ec('#c-fl', { xAxis: { type: 'category', data: fl.map((x) => x.date.slice(5)) }, yAxis: { axisLabel: { formatter: (v) => v + '億' } }, legend: { data: ['外資', '投信', '自營商'] },
      series: [['外資', 'foreign', P[0]], ['投信', 'trust', P[1]], ['自營商', 'dealer', P[2]]].map(([n, k, c]) => ({ name: n, type: 'bar', data: fl.map((x) => yi(x[k])), itemStyle: { color: c, borderRadius: 2 }, barGap: '10%' })) });
    ec('#c-mg', { grid: { left: 50, right: 10, top: 14, bottom: 24 }, xAxis: { type: 'category', data: C.margin.map((x) => x.date.slice(5)) }, yAxis: { scale: true }, series: [ln('融資餘額', C.margin.map((x) => +(x.margin_amt / 1e5).toFixed(0)), P[3], { areaStyle: { opacity: 0.08 } })] });
    ec('#c-oi', { grid: { left: 60, right: 10, top: 14, bottom: 24 }, xAxis: { type: 'category', data: C.foi.map((x) => x.date.slice(5)) }, yAxis: { scale: true }, series: [{ type: 'bar', data: C.foi.map((x) => ({ value: Math.round(x.net_oi), itemStyle: { color: x.net_oi >= 0 ? css('--up') : css('--dn'), opacity: 0.8 } })) }] });
    ec('#c-pc', { grid: { left: 40, right: 10, top: 24, bottom: 24 }, xAxis: { type: 'category', data: C.pc.map((x) => x.date.slice(5)) }, yAxis: { scale: true }, legend: { data: ['未平倉比', '成交量比'] }, series: [ln('未平倉比', C.pc.map((x) => x.pc_oi), P[0], { markLine: hline(100) }), ln('成交量比', C.pc.map((x) => x.pc_vol), P[1], { lineStyle: { width: 1.3, type: 'dashed', color: P[1] } })] });
    bindCodes(view());
  }

  // =================================================================== 產業
  async function sectors() {
    const secs = await J('sectors');
    const q = new URLSearchParams(location.hash.split('?')[1] || '');
    let key = 'r20', sel = q.get('s') ? [q.get('s')] : secs.slice(0, 3).map((s) => s.name);
    const L = { r1: '今日', r5: '5 日', r20: '20 日', r60: '60 日' }, MX = { r1: 0.03, r5: 0.06, r20: 0.12, r60: 0.2 };
    view().innerHTML = `${card('產業漲跌', '<div class="heat" id="heat"></div>', { sub: '官方產業別等權指數；點選加入比較（最多 4 個）', right: `<div class="seg" id="per">${Object.entries(L).map(([k, l]) => `<button data-k="${k}" class="${k === key ? 'on' : ''}">${l}</button>`).join('')}</div>` })}
      <div class="g mt"><div class="c4">${card('相對大盤強弱', `<div class="chart" id="s-rs" style="height:${Math.max(380, secs.length * 17)}px"></div>`, { sub: '近 20 日超額報酬' })}</div>
        <div class="c8">${card('產業指數比較', '<div class="chart ch-l" id="s-cmp"></div>', { sub: '基期 = 100' })}<div id="s-lead" class="mt"></div></div></div>`;
    const draw = () => {
      const sorted = [...secs].sort((a, b) => (b[key] ?? -9) - (a[key] ?? -9));
      $('#heat').innerHTML = sorted.map((s) => `<div class="tile ${sel.includes(s.name) ? 'sel' : ''}" data-sec="${esc(s.name)}" style="background:${tileColor(s[key], MX[key])}"><b>${esc(s.name)}</b><div class="v">${F.arw(s[key])} ${F.pct(s[key], 1)}</div><small>${s.n} 檔 · 站上月線 ${s.breadth.toFixed(0)}%</small></div>`).join('');
      $$('#heat .tile').forEach((t) => t.onclick = () => { const n = t.dataset.sec; sel = sel.includes(n) ? sel.filter((x) => x !== n) : [...sel, n].slice(-4); draw(); });
      const ch = sel.map((n) => secs.find((s) => s.name === n)).filter(Boolean);
      if (ch.length) {
        ec('#s-cmp', { legend: { data: ch.map((s) => s.name) }, xAxis: { type: 'category', data: ch[0].series.map((x) => x[0]) }, yAxis: { scale: true },
          series: ch.map((s, i) => { const b0 = s.series[0][1]; return ln(s.name, s.series.map((x) => +(x[1] / b0 * 100).toFixed(2)), PAL()[i]); }) });
        const Ld = ch[ch.length - 1];
        $('#s-lead').innerHTML = card(`${esc(Ld.name)} · 評分前五`, `<table><tbody>${Ld.leaders.map((x) => `<tr class="ck" data-code="${x.code}"><td class="l"><span class="nm">${esc(x.name)}</span> <span class="code">${x.code}</span></td><td>${F.chg(x.chg1)}</td><td>${F.sc(x.score)}</td></tr>`).join('')}</tbody></table>`, { flush: true });
        bindCodes($('#s-lead'));
      }
    };
    rsBars('#s-rs', secs);
    $$('#per button').forEach((b) => b.onclick = () => { key = b.dataset.k; $$('#per button').forEach((x) => x.classList.toggle('on', x === b)); draw(); });
    draw();
  }

  // =================================================================== 每日建議
  async function picks() {
    const [a, meta] = await Promise.all([J('analyst'), J('meta')]);
    const P = a.picks, T = a.track.stats || {};
    const trk = (side, lab) => [5, 10, 20].map((h) => { const s = T[`${side}_${h}`]; return met(`${lab} · ${h} 日後命中率`, s ? `${F.pct(s.hit, 0, false)} <span class="xs t3">均 ${F.pct(s.avg, 1)} · n=${s.n}</span>` : '<span class="t3">累積中</span>'); }).join('');
    view().innerHTML = `${demoBanner(meta, '名單依 Excel 快照計算；K 線歷史與營收、籌碼為示範資料。')}${P.caution ? `<div class="banner warn"><b>大盤風險</b><span>${esc(P.caution)}</span></div>` : ''}
      <div class="sec" style="margin-top:0"><h2 class="up">利多觀察</h2><p>多因子評分 ≥ 門檻、流動性足、無破線警訊；今日新觸發優先</p></div>
      <div class="cards">${P.bull.map(bullCard).join('') || '<div class="empty">今日無符合條件標的</div>'}</div>
      <div class="sec"><h2 class="dn">利空警示</h2><p>兩項以上破線／量價背離；追蹤清單優先</p></div>
      <div class="cards">${P.bear.map(bearCard).join('') || '<div class="empty">今日無警示</div>'}</div>
      <div class="sec"><h2>追蹤清單今日動作</h2></div>
      ${card('', `<div class="tw"><table><thead><tr><th class="l">標的</th><th>收盤</th><th>評分</th><th class="l">動作</th><th>參考停損</th><th class="l">理由 / 警訊</th></tr></thead><tbody>${a.watch.map((w) => `<tr class="ck" data-code="${w.code}"><td class="l"><span class="nm">${esc(w.name)}</span> <span class="code">${w.code}</span></td><td class="n">${F.px(w.c)}</td><td>${F.sc(w.score)}</td><td class="l"><b class="${actCls(w.action)}">${esc(w.action)}</b></td><td class="n">${F.px(w.stop)}</td><td class="l" style="white-space:normal">${(w.flags || []).map((f) => `<span class="tag dn">${esc(f)}</span>`).join('')}${(w.why || []).map((f) => `<span class="tag">${esc(f)}</span>`).join('')}</td></tr>`).join('')}</tbody></table></div>`, { flush: true }).replace('<div class="hd"><h3></h3></div>', '')}
      <div class="sec"><h2>建議實績追蹤</h2><p>每日建議自動記錄，回頭驗證實際表現（非回測）${a.track.since ? ` · 自 ${a.track.since}` : ''}</p></div>
      <div class="mets">${trk('bull', '利多')}${trk('bear', '利空')}</div>
      <details class="mth"><summary>方法說明：如何補足原 Excel 系統、提高勝率</summary><ol>
        <li><b>先看大盤再選股</b>：加權跌破季線不開新多單，持股水位降至 10–30%。</li>
        <li><b>多因子評分</b>：趨勢 35＋相對強弱與動能 25＋量價 15＋進場位置 25，過熱扣分。</li>
        <li><b>ATR 停損停利</b>：停損 2 ATR、停利 4 ATR、獲利後 3 ATR 移動停利、最長 30 日。</li>
        <li><b>流動性門檻</b>：20 日均成交值 ≥ 2,000 萬元。</li>
        <li><b>基本面與籌碼加減分</b>：月營收年增 ≥20%、外資投信同步買超、本益比低於同業加分；營收衰退、本益比 &gt;60、法人賣超扣分。</li>
        <li><b>個股歷史勝率</b>：同策略在該股勝率 &lt;35% 自動扣分。</li>
        <li><b>無偏誤回測</b>：次日開盤成交、含成本、walk-forward 樣本外驗證（見策略回測頁）。</li></ol></details>${disc()}`;
    bindCodes(view());
  }
  function bullCard(p) {
    const h = p.hist;
    return `<div class="pk bull" data-code="${p.code}"><div class="h"><span class="grade ${p.grade}">${p.grade}</span><div><div class="nm">${esc(p.name)} <span class="code">${p.code}</span></div><div class="xs t3">${esc(p.ind)}${p.new ? ' · <span class="ac">今日新訊號</span>' : ''}</div></div><div class="px"><b>${F.px(p.c)}</b>${F.chg(p.chg1)}</div></div>
      <div class="bar">${F.sc(p.score)}<span class="xs t3">調整後 ${p.adj}</span>${ok(p.rev_yoy) ? `<span class="tag ${p.rev_yoy >= 0 ? 'up' : 'dn'}">營收 ${F.pp(p.rev_yoy, 0)}</span>` : ''}</div>
      <ul>${p.why.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>${p.notes.length ? `<div class="note">${p.notes.map(esc).join('；')}</div>` : ''}
      <div class="lv"><div>進場區<b>${F.px(p.entry[0])}–${F.px(p.entry[1])}</b></div><div>停損<b class="dn">${F.px(p.stop)}</b></div><div>目標<b class="up">${F.px(p.target)}</b></div><div>歷史勝率<b>${h ? `${F.pct(h.win_rate, 0, false)}<span class="t3 xs"> n=${h.n}</span>` : '—'}</b></div></div></div>`;
  }
  function bearCard(p) {
    return `<div class="pk bear" data-code="${p.code}"><div class="h"><div><div class="nm">${esc(p.name)} <span class="code">${p.code}</span></div><div class="xs t3">${esc(p.ind)}${p.watch ? ' · <span class="warn">追蹤中</span>' : ''}</div></div><div class="px"><b>${F.px(p.c)}</b>${F.chg(p.chg1)}</div></div>
      <div>${p.flags.map((f) => `<span class="tag dn">${esc(f)}</span>`).join('')}</div>
      <div class="lv" style="grid-template-columns:repeat(3,1fr)"><div>評分<b>${ok(p.score) ? p.score.toFixed(0) : '—'}</b></div><div>近 20 日<b class="${F.cls(p.ret20)}">${F.pct(p.ret20, 1)}</b></div><div>季線<b>${F.px(p.support)}</b></div></div></div>`;
  }

  // =================================================================== 篩選
  const SF = { q: '', ind: '', preset: 'all', view: 'tech', minScore: '', maxPe: '', onlyWatch: false, sort: 'score', asc: false, page: 0 };
  const PRESETS = {
    all: ['全部', () => true],
    mom: ['動能強勢', (r) => r.score >= 70 && r.rs60 > 0.1],
    value: ['價值低估', (r) => r.pe > 0 && r.ind_pe && r.pe < r.ind_pe * 0.8 && r.score >= 45],
    yield: ['高殖利率', (r) => r.dy >= 5 && r.score >= 40],
    growth: ['營收成長', (r) => r.rev_yoy >= 20 && r.rev_cum_yoy >= 10],
    inst: ['法人認養', (r) => r.foreign5 > 0 && r.trust5 > 0],
    rebound: ['超跌反彈', (r) => r.rsi < 35 && r.pos52 < 0.25],
    low: ['低波穩健', (r) => r.vol60 < 0.25 && r.beta < 0.8 && r.c > r.ma60],
    bear: ['利空警訊', (r) => (r.bear || []).length >= 2],
  };
  const VIEWS = {
    tech: ['技術', [['c', '收盤'], ['chg1', '漲跌'], ['ret20', '20日'], ['rs60', 'RS60'], ['pos52', '位階'], ['bias20', '乖離'], ['vr', '量比'], ['rsi', 'RSI']]],
    fund: ['基本面', [['c', '收盤'], ['chg1', '漲跌'], ['pe', '本益比'], ['ind_pe', '同業PE'], ['pb', 'PB'], ['dy', '殖利率'], ['rev_yoy', '營收年增'], ['rev_cum_yoy', '累計年增']]],
    chip: ['籌碼', [['c', '收盤'], ['chg1', '漲跌'], ['foreign5', '外資5日'], ['trust5', '投信5日'], ['vday', '量/均量'], ['turnover20', '日均成交值']]],
    risk: ['風險', [['c', '收盤'], ['chg1', '漲跌'], ['beta', 'Beta'], ['vol60', '波動'], ['mdd250', '一年回撤'], ['ret250', '一年報酬'], ['atrp', 'ATR%']]],
  };
  const cell = (k, r) => {
    const v = k === 'atrp' ? r.atr / r.c : r[k];
    switch (k) {
      case 'c': return `<td class="n">${F.px(v)}</td>`;
      case 'chg1': return `<td>${F.chg(v)}</td>`;
      case 'ret20': case 'rs60': case 'bias20': case 'ret250': return `<td class="n ${F.cls(v)}">${F.pct(v, 1)}</td>`;
      case 'pos52': case 'vol60': case 'atrp': return `<td class="n">${F.pct(v, k === 'atrp' ? 2 : 0, false)}</td>`;
      case 'mdd250': return `<td class="n dn">${F.pct(v, 1)}</td>`;
      case 'rev_yoy': case 'rev_cum_yoy': return `<td class="n ${F.cls(v)}">${F.pp(v)}</td>`;
      case 'dy': return `<td class="n">${ok(v) ? F.num(v) + '%' : '—'}</td>`;
      case 'foreign5': case 'trust5': return `<td class="n ${F.cls(v)}">${F.lots(v)}</td>`;
      case 'turnover20': return `<td class="n">${ok(v) ? F.num(v / 1e8, 1) + '億' : '—'}</td>`;
      case 'rsi': return `<td class="n">${F.num(v, 0)}</td>`;
      case 'pe': case 'ind_pe': return `<td class="n">${F.num(v, 1)}</td>`;
      default: return `<td class="n">${F.num(v)}</td>`;
    }
  };
  async function screener() {
    const [rows, meta] = await Promise.all([J('screener'), J('meta')]);
    rows.forEach((r) => { r.atrp = r.atr / r.c; });
    const inds = [...new Set(rows.map((r) => r.ind))].sort();
    view().innerHTML = `${demoBanner(meta, '預覽模式：基本面、籌碼、風險欄位為示範資料。')}
      <div class="chipset" id="pre">${Object.entries(PRESETS).map(([k, [l]]) => `<button data-p="${k}" class="${SF.preset === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="bar mt">
        <input type="search" id="f-q" placeholder="代號／名稱" value="${esc(SF.q)}" style="width:150px">
        <select id="f-ind"><option value="">全部產業</option>${inds.map((i) => `<option ${SF.ind === i ? 'selected' : ''}>${esc(i)}</option>`).join('')}</select>
        <label>評分 ≥ <input type="number" id="f-sc" value="${SF.minScore}"></label><label>本益比 ≤ <input type="number" id="f-pe" value="${SF.maxPe}"></label>
        <label class="tg"><input type="checkbox" id="f-w" ${SF.onlyWatch ? 'checked' : ''}>只看追蹤</label>
        <div class="sp" style="flex:1"></div><div class="seg" id="vw">${Object.entries(VIEWS).map(([k, [l]]) => `<button data-v="${k}" class="${SF.view === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        <button class="btn sm" id="csv">匯出 CSV</button></div>
      <div class="card mt"><div class="tw" style="max-height:calc(100vh - 290px)"><table id="tbl"><thead></thead><tbody></tbody></table></div><div class="pager" id="pager"></div></div>${disc()}`;
    const sig = (r) => (r.cross_today ? ['新多訊號', 'ac'] : (r.bear || []).length >= 2 ? ['利空', 'dn'] : r.score >= 65 ? ['多頭', 'up'] : null);
    const filt = () => {
      const q = SF.q.trim().toLowerCase(), pf = PRESETS[SF.preset][1];
      const a = rows.filter((r) => (!q || r.code.includes(q) || (r.name || '').toLowerCase().includes(q)) && (!SF.ind || r.ind === SF.ind) && (SF.minScore === '' || (r.score ?? -1) >= +SF.minScore)
        && (SF.maxPe === '' || (r.pe && r.pe <= +SF.maxPe)) && (!SF.onlyWatch || WL.has(r.code)) && pf(r));
      const k = SF.sort, d = SF.asc ? 1 : -1;
      return a.sort((x, y) => { const u = x[k], v = y[k]; if (!ok(u) && !ok(v)) return 0; if (!ok(u)) return 1; if (!ok(v)) return -1; return (u > v ? 1 : u < v ? -1 : 0) * d; });
    };
    const PS = 50;
    const draw = () => {
      const cols = VIEWS[SF.view][1], a = filt(), pages = Math.max(1, Math.ceil(a.length / PS)); SF.page = Math.min(SF.page, pages - 1);
      $('#tbl thead').innerHTML = `<tr><th></th><th class="l" data-k="code">標的</th><th class="l" data-k="ind">產業</th>${cols.map(([k, l]) => `<th data-k="${k}">${l}</th>`).join('')}<th data-k="score">評分</th><th class="l">訊號</th></tr>`;
      $$('#tbl th[data-k]').forEach((th) => { th.classList.toggle('so', th.dataset.k === SF.sort); th.classList.toggle('asc', th.dataset.k === SF.sort && SF.asc); th.onclick = () => { SF.asc = SF.sort === th.dataset.k ? !SF.asc : false; SF.sort = th.dataset.k; draw(); }; });
      $('#tbl tbody').innerHTML = a.slice(SF.page * PS, SF.page * PS + PS).map((r) => { const s = sig(r); return `<tr class="ck ${r.cross_today ? 'hl' : ''}" data-code="${r.code}"><td><span class="star ${WL.has(r.code) ? 'on' : ''}" data-s="${r.code}" data-n="${esc(r.name)}">★</span></td>
        <td class="l"><span class="nm">${esc(r.name)}</span> <span class="code">${r.code}</span></td><td class="l t3">${esc(r.ind)}</td>${cols.map(([k]) => cell(k, r)).join('')}<td>${F.sc(r.score)}</td><td class="l">${s ? `<span class="tag ${s[1]}">${s[0]}</span>` : ''}</td></tr>`; }).join('') || `<tr><td colspan="${cols.length + 5}" class="empty">沒有符合條件的標的</td></tr>`;
      $('#pager').innerHTML = `<span>${a.length.toLocaleString()} / ${rows.length.toLocaleString()} 檔 · ${PRESETS[SF.preset][0]}</span><span class="bar"><button class="btn sm" id="pv" ${SF.page ? '' : 'disabled'}>‹ 上一頁</button><span>${SF.page + 1} / ${pages}</span><button class="btn sm" id="nx" ${SF.page < pages - 1 ? '' : 'disabled'}>下一頁 ›</button></span>`;
      $('#pv').onclick = () => { SF.page--; draw(); }; $('#nx').onclick = () => { SF.page++; draw(); };
      $$('#tbl tbody tr[data-code]').forEach((tr) => tr.onclick = (e) => { const s = e.target.closest('.star'); if (s) { WL.toggle(s.dataset.s, s.dataset.n); s.classList.toggle('on'); return; } openStock(tr.dataset.code); });
    };
    const bind = (id, k, ev = 'input') => $(id).addEventListener(ev, (e) => { SF[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; SF.page = 0; draw(); });
    bind('#f-q', 'q'); bind('#f-ind', 'ind', 'change'); bind('#f-sc', 'minScore'); bind('#f-pe', 'maxPe'); bind('#f-w', 'onlyWatch', 'change');
    $$('#pre button').forEach((b) => b.onclick = () => { SF.preset = b.dataset.p; SF.page = 0; $$('#pre button').forEach((x) => x.classList.toggle('on', x === b)); draw(); });
    $$('#vw button').forEach((b) => b.onclick = () => { SF.view = b.dataset.v; $$('#vw button').forEach((x) => x.classList.toggle('on', x === b)); draw(); });
    $('#csv').onclick = () => {
      const keys = ['code', 'name', 'ind', 'c', 'chg1', 'ret20', 'rs60', 'pos52', 'pe', 'pb', 'dy', 'rev_yoy', 'foreign5', 'trust5', 'beta', 'vol60', 'score'];
      const csv = '﻿' + keys.join(',') + '\n' + filt().map((r) => keys.map((k) => `"${r[k] ?? ''}"`).join(',')).join('\n');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `screener_${meta.last_trade_date}.csv`; a.click();
    };
    draw();
  }

  // =================================================================== 追蹤
  async function watch() {
    const [rows, uni, a] = await Promise.all([J('screener'), J('universe'), J('analyst')]);
    const by = new Map(rows.map((r) => [r.code, r])), act = new Map(a.watch.map((w) => [w.code, w]));
    const repo = ghRepo();
    const render = () => {
      const list = WL.list();
      view().innerHTML = `${card('新增追蹤標的', `<div class="bar"><input type="search" id="w-q" list="w-dl" placeholder="代號或名稱，例如 2330、緯穎、00712" style="width:320px"><datalist id="w-dl">${uni.map((u) => `<option value="${u.code} ${esc(u.name)}">`).join('')}</datalist><button class="btn pri" id="w-add">加入</button><span class="sm t3" id="w-msg"></span></div>
          <div class="xs t3" style="margin-top:8px;line-height:1.8">網頁上新增的標的存在本機瀏覽器。要跨裝置同步並納入每日報告與推播，請執行 ${repo ? `<a href="https://github.com/${repo}/actions/workflows/add-ticker.yml" target="_blank" rel="noopener">「新增／移除追蹤標的」工作流程</a>` : 'GitHub Actions「新增／移除追蹤標的」工作流程'}；美股、新 ETF 也用這個方式加入。</div>`)}
        <div class="card mt"><div class="tw"><table><thead><tr><th class="l">標的</th><th>收盤</th><th>漲跌</th><th>5 日</th><th>20 日</th><th>40 日走勢</th><th>評分</th><th class="l">今日動作</th><th>停損(−2ATR)</th><th class="l">警訊</th><th></th></tr></thead><tbody>
          ${list.map((w) => { const r = by.get(w.code), x = act.get(w.code);
            if (!r) return `<tr><td class="l"><span class="nm">${esc(w.name || w.code)}</span> <span class="code">${esc(w.code)}</span></td><td colspan="9" class="l t3">尚無資料，下次自動更新後出現</td><td><button class="btn sm" data-rm="${esc(w.code)}">移除</button></td></tr>`;
            const action = x?.action || (r.score >= 65 ? '偏多' : r.score >= 45 ? '續抱' : '觀望');
            return `<tr class="ck" data-code="${r.code}"><td class="l"><span class="nm">${esc(r.name)}</span> <span class="code">${r.code}</span><div class="xs t3">${esc(r.ind)}</div></td><td class="n">${F.px(r.c)}</td><td>${F.chg(r.chg1)}</td><td class="n ${F.cls(r.ret5)}">${F.pct(r.ret5, 1)}</td><td class="n ${F.cls(r.ret20)}">${F.pct(r.ret20, 1)}</td><td>${F.spark(r.spark, 100, 24)}</td><td>${F.sc(r.score)}</td>
              <td class="l"><b class="${actCls(action)}">${esc(action)}</b></td><td class="n">${F.px(r.c - 2 * r.atr)}</td><td class="l" style="white-space:normal;max-width:280px">${(r.bear || []).slice(0, 2).map((f) => `<span class="tag dn">${esc(f)}</span>`).join('')}</td><td><button class="btn sm" data-rm="${r.code}">移除</button></td></tr>`; }).join('')}
        </tbody></table></div></div>${disc()}`;
      $$('[data-rm]').forEach((b) => b.onclick = (e) => { e.stopPropagation(); WL.remove(b.dataset.rm); render(); });
      bindCodes(view());
      const add = () => { const v = $('#w-q').value.trim(), code = v.split(/\s+/)[0]; const u = uni.find((x) => x.code === code) || uni.find((x) => x.name === v || (v && (x.name || '').includes(v)));
        if (u) { WL.add(u.code, u.name); render(); } else if (/^[0-9A-Z.]{2,10}$/i.test(code)) { WL.add(code.toUpperCase(), code.toUpperCase()); render(); $('#w-msg').textContent = `${code} 不在資料中，已暫存；請用 GitHub 工作流程加入以抓取資料。`; } else $('#w-msg').textContent = '找不到這個代號'; };
      $('#w-add').onclick = add; $('#w-q').onkeydown = (e) => { if (e.key === 'Enter') add(); };
    };
    render();
  }
  const ghRepo = () => { const h = location.hostname; if (!h.endsWith('github.io')) return null; const repo = location.pathname.split('/')[1]; return repo ? `${h.split('.')[0]}/${repo}` : `${h.split('.')[0]}/${h}`; };

  // =================================================================== 投資組合
  async function portfolio() {
    const [rows, uni, bench, meta] = await Promise.all([J('screener'), J('universe'), J('prices/_TAIEX'), J('meta')]);
    const by = new Map(rows.map((r) => [r.code, r]));
    const pf = PF.get();
    const pos = pf.positions.map((p) => ({ ...p, s: by.get(p.code) }));
    const prices = await Promise.all(pos.map((p) => J(`prices/${p.code}`).catch(() => null)));
    pos.forEach((p, i) => { p.px = prices[i]; const s = p.s; p.c = s?.c ?? p.px?.c.slice(-1)[0] ?? p.cost; p.mv = p.c * p.shares; p.pl = (p.c - p.cost) * p.shares; p.plp = p.c / p.cost - 1; p.day = s ? p.mv - p.mv / (1 + s.chg1) : 0; p.stop = s ? s.c - 2 * s.atr : null; p.risk = p.stop ? Math.max(0, (p.c - p.stop) * p.shares) : null; });
    const mv = pos.reduce((a, p) => a + p.mv, 0), cost = pos.reduce((a, p) => a + p.cost * p.shares, 0), total = mv + (pf.cash || 0);
    pos.forEach((p) => { p.w = total ? p.mv / total : 0; });
    const pl = mv - cost, day = pos.reduce((a, p) => a + p.day, 0), risk = pos.reduce((a, p) => a + (p.risk || 0), 0);
    const beta = mv ? pos.reduce((a, p) => a + (p.s?.beta ?? 1) * p.mv, 0) / mv : null;
    // 組合歷史（以目前權重回推一年）
    let hist = null, vol = null, var95 = null, mdd = null, corr = null;
    const valid = pos.filter((p) => p.px);
    if (valid.length) {
      const dates = bench.d.slice(-250); const idx = valid.map((p) => new Map(p.px.d.map((d, i) => [d, p.px.c[i]])));
      const rets = []; let prev = null;
      dates.forEach((d) => { const vals = valid.map((p, j) => idx[j].get(d)); if (prev && vals.every(ok) && prev.every(ok)) { rets.push([d, valid.reduce((a, p, j) => a + (p.mv / mv) * (vals[j] / prev[j] - 1), 0)]); } prev = vals.every(ok) ? vals : prev; });
      let e = 1; hist = rets.map(([d, r]) => [d, (e *= 1 + r)]);
      const rr = rets.map((x) => x[1]); const mu = avg(rr); vol = Math.sqrt(avg(rr.map((x) => (x - mu) ** 2))) * Math.sqrt(245);
      const srt = [...rr].sort((a, b) => a - b); var95 = srt[Math.floor(srt.length * 0.05)] * mv;
      let pk = 0; mdd = 0; hist.forEach(([, v]) => { pk = Math.max(pk, v); mdd = Math.min(mdd, v / pk - 1); });
      if (valid.length >= 2) {
        const R = valid.map((p, j) => { const out = []; for (let i = 1; i < dates.length; i++) { const a = idx[j].get(dates[i]), b = idx[j].get(dates[i - 1]); out.push(ok(a) && ok(b) ? a / b - 1 : null); } return out; });
        corr = R.map((a) => R.map((b) => { const pr = a.map((x, i) => [x, b[i]]).filter(([x, y]) => ok(x) && ok(y)); const ma = avg(pr.map((x) => x[0])), mb = avg(pr.map((x) => x[1])); let sab = 0, saa = 0, sbb = 0; pr.forEach(([x, y]) => { sab += (x - ma) * (y - mb); saa += (x - ma) ** 2; sbb += (y - mb) ** 2; }); return saa && sbb ? sab / Math.sqrt(saa * sbb) : 0; }));
      }
    }
    const secW = {}; pos.forEach((p) => { const k = p.s?.ind || '其他'; secW[k] = (secW[k] || 0) + p.w; });
    const warns = [];
    pos.forEach((p) => { if (p.w > 0.25) warns.push(`${p.s?.name || p.code} 單一持股占 ${F.pct(p.w, 0, false)}，集中度偏高`); if (p.s && (p.s.bear || []).length >= 2) warns.push(`${p.s.name} 出現利空：${p.s.bear.slice(0, 2).join('、')}`); if (p.stop && p.c < p.stop * 1.02) warns.push(`${p.s?.name || p.code} 接近 ATR 停損價 ${F.px(p.stop)}`); if (p.plp < -0.15) warns.push(`${p.s?.name || p.code} 虧損 ${F.pct(p.plp, 1)}，檢視原始投資理由`); });
    Object.entries(secW).forEach(([k, w]) => { if (w > 0.4) warns.push(`「${k}」產業占 ${F.pct(w, 0, false)}，產業集中風險`); });
    if (beta > 1.3) warns.push(`組合 Beta ${F.num(beta)}，大盤下跌時波動放大`);
    view().innerHTML = `${meta.demo ? demoBanner(meta, '預覽模式：價格為示範資料。持股只存在你的瀏覽器，不會上傳。') : '<div class="banner info"><span>持股資料只存在這台裝置的瀏覽器，不會上傳到 GitHub。可用下方「匯出」備份、到其他裝置「匯入」。</span></div>'}
      <div class="kpis">${kpi('總資產', F.ntd(total), `<span class="t3">現金 ${F.ntd(pf.cash || 0)}</span>`)}${kpi('持股市值', F.ntd(mv), `<span class="t3">${pos.length} 檔 · 持股 ${F.pct(total ? mv / total : 0, 0, false)}</span>`)}
        ${kpi('未實現損益', `<span class="${F.cls(pl)}">${F.ntd(pl)}</span>`, F.delta(cost ? pl / cost : 0))}${kpi('今日損益', `<span class="${F.cls(day)}">${F.ntd(day)}</span>`, F.delta(mv ? day / (mv - day) : 0))}
        ${kpi('組合 Beta', F.num(beta), '<span class="t3">對加權指數</span>')}${kpi('年化波動', F.pct(vol, 1, false), `<span class="t3">一年最大回撤 ${F.pct(mdd, 1)}</span>`)}
        ${kpi('單日 VaR 95%', `<span class="dn">${F.ntd(var95)}</span>`, '<span class="t3">歷史模擬法</span>')}${kpi('全數停損風險', `<span class="dn">${F.ntd(-risk)}</span>`, `<span class="t3">占總資產 ${F.pct(total ? risk / total : 0, 1, false)}</span>`)}</div>
      <div class="g mt"><div class="c12">${card('持股明細', `<div class="tw"><table><thead><tr><th class="l">標的</th><th>股數</th><th>成本</th><th>現價</th><th>市值</th><th>權重</th><th>未實現損益</th><th>今日</th><th>評分</th><th>停損</th><th>停損風險</th><th></th></tr></thead><tbody>
          ${pos.map((p) => `<tr class="ck" data-code="${p.code}"><td class="l"><span class="nm">${esc(p.s?.name || p.code)}</span> <span class="code">${p.code}</span></td><td class="n">${F.int(p.shares)}</td><td class="n">${F.px(p.cost)}</td><td class="n">${F.px(p.c)}</td><td class="n">${F.ntd(p.mv)}</td><td class="n">${F.pct(p.w, 1, false)}</td>
            <td class="n ${F.cls(p.pl)}">${F.ntd(p.pl)}<div class="xs">${F.pct(p.plp, 1)}</div></td><td class="n ${F.cls(p.day)}">${F.ntd(p.day)}</td><td>${F.sc(p.s?.score)}</td><td class="n">${F.px(p.stop)}</td><td class="n dn">${F.ntd(-(p.risk || 0))}</td><td><button class="btn sm" data-del="${p.code}">刪除</button></td></tr>`).join('') || '<tr><td colspan="12" class="empty">尚無持股，用右側表單加入</td></tr>'}
        </tbody></table></div>`, { flush: true })}</div>
        <div class="c6">${card('新增／修改持股', `<div class="bar"><input type="search" id="pf-code" list="pf-dl" placeholder="代號" style="width:110px"><datalist id="pf-dl">${uni.map((u) => `<option value="${u.code}">${esc(u.name)}</option>`).join('')}</datalist>
            <input type="number" id="pf-sh" placeholder="股數" style="width:96px"><input type="number" id="pf-cost" placeholder="成本價" step="0.01" style="width:96px"><button class="btn pri" id="pf-add">儲存</button></div>
          <div class="bar mt"><label>現金 <input type="number" id="pf-cash" value="${pf.cash || 0}" style="width:130px"></label><button class="btn sm" id="pf-cs">更新</button></div>
          <div class="bar mt"><button class="btn sm" id="pf-exp">匯出</button><button class="btn sm" id="pf-imp">匯入</button><span class="xs t3" id="pf-msg"></span></div><textarea id="pf-io" rows="4" style="margin-top:8px;display:none"></textarea>`)}
          </div><div class="c6">${card('部位試算', `<div class="bar"><label>帳戶 <input type="number" id="ps-acct" value="${Math.round(total) || 1000000}" style="width:120px"></label><label>單筆風險 % <input type="number" id="ps-r" value="1" step="0.25" style="width:64px"></label></div>
            <div class="bar mt"><label>代號 <input type="search" id="ps-code" list="pf-dl" style="width:90px"></label><label>進場 <input type="number" id="ps-in" step="0.01" style="width:84px"></label><label>停損 <input type="number" id="ps-st" step="0.01" style="width:84px"></label></div>
            <div id="ps-out" class="mt"></div>`, { sub: '依停損距離決定股數' })}</div></div>
      <div class="g mt"><div class="c6">${card('風險提示', warns.length ? warns.map((w) => `<div class="drv"><span class="k 空">注意</span>${esc(w)}</div>`).join('') : '<div class="empty">目前沒有集中度或停損警示</div>')}</div>
        <div class="c6">${card('產業配置', '<div class="chart ch-s" id="pf-sec"></div>')}</div>
        <div class="c6">${card('組合 vs 加權指數（以目前權重回推一年）', '<div class="chart ch-m" id="pf-h"></div>')}</div>
        <div class="c6">${card('持股相關係數', corr ? '<div class="chart ch-m" id="pf-corr"></div>' : '<div class="empty">兩檔以上持股才會顯示</div>', { sub: '高度相關代表分散效果有限' })}</div></div>${disc()}`;
    const se = Object.entries(secW).sort((a, b) => b[1] - a[1]);
    if (se.length) ec('#pf-sec', { grid: { left: 90, right: 46, top: 4, bottom: 20 }, xAxis: { type: 'value', axisLabel: { formatter: (v) => v + '%' } }, yAxis: { type: 'category', data: se.map((x) => x[0]).reverse() }, tooltip: { trigger: 'item', formatter: (p) => `${p.name} ${p.value}%` },
      series: [{ type: 'bar', data: se.map((x) => +(x[1] * 100).toFixed(1)).reverse(), itemStyle: { color: PAL()[0], borderRadius: [0, 3, 3, 0] }, barWidth: '55%', label: { show: true, position: 'right', formatter: '{c}%', color: css('--tx3'), fontSize: 10.5 } }] });
    if (hist && hist.length) { const bm = new Map(bench.d.map((d, i) => [d, bench.c[i]])); const b0 = bm.get(hist[0][0]);
      ec('#pf-h', { xAxis: { type: 'category', data: hist.map((x) => x[0]) }, yAxis: { scale: true }, legend: { data: ['我的組合', '加權指數'] }, series: [ln('我的組合', hist.map((x) => +(x[1] * 100).toFixed(2)), PAL()[0]), ln('加權指數', hist.map((x) => +(bm.get(x[0]) / b0 * 100).toFixed(2)), css('--tx3'), { lineStyle: { width: 1.3, type: 'dashed', color: css('--tx3') } })] }); }
    if (corr) { const K = valid.map((p) => p.s?.name || p.code), data = []; corr.forEach((r, i) => r.forEach((v, j) => data.push([j, i, +v.toFixed(2)])));
      ec('#pf-corr', { grid: { left: 80, right: 10, top: 10, bottom: 60 }, tooltip: { trigger: 'item', formatter: (p) => `${esc(K[p.value[1]])} × ${esc(K[p.value[0]])}：<b>${p.value[2]}</b>` }, xAxis: { type: 'category', data: K, axisLabel: { rotate: 35 }, splitLine: { show: false } }, yAxis: { type: 'category', data: K, inverse: true, splitLine: { show: false } },
        visualMap: { min: -1, max: 1, show: false, inRange: { color: [PAL()[0], css('--s3'), PAL()[1]] } }, series: [{ type: 'heatmap', data, label: { show: true, fontSize: 10, color: css('--tx') }, itemStyle: { borderColor: css('--s1'), borderWidth: 2 } }] }); }
    $$('[data-del]').forEach((b) => b.onclick = (e) => { e.stopPropagation(); PF.remove(b.dataset.del); portfolio(); });
    $('#pf-add').onclick = () => { const code = $('#pf-code').value.trim().split(/\s+/)[0].toUpperCase(), sh = +$('#pf-sh').value, cost = +$('#pf-cost').value; if (!code || !(sh > 0) || !(cost > 0)) { $('#pf-msg').textContent = '請填代號、股數、成本'; return; } PF.upsert({ code, shares: sh, cost }); portfolio(); };
    $('#pf-code').addEventListener('change', () => { const s = by.get($('#pf-code').value.trim()); const ex = PF.get().positions.find((x) => x.code === $('#pf-code').value.trim()); if (ex) { $('#pf-sh').value = ex.shares; $('#pf-cost').value = ex.cost; } else if (s) $('#pf-cost').value = s.c; });
    $('#pf-cs').onclick = () => { const p = PF.get(); p.cash = +$('#pf-cash').value || 0; PF.save(p); portfolio(); };
    $('#pf-exp').onclick = () => { const t = $('#pf-io'); t.style.display = 'block'; t.value = JSON.stringify(PF.get(), null, 1); t.select(); try { navigator.clipboard.writeText(t.value); $('#pf-msg').textContent = '已複製到剪貼簿'; } catch { $('#pf-msg').textContent = '請手動複製'; } };
    $('#pf-imp').onclick = () => { const t = $('#pf-io'); if (t.style.display !== 'block') { t.style.display = 'block'; t.value = ''; t.placeholder = '貼上匯出的 JSON 後再按一次「匯入」'; return; } try { const v = JSON.parse(t.value); if (!Array.isArray(v.positions)) throw 0; PF.save(v); portfolio(); } catch { $('#pf-msg').textContent = 'JSON 格式不正確'; } };
    const calc = () => { const acct = +$('#ps-acct').value, r = +$('#ps-r').value / 100; let ent = +$('#ps-in').value, st = +$('#ps-st').value; const s = by.get($('#ps-code').value.trim());
      if (s && !ent) { ent = s.c; $('#ps-in').value = s.c; } if (s && !st) { st = +(s.c - 2 * s.atr).toFixed(2); $('#ps-st').value = st; }
      if (!(acct > 0 && ent > st && st > 0)) { $('#ps-out').innerHTML = '<div class="xs t3">輸入代號會自動帶入現價與 2 ATR 停損</div>'; return; }
      const shares = Math.floor((acct * r) / (ent - st)), lotsN = Math.floor(shares / 1000);
      $('#ps-out').innerHTML = `<div class="mets" style="grid-template-columns:1fr 1fr">${met('可買股數', `${F.int(shares)} 股`)}${met('約當張數', `${lotsN} 張 + ${shares - lotsN * 1000} 股`)}${met('投入金額', F.ntd(shares * ent))}${met('占帳戶', F.pct((shares * ent) / acct, 1, false))}${met('最大虧損', `<span class="dn">${F.ntd(-(acct * r))}</span>`)}${met('停損距離', F.pct(st / ent - 1, 1))}</div>`; };
    ['#ps-acct', '#ps-r', '#ps-in', '#ps-st'].forEach((i) => $(i).addEventListener('input', calc)); $('#ps-code').addEventListener('change', () => { $('#ps-in').value = ''; $('#ps-st').value = ''; calc(); }); calc();
    bindCodes(view());
  }

  // =================================================================== 美債與 Fed
  async function macro() {
    const [M, meta] = await Promise.all([J('macro'), J('meta')]);
    const k = M.kpi, f = M.fed, FO = M.focus, s = M.series, P = PAL();
    const nx = (f.next || [])[0], dd = nx ? daysTo(nx.date) : null;
    const actC = /減碼/.test(FO.action) ? 'dn' : /加碼/.test(FO.action) ? 'up' : 'ac';
    view().innerHTML = `${demoBanner(meta, '最新數值錨定公開報導（Fed 2026-12-09 聲明、12/8–12/11 美債、11 月 CPI 3.7%），歷史序列為內插示範；部署後改用 FRED 官方序列。')}
      <div class="g"><div class="c5">${card('Fed 立場儀表', `<div class="g" style="gap:8px;align-items:center"><div class="c5"><div class="chart" id="m-g" style="height:170px"></div></div><div class="c7"><div style="font-size:19px;font-weight:700">${esc(f.stance)}</div>
          ${f.last ? `<div class="sm t2" style="margin:4px 0 6px">${esc(f.last.date)} <b>${esc(f.last.action)}</b> 至 <b class="n">${esc(f.last.range)}</b><div class="xs t3">${esc(f.last.note || '')}</div></div>` : ''}
          ${f.notes.map((n) => `<div class="drv"><span class="k 中">因子</span>${esc(n)}</div>`).join('')}</div></div>`, { sub: '−5 極鴿 ～ +5 極鷹' })}</div>
        <div class="c4">${card('下次 FOMC', `<div style="display:flex;align-items:baseline;gap:10px"><b style="font-size:28px" class="n">${nx ? nx.date.slice(5).replace('-', '/') : '—'}</b><span class="ac">${dd !== null ? `${dd} 天後` : ''}</span></div>
          <div class="bar" style="margin:8px 0">${(f.next || []).slice(1).map((m) => `<span class="tag">${m.date.slice(5).replace('-', '/')}${m.sep ? ' · 點陣圖' : ''}</span>`).join('')}</div>
          <div class="sm">市場隱含方向（2Y − 政策利率中值）：<b class="${F.cls(k.implied_1y)}">${F.bp(k.implied_1y)}</b><div class="xs t3">${k.implied_1y > 0.25 ? '市場押注再升息' : k.implied_1y < -0.25 ? '市場押注降息' : '市場預期按兵不動'}</div></div>`)}</div>
        <div class="c3">${card(`${esc(FO.name)} 利率敏感度`, `<div style="font-size:20px;font-weight:700" class="${actC}">${esc(FO.action)}</div>${FO.why.slice(0, 4).map((w) => `<div class="drv"><span class="k 中">·</span>${esc(w)}</div>`).join('')}<button class="btn sm mt" id="m-fo">${esc(FO.code)} 技術圖</button>`, { sub: 'REITs／MBS' })}</div></div>
      <div class="kpis mt">${[['聯邦基金利率', `${F.num(k.ff_lower)}–${F.num(k.ff_upper)}%`, `EFFR ${F.num(k.effr)}%`], ['2 年美債', `${F.num(k.dgs2)}%`, `<span class="${F.cls(k.chg30.DGS2)}">月 ${F.bp(k.chg30.DGS2)}</span>`], ['10 年美債', `${F.num(k.dgs10)}%`, `<span class="${F.cls(k.chg30.DGS10)}">月 ${F.bp(k.chg30.DGS10)}</span>`], ['30 年美債', `${F.num(k.dgs30)}%`, ''],
          ['10Y−2Y', F.bp(k.t10y2y), k.t10y2y < 0 ? '<span class="dn">倒掛</span>' : '正斜率'], ['10 年實質利率', `${F.num(k.real10)}%`, `<span class="${F.cls(k.chg30.DFII10)}">月 ${F.bp(k.chg30.DFII10)}</span>`], ['10 年通膨預期', `${F.num(k.be10)}%`, ''], ['CPI 年增', `${F.num(k.cpi_yoy, 1)}%`, `核心 ${F.num(k.core_cpi_yoy, 1)}%`],
          ['核心 PCE', `${F.num(k.core_pce_yoy, 1)}%`, 'Fed 目標 2%'], ['失業率', `${F.num(k.unrate, 1)}%`, ''], ['高收益債利差', `${F.num(k.hy)}%`, `月 ${F.bp(k.chg30.BAMLH0A0HYM2)}`], ['30 年房貸', `${F.num(k.mort30)}%`, `利差 ${F.num(k.mort_spread)}%`]].map(([a, b, c]) => kpi(a, b, `<span class="t3">${c}</span>`)).join('')}</div>
      <div class="g mt">${[['m-curve', '殖利率曲線', '今日 / 1 個月前 / 1 年前'], ['m-ff', '政策利率 vs 2 年 / 3 個月美債', ''], ['m-10', '10 年名目 / 實質利率 / 通膨預期', ''], ['m-sp', '利差：10Y−2Y、10Y−3M', '低於 0 為倒掛'], ['m-inf', '通膨年增率', '虛線 = 2% 目標'], ['m-hy', '高收益債利差', '信用風險'], ['m-mort', '30 年房貸 − 10 年美債利差', 'MBS 需求指標'], ['m-bs', 'Fed 資產負債表與持有 MBS', '兆美元']].map(([id, t, sub]) => `<div class="c6">${card(t, `<div class="chart" id="${id}"></div>`, { sub })}</div>`).join('')}</div>
      <div class="sec"><h2>對台股的影響</h2><p>利率、匯率與風險情緒的傳導</p></div>
      ${card('', `<table><thead><tr><th class="l">因子</th><th>數值</th><th class="l">判讀</th><th class="l">傳導邏輯</th></tr></thead><tbody>${M.impacts.map((i) => `<tr><td class="l b">${esc(i.factor)}</td><td class="n">${esc(i.value)}</td><td class="l"><span class="tag ${i.effect === '利多' ? 'up' : i.effect === '利空' ? 'dn' : ''}">${esc(i.effect)}</span></td><td class="l" style="white-space:normal">${esc(i.why)}</td></tr>`).join('')}</tbody></table>`, { flush: true }).replace('<div class="hd"><h3></h3></div>', '')}${disc()}`;
    const ser = (id, m = 1) => (s[id] || []).map((x) => [x[0], +(x[1] * m).toFixed(4)]);
    const T = (names, series, fmt) => ({ xAxis: { type: 'time' }, yAxis: { scale: true, axisLabel: { formatter: fmt || ((v) => v + '%') } }, legend: names ? { data: names } : { show: false }, series });
    const tl = (n, id, c, m = 1, ex = {}) => ln(n, ser(id, m), c, ex);
    ec('#m-g', { tooltip: { show: false }, series: [{ type: 'gauge', min: -5, max: 5, startAngle: 200, endAngle: -20, radius: '108%', center: ['50%', '66%'], splitNumber: 2, axisLine: { lineStyle: { width: 10, color: [[0.3, P[0]], [0.7, css('--s3')], [1, css('--up')]] } }, pointer: { width: 4, length: '58%', itemStyle: { color: css('--tx') } }, axisTick: { show: false }, splitLine: { show: false }, axisLabel: { show: false }, detail: { formatter: (v) => (v > 0 ? '+' : '') + v, fontSize: 22, fontWeight: 700, color: css('--tx'), offsetCenter: [0, '24%'] }, data: [{ value: f.hawk }] }] });
    const cv = M.curve, labs = Object.keys(cv);
    ec('#m-curve', { xAxis: { type: 'category', data: labs }, yAxis: { scale: true, axisLabel: { formatter: (v) => v + '%' } }, legend: { data: ['今日', '1 個月前', '1 年前'] }, series: [ln('今日', labs.map((l) => cv[l].now), P[0], { showSymbol: true, symbolSize: 7 }), ln('1 個月前', labs.map((l) => cv[l].m1), P[1], { showSymbol: true, symbolSize: 5, lineStyle: { width: 1.4, type: 'dashed', color: P[1] } }), ln('1 年前', labs.map((l) => cv[l].y1), css('--tx3'), { showSymbol: true, symbolSize: 5, lineStyle: { width: 1.4, type: 'dotted', color: css('--tx3') } })] });
    ec('#m-ff', T(['政策利率上限', '2 年', '3 個月'], [tl('政策利率上限', 'DFEDTARU', css('--tx3'), 1, { step: 'end' }), tl('政策利率下限', 'DFEDTARL', css('--tx3'), 1, { step: 'end', lineStyle: { type: 'dashed', width: 1.2, color: css('--tx3') } }), tl('2 年', 'DGS2', P[0]), tl('3 個月', 'DGS3MO', P[1])]));
    ec('#m-10', T(['10 年名目', '10 年實質', '通膨預期'], [tl('10 年名目', 'DGS10', P[0]), tl('10 年實質', 'DFII10', P[1]), tl('通膨預期', 'T10YIE', P[2])]));
    ec('#m-sp', T(['10Y−2Y', '10Y−3M'], [tl('10Y−2Y', 'T10Y2Y', P[0], 100, { markLine: hline(0) }), tl('10Y−3M', 'T10Y3M', P[1], 100)], (v) => v + 'bp'));
    ec('#m-inf', T(['CPI', '核心 CPI', '核心 PCE'], [tl('CPI', 'CPIAUCSL', P[0], 1, { markLine: hline(2) }), tl('核心 CPI', 'CPILFESL', P[1]), tl('核心 PCE', 'PCEPILFE', P[2])]));
    ec('#m-hy', T(null, [tl('高收益債利差', 'BAMLH0A0HYM2', P[4], 1, { areaStyle: { opacity: 0.08 } })]));
    ec('#m-mort', T(null, [tl('房貸−美債利差', 'MORT_SPREAD', P[3], 1, { areaStyle: { opacity: 0.08 } })], (v) => v.toFixed(1) + '%'));
    ec('#m-bs', T(['總資產', '持有 MBS'], [tl('總資產', 'WALCL', P[0], 1e-6), tl('持有 MBS', 'WSHOMCB', P[1], 1e-6)], (v) => v.toFixed(1)));
    $('#m-fo').onclick = () => openStock(FO.code);
  }

  // =================================================================== 行事曆
  async function calendarPage() {
    const [C, meta] = await Promise.all([J('calendar'), J('meta')]);
    let kind = 'all';
    const next = (pred) => C.events.find(pred);
    const big = [['下次 FOMC', next((e) => e.kind === 'fed')], ['下次 CPI', next((e) => /CPI/.test(e.title))], ['下次非農', next((e) => /非農/.test(e.title))], ['下次台指期結算', next((e) => /結算/.test(e.title))]];
    view().innerHTML = `<div class="kpis">${big.map(([l, e]) => kpi(l, e ? e.date.slice(5).replace('-', '/') : '—', e ? `<span class="ac">${daysTo(e.date) === 0 ? '今天' : daysTo(e.date) + ' 天後'}</span>` : '', '', e ? e.title : '')).join('')}</div>
      <div class="bar mt"><div class="chipset" id="ck">${[['all', '全部'], ['fed', 'Fed'], ['data', '美國數據'], ['tw', '台股'], ['div', '除權息']].map(([k, l]) => `<button data-k="${k}" class="${k === kind ? 'on' : ''}">${l}</button>`).join('')}</div><div class="sp" style="flex:1"></div><span class="xs t3">${C.dividends_ok ? '除權息取自證交所預告表' : meta.demo ? '預覽模式不顯示除權息（避免示範資料被誤認為公告）' : '除權息資料暫缺'}</span></div>
      <div class="card mt"><div class="agenda" id="ag"></div></div>
      <div class="xs t3 mt">美國數據時間為美東 08:30（台北 20:30／夏令 21:30）；FOMC 決議於台北時間隔日凌晨公布。總經事件可在 config/events.json 增補（例如央行理監事會、重要法說會）。</div>${disc()}`;
    const draw = () => {
      const ev = C.events.filter((e) => kind === 'all' || e.kind === kind);
      const by = {}; ev.forEach((e) => (by[e.date] ||= []).push(e));
      const today = new Date().toISOString().slice(0, 10);
      $('#ag').innerHTML = Object.entries(by).map(([d, es]) => `<div class="day"><div class="dt ${d === today ? 'today' : ''}"><b>${d.slice(5).replace('-', '/')}</b><span>週${dayName(d)} · ${daysTo(d) === 0 ? '今天' : daysTo(d) + ' 天後'}</span></div><div class="evs">${es.map((e) => `<div class="ev ${e.code ? 'ck' : ''}" ${e.code ? `data-code="${e.code}" style="cursor:pointer"` : ''}><span class="k tag ${KIND[e.kind]?.[1] || ''}">${KIND[e.kind]?.[0] || e.kind}</span><span>${esc(e.title)}${e.watch ? ' <span class="tag warn">追蹤中</span>' : ''}${e.note ? `<br><small>${esc(e.note)}</small>` : ''}</span></div>`).join('')}</div></div>`).join('') || '<div class="empty">沒有事件</div>';
      bindCodes($('#ag'));
    };
    $$('#ck button').forEach((b) => b.onclick = () => { kind = b.dataset.k; $$('#ck button').forEach((x) => x.classList.toggle('on', x === b)); draw(); });
    draw();
  }

  // =================================================================== 回測
  async function backtest() {
    const [B, uni, meta] = await Promise.all([J('backtest'), J('universe'), J('meta')]);
    const runs = B.runs, base = B.excel_baseline, best = runs.reduce((a, b) => ((b.expectancy ?? -9) > (a.expectancy ?? -9) ? b : a));
    view().innerHTML = `${meta.demo ? '<div class="banner warn"><b>預覽模式</b><span>全市場回測跑在合成 K 線上（隨機漫步本來就不該有優勢），只用來驗證引擎；部署後以真實兩年資料重算。</span></div>' : ''}
      ${card('勝率改善驗證：逐項加入改良', `<div class="tw"><table><thead><tr><th class="l">版本</th><th>交易數</th><th>勝率</th><th>每筆平均</th><th>平均獲利</th><th>平均虧損</th><th>獲利因子</th><th>平均持有</th></tr></thead><tbody>
        <tr><td class="l"><b>Excel 原系統</b><div class="xs t3">${esc(base.source)}</div></td><td class="n">${F.int(base.n)}</td><td class="n">${F.pct(base.win_rate, 1, false)}</td><td class="n ${F.cls(base.avg)}">${F.pct(base.avg)}</td><td>—</td><td>—</td><td>—</td><td>—</td></tr>
        ${runs.map((r) => `<tr class="${r === best ? 'hl' : ''}"><td class="l"><b>${r.key}.</b> ${esc(r.label)}${r === best ? ' <span class="tag ac">期望值最高</span>' : ''}</td><td class="n">${F.int(r.n || 0)}</td><td class="n">${F.pct(r.win_rate, 1, false)}</td><td class="n ${F.cls(r.avg)}">${F.pct(r.avg)}</td><td class="n up">${F.pct(r.avg_win, 1)}</td><td class="n dn">${F.pct(r.avg_loss, 1)}</td><td class="n">${F.num(r.pf)}</td><td class="n">${F.num(r.avg_hold_days, 1)} 天</td></tr>`).join('')}</tbody></table></div>`, { flush: true, sub: `全市場 ${meta.n_stocks} 檔 · 次日開盤成交 · 含手續費與證交稅` })}
      <div class="g mt"><div class="c6">${card('勝率', '<div class="chart ch-s" id="b-wr"></div>')}</div><div class="c6">${card('每筆平均報酬（期望值）', '<div class="chart ch-s" id="b-ev"></div>')}</div></div>
      <div class="mt">${card('走勢前推驗證（Walk-forward）', `<table><thead><tr><th class="l">評分門檻</th><th>樣本內筆數</th><th>樣本內勝率</th><th>樣本內期望值</th><th>樣本外筆數</th><th>樣本外勝率</th><th>樣本外期望值</th></tr></thead><tbody>${B.walk_forward.map((w) => `<tr class="${w.threshold === B.best_in_sample ? 'hl' : ''}"><td class="l">${w.threshold}${w.threshold === B.best_in_sample ? ' <span class="tag ac">樣本內最佳</span>' : ''}</td><td class="n">${w.in.n}</td><td class="n">${F.pct(w.in.win_rate, 1, false)}</td><td class="n ${F.cls(w.in.avg)}">${F.pct(w.in.avg)}</td><td class="n">${w.oos.n}</td><td class="n">${F.pct(w.oos.win_rate, 1, false)}</td><td class="n ${F.cls(w.oos.avg)}">${F.pct(w.oos.avg)}</td></tr>`).join('')}</tbody></table>`, { flush: true, sub: `樣本內至 ${esc(B.split || '')}，之後為樣本外` })}</div>
      <div class="sec"><h2>互動回測</h2><p>在瀏覽器即時計算，與每日管線同一套引擎</p></div>
      ${card('參數', `<div class="bar"><input type="search" id="b-code" list="b-dl" value="${esc(LS.get('bt_code', '2330'))}" style="width:120px" placeholder="代號"><datalist id="b-dl">${uni.map((u) => `<option value="${u.code}">${esc(u.name)}</option>`).join('')}</datalist>
        <select id="b-st">${Object.entries(B.strategies).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select>
        <label>門檻 <input type="number" id="b-thr" value="${B.params.threshold}"></label><label>停損 ATR <input type="number" id="b-sl" step="0.5" value="${B.params.stop_atr}"></label><label>停利 ATR <input type="number" id="b-tp" step="0.5" value="${B.params.tp_atr}"></label><label>移動停利 <input type="number" id="b-tr" step="0.5" value="${B.params.trail_atr}"></label><label>最長持有 <input type="number" id="b-mh" value="${B.params.max_hold}"></label>
        <label class="tg"><input type="checkbox" id="b-atr" checked>ATR 出場</label><label class="tg"><input type="checkbox" id="b-reg" checked>大盤濾網</label><button class="btn pri" id="b-run">執行</button><button class="btn" id="b-wl">批次：追蹤清單</button></div>`)}
      <div id="b-out" class="mt"></div>${disc()}`;
    const bar = (id, vals, fmt) => ec(id, { grid: { left: 44, right: 12, top: 12, bottom: 24 }, xAxis: { type: 'category', data: ['Excel', ...runs.map((r) => r.key)] }, yAxis: { axisLabel: { formatter: fmt } }, tooltip: { trigger: 'item', formatter: (p) => `${p.name === 'Excel' ? 'Excel 原系統' : esc(runs.find((r) => r.key === p.name).label)}<br><b>${fmt(p.value)}</b>` },
      series: [{ type: 'bar', barWidth: '50%', data: vals.map((v, i) => ({ value: v, itemStyle: { color: i === 0 ? css('--tx3') : PAL()[0], borderRadius: v >= 0 ? [3, 3, 0, 0] : [0, 0, 3, 3] } })) }] });
    bar('#b-wr', [base.win_rate * 100, ...runs.map((r) => +((r.win_rate || 0) * 100).toFixed(2))], (v) => (+v).toFixed(0) + '%');
    bar('#b-ev', [base.avg * 100, ...runs.map((r) => +((r.avg || 0) * 100).toFixed(3))], (v) => (+v).toFixed(2) + '%');
    const params = () => ({ threshold: +$('#b-thr').value, stop_atr: +$('#b-sl').value, tp_atr: +$('#b-tp').value, trail_atr: +$('#b-tr').value, max_hold: +$('#b-mh').value });
    const opts = () => ({ atrExit: $('#b-atr').checked, regime: $('#b-reg').checked });
    $('#b-st').onchange = () => { const s = $('#b-st').value; $('#b-atr').checked = $('#b-reg').checked = ['v2', 'breakout'].includes(s); };
    $('#b-run').onclick = async () => {
      const code = $('#b-code').value.trim().split(/\s+/)[0]; LS.set('bt_code', code); const out = $('#b-out'); out.innerHTML = '<div class="loading"><i></i>計算中</div>';
      try {
        const [p, bench] = await Promise.all([J(`prices/${code}`), J('prices/_TAIEX')]); const rs = Engine.rows(Engine.compute(p, bench)); const st = $('#b-st').value;
        const res = Engine.backtest(rs, st, params(), { ...opts(), isEtf: code.startsWith('00') }), m = res.metrics, name = (uni.find((u) => u.code === code) || {}).name || code;
        const bh = rs.filter((r) => r.date >= res.equity[0][0]), b0 = bh[0].c;
        out.innerHTML = card(`${esc(name)}（${esc(code)}）· ${esc(B.strategies[st])}`, `<div class="mets">${[['交易數', m.n], ['勝率', F.pct(m.win_rate, 1, false)], ['每筆平均', F.pct(m.avg)], ['獲利因子', F.num(m.pf)], ['總報酬', F.pct(m.total, 1)], ['買進持有', F.pct(bh[bh.length - 1].c / b0 - 1, 1)], ['年化報酬', F.pct(m.cagr, 1)], ['最大回撤', F.pct(m.mdd, 1)], ['夏普值', F.num(m.sharpe)]].map(([a, b]) => met(a, b)).join('')}</div>
          <div class="g mt"><div class="c6"><div class="chart ch-m" id="b-eq"></div></div><div class="c6"><div class="chart ch-m" id="b-k"></div></div></div>
          <div class="tw mt" style="max-height:300px;border:1px solid var(--bd);border-radius:8px"><table><thead><tr><th class="l">進場日</th><th>進場價</th><th class="l">出場日</th><th>出場價</th><th>報酬（含成本）</th><th class="l">原因</th></tr></thead><tbody>${res.trades.slice().reverse().map((t) => `<tr><td class="l n">${t.in}</td><td class="n">${F.px(t.entry)}</td><td class="l n">${t.out}</td><td class="n">${F.px(t.exit)}</td><td>${F.chg(t.ret)}</td><td class="l">${esc(t.why)}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">此期間無交易</td></tr>'}</tbody></table></div>`);
        ec('#b-eq', { xAxis: { type: 'category', data: res.equity.map((e) => e[0]) }, yAxis: { scale: true }, legend: { data: ['策略', '買進持有'] }, series: [ln('策略', res.equity.map((e) => +e[1].toFixed(4)), PAL()[0]), ln('買進持有', bh.map((r) => +(r.c / b0).toFixed(4)), css('--tx3'), { lineStyle: { width: 1.3, type: 'dashed', color: css('--tx3') } })] });
        candle('#b-k', p, { marks: res.trades.flatMap((t) => [{ coord: [t.in, t.entry], value: '買', itemStyle: { color: css('--up') } }, ...(t.open ? [] : [{ coord: [t.out, t.exit], value: '賣', itemStyle: { color: css('--dn') } }])]), days: 250 });
      } catch (e) { console.error(e); out.innerHTML = `<div class="banner warn">找不到 ${esc(code)} 的價格資料</div>`; }
    };
    $('#b-wl').onclick = async () => {
      const out = $('#b-out'); out.innerHTML = '<div class="loading"><i></i>批次計算中</div>'; const bench = await J('prices/_TAIEX'), st = $('#b-st').value, rs = [];
      for (const w of WL.list()) { try { const p = await J(`prices/${w.code}`); const r = Engine.backtest(Engine.rows(Engine.compute(p, bench)), st, params(), { ...opts(), isEtf: w.code.startsWith('00') }); rs.push({ ...w, ...r.metrics }); } catch { rs.push({ ...w, n: null }); } }
      out.innerHTML = card(`追蹤清單批次回測 · ${esc(B.strategies[st])}`, `<div class="tw"><table><thead><tr><th class="l">標的</th><th>交易數</th><th>勝率</th><th>每筆平均</th><th>獲利因子</th><th>總報酬</th><th>最大回撤</th></tr></thead><tbody>${rs.map((r) => `<tr class="ck" data-code="${esc(r.code)}"><td class="l"><span class="nm">${esc(r.name)}</span> <span class="code">${esc(r.code)}</span></td><td class="n">${r.n ?? '無資料'}</td><td class="n">${F.pct(r.win_rate, 1, false)}</td><td class="n ${F.cls(r.avg)}">${F.pct(r.avg)}</td><td class="n">${F.num(r.pf)}</td><td class="n ${F.cls(r.total)}">${F.pct(r.total, 1)}</td><td class="n dn">${F.pct(r.mdd, 1)}</td></tr>`).join('')}</tbody></table></div>`, { flush: true });
      bindCodes(out);
    };
    $('#b-run').click();
  }

  // =================================================================== 資料狀態
  async function status() {
    const meta = await J('meta');
    const src = meta.sources || [];
    view().innerHTML = `<div class="kpis">${kpi('最後更新', new Date(meta.generated).toLocaleString('zh-TW', { hour12: false }), `<span class="t3">資料日 ${esc(meta.last_trade_date)}</span>`)}${kpi('涵蓋標的', F.int(meta.n_stocks), '<span class="t3">上市櫃＋追蹤清單</span>')}${kpi('資料源', `${src.filter((s) => s.ok).length} / ${src.length}`, `<span class="t3">${meta.demo ? '預覽模式' : '本次執行成功'}</span>`)}${kpi('執行時間', `${meta.elapsed_sec || '—'} 秒`, '<span class="t3">不含抓取</span>')}</div>
      ${meta.official ? `<div class="banner info mt"><span>收盤價校正：以證交所／櫃買中心官方收盤行情覆蓋 Yahoo 日 K（${esc((meta.official.dates || []).join('、'))}），補上缺漏 ${F.int(meta.official.added)} 筆、校正 ${F.int(meta.official.replaced)} 筆。</span></div>` : ''}
      ${meta.intraday ? '<div class="banner warn mt"><b>盤中資料</b><span>這次更新在交易時間內執行，價格不是收盤價；收盤後的排程會自動改為官方收盤價。</span></div>' : ''}
      <div class="mt">${card('資料源', `<table><thead><tr><th class="l">來源</th><th class="l">狀態</th><th>筆數</th><th>耗時</th><th class="l">說明</th></tr></thead><tbody>${src.map((s) => `<tr><td class="l">${esc(s.name)}</td><td class="l">${s.demo ? '<span class="tag warn">示範</span>' : s.ok ? '<span class="tag dn">正常</span>' : '<span class="tag up">失敗／無資料</span>'}</td><td class="n">${F.int(s.n)}</td><td class="n">${s.sec ? s.sec + ' 秒' : '—'}</td><td class="l xs t3" style="white-space:normal;max-width:420px">${esc(s.note || '')}</td></tr>`).join('')}</tbody></table>`, { flush: true })}</div>
      <div class="g mt"><div class="c6">${card('選用設定（GitHub → Settings → Secrets and variables → Actions）', `<table><tbody>${[['ANTHROPIC_API_KEY', '分析師晨報改由 Claude 撰寫'], ['TELEGRAM_BOT_TOKEN ＋ TELEGRAM_CHAT_ID', '每日摘要與警示推播到 Telegram'], ['DISCORD_WEBHOOK_URL', '推播到 Discord 頻道'], ['SITE_URL', '推播訊息附網站連結']].map(([a, b]) => `<tr><td class="l code">${a}</td><td class="l">${b}</td></tr>`).join('')}</tbody></table>`, { flush: true })}</div>
        <div class="c6">${card('設定檔', `<table><tbody>${[['config/watchlist.json', '追蹤清單（也可用 Actions 新增）'], ['config/settings.json', '評分門檻、流動性、名單數量'], ['config/fomc.json', 'FOMC 日程與最近一次決議'], ['config/events.json', '總經與自訂事件'], ['config/portfolio.json', '（選用，僅限私人 repo）持股警示推播']].map(([a, b]) => `<tr><td class="l code">${a}</td><td class="l">${b}</td></tr>`).join('')}</tbody></table>`, { flush: true })}</div></div>${disc()}`;
  }

  window.PAGES = {
    overview: ['市場總覽', '大盤、情緒、熱力圖與今日重點', overview], global: ['全球市場', '指數、期貨、匯率、商品與 ADR 溢價', global], chips: ['籌碼與情緒', '三大法人、融資、期權與情緒指數', chips], sectors: ['產業輪動', '產業強弱與比較', sectors],
    picks: ['每日建議', '利多觀察、利空警示與實績', picks], screener: ['選股篩選', '預設策略、技術／基本面／籌碼／風險', screener], watch: ['追蹤清單', '今日動作與警訊', watch],
    portfolio: ['我的投組', '損益、風險、相關性與部位試算', portfolio], macro: ['美債與 Fed', '利率、通膨、信用與對台股影響', macro], calendar: ['財經行事曆', 'Fed、美國數據、台股與除權息', calendarPage],
    backtest: ['策略回測', '改良驗證、樣本外測試、互動回測', backtest], status: ['資料狀態', '資料源、更新紀錄與設定', status],
  };
})();
