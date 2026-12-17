"""進階模組：個股風險指標、市場情緒、籌碼面、全球市場、行事曆、警示、多空歷史。"""
from __future__ import annotations

import calendar as cal
import json
import math
from datetime import date, timedelta
from pathlib import Path

import numpy as np
import pandas as pd


# ------------------------------------------------------------ 個股風險
def risk_metrics(close: pd.Series, bench: pd.Series) -> dict:
    r = close.pct_change()
    b = bench.reindex(close.index).ffill().pct_change()
    d = pd.concat([r, b], axis=1).dropna().tail(250)
    out = {}
    if len(d) > 60:
        var = d.iloc[:, 1].var()
        out["beta"] = float(d.iloc[:, 0].cov(d.iloc[:, 1]) / var) if var > 0 else None
        out["corr"] = float(d.iloc[:, 0].corr(d.iloc[:, 1]))
    rr = r.dropna()
    if len(rr) > 20:
        out["vol60"] = float(rr.tail(60).std() * math.sqrt(245))
    c = close.tail(250)
    if len(c) > 20:
        out["mdd250"] = float((c / c.cummax() - 1).min())
        out["ret250"] = float(c.iloc[-1] / c.iloc[0] - 1)
    return out


# ------------------------------------------------------------ 情緒
def _scale(x, lo, hi):
    if x is None or (isinstance(x, float) and math.isnan(x)):
        return None
    return float(max(0, min(100, (x - lo) / (hi - lo) * 100)))


def _label(v):
    return "極度恐懼" if v < 25 else "恐懼" if v < 45 else "中性" if v < 55 else "貪婪" if v < 75 else "極度貪婪"


def sentiment(taiex: pd.Series, breadth: pd.Series, vix: pd.Series | None, nh: int, nl: int,
              margin: list[dict], foi: list[dict]) -> dict:
    comp = []
    ma60 = taiex.rolling(60).mean()
    bias = float(taiex.iloc[-1] / ma60.iloc[-1] - 1) if not math.isnan(ma60.iloc[-1]) else None
    comp.append({"name": "大盤動能（距季線）", "value": f"{bias*100:+.1f}%" if bias is not None else "—", "score": _scale(bias, -0.08, 0.08)})
    comp.append({"name": "市場廣度（站上月線）", "value": f"{breadth.iloc[-1]:.0f}%" if len(breadth) else "—", "score": float(breadth.iloc[-1]) if len(breadth) else None})
    comp.append({"name": "52 週新高 vs 新低", "value": f"{nh} / {nl}", "score": (nh / (nh + nl) * 100) if (nh + nl) else 50.0})
    if vix is not None and len(vix):
        v = float(vix.iloc[-1])
        comp.append({"name": "VIX（反向）", "value": f"{v:.1f}", "score": _scale(-v, -35, -12)})
    if len(margin) >= 2 and margin[0].get("margin_amt"):
        ch = margin[-1]["margin_amt"] / margin[0]["margin_amt"] - 1
        comp.append({"name": f"融資餘額 {len(margin)} 日變化", "value": f"{ch*100:+.1f}%", "score": _scale(ch, -0.06, 0.06)})
    if foi:
        n = foi[-1].get("net_oi")
        if n is not None:
            comp.append({"name": "外資台指期淨未平倉", "value": f"{n:+,.0f} 口", "score": _scale(n, -45000, 15000)})
    vals = [c["score"] for c in comp if c["score"] is not None]
    score = float(np.mean(vals)) if vals else 50.0
    # 歷史（僅用可回推的三項：動能、廣度、VIX）
    hist = []
    vx = vix.reindex(taiex.index).ffill() if vix is not None else None
    bias_s = taiex / ma60 - 1
    for d in breadth.index[-250:]:
        parts = [_scale(bias_s.get(d), -0.08, 0.08), float(breadth.get(d))]
        if vx is not None and d in vx.index and not math.isnan(vx.get(d, np.nan)):
            parts.append(_scale(-float(vx.get(d)), -35, -12))
        parts = [p for p in parts if p is not None]
        if parts:
            hist.append([d.strftime("%Y-%m-%d"), round(float(np.mean(parts)), 1)])
    for c in comp:
        c["label"] = _label(c["score"]) if c["score"] is not None else "—"
    return {"score": round(score, 1), "label": _label(score), "components": comp, "series": hist}


