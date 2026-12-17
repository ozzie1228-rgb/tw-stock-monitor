"""主流程：抓資料 → 指標 → 評分 → 產業/廣度 → 回測 → 美債/Fed → 分析師報告 → 輸出 site/data/*.json

用法：
  python -m pipeline.build            # 正式（GitHub Actions）
  python -m pipeline.build --demo     # 離線示範資料（見 pipeline/demo.py）
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import time
from datetime import datetime, timezone, timedelta
from pathlib import Path

import numpy as np
import pandas as pd

from . import analyst, extras, macro
from . import backtest as BT
from . import indicators as IND
from . import strategy as S

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "site" / "data"
STATE = ROOT / "state"
TPE = timezone(timedelta(hours=8))


def jdump(obj, path: Path):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(macro.clean(obj), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def fetch_live(cfg: dict, watch: list[dict]) -> dict:
    from . import sources as SRC
    status = []

    def track(name, fn, *a, empty=None):
        t = time.time()
        note = None
        try:
            v = fn(*a)
        except Exception as e:  # noqa: BLE001
            print(f"[warn] {name}: {e}"); v = empty; note = str(e)[:400]
        n = len(v) if hasattr(v, "__len__") else (1 if v else 0)
        status.append({"name": name, "ok": bool(n), "n": n, "sec": round(time.time() - t, 1), "note": note})
        return v

    uni = track("上市櫃公司清單（證交所/櫃買）", SRC.universe)
    sym = {r.code: f"{r.code}.{'TWO' if r.mkt == 'TWO' else 'TW'}" for r in uni.itertuples()}
    extra = [w["code"] for w in watch if w["code"] not in sym]
    prices_raw = track("個股日 K（Yahoo Finance）", SRC.prices, list(sym.values()), cfg["history_period"], empty={})
    for code in extra:  # 追蹤清單中的 ETF / 美股：先試 .TW，再試 .TWO，最後原樣
        for cand in (f"{code}.TW", f"{code}.TWO", code):
            got = SRC.prices([cand], cfg["history_period"])
            if got:
                prices_raw.update(got); sym[code] = cand; break
    inv = {v: k for k, v in sym.items()}
    prices = {inv[s]: d for s, d in prices_raw.items() if s in inv}
    names = dict(zip(uni.code, uni.name))
    inds = dict(zip(uni.code, uni.ind))
    for w in watch:
        names.setdefault(w["code"], w.get("name", w["code"]))
        inds.setdefault(w["code"], "ETF/其他" if w["code"].startswith("00") else "海外/其他")
    return {"names": names, "inds": inds, "prices": prices,
            "market": track("指數／全球市場（Yahoo Finance）", SRC.prices, list(SRC.MARKET_TICKERS), cfg["history_period"], empty={}),
            "valuation": track("本益比／殖利率／淨值比", SRC.valuation, empty=pd.DataFrame(columns=["code"])),
            "flows": track("個股三大法人 5 日（T86）", SRC.institutional, 5, empty=pd.DataFrame(columns=["code"])),
            "revenue": track("月營收（上市櫃）", SRC.revenue, empty=pd.DataFrame(columns=["code"])),
            "dividends": track("除權息預告", SRC.dividends, empty=[]),
            "flows_mkt": track("三大法人買賣金額（BFI82U）", SRC.market_flows, 20, empty=[]),
            "margin": track("融資融券餘額（MI_MARGN）", SRC.margin, 20, empty=[]),
            "foi": track("外資台指期未平倉（期交所）", SRC.taifex_foreign_oi, empty=None),
            "pc": track("Put/Call Ratio（期交所）", SRC.put_call, empty=[]),
            "fred": track("美債／Fed／通膨（FRED）", SRC.fred, list(SRC.FRED_SERIES), empty={}),
            "official": track("官方收盤行情（證交所／櫃買）", SRC.official_eod, 5, empty={}),
            "sources": status, "demo": False}


def run(data: dict, cfg: dict, watch: list[dict], fomc: dict):
    t0 = time.time()
    now = datetime.now(TPE)
    if OUT.exists():
        shutil.rmtree(OUT)
    (OUT / "prices").mkdir(parents=True)
    mkt = data["market"]
    data["overlay"] = apply_official(data)
    bench = mkt["^TWII"]["c"]
    bench_ma60 = bench.rolling(60).mean()
    bench_ok = (bench > bench_ma60)
    names, inds = data["names"], data["inds"]
    val = data["valuation"].set_index("code") if len(data["valuation"]) else pd.DataFrame()
    flows = data["flows"].set_index("code") if len(data["flows"]) else pd.DataFrame()
    watch_codes = {w["code"] for w in watch}
    rev = data.get("revenue")
    rev = rev.set_index("code") if rev is not None and len(rev) else pd.DataFrame()

    # ---------- 個股指標與評分 ----------
    rows_by, snap, closes = {}, [], {}
    for code, df in data["prices"].items():
        if len(df) < 80:
            continue
        ind = IND.compute(df, bench)
        rows = BT.to_rows(ind, bench_ok)
        rows_by[code] = rows
        closes[code] = df["c"]
        r, p = rows[-1], rows[-2]
        sc, why = S.score_row(r)
        thr = cfg["score_threshold"]
        item = {k: r.get(k) for k in ("c", "ret5", "ret20", "ret60", "rs60", "pos52", "bias20", "ma20", "ma60",
                                      "vr", "rsi", "k", "d", "macd_hist", "atr", "turnover20", "hi52", "lo52")}
        for k in ("c", "hi52", "lo52", "ma20", "ma60"):
            if item.get(k) is not None:
                item[k] = round(float(item[k]), 4)
        item.update(code=code, name=names.get(code, code), ind=inds.get(code, "其他"), last_date=df.index[-1].strftime("%Y-%m-%d"),
                    chg1=r["c"] / p["c"] - 1, score=None if np.isnan(sc) else round(sc, 1),
                    score_prev=None if np.isnan(p["score"]) else round(p["score"], 1), why=why, bear=S.bear_flags(r),
                    cross_today=bool(sc >= thr and (np.isnan(p["score"]) or p["score"] < thr)),
                    spark=[round(x, 2) for x in df["c"].tail(40).tolist()], watch=code in watch_codes)
        if code in val.index:
            v = val.loc[code]
            item.update(pe=_f(v.get("pe")), dy=_f(v.get("dy")), pb=_f(v.get("pb")))
        if code in flows.index:
            fl = flows.loc[code]
            item.update(foreign5=_f(fl.get("foreign5")), trust5=_f(fl.get("trust5")))
        if code in rev.index:
            rv = rev.loc[code]
            item.update(rev_yoy=_f(rv.get("rev_yoy")), rev_mom=_f(rv.get("rev_mom")), rev_cum_yoy=_f(rv.get("rev_cum_yoy")),
                        rev_month=str(rv.get("rev_month") or ""))
        if item.get("pe"):
            item["eps"] = item["c"] / item["pe"]
        item.update(vday=r.get("vday"), c_prev_close=p["c"], **extras.risk_metrics(df["c"], bench))
        snap.append(item)
        tail = df.tail(500)
        jdump({"d": [d.strftime("%Y-%m-%d") for d in tail.index], "o": _r(tail.o), "h": _r(tail.h), "l": _r(tail.l),
               "c": _r(tail.c), "v": [int(x) for x in tail.v]}, OUT / "prices" / f"{code}.json")
    print(f"[build] 個股 {len(snap)} 檔，{time.time()-t0:.0f}s")

    # 產業本益比中位數
    sdf = pd.DataFrame(snap)
    if "pe" in sdf:
        med = sdf[sdf.pe > 0].groupby("ind").pe.median()
        for s in snap:
            s["ind_pe"] = _f(med.get(s["ind"]))

    # ---------- 產業指數 / 市場廣度 ----------
    px = pd.DataFrame(closes).sort_index()
    rets = px.pct_change().clip(-0.11, 0.11)
    ma20_all = px.rolling(20).mean()
    breadth_s = ((px > ma20_all).sum(axis=1) / px.notna().sum(axis=1) * 100).dropna().tail(250)
    last_ret = rets.iloc[-1].dropna()
    breadth = {"pct_above_ma20": float(breadth_s.iloc[-1]) if len(breadth_s) else None,
               "adv": int((last_ret > 0).sum()), "dec": int((last_ret < 0).sum()), "flat": int((last_ret == 0).sum()),
               "new_high": int(sum(1 for s in snap if s.get("hi52") and s["c"] >= s["hi52"] * 0.999)),
               "new_low": int(sum(1 for s in snap if s.get("lo52") and s["c"] <= s["lo52"] * 1.001)),
               "series": [[d.strftime("%Y-%m-%d"), round(v, 1)] for d, v in breadth_s.items()]}
    bret = bench.pct_change()
    sectors = []
    for name, codes in sdf.groupby("ind").code:
        cols = [c for c in codes if c in rets.columns]
        if len(cols) < 3 or name in ("管理股票", "存託憑證"):
            continue
        er = rets[cols].mean(axis=1).fillna(0)
        idx = (1 + er).cumprod() * 100
        sub = sdf[sdf.ind == name]
        def pr(n):
            return float(idx.iloc[-1] / idx.iloc[-1 - n] - 1) if len(idx) > n else None
        r20 = pr(20)
        b20 = float(bench.iloc[-1] / bench.iloc[-21] - 1)
        lead = sub.sort_values("score", ascending=False).head(5)[["code", "name", "score", "chg1"]].to_dict("records")
        sectors.append({"name": name, "n": len(cols), "r1": float(er.iloc[-1]), "r5": pr(5), "r20": r20, "r60": pr(60),
                        "rs20": None if r20 is None else r20 - b20,
                        "breadth": float((sub.c > sub.ma20).mean() * 100), "avg_score": float(sub.score.mean()),
                        "leaders": lead,
                        "series": [[d.strftime("%Y-%m-%d"), round(v, 2)] for d, v in idx.tail(250).items()]})
    sectors.sort(key=lambda s: -(s["rs20"] or -9))

    # ---------- 大盤 ----------
    def idx_pack(sym):
        d = mkt.get(sym)
        if d is None:
            return None
        ind = IND.compute(d)
        last = ind.iloc[-1]
        tail = d.tail(500)
        return {"c": float(last.c), "chg": float(last.c / ind.c.iloc[-2] - 1), "ma20": _f(last.ma20), "ma60": _f(last.ma60),
                "ma120": _f(last.ma120), "rsi": _f(last.rsi), "k": _f(last.k), "d": _f(last.d), "pos52": _f(last.pos52),
                "ret20": _f(last.ret20), "date": d.index[-1].strftime("%Y-%m-%d"),
                "ohlc": {"d": [x.strftime("%Y-%m-%d") for x in tail.index], "o": _r(tail.o), "h": _r(tail.h),
                         "l": _r(tail.l), "c": _r(tail.c), "v": [int(x) for x in tail.v]}}
    market = {"taiex": idx_pack("^TWII"), "otc": idx_pack("^TWOII"),
              "global": {s: {"name": n, "c": float(d.c.iloc[-1]), "chg": float(d.c.iloc[-1] / d.c.iloc[-2] - 1),
                             "ret20": float(d.c.iloc[-1] / d.c.iloc[-21] - 1) if len(d) > 21 else None,
                             "spark": _r(d.c.tail(60))}
                         for s, n in __import__("pipeline.sources", fromlist=["x"]).MARKET_TICKERS.items()
                         if (d := mkt.get(s)) is not None and len(d) > 2},
              "breadth": breadth}
    jdump({"d": market["taiex"]["ohlc"]["d"], "c": market["taiex"]["ohlc"]["c"]}, OUT / "prices" / "_TAIEX.json")

    # ---------- 籌碼 / 情緒 / 全球 / 行事曆 ----------
    foi_hist = []
    if data.get("foi"):
        foi_hist = extras.append_state(STATE / ("foi_demo.json" if data.get("demo") else "foi_history.json"), data["foi"])
    if data.get("foi_hist"):
        foi_hist = data["foi_hist"]
    vix = mkt.get("^VIX", {}).get("c") if isinstance(mkt.get("^VIX"), pd.DataFrame) else None
    market["sentiment"] = extras.sentiment(bench, breadth_s, vix, breadth["new_high"], breadth["new_low"], data.get("margin") or [], foi_hist)
    def rank(col, asc=False):
        xs = [s for s in snap if s.get(col) is not None and s.get("turnover20", 0) >= cfg["min_turnover"] / 2]
        xs.sort(key=lambda s: s[col] * s["c"], reverse=not asc)
        return [{"code": s["code"], "name": s["name"], "ind": s["ind"], "v": s[col] * s["c"], "lots": s[col], "chg1": s["chg1"]} for s in xs[:15]]
    chips = {"flows": data.get("flows_mkt") or [], "margin": data.get("margin") or [], "foi": foi_hist, "pc": (data.get("pc") or [])[-60:],
             "rank": {"foreign_buy": rank("foreign5"), "foreign_sell": rank("foreign5", True),
                      "trust_buy": rank("trust5"), "trust_sell": rank("trust5", True)}}
    jdump(chips, OUT / "chips.json")
    gnames = __import__("pipeline.sources", fromlist=["x"]).MARKET_TICKERS
    jdump(extras.global_markets(mkt, gnames), OUT / "global.json")

    # ---------- 回測（全市場，策略比較＋消融實驗＋走勢前推驗證）----------
    t1 = time.time()
    etf = lambda c: c.startswith("00")  # noqa: E731
    runs = [
        ("A", "legacy", "原 Excel 規則代理", dict(atr_exit=False, regime=False)),
        ("B", "legacy", "原規則 + ATR 風控出場", dict(atr_exit=True, regime=False)),
        ("C", "legacy", "原規則 + ATR 風控 + 大盤濾網", dict(atr_exit=True, regime=True)),
        ("D", "v2", "v2 多因子 + ATR 風控 + 大盤濾網", dict(atr_exit=True, regime=True)),
        ("E", "ma_cross", "均線交叉（規則出場）", dict(atr_exit=False, regime=False)),
        ("F", "kd_low", "KD 低檔黃金交叉（規則出場）", dict(atr_exit=False, regime=False)),
        ("G", "breakout", "20 日突破 + ATR + 濾網", dict(atr_exit=True, regime=True)),
    ]
    P = {"threshold": cfg["score_threshold"], "min_turnover": cfg["min_turnover"]}
    summary, per_stock_v2 = [], {}
    for key, name, label, kw in runs:
        allt = []
        for code, rows in rows_by.items():
            res = BT.backtest(rows, name, P, is_etf=etf(code), **kw)
            ts = [t for t in res["trades"] if not t.get("open")]
            allt += ts
            if key == "D":
                m = BT.metrics(ts)
                if m["n"]:
                    per_stock_v2[code] = {"n": m["n"], "win_rate": m["win_rate"], "avg": m["avg"]}
        m = BT.metrics(allt)
        rets_ = np.array([t["ret"] for t in allt]) if allt else np.array([0.0])
        hold = [(pd.Timestamp(t["out"]) - pd.Timestamp(t["in"])).days for t in allt]
        summary.append({"key": key, "strategy": name, "label": label, **kw, **m,
                        "median": float(np.median(rets_)), "avg_hold_days": float(np.mean(hold)) if hold else None,
                        "hist": np.histogram(np.clip(rets_ * 100, -20, 30), bins=25, range=(-20, 30))[0].tolist()})
    # 走勢前推（walk-forward）：前 60% 期間挑門檻，後 40% 樣本外驗證
    dates = sorted({r["date"] for rows in rows_by.values() for r in rows})
    split = dates[int(len(dates) * 0.6)] if dates else None
    wf = []
    sample = dict(list(rows_by.items())[:400])
    for thr in (55, 60, 65, 70, 75):
        ins, oos = [], []
        for code, rows in sample.items():
            ins += [t for t in BT.backtest(rows, "v2", {**P, "threshold": thr}, etf(code), end=split)["trades"] if not t.get("open")]
            oos += [t for t in BT.backtest(rows, "v2", {**P, "threshold": thr}, etf(code), start=split)["trades"] if not t.get("open")]
        wf.append({"threshold": thr, "in": BT.metrics(ins), "oos": BT.metrics(oos)})
    best = max(wf, key=lambda w: (w["in"].get("expectancy", -9) if w["in"]["n"] >= 30 else -9))
    for s in snap:
        s["hist"] = per_stock_v2.get(s["code"])
    jdump({"generated": now.isoformat(), "split": split, "runs": summary, "walk_forward": wf, "best_in_sample": best["threshold"],
           "params": {**S.DEFAULTS, **P}, "strategies": S.STRATEGIES,
           "excel_baseline": {"n": 3955, "win_rate": 0.3692, "direction_acc": 0.4544, "avg": -0.0054,
                              "source": "股票匯率市場.xlsx「回測結果」工作表（2026-12-16 04:14）"}},
          OUT / "backtest.json")
    print(f"[build] 回測完成 {time.time()-t1:.0f}s")

    # ---------- 美債 / Fed ----------
    focus_code = cfg.get("focus_etf", "00712")
    M = macro.build(data["fred"], mkt, fomc, data["prices"].get(focus_code))
    M["focus"]["code"] = focus_code
    M["focus"]["name"] = names.get(focus_code, focus_code)
    jdump(M, OUT / "macro.json")

    # ---------- 分析師報告 ----------
    regime = analyst.market_regime({"taiex": market["taiex"]}, breadth, M)
    pk = analyst.picks(snap, sectors, regime, watch_codes, cfg)
    by_code = {s["code"]: s for s in snap}
    wact = analyst.watch_actions(by_code, watch)
    track = _track_record(pk, closes, now.strftime("%Y-%m-%d"), data.get("demo", False))
    text = analyst.rule_narrative(regime, M, sectors, pk)
    llm = analyst.llm_narrative({"regime": regime, "fed": M["fed"], "kpi": M["kpi"], "impacts": M["impacts"],
                                 "sectors_top": [s["name"] for s in sectors[:5]],
                                 "bull": [{k: b[k] for k in ("code", "name", "score", "why")} for b in pk["bull"][:6]],
                                 "bear": [{k: b[k] for k in ("code", "name", "flags")} for b in pk["bear"][:6]]},
                                cfg.get("llm_model", "claude-sonnet-5-5")) if not data.get("demo") else None
    rh = extras.append_state(STATE / ("regime_demo.json" if data.get("demo") else "regime_history.json"),
                             {"date": now.strftime("%Y-%m-%d"), "score": regime["score"], "label": regime["label"], "taiex": market["taiex"]["c"]})
    regime["history"] = rh[-120:]
    regime["tech_series"] = extras.regime_tech_series(bench, breadth_s)
    jdump({"date": now.strftime("%Y-%m-%d"), "regime": regime, "picks": pk, "watch": wact, "narrative": text,
           "llm": llm, "track": track}, OUT / "analyst.json")
    events = json.loads((ROOT / "config" / "events.json").read_text(encoding="utf-8")) if (ROOT / "config" / "events.json").exists() else {}
    pf_path = ROOT / "config" / "portfolio.json"
    portfolio = json.loads(pf_path.read_text(encoding="utf-8")) if pf_path.exists() else None
    cal_ev = extras.calendar_events(fomc, events, data.get("dividends") or [], watch_codes, now.date())
    jdump({"events": cal_ev, "dividends_ok": bool(data.get("dividends"))}, OUT / "calendar.json")
    jdump(extras.alerts(by_code, watch, portfolio, cal_ev, now.date()), OUT / "alerts.json")

    # ---------- 其他輸出 ----------
    jdump(snap, OUT / "screener.json")
    jdump([{k: s[k] for k in ("name", "n", "r1", "r5", "r20", "r60", "rs20", "breadth", "avg_score", "leaders", "series")}
           for s in sectors], OUT / "sectors.json")
    jdump(market, OUT / "market.json")
    jdump([{"code": c, "name": names.get(c, c), "ind": inds.get(c, "")} for c in sorted(rows_by)], OUT / "universe.json")
    jdump(watch, OUT / "watchlist.json")
    jdump({"generated": now.isoformat(), "demo": data.get("demo", False), "n_stocks": len(snap),
           "last_trade_date": market["taiex"]["date"], "demo_note": data.get("demo_note"), "sources": data.get("sources", []),
           "intraday": (not data.get("demo")) and now.weekday() < 5 and (8, 45) <= (now.hour, now.minute) < (14, 30),
           "official": data.get("overlay"),
           "elapsed_sec": round(time.time() - t0)}, OUT / "meta.json")
    print(f"[build] 完成，共 {time.time()-t0:.0f}s")


def apply_official(data: dict) -> dict | None:
    """以證交所／櫃買中心官方收盤行情覆蓋或補上 Yahoo 的日 K（Yahoo 偶有缺棒、延遲或盤中值）。"""
    off = data.get("official") or {}
    q = off.get("quotes") or {}
    if not q:
        return None
    replaced = added = 0
    cols = ["o", "h", "l", "c", "v"]
    for code, df in data["prices"].items():
        for d, quotes in q.items():
            v = quotes.get(code)
            if not v:
                continue
            ts = pd.Timestamp(d)
            if ts in df.index:
                replaced += 1
            else:
                added += 1
            df.loc[ts, cols] = list(v)
        data["prices"][code] = df.sort_index()
    tw = data["market"].get("^TWII")
    for d, c in (off.get("taiex") or {}).items():
        if tw is None:
            break
        ts = pd.Timestamp(d)
        if ts in tw.index:
            tw.loc[ts, "c"] = c
            tw.loc[ts, "h"] = max(tw.loc[ts, "h"], c)
            tw.loc[ts, "l"] = min(tw.loc[ts, "l"], c)
        else:
            tw.loc[ts, ["o", "h", "l", "c", "v"]] = [c, c, c, c, 0]
    if tw is not None:
        data["market"]["^TWII"] = tw.sort_index()
    info = {"dates": sorted(q), "replaced": replaced, "added": added, "taiex_dates": sorted(off.get("taiex") or {})}
    print("[build] 官方收盤覆蓋", info)
    return info


def _track_record(pk: dict, closes: dict, today: str, demo: bool) -> dict:
    """記錄每日建議並回頭驗證 5/10/20 日後表現（真實實盤追蹤，非回測）。"""
    p = STATE / ("picks_log_demo.json" if demo else "picks_log.json")
    log = json.loads(p.read_text(encoding="utf-8")) if p.exists() else []
    log = [x for x in log if x["date"] != today]
    for side, lst in (("bull", pk["bull"]), ("bear", pk["bear"])):
        for b in lst:
            log.append({"date": today, "code": b["code"], "name": b["name"], "side": side, "c": b["c"]})
    log = log[-6000:]
    STATE.mkdir(exist_ok=True)
    p.write_text(json.dumps(log, ensure_ascii=False), encoding="utf-8")
    res = {}
    for side in ("bull", "bear"):
        for h in (5, 10, 20):
            rs = []
            for x in log:
                if x["side"] != side or x["code"] not in closes:
                    continue
                s = closes[x["code"]]
                after = s[s.index > pd.Timestamp(x["date"])]
                if len(after) >= h:
                    rs.append(float(after.iloc[h - 1] / x["c"] - 1))
            if rs:
                a = np.array(rs)
                hit = (a > 0).mean() if side == "bull" else (a < 0).mean()
                res[f"{side}_{h}"] = {"n": len(rs), "hit": float(hit), "avg": float(a.mean())}
    return {"stats": res, "since": log[0]["date"] if log else None, "recent": log[-40:][::-1]}


def _f(x):
    try:
        x = float(x)
        return None if np.isnan(x) else x
    except Exception:  # noqa: BLE001
        return None


def _r(s):
    return [round(float(x), 2) for x in s]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--demo", action="store_true")
    a = ap.parse_args()
    cfg = json.loads((ROOT / "config" / "settings.json").read_text(encoding="utf-8"))
    watch = json.loads((ROOT / "config" / "watchlist.json").read_text(encoding="utf-8"))["tickers"]
    fomc = json.loads((ROOT / "config" / "fomc.json").read_text(encoding="utf-8"))
    if a.demo:
        from . import demo
        data = demo.make(cfg, watch)
    else:
        data = fetch_live(cfg, watch)
    run(data, cfg, watch, fomc)


if __name__ == "__main__":
    os.chdir(ROOT)
    main()
