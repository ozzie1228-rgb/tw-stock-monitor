"""每日分析師報告：市場多空判斷、建議持股水位、利多/利空標的與理由。

規則式產出（可完整追溯），若設定 ANTHROPIC_API_KEY 則另由 Claude 撰寫一段晨報敘述，
敘述只能引用 JSON 內的數字，不新增事實。
"""
from __future__ import annotations

import json
import os

import requests


def market_regime(mkt: dict, breadth: dict, macro: dict) -> dict:
    pts, drivers = 0, []
    t = mkt.get("taiex", {})
    if t:
        for cond, txt_pos, txt_neg, w in (
            (t["c"] > t["ma20"], "加權指數站上月線", "加權指數跌破月線", 1),
            (t["c"] > t["ma60"], "加權指數位於季線之上", "加權指數跌破季線（中期轉弱）", 2),
            (t["ma20"] > t["ma60"], "均線多頭排列", "月線低於季線（空頭排列）", 1),
        ):
            pts += w if cond else -w
            drivers.append({"side": "多" if cond else "空", "text": txt_pos if cond else txt_neg})
    b = breadth.get("pct_above_ma20")
    if b is not None:
        if b >= 60: pts += 1; drivers.append({"side": "多", "text": f"市場廣度佳：{b:.0f}% 個股站上月線"})
        elif b <= 35: pts -= 1; drivers.append({"side": "空", "text": f"市場廣度弱：僅 {b:.0f}% 個股站上月線"})
        else: drivers.append({"side": "中", "text": f"市場廣度中性：{b:.0f}% 個股站上月線"})
    for im in macro.get("impacts", []):
        if im["effect"] == "利多": pts += 0.5; drivers.append({"side": "多", "text": f"{im['factor']} {im['value']}：{im['why']}"})
        elif im["effect"] == "利空": pts -= 0.5; drivers.append({"side": "空", "text": f"{im['factor']} {im['value']}：{im['why']}"})
    hawk = macro.get("fed", {}).get("hawk", 0)
    if hawk >= 2: pts -= 1; drivers.append({"side": "空", "text": f"Fed 立場{macro['fed']['stance']}"})
    elif hawk <= -2: pts += 1; drivers.append({"side": "多", "text": f"Fed 立場{macro['fed']['stance']}"})
    score = max(-100, min(100, round(pts / 8 * 100)))
    if score >= 35: label, expo = "偏多", "70–90%"
    elif score >= 0: label, expo = "中性偏多", "50–70%"
    elif score > -35: label, expo = "中性偏空", "30–50%"
    else: label, expo = "偏空", "10–30%"
    return {"score": score, "label": label, "exposure": expo, "drivers": drivers}


def _grade(x: float) -> str:
    return "A" if x >= 85 else "B" if x >= 72 else "C"


