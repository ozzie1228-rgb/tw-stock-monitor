"""策略定義：v2 多因子評分、進場訊號、出場規則。

設計重點（針對原 Excel 系統回測勝率 36.9%、方向準確率 45% 的缺口）：
1. 大盤濾網：大盤收盤 < 60 日線時不開新多單（原系統無市場狀態判斷）。
2. 多因子評分取代單一型態：趨勢 / 相對強弱 / 量能 / 進場位置 / 過熱扣分。
3. 以 ATR 設停損停利（原表停利動輒 +80%~+100%、風報比 40~98 倍，實際幾乎打不到）。
4. 流動性門檻：20 日平均成交值 >= 2,000 萬元，避免冷門股假訊號與滑價。
5. 進場用「次日開盤」成交，杜絕用當日收盤價偷看未來。
"""
from __future__ import annotations

import math

STRATEGIES = {
    "v2": "v2 多因子評分（建議）",
    "legacy": "原 Excel 規則代理（MACD 黃金交叉＋KD<80）",
    "ma_cross": "均線交叉（MA5 上穿 MA20）",
    "kd_low": "KD 低檔黃金交叉（K<30）",
    "breakout": "20 日新高突破＋量增",
}

DEFAULTS = {
    "threshold": 65,      # v2 評分門檻
    "stop_atr": 2.0,      # 停損 = 進場價 - 2 ATR
    "tp_atr": 4.0,        # 停利 = 進場價 + 4 ATR
    "trail_atr": 3.0,     # 移動停利：最高收盤 - 3 ATR
    "max_hold": 30,       # 最長持有交易日
    "regime": True,       # 大盤濾網
    "min_turnover": 2e7,  # 20 日均成交值門檻（元）
    "fee": 0.001425 * 0.6,  # 手續費（6 折）
    "tax": 0.003,         # 證交稅（ETF 0.1% 由 is_etf 處理）
}


def _ok(x) -> bool:
    return x is not None and not (isinstance(x, float) and math.isnan(x))


def score_row(r: dict) -> tuple[float, list[str]]:
    """回傳 (分數 0-100, 中文理由清單)。r 為單日指標 dict。"""
    if not all(_ok(r.get(k)) for k in ("ma20", "ma60", "atr", "rsi")):
        return float("nan"), []
    s, why = 0.0, []
    c = r["c"]
    # 趨勢 35
    if c > r["ma20"]:
        s += 10; why.append("站上月線")
    if r["ma20"] > r["ma60"]:
        s += 10; why.append("月線在季線之上（多頭排列）")
    if _ok(r.get("ma60_prev5")) and r["ma60"] > r["ma60_prev5"]:
        s += 8; why.append("季線上彎")
    if _ok(r.get("ma120")) and c > r["ma120"]:
        s += 7
    # 相對強弱與動能 25
    rs = r.get("rs60") if _ok(r.get("rs60")) else 0.0
    s += max(0.0, min(1.0, (rs + 0.10) / 0.20)) * 15
    if rs > 0.05:
        why.append(f"近 60 日強於大盤 {rs*100:.1f}pp")
    if _ok(r.get("macd_hist")) and _ok(r.get("macd_hist_prev")) and r["macd_hist"] > 0 and r["macd_hist"] > r["macd_hist_prev"]:
        s += 10; why.append("MACD 柱狀體翻紅擴大")
    # 量能 15
    vr = r.get("vr")
    if _ok(vr) and _ok(r.get("c_prev")):
        if 1.1 <= vr <= 3.5 and c > r["c_prev"]:
            s += 15; why.append(f"價漲量增（5/20 日量比 {vr:.2f}）")
        elif vr > 1.0:
            s += 7
    # 進場位置 25
    b = r.get("bias20")
    if _ok(b) and -0.03 <= b <= 0.08:
        s += 10; why.append("距月線不遠，非追高位置")
    if 45 <= r["rsi"] <= 70:
        s += 8
    p = r.get("pos52")
    if _ok(p) and 0.3 <= p <= 0.9:
        s += 7
    # 過熱扣分
    if _ok(b) and b > 0.15:
        s -= 15; why.append(f"⚠ 乖離月線 {b*100:.0f}% 過熱")
    if r["rsi"] > 80:
        s -= 10; why.append("⚠ RSI>80 超買")
    return max(0.0, min(100.0, s)), why


def bear_flags(r: dict) -> list[str]:
    """利空 / 風險訊號。"""
    f = []
    if not _ok(r.get("ma60")):
        return f
    c = r["c"]
    if c < r["ma60"] and _ok(r.get("ma20_prev5")) and r["ma20"] < r["ma20_prev5"]:
        f.append("跌破季線且月線下彎")
    if _ok(r.get("c_prev")) and c < r["c_prev"] and _ok(r.get("vday")) and r["vday"] > 2:
        f.append(f"帶量下跌（當日量為均量 {r['vday']:.1f} 倍）")
    if _ok(r.get("macd_hist")) and _ok(r.get("macd_hist_prev")) and r["macd_hist"] < 0 <= r["macd_hist_prev"]:
        f.append("MACD 翻空")
    if _ok(r.get("bias20")) and r["bias20"] > 0.2:
        f.append(f"乖離 {r['bias20']*100:.0f}% 過大，回檔風險高")
    if _ok(r.get("rs60")) and r["rs60"] < -0.10:
        f.append(f"近 60 日落後大盤 {abs(r['rs60'])*100:.0f}pp")
    if _ok(r.get("k")) and r["k"] > 80 and r.get("k_prev", 0) > r.get("d_prev", 0) and r["k"] < r["d"]:
        f.append("KD 高檔死亡交叉")
    return f


def entry_signal(name: str, r: dict, p: dict, params: dict) -> bool:
    """r 今日、p 昨日指標。訊號於收盤確認，次日開盤進場。"""
    if not _ok(r.get("ma60")) or not _ok(r.get("atr")):
        return False
    if name == "v2":
        thr = params["threshold"]
        return _ok(r.get("score")) and r["score"] >= thr and (not _ok(p.get("score")) or p["score"] < thr)
    if name == "legacy":
        return _ok(p.get("macd")) and p["macd"] <= p["macd_sig"] and r["macd"] > r["macd_sig"] and r["k"] < 80
    if name == "ma_cross":
        return _ok(p.get("ma5")) and p["ma5"] <= p["ma20"] and r["ma5"] > r["ma20"]
    if name == "kd_low":
        return p.get("k", 99) <= p.get("d", 0) and r["k"] > r["d"] and r["k"] < 30
    if name == "breakout":
        return _ok(r.get("hi20_prev")) and r["c"] > r["hi20_prev"] and _ok(r.get("vday")) and r["vday"] > 1.5
    raise ValueError(name)


def rule_exit(name: str, r: dict, p: dict) -> bool:
    """非 ATR 出場模式下的規則出場（收盤確認，次日開盤出）。"""
    if name in ("v2", "breakout"):
        return r["c"] < r["ma20"] and r["ma20"] < r.get("ma20_prev5", r["ma20"])
    if name == "legacy":
        return r["c"] < r["ma20"]  # 原表「跌破月線離場」
    if name == "ma_cross":
        return r["ma5"] < r["ma20"]
    if name == "kd_low":
        return r["k"] < r["d"] and r["k"] > 70
    return False