# ------------------------------------------------------------ 多空分數（技術面回推）
def regime_tech_series(taiex: pd.Series, breadth: pd.Series) -> list:
    ma20, ma60 = taiex.rolling(20).mean(), taiex.rolling(60).mean()
    out = []
    for d in taiex.index[-250:]:
        c, a, b = taiex.get(d), ma20.get(d), ma60.get(d)
        if any(x is None or math.isnan(x) for x in (c, a, b)):
            continue
        p = (1 if c > a else -1) + (2 if c > b else -2) + (1 if a > b else -1)
        br = breadth.get(d)
        if br is not None and not math.isnan(br):
            p += 1 if br >= 60 else -1 if br <= 35 else 0
        out.append([d.strftime("%Y-%m-%d"), round(p / 5 * 100)])
    return out


# ------------------------------------------------------------ 全球市場
GROUPS = [
    ("台股", ["^TWII", "^TWOII", "2330.TW", "TSM"]),
    ("美股", ["^GSPC", "^IXIC", "^SOX", "ES=F", "NQ=F", "^VIX"]),
    ("亞洲", ["^N225", "^KS11", "^HSI", "000001.SS"]),
    ("歐洲", ["^GDAXI"]),
    ("債券／匯率", ["^TNX", "DX-Y.NYB", "TWD=X", "JPY=X", "TLT"]),
    ("商品／不動產", ["CL=F", "GC=F", "HG=F", "VNQ"]),
]


def global_markets(mkt: dict, names: dict) -> dict:
    groups = []
    for g, syms in GROUPS:
        items = []
        for s in syms:
            d = mkt.get(s)
            if d is None or len(d) < 3:
                continue
            c = d["c"]
            ytd0 = c[c.index < pd.Timestamp(date(c.index[-1].year, 1, 1))]
            items.append({"sym": s, "name": names.get(s, s), "c": float(c.iloc[-1]), "chg": float(c.iloc[-1] / c.iloc[-2] - 1),
                          "ret5": float(c.iloc[-1] / c.iloc[-6] - 1) if len(c) > 6 else None,
                          "ret20": float(c.iloc[-1] / c.iloc[-21] - 1) if len(c) > 21 else None,
                          "ytd": float(c.iloc[-1] / ytd0.iloc[-1] - 1) if len(ytd0) else None,
                          "date": c.index[-1].strftime("%Y-%m-%d"),
                          "spark": [round(float(x), 4) for x in c.tail(60)]})
        if items:
            groups.append({"group": g, "items": items})
    adr = None
    tsm, tw, fx = mkt.get("TSM"), mkt.get("2330.TW"), mkt.get("TWD=X")
    if tsm is not None and tw is not None and fx is not None:
        df = pd.concat([tsm["c"], tw["c"], fx["c"]], axis=1, keys=["adr", "tw", "fx"]).ffill().dropna().tail(250)
        prem = df["adr"] * df["fx"] / 5 / df["tw"] - 1
        adr = {"now": float(prem.iloc[-1]), "avg60": float(prem.tail(60).mean()),
               "series": [[d.strftime("%Y-%m-%d"), round(float(v) * 100, 2)] for d, v in prem.items()]}
    # 跨市場相關係數（近 60 日）
    keys = ["^TWII", "^SOX", "^GSPC", "^N225", "^KS11", "TWD=X", "^TNX", "CL=F", "GC=F"]
    rets = pd.concat({k: mkt[k]["c"].pct_change() for k in keys if k in mkt}, axis=1).ffill().tail(60)
    corr = rets.corr().round(2)
    return {"groups": groups, "adr": adr,
            "corr": {"keys": [names.get(k, k) for k in corr.columns], "m": corr.fillna(0).values.tolist()}}


# ------------------------------------------------------------ 行事曆
def _third_wed(y, m):
    c = cal.Calendar()
    weds = [d for d in c.itermonthdates(y, m) if d.month == m and d.weekday() == 2]
    return weds[2]


