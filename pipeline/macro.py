"""美債 / Fed 觀測：衍生指標、Fed 立場儀表、對台股與 REITs(00712) 的影響判讀。"""
from __future__ import annotations

import math
from datetime import date

import pandas as pd


def _last(s: pd.Series | None):
    if s is None or s.empty:
        return None
    return float(s.dropna().iloc[-1])


def _ago(s: pd.Series | None, days: int):
    if s is None or s.empty:
        return None
    s = s.dropna()
    t = s.index[-1] - pd.Timedelta(days=days)
    prev = s[s.index <= t]
    return float(prev.iloc[-1]) if len(prev) else None


def _chg(s, days):
    a, b = _last(s), _ago(s, days)
    return None if a is None or b is None else a - b


def _yoy(s: pd.Series | None):
    if s is None or len(s) < 13:
        return None
    s = s.dropna()
    return float(s.iloc[-1] / s.iloc[-13] - 1) * 100


def build(F: dict[str, pd.Series], mkt: dict[str, pd.DataFrame], fomc: dict, focus: pd.DataFrame | None) -> dict:
    g = F.get
    ffu, ffl = _last(g("DFEDTARU")), _last(g("DFEDTARL"))
    ff_mid = (ffu + ffl) / 2 if ffu is not None and ffl is not None else None
    dgs2, dgs10, dgs3m = _last(g("DGS2")), _last(g("DGS10")), _last(g("DGS3MO"))
    implied_1y = (dgs2 - ff_mid) if dgs2 is not None and ff_mid is not None else None
    implied_3m = (dgs3m - ff_mid) if dgs3m is not None and ff_mid is not None else None
    core_pce = _yoy(g("PCEPILFE")); cpi = _yoy(g("CPIAUCSL")); core_cpi = _yoy(g("CPILFESL"))
    un = g("UNRATE"); un_chg = _chg(un, 92)
    payems = g("PAYEMS")
    nfp3 = None
    if payems is not None and len(payems) > 4:
        nfp3 = float((payems.iloc[-1] - payems.iloc[-4]) / 3)
    mort = g("MORTGAGE30US"); d10 = g("DGS10")
    mort_spread = None
    if mort is not None and d10 is not None and not mort.empty:
        aligned = pd.concat([mort, d10], axis=1).ffill().dropna()
        aligned.columns = ["m", "t"]
        ms = aligned["m"] - aligned["t"]
        mort_spread = ms[ms.index.isin(mort.index)]

    # ---- Fed 立場儀表（-5 極鴿 ~ +5 極鷹）----
    hawk, notes = 0, []
    infl = core_pce if core_pce is not None else core_cpi
    if infl is not None:
        if infl > 3.0: hawk += 2; notes.append(f"核心通膨 {infl:.1f}% 遠高於 2% 目標")
        elif infl > 2.5: hawk += 1; notes.append(f"核心通膨 {infl:.1f}% 仍高於目標")
        elif infl < 2.2: hawk -= 1; notes.append(f"核心通膨 {infl:.1f}% 接近目標")
    if un_chg is not None:
        if un_chg >= 0.3: hawk -= 2; notes.append(f"失業率 3 個月上升 {un_chg:.1f}pp（薩姆規則風險）")
        elif un_chg <= -0.1: hawk += 1; notes.append("就業市場偏緊")
    if implied_1y is not None:
        if implied_1y > 0.25: hawk += 1; notes.append(f"2 年債高於政策利率 {implied_1y*100:.0f}bp：市場押注續升息")
        elif implied_1y < -0.25: hawk -= 1; notes.append(f"2 年債低於政策利率 {abs(implied_1y)*100:.0f}bp：市場押注降息")
    hy_chg = _chg(g("BAMLH0A0HYM2"), 30)
    if hy_chg is not None and hy_chg > 0.5:
        hawk -= 1; notes.append(f"高收益債利差月增 {hy_chg*100:.0f}bp，金融條件收緊")
    hawk = max(-5, min(5, hawk))
    stance = "偏鷹（升息/維持高利率）" if hawk >= 2 else "偏鴿（降息機率升）" if hawk <= -2 else "中性觀望"

    # ---- 對台股影響 ----
    impacts = []
    c10 = _chg(g("DGS10"), 30)
    if c10 is not None:
        impacts.append({"factor": "10 年美債月變動", "value": f"{c10*100:+.0f}bp",
                        "effect": "利空" if c10 > 0.15 else "利多" if c10 < -0.15 else "中性",
                        "why": "殖利率急升壓抑高本益比科技股評價、資金回流美元資產" if c10 > 0.15 else
                               "殖利率回落有利成長股評價修復" if c10 < -0.15 else "殖利率變動有限"})
    rr = _chg(g("DFII10"), 30)
    if rr is not None:
        impacts.append({"factor": "10 年實質利率月變動", "value": f"{rr*100:+.0f}bp",
                        "effect": "利空" if rr > 0.1 else "利多" if rr < -0.1 else "中性",
                        "why": "實質利率是成長股與 REITs 的折現率核心"})
    curve = _last(g("T10Y2Y"))
    if curve is not None:
        impacts.append({"factor": "10Y-2Y 利差", "value": f"{curve*100:+.0f}bp",
                        "effect": "留意" if curve < 0 else "中性",
                        "why": "倒掛代表景氣衰退風險；倒掛後轉正（陡峭化）常是衰退前最後階段" if curve < 0.3 else "曲線正常"})
    twd = mkt.get("TWD=X")
    if twd is not None and len(twd) > 25:
        ch = float(twd["c"].iloc[-1] / twd["c"].iloc[-21] - 1) * 100
        impacts.append({"factor": "美元/台幣月變動", "value": f"{ch:+.2f}%",
                        "effect": "利空" if ch > 1 else "利多" if ch < -1 else "中性",
                        "why": "台幣貶值通常伴隨外資匯出" if ch > 1 else "台幣升值有利外資回補" if ch < -1 else "匯率平穩"})
    vix = mkt.get("^VIX")
    if vix is not None and len(vix):
        v = float(vix["c"].iloc[-1])
        impacts.append({"factor": "VIX 恐慌指數", "value": f"{v:.1f}",
                        "effect": "利空" if v > 25 else "利多" if v < 15 else "中性",
                        "why": "市場避險情緒" + ("升溫" if v > 25 else "低" if v < 15 else "普通")})
    if hy_chg is not None:
        impacts.append({"factor": "高收益債利差月變動", "value": f"{hy_chg*100:+.0f}bp",
                        "effect": "利空" if hy_chg > 0.3 else "利多" if hy_chg < -0.2 else "中性",
                        "why": "信用利差擴大是風險資產的領先警訊"})
    sox = mkt.get("^SOX")
    if sox is not None and len(sox) > 60:
        s50 = sox["c"].rolling(50).mean().iloc[-1]
        up = sox["c"].iloc[-1] > s50
        impacts.append({"factor": "費城半導體 vs 50 日線", "value": "之上" if up else "之下",
                        "effect": "利多" if up else "利空", "why": "台股權值以半導體為主，費半趨勢為領先指標"})

    # ---- 00712（美國 REITs）利率敏感度判讀 ----
    focus_view = _reit_view(F, focus, hawk, mort_spread)

    today = date.today().isoformat()
    nxt = [m for m in fomc.get("meetings", []) if m["date"] >= today]
    series_out = {}
    for sid, s in F.items():
        s = s.dropna()
        s = s[s.index >= s.index[-1] - pd.Timedelta(days=730)] if len(s) else s
        if sid in ("CPIAUCSL", "CPILFESL", "PCEPILFE"):
            full = F[sid].dropna()
            yoy = (full / full.shift(12) - 1) * 100
            s = yoy[yoy.index >= full.index[-1] - pd.Timedelta(days=1100)].dropna()
        series_out[sid] = [[d.strftime("%Y-%m-%d"), round(float(v), 4)] for d, v in s.items()]
    if mort_spread is not None:
        ms = mort_spread[mort_spread.index >= mort_spread.index[-1] - pd.Timedelta(days=730)]
        series_out["MORT_SPREAD"] = [[d.strftime("%Y-%m-%d"), round(float(v), 4)] for d, v in ms.items()]

    curve_pts = {}
    for lab, sid in (("3M", "DGS3MO"), ("2Y", "DGS2"), ("5Y", "DGS5"), ("10Y", "DGS10"), ("30Y", "DGS30")):
        curve_pts[lab] = {"now": _last(g(sid)), "m1": _ago(g(sid), 30), "y1": _ago(g(sid), 365)}

    return {
        "asof": {k: (F[k].dropna().index[-1].strftime("%Y-%m-%d") if k in F and len(F[k].dropna()) else None)
                 for k in ("DGS10", "DFEDTARU", "PCEPILFE", "UNRATE", "MORTGAGE30US")},
        "kpi": {"ff_upper": ffu, "ff_lower": ffl, "effr": _last(g("EFFR")), "sofr": _last(g("SOFR")),
                "dgs2": dgs2, "dgs10": dgs10, "dgs30": _last(g("DGS30")), "dgs3m": dgs3m,
                "t10y2y": curve, "t10y3m": _last(g("T10Y3M")), "real10": _last(g("DFII10")),
                "be10": _last(g("T10YIE")), "hy": _last(g("BAMLH0A0HYM2")), "mort30": _last(mort),
                "mort_spread": _last(mort_spread), "cpi_yoy": cpi, "core_cpi_yoy": core_cpi,
                "core_pce_yoy": core_pce, "unrate": _last(un), "nfp_3m_avg": nfp3,
                "walcl": _last(g("WALCL")), "mbs_hold": _last(g("WSHOMCB")), "vix": _last(g("VIXCLS")),
                "chg30": {k: _chg(g(k), 30) for k in ("DGS2", "DGS10", "DFII10", "BAMLH0A0HYM2", "MORTGAGE30US")},
                "implied_1y": implied_1y, "implied_3m": implied_3m},
        "fed": {"hawk": hawk, "stance": stance, "notes": notes, "last": fomc.get("last_decision"),
                "next": nxt[:4], "source": fomc.get("source")},
        "curve": curve_pts,
        "impacts": impacts,
        "focus": focus_view,
        "series": series_out,
    }


