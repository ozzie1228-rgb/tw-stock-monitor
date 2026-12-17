"""技術指標計算。

所有公式與 site/assets/engine.js 保持一致（前端互動回測用同一套定義），
修改任一邊時請同步修改另一邊，並跑 tests/test_parity.py。
"""
from __future__ import annotations

import numpy as np
import pandas as pd


def sma(s: pd.Series, n: int) -> pd.Series:
    return s.rolling(n, min_periods=n).mean()


def ema(s: pd.Series, n: int) -> pd.Series:
    return s.ewm(span=n, adjust=False).mean()


def compute(df: pd.DataFrame, bench: pd.Series | None = None) -> pd.DataFrame:
    """df 需含 o,h,l,c,v 欄位，index 為日期。bench 為大盤收盤（同 index 對齊）。"""
    out = df.copy()
    c, h, l, v = out["c"], out["h"], out["l"], out["v"]
    for n in (5, 10, 20, 60, 120):
        out[f"ma{n}"] = sma(c, n)
    out["ma60_prev5"] = out["ma60"].shift(5)
    out["ma20_prev5"] = out["ma20"].shift(5)

    # MACD (12,26,9)
    out["macd"] = ema(c, 12) - ema(c, 26)
    out["macd_sig"] = ema(out["macd"], 9)
    out["macd_hist"] = out["macd"] - out["macd_sig"]

    # KD (9,3,3) 台股慣用遞迴式
    low9 = l.rolling(9, min_periods=9).min()
    high9 = h.rolling(9, min_periods=9).max()
    rng = (high9 - low9).replace(0, np.nan)
    rsv = ((c - low9) / rng * 100).fillna(50)
    k = np.empty(len(out)); d = np.empty(len(out))
    pk = pd_ = 50.0
    for i, r in enumerate(rsv.to_numpy()):
        pk = pk * 2 / 3 + r / 3
        pd_ = pd_ * 2 / 3 + pk / 3
        k[i], d[i] = pk, pd_
    out["k"], out["d"] = k, d

    # RSI 14 (簡單平均版，前後端一致)
    diff = c.diff()
    up = diff.clip(lower=0).rolling(14, min_periods=14).mean()
    dn = (-diff.clip(upper=0)).rolling(14, min_periods=14).mean()
    out["rsi"] = 100 - 100 / (1 + up / dn.replace(0, np.nan))
    out["rsi"] = out["rsi"].fillna(100.0).where(up.notna())

    # ATR 14 (簡單平均 TR)
    prev_c = c.shift(1)
    tr = pd.concat([h - l, (h - prev_c).abs(), (l - prev_c).abs()], axis=1).max(axis=1)
    out["atr"] = tr.rolling(14, min_periods=14).mean()

    out["vol5"] = sma(v, 5)
    out["vol20"] = sma(v, 20)
    out["vr"] = out["vol5"] / out["vol20"]
    out["vday"] = v / out["vol20"]
    out["hi20_prev"] = h.shift(1).rolling(20, min_periods=20).max()
    hi = h.rolling(250, min_periods=60).max()
    lo = l.rolling(250, min_periods=60).min()
    out["hi52"], out["lo52"] = hi, lo
    out["pos52"] = (c - lo) / (hi - lo).replace(0, np.nan)
    out["bias20"] = c / out["ma20"] - 1
    out["ret5"] = c.pct_change(5)
    out["ret20"] = c.pct_change(20)
    out["ret60"] = c.pct_change(60)
    out["turnover20"] = out["vol20"] * out["ma20"]  # 20 日平均成交值（元）
    if bench is not None:
        b = bench.reindex(out.index).ffill()
        out["rs60"] = out["ret60"] - b.pct_change(60)
        out["rs20"] = out["ret20"] - b.pct_change(20)
    else:
        out["rs60"] = 0.0
        out["rs20"] = 0.0
    # 四捨五入到 1e-8，消除浮點累加順序差異造成的「剛好等於」判斷不一致（前端同步處理）
    num = [col for col in out.columns if col not in ("o", "h", "l", "c", "v")]
    out[num] = out[num].astype(float).round(8)
    return out