def picks(snap: list[dict], sectors: list[dict], regime: dict, watch: set[str], cfg: dict) -> dict:
    sec_rank = {s["name"]: i for i, s in enumerate(sorted(sectors, key=lambda s: -(s.get("rs20") or -9)))}
    n_sec = max(len(sec_rank), 1)
    bulls, bears = [], []
    for s in snap:
        if s.get("score") is None:
            continue
        liquid = (s.get("turnover20") or 0) >= cfg["min_turnover"]
        adj, notes = s["score"], []
        if s.get("ind") in sec_rank and sec_rank[s["ind"]] < max(3, n_sec // 6):
            adj += 5; notes.append(f"所屬「{s['ind']}」為近月最強族群之一")
        f5, t5 = s.get("foreign5"), s.get("trust5")
        if f5 is not None and t5 is not None:
            if f5 > 0 and t5 > 0: adj += 6; notes.append("外資、投信近 5 日同步買超")
            elif f5 + t5 < 0: adj -= 4; notes.append("法人近 5 日偏賣超")
        h = s.get("hist") or {}
        if h.get("n", 0) >= 3:
            if h["win_rate"] >= 0.55: adj += 5; notes.append(f"本策略於該股歷史勝率 {h['win_rate']*100:.0f}%（{h['n']} 筆）")
            elif h["win_rate"] < 0.35: adj -= 6; notes.append(f"⚠ 本策略於該股歷史勝率僅 {h['win_rate']*100:.0f}%（{h['n']} 筆）")
        ry = s.get("rev_yoy")
        if ry is not None:
            if ry >= 20: adj += 4; notes.append(f"最新月營收年增 {ry:.0f}%")
            elif ry <= -15: adj -= 4; notes.append(f"⚠ 最新月營收年減 {abs(ry):.0f}%")
        pe = s.get("pe")
        if pe and s.get("ind_pe") and pe < s["ind_pe"] * 0.8: adj += 3; notes.append(f"本益比 {pe:.1f} 低於產業中位數 {s['ind_pe']:.1f}")
        if pe and pe > 60: adj -= 5; notes.append(f"⚠ 本益比 {pe:.0f} 偏高")
        if s["score"] >= cfg["score_threshold"] and liquid and not s.get("bear"):
            c, a = s["c"], s["atr"]
            bulls.append({**_base(s), "adj": round(adj, 1), "grade": _grade(adj),
                          "entry": [round(c - 0.5 * a, 2), round(c, 2)], "stop": round(c - 2 * a, 2),
                          "target": round(c + 4 * a, 2), "rr": 2.0, "why": s["why"][:5], "notes": notes,
                          "new": s.get("cross_today", False)})
        nflags = len(s.get("bear") or [])
        if (nflags >= 2 or (s["score"] <= 25 and nflags >= 1)) and (liquid or s["code"] in watch):
            bears.append({**_base(s), "adj": round(100 - s["score"] + nflags * 8 + (20 if s["code"] in watch else 0), 1),
                          "flags": s["bear"], "notes": notes, "watch": s["code"] in watch,
                          "support": round(s.get("ma60") or s["c"], 2)})
    bulls.sort(key=lambda x: (-x["new"], -x["adj"]))
    bears.sort(key=lambda x: -x["adj"])
    caution = None
    if regime["label"] == "偏空":
        caution = "大盤偏空：利多名單僅供觀察，新多單應減量或等待大盤站回季線。"
    return {"bull": bulls[: cfg["max_bull_picks"]], "bear": bears[: cfg["max_bear_picks"]], "caution": caution,
            "bull_total": len(bulls), "bear_total": len(bears)}


def _base(s):
    keys = ("code", "name", "ind", "c", "chg1", "score", "pe", "foreign5", "trust5", "ret20", "rs60", "hist", "atr", "rev_yoy", "beta", "vol60")
    return {k: s.get(k) for k in keys}


def watch_actions(snap_by_code: dict, watch: list[dict]) -> list[dict]:
    out = []
    for w in watch:
        s = snap_by_code.get(w["code"])
        if not s or s.get("score") is None:
            out.append({"code": w["code"], "name": w.get("name"), "action": "無資料"}); continue
        sc, flags = s["score"], s.get("bear") or []
        if s["c"] < (s.get("ma60") or 0) and len(flags) >= 2: act = "減碼／出場"
        elif sc >= 65 and not flags: act = "可加碼（分批）"
        elif sc >= 45: act = "續抱"
        else: act = "觀望／不加碼"
        out.append({"code": s["code"], "name": s["name"], "action": act, "score": sc, "c": s["c"],
                    "stop": round(s["c"] - 2 * s["atr"], 2), "flags": flags, "why": s["why"][:3]})
    return out


def llm_narrative(payload: dict, model: str) -> str | None:
    key = os.environ.get("ANTHROPIC_API_KEY")
    if not key:
        return None
    prompt = ("你是台灣券商的資深策略分析師。以下 JSON 是今日系統計算結果。請用繁體中文寫一段 250–400 字的盤後晨報："
              "先講大盤多空與建議持股水位，再講美債/Fed 對台股的影響，最後點出 2–3 個值得追蹤的族群或個股與主要風險。"
              "只能使用 JSON 內的數字與事實，不要新增任何數據或新聞；不得保證獲利；結尾提醒僅供研究參考。\n\n"
              + json.dumps(payload, ensure_ascii=False)[:24000])
    try:
        r = requests.post("https://api.anthropic.com/v1/messages", timeout=90,
                          headers={"x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json"},
                          json={"model": model, "max_tokens": 1200, "messages": [{"role": "user", "content": prompt}]})
        r.raise_for_status()
        return "".join(b.get("text", "") for b in r.json().get("content", []))
    except Exception as e:  # noqa: BLE001
        print("[warn] LLM narrative:", e)
        return None


def rule_narrative(regime: dict, macro: dict, sectors: list[dict], pk: dict) -> str:
    top = [s["name"] for s in sorted(sectors, key=lambda s: -(s.get("rs20") or -9))[:3]]
    weak = [s["name"] for s in sorted(sectors, key=lambda s: (s.get("rs20") or 9))[:3]]
    fed = macro.get("fed", {})
    k = macro.get("kpi", {})
    pos = [d["text"] for d in regime["drivers"] if d["side"] == "多"][:3]
    neg = [d["text"] for d in regime["drivers"] if d["side"] == "空"][:3]
    t = [f"【大盤】系統多空分數 {regime['score']:+d}，判定「{regime['label']}」，建議持股水位 {regime['exposure']}。"]
    if pos: t.append("支撐因素：" + "；".join(pos) + "。")
    if neg: t.append("壓力因素：" + "；".join(neg) + "。")
    if k.get("dgs10") is not None:
        t.append(f"【美債與 Fed】10 年期美債 {k['dgs10']:.2f}%、2 年期 {k.get('dgs2') or 0:.2f}%，"
                 f"政策利率 {k.get('ff_lower') or 0:.2f}%–{k.get('ff_upper') or 0:.2f}%，Fed 立場儀表 {fed.get('hawk', 0):+d}（{fed.get('stance','')}）。"
                 + ("；".join(fed.get("notes", [])[:2]) + "。" if fed.get("notes") else ""))
    t.append(f"【族群】相對強勢：{'、'.join(top)}；相對弱勢：{'、'.join(weak)}。")
    if pk["bull"]:
        names = "、".join(f"{b['name']}({b['code']})" for b in pk["bull"][:4])
        t.append(f"【利多觀察】{names} 等 {pk['bull_total']} 檔通過多因子門檻，進場以 ATR 停損控制單筆風險。")
    if pk["bear"]:
        names = "、".join(f"{b['name']}({b['code']})" for b in pk["bear"][:4])
        t.append(f"【利空警示】{names} 等出現破線或量價背離，持有者宜檢視停損。")
    if pk.get("caution"): t.append(pk["caution"])
    t.append("以上為量化規則產出之研究觀察，非投資建議。")
    return "\n".join(t)