def _reit_view(F, focus: pd.DataFrame | None, hawk: int, mort_spread) -> dict:
    pts, why = 0, []
    rr = _chg(F.get("DFII10"), 30)
    if rr is not None:
        if rr > 0.15: pts -= 2; why.append(f"10 年實質利率月升 {rr*100:.0f}bp，REITs 評價承壓")
        elif rr < -0.15: pts += 2; why.append(f"10 年實質利率月降 {abs(rr)*100:.0f}bp，有利 REITs")
    if mort_spread is not None and len(mort_spread) > 5:
        ms_chg = float(mort_spread.iloc[-1] - mort_spread.iloc[-5])
        if ms_chg > 0.1: pts -= 1; why.append(f"房貸-美債利差擴大 {ms_chg*100:.0f}bp（MBS 需求轉弱）")
        elif ms_chg < -0.1: pts += 1; why.append(f"房貸-美債利差收斂 {abs(ms_chg)*100:.0f}bp（MBS 需求改善）")
    mbs = F.get("WSHOMCB")
    mc = _chg(mbs, 90)
    if mc is not None and mbs is not None and _last(mbs):
        why.append(f"Fed 持有 MBS 近 3 個月 {mc/100:+,.0f} 億美元（{'縮表持續' if mc < 0 else '持平/增加'}）")
    if hawk >= 2: pts -= 1; why.append("Fed 立場偏鷹，利率敏感資產逆風")
    elif hawk <= -2: pts += 1; why.append("Fed 立場偏鴿，利率敏感資產順風")
    px = {}
    if focus is not None and len(focus) > 60:
        c = focus["c"]; ma20 = c.rolling(20).mean().iloc[-1]; ma60 = c.rolling(60).mean().iloc[-1]
        last = float(c.iloc[-1])
        px = {"close": last, "ma20": float(ma20), "ma60": float(ma60),
              "ret20": float(c.iloc[-1] / c.iloc[-21] - 1), "hi52": float(c.tail(250).max()), "lo52": float(c.tail(250).min())}
        if last > ma60 and ma20 > ma60: pts += 1; why.append("價格站上季線且均線多頭")
        elif last < ma60: pts -= 1; why.append("價格位於季線之下")
    action = "加碼（分批）" if pts >= 2 else "減碼／暫停加碼" if pts <= -2 else "續抱觀察"
    return {"score": pts, "action": action, "why": why, "price": px}


def clean(o):
    """JSON 安全化：NaN/inf -> None。"""
    if isinstance(o, float):
        return None if math.isnan(o) or math.isinf(o) else round(o, 6)
    if isinstance(o, dict):
        return {k: clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [clean(v) for v in o]
    return o
