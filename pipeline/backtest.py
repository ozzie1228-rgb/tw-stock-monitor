"""回測引擎（單一標的、一次一筆部位、次日開盤成交、含手續費與證交稅）。

與 site/assets/engine.js 的 backtest() 邏輯一致。
"""
from __future__ import annotations

import math

import numpy as np
import pandas as pd

from . import strategy as S


def to_rows(ind: pd.DataFrame, bench_ok: pd.Series | None = None) -> list[dict]:
    df = ind.copy()
    df["c_prev"] = df["c"].shift(1)
    df["macd_hist_prev"] = df["macd_hist"].shift(1)
    rows = df.reset_index().rename(columns={df.index.name or "index": "date"}).to_dict("records")
    for i, r in enumerate(rows):
        r["date"] = str(r["date"])[:10]
        sc, _ = S.score_row(r)
        r["score"] = sc
        r["bench_ok"] = True if bench_ok is None else bool(bench_ok.get(pd.Timestamp(r["date"]), True))
        if i:
            r["k_prev"], r["d_prev"] = rows[i - 1]["k"], rows[i - 1]["d"]
    return rows


def backtest(rows: list[dict], name: str, params: dict | None = None, is_etf: bool = False,
             atr_exit: bool = True, regime: bool | None = None, start: str | None = None,
             end: str | None = None) -> dict:
    P = {**S.DEFAULTS, **(params or {})}
    regime = P["regime"] if regime is None else regime
    tax = 0.001 if is_etf else P["tax"]
    fee = P["fee"]
    trades, equity = [], []
    pos = None
    pend_entry = pend_exit = None
    cash = 1.0
    for i in range(1, len(rows)):
        r, p = rows[i], rows[i - 1]
        in_range = (start is None or r["date"] >= start) and (end is None or r["date"] <= end)
        # --- 開盤：處理掛單 ---
        if pos and pend_exit:
            _close(pos, r["o"], r["date"], pend_exit, fee, tax, trades); cash *= 1 + trades[-1]["ret"]; pos = None
        pend_exit = None
        if not pos and pend_entry and in_range:
            a = pend_entry
            pos = {"entry": r["o"], "date": r["date"], "i": i, "atr": a,
                   "stop": r["o"] - P["stop_atr"] * a if atr_exit else r["o"] * 0.9,
                   "tp": r["o"] + P["tp_atr"] * a if atr_exit else float("inf"),
                   "maxc": r["o"]}
        pend_entry = None
        # --- 盤中：停損停利 ---
        if pos:
            ex = None
            if r["o"] <= pos["stop"]:
                ex = (r["o"], "停損(跳空)")
            elif r["l"] <= pos["stop"]:
                ex = (pos["stop"], "停損")
            elif r["o"] >= pos["tp"]:
                ex = (r["o"], "停利(跳空)")
            elif r["h"] >= pos["tp"]:
                ex = (pos["tp"], "停利")
            if ex:
                _close(pos, ex[0], r["date"], ex[1], fee, tax, trades); cash *= 1 + trades[-1]["ret"]; pos = None
        # --- 收盤：更新與訊號 ---
        if pos:
            pos["maxc"] = max(pos["maxc"], r["c"])
            held = i - pos["i"] + 1
            if atr_exit:
                trail = pos["maxc"] - P["trail_atr"] * pos["atr"]
                if pos["maxc"] > pos["entry"] + pos["atr"] and r["c"] < trail:
                    pend_exit = "移動停利"
                elif held >= P["max_hold"]:
                    pend_exit = "時間出場"
            else:
                if S.rule_exit(name, r, p):
                    pend_exit = "規則出場"
                elif held >= P["max_hold"] * 2:
                    pend_exit = "時間出場"
            if end and r["date"] >= end and not pend_exit:
                pend_exit = "回測結束"
        elif in_range and S.entry_signal(name, r, p, P):
            liquid = (r.get("turnover20") or 0) >= P["min_turnover"]
            if liquid and (not regime or r["bench_ok"]):
                pend_entry = r["atr"]
        mtm = cash * (r["c"] / pos["entry"]) if pos else cash
        if in_range:
            equity.append((r["date"], mtm))
    if pos:  # 未平倉以最後收盤計
        _close(pos, rows[-1]["c"], rows[-1]["date"], "持有中", fee, tax, trades)
        trades[-1]["open"] = True
    return {"trades": trades, "equity": equity, "metrics": metrics(trades, equity)}


def _close(pos, px, date, why, fee, tax, trades):
    buy = pos["entry"] * (1 + fee)
    sell = px * (1 - fee - tax)
    trades.append({"in": pos["date"], "out": date, "entry": round(pos["entry"], 4), "exit": round(px, 4),
                   "ret": sell / buy - 1, "why": why})


def metrics(trades: list[dict], equity: list | None = None) -> dict:
    rets = np.array([t["ret"] for t in trades if not t.get("open")])
    m = {"n": int(len(rets))}
    if len(rets):
        wins, losses = rets[rets > 0], rets[rets <= 0]
        m.update(win_rate=float((rets > 0).mean()), avg=float(rets.mean()),
                 avg_win=float(wins.mean()) if len(wins) else 0.0,
                 avg_loss=float(losses.mean()) if len(losses) else 0.0,
                 pf=float(wins.sum() / -losses.sum()) if losses.sum() < 0 else float("inf"),
                 expectancy=float(rets.mean()))
    if equity:
        eq = np.array([e[1] for e in equity])
        peak = np.maximum.accumulate(eq)
        m["mdd"] = float((eq / peak - 1).min())
        m["total"] = float(eq[-1] / eq[0] - 1)
        yrs = max(len(eq) / 245, 1e-9)
        m["cagr"] = float((eq[-1] / eq[0]) ** (1 / yrs) - 1) if eq[-1] > 0 else -1.0
        dr = np.diff(eq) / eq[:-1]
        m["sharpe"] = float(dr.mean() / dr.std() * math.sqrt(245)) if dr.std() > 0 else 0.0
    return m