def calendar_events(fomc: dict, events: dict, divs: list[dict], watch: set[str], today: date, days: int = 120) -> list[dict]:
    end = today + timedelta(days=days)
    ev = []
    for m in fomc.get("meetings", []):
        ev.append({"date": m["date"], "title": "FOMC 利率決議" + ("（含點陣圖）" if m.get("sep") else ""), "region": "US", "kind": "fed",
                   "note": "台北時間隔日凌晨 03:00 公布" + ("；" + m["note"] if m.get("note") else "")})
    ev += [dict(e) for e in events.get("events", [])]
    y, mo = today.year, today.month
    for i in range(5):
        yy, mm = y + (mo + i - 1) // 12, (mo + i - 1) % 12 + 1
        ev.append({"date": date(yy, mm, 10).isoformat(), "title": f"上市櫃 {mm - 1 or 12} 月營收公布期限", "region": "TW", "kind": "tw",
                   "note": "公司須於每月 10 日前公告上月營收"})
        ev.append({"date": _third_wed(yy, mm).isoformat(), "title": f"台指期 {yy}/{mm:02d} 月結算", "region": "TW", "kind": "tw",
                   "note": "每月第三個星期三（遇假日順延，以期交所公告為準）"})
    for (m, d, t) in ((3, 31, "年度財報公布期限"), (5, 15, "第一季財報公布期限"), (8, 14, "第二季財報公布期限"), (11, 14, "第三季財報公布期限")):
        for yy in (y, y + 1):
            ev.append({"date": date(yy, m, d).isoformat(), "title": t, "region": "TW", "kind": "tw", "note": "一般上市櫃公司法定期限"})
    for dv in divs:
        ev.append({"date": dv["date"], "title": f"{dv.get('name') or dv['code']}（{dv['code']}）{dv.get('type') or '除權息'}", "region": "TW",
                   "kind": "div", "code": dv["code"], "watch": dv["code"] in watch,
                   "note": "現金股利 {:.2f} 元".format(dv["cash"]) if dv.get("cash") else ""})
    t0, t1 = today.isoformat(), end.isoformat()
    ev = [e for e in ev if t0 <= e["date"] <= t1]
    return sorted(ev, key=lambda e: (e["date"], e["kind"] != "fed"))


# ------------------------------------------------------------ 警示
def alerts(snap_by: dict, watch: list[dict], portfolio: dict | None, cal_ev: list[dict], today: date) -> list[dict]:
    out = []
    focus = {w["code"]: "追蹤" for w in watch}
    for p in (portfolio or {}).get("positions", []):
        focus[p["code"]] = "持股"
    for code, src in focus.items():
        s = snap_by.get(code)
        if not s:
            continue
        tag = f"{s['name']}（{code}）"
        if s.get("cross_today"):
            out.append({"level": "info", "code": code, "src": src, "text": f"{tag} 今日觸發多因子買進訊號（評分 {s['score']:.0f}）"})
        if len(s.get("bear") or []) >= 2:
            out.append({"level": "high", "code": code, "src": src, "text": f"{tag} 出現多項利空：{'、'.join(s['bear'][:3])}"})
        if s.get("ma60") and s["c"] < s["ma60"] and (s.get("c_prev_close") or s["c"]) >= s["ma60"]:
            out.append({"level": "high", "code": code, "src": src, "text": f"{tag} 今日跌破季線 {s['ma60']:.2f}"})
        if s.get("hi52") and s["c"] >= s["hi52"] * 0.999:
            out.append({"level": "info", "code": code, "src": src, "text": f"{tag} 創 52 週新高"})
        if (s.get("vday") or 0) >= 3:
            out.append({"level": "med", "code": code, "src": src, "text": f"{tag} 爆量，成交量為 20 日均量 {s['vday']:.1f} 倍"})
        ry = s.get("rev_yoy")
        if ry is not None and (ry >= 30 or ry <= -20):
            out.append({"level": "med" if ry < 0 else "info", "code": code, "src": src, "text": f"{tag} 最新月營收年增 {ry:+.1f}%"})
    soon = today + timedelta(days=3)
    for e in cal_ev:
        if e["date"] <= soon.isoformat() and (e["kind"] in ("fed", "data") or (e["kind"] == "div" and e.get("code") in focus)):
            out.append({"level": "med", "code": e.get("code"), "src": "行事曆", "text": f"{e['date'][5:]} {e['title']}"})
    order = {"high": 0, "med": 1, "info": 2}
    return sorted(out, key=lambda a: order[a["level"]])


# ------------------------------------------------------------ 狀態累積
def append_state(path: Path, rec: dict, key: str = "date", keep: int = 500) -> list:
    data = json.loads(path.read_text(encoding="utf-8")) if path.exists() else []
    data = [x for x in data if x.get(key) != rec.get(key)] + [rec]
    data = sorted(data, key=lambda x: x[key])[-keep:]
    path.parent.mkdir(exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    return data
