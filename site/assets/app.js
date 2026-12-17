/* 外框：路由、跑馬燈、警示中心、指令式搜尋、主題、行動版選單 */
(() => {
  'use strict';
  const { $, $$, esc, J, F, LS, WL, PF, openStock, closeDrawer, disposeAll } = UI;

  async function route() {
    const r = location.hash.slice(1).split('?')[0] || 'overview';
    const [title, sub, fn] = PAGES[r] || PAGES.overview;
    disposeAll($('#view'));
    $('#title').textContent = title; $('#sub').textContent = sub;
    document.title = `${title} · 台股策略觀測台`;
    $$('#side a').forEach((a) => a.classList.toggle('on', a.dataset.r === (PAGES[r] ? r : 'overview')));
    $('#side').classList.remove('on');
    $('#view').innerHTML = '<div class="loading"><i></i>載入資料中</div>';
    try { await fn(); } catch (e) { console.error(e); $('#view').innerHTML = `<div class="banner warn"><b>資料載入失敗</b><span>${esc(e.message)}。請確認 GitHub Actions 已成功執行（site/data 需有 JSON 檔），或到「資料狀態」頁檢查。</span></div>`; }
    window.scrollTo(0, 0);
  }

  // 跑馬燈
  async function tape() {
    try {
      const m = await J('market'); const g = m.global;
      const order = ['^TWII', '^TWOII', '2330.TW', 'TSM', '^SOX', '^GSPC', '^IXIC', 'NQ=F', '^N225', '^KS11', '^HSI', '000001.SS', '^GDAXI', 'TWD=X', 'DX-Y.NYB', 'JPY=X', '^TNX', 'CL=F', 'GC=F', 'HG=F', '^VIX'];
      const items = order.filter((k) => g[k]).map((k) => { const x = g[k]; return `<span>${esc(x.name)} <b class="n">${F.num(x.c, x.c > 1000 ? 0 : x.c > 20 ? 2 : 3)}</b> ${F.chg(x.chg)}</span>`; }).join('');
      $('#tapein').innerHTML = items + items;
    } catch { $('#tape').style.display = 'none'; }
  }

  // 警示中心：管線警示 + 投組本機警示
  async function bell() {
    let al = []; try { al = await J('alerts'); } catch {}
    try {
      const rows = await J('screener'); const by = new Map(rows.map((r) => [r.code, r]));
      PF.get().positions.forEach((p) => { const s = by.get(p.code); if (!s) return;
        if (s.ma60 && s.c < s.ma60 && s.c_prev_close >= s.ma60) al.unshift({ level: 'high', code: p.code, src: '持股', text: `${s.name}（${p.code}）跌破季線` });
        if ((s.bear || []).length >= 2) al.unshift({ level: 'high', code: p.code, src: '持股', text: `${s.name}（${p.code}）出現利空：${s.bear.slice(0, 2).join('、')}` });
        if (s.c / p.cost - 1 < -0.15) al.unshift({ level: 'med', code: p.code, src: '持股', text: `${s.name}（${p.code}）虧損 ${F.pct(s.c / p.cost - 1, 1)}` }); });
    } catch {}
    const seen = LS.get('al_seen', ''), sig = String(al.length) + (al[0]?.text || '');
    const n = $('#belln'); n.textContent = al.length > 99 ? '99+' : al.length; n.classList.toggle('on', al.length > 0 && seen !== sig);
    $('#bellpop').innerHTML = `<h4><span>今日警示</span><span class="t3 xs">${al.length} 則</span></h4>${al.slice(0, 40).map((x) => `<div class="al" ${x.code ? `data-code="${esc(x.code)}"` : ''}><span class="dot ${x.level}"></span><div><div>${esc(x.text)}</div><div class="xs t3">${esc(x.src)}</div></div></div>`).join('') || '<div class="empty">沒有警示</div>'}`;
    $$('#bellpop .al[data-code]').forEach((d) => d.onclick = () => { $('#bellpop').classList.remove('on'); openStock(d.dataset.code); });
    $('#bell').onclick = (e) => { e.stopPropagation(); $('#bellpop').classList.toggle('on'); LS.set('al_seen', sig); n.classList.remove('on'); };
    document.addEventListener('click', (e) => { if (!e.target.closest('.bellwrap')) $('#bellpop').classList.remove('on'); });
  }

  // 指令式搜尋
  let uni = [], kIdx = 0;
  const pages = () => Object.entries(PAGES).map(([k, [t, s]]) => ({ k, t, s }));
  function kOpen() { $('#kmodal').classList.add('on'); $('#kq').value = ''; kRender(); setTimeout(() => $('#kq').focus(), 10); if (!uni.length) J('universe').then((u) => { uni = u; kRender(); }).catch(() => {}); }
  function kClose() { $('#kmodal').classList.remove('on'); }
  function kRender() {
    const v = $('#kq').value.trim().toLowerCase();
    const ps = pages().filter((p) => !v || p.t.toLowerCase().includes(v) || p.s.includes(v) || p.k.includes(v)).slice(0, v ? 4 : 12);
    const ss = v ? uni.filter((u) => u.code.toLowerCase().startsWith(v) || (u.name || '').toLowerCase().includes(v)).slice(0, 12) : WL.list().slice(0, 8).map((w) => ({ code: w.code, name: w.name, ind: '追蹤中' }));
    const items = [...ps.map((p) => ({ type: 'p', ...p })), ...ss.map((s) => ({ type: 's', ...s }))];
    kIdx = Math.min(kIdx, Math.max(0, items.length - 1));
    let html = '', i = 0;
    if (ps.length) html += '<div class="grp">頁面</div>' + ps.map((p) => `<div data-i="${i}" class="${i++ === kIdx ? 'on' : ''}" data-p="${p.k}"><b>${esc(p.t)}</b><span class="t3 xs">${esc(p.s)}</span></div>`).join('');
    if (ss.length) html += `<div class="grp">${v ? '股票' : '追蹤清單'}</div>` + ss.map((s) => `<div data-i="${i}" class="${i++ === kIdx ? 'on' : ''}" data-c="${esc(s.code)}"><span class="code">${esc(s.code)}</span><b>${esc(s.name)}</b><span class="t3 xs" style="margin-left:auto">${esc(s.ind || '')}</span></div>`).join('');
    $('#klist').innerHTML = html || '<div class="empty">沒有結果</div>';
    $$('#klist [data-i]').forEach((d) => d.onclick = () => kGo(d));
  }
  function kGo(d) { kClose(); if (d.dataset.p) location.hash = d.dataset.p; else openStock(d.dataset.c); }
  $('#kq').addEventListener('input', () => { kIdx = 0; kRender(); });
  $('#kq').addEventListener('keydown', (e) => {
    const it = $$('#klist [data-i]');
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); kIdx = (kIdx + (e.key === 'ArrowDown' ? 1 : -1) + it.length) % Math.max(1, it.length); kRender(); $('#klist .on')?.scrollIntoView({ block: 'nearest' }); }
    if (e.key === 'Enter' && it[kIdx]) kGo(it[kIdx]);
  });
  $('#kmodal').addEventListener('click', (e) => { if (e.target.id === 'kmodal') kClose(); });
  $('#openk').onclick = kOpen;
  document.addEventListener('keydown', (e) => {
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
    if (e.key === 'Escape') { kClose(); closeDrawer(); $('#side').classList.remove('on'); }
    if ((e.key === '/' && !typing) || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')) { e.preventDefault(); kOpen(); }
  });

  $('#scrim').onclick = closeDrawer;
  $('#menu').onclick = (e) => { e.stopPropagation(); $('#side').classList.toggle('on'); };
  document.addEventListener('click', (e) => { if (!e.target.closest('#side,#menu')) $('#side').classList.remove('on'); });
  $('#theme').onclick = () => { const t = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'; document.documentElement.dataset.theme = t; try { localStorage.setItem('theme', t); } catch {} route(); };

  (async () => {
    try {
      const [meta, wl] = await Promise.all([J('meta'), J('watchlist')]);
      WL.base = wl;
      const hm = new Date(meta.generated).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false });
      $('#status').innerHTML = meta.demo ? `<span class="pill demo" title="${esc(meta.demo_note)}"><span class="d"></span>預覽資料 · ${esc(meta.last_trade_date)}</span>`
        : meta.intraday ? `<span class="pill demo" title="這次更新在交易時間內執行，價格為盤中值，收盤後的排程會改為官方收盤價"><span class="d"></span>盤中資料 ${esc(meta.last_trade_date)} ${hm}（非收盤）</span>`
        : `<span class="pill live" title="${meta.official ? '收盤價已用證交所／櫃買中心官方行情校正：' + esc((meta.official.dates || []).join('、')) : ''}"><span class="d"></span>收盤資料 ${esc(meta.last_trade_date)}${meta.official ? ' · 官方校正' : ''}</span>`;
      $('#sidefoot').innerHTML = `更新 ${new Date(meta.generated).toLocaleString('zh-TW', { hour12: false })}<br>${F.int(meta.n_stocks)} 檔 · 交易日 14:40／15:40／21:50 自動更新`;
    } catch (e) { console.warn(e); }
    window.addEventListener('hashchange', route);
    route(); tape(); bell();
  })();
})();
