"""離線示範資料：以「股票匯率市場.xlsx」2026-12-16 的快照為終點，合成歷史 K 線。

僅供在無網路環境預覽網站；部署到 GitHub 後由 Actions 抓取真實資料取代。
合成方式：隨機漫步 + 錨點校正，使「最新收盤、一週前、一個月前、52 週高低」與 Excel 快照一致。
美債/Fed 序列以公開報導的錨點（見 ANCHORS 來源）線性內插加小幅雜訊。
"""
from __future__ import annotations

import hashlib
from pathlib import Path

import numpy as np
import pandas as pd

XLSX = Path(__file__).resolve().parents[1] / "config" / "snapshot.xlsx"
END = pd.Timestamp("2026-12-16")

# 依代號區段近似產業別（僅示範用；正式版使用證交所/櫃買中心官方產業別）
RANGES = [(1100, 1199, "水泥工業"), (1200, 1299, "食品工業"), (1300, 1399, "塑膠工業"), (1400, 1499, "紡織纖維"),
          (1500, 1599, "電機機械"), (1600, 1699, "電器電纜"), (1700, 1799, "化學生技"), (1800, 1899, "玻璃陶瓷"),
          (1900, 1999, "造紙工業"), (2000, 2099, "鋼鐵工業"), (2100, 2199, "橡膠工業"), (2200, 2299, "汽車工業"),
          (2300, 2399, "半導體/電腦"), (2400, 2499, "電子零組件"), (2500, 2599, "建材營造"), (2600, 2699, "航運業"),
          (2700, 2799, "觀光餐旅"), (2800, 2899, "金融保險"), (2900, 2999, "貿易百貨"), (3000, 3099, "電子通路"),
          (3100, 3699, "光電/通信"), (3700, 3799, "電子通路"), (4100, 4199, "生技醫療"), (4900, 4999, "通信網路"),
          (5200, 5599, "建材營造"), (6100, 6699, "電子零組件"), (6700, 6999, "其他電子"), (8000, 8499, "其他電子"),
          (9900, 9999, "其他")]


def _ind(code: str) -> str:
    try:
        n = int(code)
    except ValueError:
        return "ETF/其他"
    for a, b, name in RANGES:
        if a <= n <= b:
            return name
    return "其他"


def _rng(code):
    return np.random.default_rng(int(hashlib.md5(code.encode()).hexdigest()[:8], 16))


def _path(c, w1, m1, hi, lo, n, rng):
    """產生 n 日收盤序列，錨定 52 週高低與最新/一週/一月前價格。"""
    vol = max(0.008, min(0.045, np.log(hi / lo) / 9))
    x = np.cumsum(rng.normal(0, vol, n))
    anchors = {n - 1: np.log(c), n - 6: np.log(c / (1 + w1)), n - 22: np.log(c / (1 + m1))}
    lo_i, hi_i = sorted(rng.choice(np.arange(n - 245, n - 30), 2, replace=False))
    if rng.random() < 0.5:
        lo_i, hi_i = hi_i, lo_i
    anchors[hi_i], anchors[lo_i] = np.log(hi), np.log(lo)
    anchors[0] = np.log(np.sqrt(hi * lo)) + rng.normal(0, 0.15)
    ks = sorted(anchors)
    adj = np.interp(np.arange(n), ks, [anchors[k] - x[k] for k in ks])
    y = np.exp(x + adj)
    seg = slice(n - 250, n)
    y[seg] = np.clip(y[seg], lo, hi)
    return y


def make(cfg: dict, watch: list[dict]) -> dict:
    import openpyxl
    wb = openpyxl.load_workbook(XLSX, data_only=True, read_only=True)
    raw = list(wb["原始資料"].iter_rows(values_only=True))
    hdr = raw[0]
    ix = {h: i for i, h in enumerate(hdr) if h}
    recs = {}
    for r in raw[1:]:
        if r[0]:
            recs[r[0].split(":")[1]] = r
    wmap = {"公司名稱": 1, "目前股價": 2, "近一週漲跌幅": 3, "近一月漲跌幅": 4, "20日均價": 6, "52週最高價": 7,
            "52週最低價": 8, "本益比": 11, "每股盈餘": 12, "當日成交量": 13, "平均成交量": 14}
    for r in list(wb["追蹤標的"].iter_rows(values_only=True))[1:]:
        if r[0] and r[0].split(":")[1] not in recs:
            row = [None] * len(hdr)
            for h, j in wmap.items():
                row[ix[h]] = r[j]
            recs[r[0].split(":")[1]] = row
    dates = pd.bdate_range(end=END, periods=490)
    prices, names, inds, val = {}, {}, {}, []
    for code, r in recs.items():
        def g(h, r=r):
            v = r[ix[h]]
            return v if isinstance(v, (int, float)) else None
        c, hi, lo = g("目前股價"), g("52週最高價"), g("52週最低價")
        if not c or not hi or not lo or hi <= lo:
            continue
        rng = _rng(code)
        y = _path(c, g("近一週漲跌幅") or 0, g("近一月漲跌幅") or 0, hi, lo, len(dates), rng)
        o = y * (1 + rng.normal(0, 0.004, len(y)))
        o[1:] = np.where(rng.random(len(y) - 1) < 0.7, y[:-1] * (1 + rng.normal(0, 0.006, len(y) - 1)), o[1:])
        hh = np.maximum(o, y) * (1 + np.abs(rng.normal(0, 0.008, len(y))))
        ll = np.minimum(o, y) * (1 - np.abs(rng.normal(0, 0.008, len(y))))
        av = g("平均成交量") or 1e5
        v = av * np.exp(rng.normal(0, 0.45, len(y)))
        v[-1] = g("當日成交量") or v[-1]
        if g("當日最高價") and g("當日最低價") and g("開盤價"):
            hh[-1], ll[-1], o[-1] = g("當日最高價"), g("當日最低價"), g("開盤價")
        prices[code] = pd.DataFrame({"o": o, "h": hh, "l": ll, "c": y, "v": v.astype(int)}, index=dates)
        names[code] = r[ix["公司名稱"]] or code
        inds[code] = _ind(code)
        val.append({"code": code, "pe": g("本益比"), "dy": None, "pb": None})
    for w in watch:
        names.setdefault(w["code"], w["name"]); inds[w["code"]] = _ind(w["code"])

    # 大盤：錨定公開報導收盤（2025-12-16 27,536.66；2026-12-09 38,633.29；12-10 38,880.12；12-14 37,028.17）
    tw_anchor = {"2025-12-16": 27536.66, "2026-02-27": 29800, "2026-06-30": 33500, "2026-10-05": 36500,
                 "2026-12-04": 40700, "2026-12-07": 38620, "2026-12-09": 38633.29, "2026-12-10": 38880.12,
                 "2026-12-14": 37028.17}
    # 12/15–12/16 無報導錨點：以 Excel 中 0050 近兩日變化近似
    p50 = prices.get("0050")
    if p50 is not None:
        tw_anchor["2026-12-16"] = 37028.17 * float(p50.c.iloc[-1] / p50.c.iloc[-3])
    market = {"^TWII": _index(dates, tw_anchor, 0.009, "TWII"),
              "^TWOII": _index(dates, {"2025-12-16": 260.24, "2026-12-14": 287.0, "2026-12-16": 284.0}, 0.011, "OTC"),
              "^SOX": _index(dates, {"2025-12-16": 6900, "2026-12-16": 9100}, 0.02, "SOX"),
              "^GSPC": _index(dates, {"2025-12-16": 6800, "2026-12-16": 7450}, 0.009, "SPX"),
              "^IXIC": _index(dates, {"2025-12-16": 23100, "2026-12-16": 25600}, 0.012, "IXIC"),
              "TWD=X": _index(dates, {"2025-12-16": 32.4, "2026-11-16": 32.98, "2026-12-16": 33.11}, 0.002, "TWD"),
              "^VIX": _index(dates, {"2025-12-16": 16, "2026-10-05": 24, "2026-12-07": 27, "2026-12-16": 21.5}, 0.05, "VIX"),
              "2330.TW": _index(dates, {"2025-12-16": 1430, "2026-12-14": 2050, "2026-12-16": 2010}, 0.015, "TSMC"),
              "TLT": _index(dates, {"2025-12-16": 88, "2026-10-05": 76, "2026-12-16": 80}, 0.008, "TLT"),
              "VNQ": _index(dates, {"2025-12-16": 90, "2026-10-05": 82, "2026-12-16": 85}, 0.01, "VNQ"),
              # 以下全球市場為示範假設值
              "^N225": _index(dates, {"2025-12-16": 50000, "2026-12-16": 54000}, 0.012, "N225"),
              "^KS11": _index(dates, {"2025-12-16": 4000, "2026-12-16": 4700}, 0.013, "KS11"),
              "^HSI": _index(dates, {"2025-12-16": 25500, "2026-12-16": 26800}, 0.013, "HSI"),
              "000001.SS": _index(dates, {"2025-12-16": 3850, "2026-12-16": 4050}, 0.009, "SSE"),
              "^GDAXI": _index(dates, {"2025-12-16": 24000, "2026-12-16": 25200}, 0.01, "DAX"),
              "NQ=F": _index(dates, {"2025-12-16": 25300, "2026-12-16": 28000}, 0.012, "NQ"),
              "ES=F": _index(dates, {"2025-12-16": 6850, "2026-12-16": 7480}, 0.009, "ES"),
              "CL=F": _index(dates, {"2025-12-16": 58, "2026-06-01": 88, "2026-12-16": 74}, 0.02, "CL"),
              "GC=F": _index(dates, {"2025-12-16": 4300, "2026-12-16": 4900}, 0.01, "GC"),
              "HG=F": _index(dates, {"2025-12-16": 5.3, "2026-12-16": 5.8}, 0.013, "HG"),
              "DX-Y.NYB": _index(dates, {"2025-12-16": 98, "2026-12-16": 101.5}, 0.003, "DXY"),
              "JPY=X": _index(dates, {"2025-12-16": 155, "2026-12-16": 149}, 0.004, "JPY"),
              "^TNX": _index(dates, {"2025-12-16": 4.17, "2026-02-27": 3.97, "2026-10-05": 5.31, "2026-12-11": 4.88, "2026-12-16": 4.86}, 0.008, "TNX")}
    # ADR：以台股 2330 換算加小幅溢價
    tw = market["2330.TW"]["c"]; fx = market["TWD=X"]["c"]
    prem = 0.12 + 0.05 * np.sin(np.arange(len(dates)) / 30)
    tsm = tw * 5 / fx * (1 + prem)
    market["TSM"] = pd.DataFrame({"o": tsm, "h": tsm * 1.01, "l": tsm * 0.99, "c": tsm, "v": 1e7}, index=dates)

    rng = _rng("chips")
    rev = pd.DataFrame([{"code": c, "rev_month": "11511", "rev": None, "rev_yoy": round(float(_rng(c + "r").normal(8, 25)), 2),
                         "rev_mom": round(float(_rng(c + "m").normal(1, 10)), 2), "rev_cum_yoy": round(float(_rng(c + "c").normal(10, 18)), 2)}
                        for c in prices if not c.startswith("00")])
    last20 = dates[-20:]
    flows_mkt = [{"date": d.strftime("%Y-%m-%d"), "foreign": float(rng.normal(-3e9, 2.2e10)), "trust": float(rng.normal(1.5e9, 3e9)),
                  "dealer": float(rng.normal(0, 4e9))} for d in last20]
    for f in flows_mkt:
        f["total"] = f["foreign"] + f["trust"] + f["dealer"]
    m0 = 3.9e8
    margin = [{"date": d.strftime("%Y-%m-%d"), "margin_amt": m0 * (1 + 0.002 * i + float(rng.normal(0, 0.003))),
               "short_units": float(250000 + rng.normal(0, 8000))} for i, d in enumerate(last20)]
    foi = [{"date": d.strftime("%Y-%m-%d"), "net_oi": float(-25000 + 400 * i + rng.normal(0, 3000))} for i, d in enumerate(dates[-60:])]
    pc = [{"date": d.strftime("%Y-%m-%d"), "pc_oi": float(110 + rng.normal(0, 12)), "pc_vol": float(95 + rng.normal(0, 15))} for d in dates[-60:]]
    src = ["上市櫃公司清單（證交所/櫃買）", "個股日 K（Yahoo Finance）", "指數／全球市場（Yahoo Finance）", "本益比／殖利率／淨值比",
           "個股三大法人 5 日（T86）", "月營收（上市櫃）", "除權息預告", "三大法人買賣金額（BFI82U）", "融資融券餘額（MI_MARGN）",
           "外資台指期未平倉（期交所）", "Put/Call Ratio（期交所）", "美債／Fed／通膨（FRED）"]
    sources = [{"name": n, "ok": False, "n": 0, "sec": 0, "demo": True} for n in src]
    flows_stock = pd.DataFrame([{"code": c, "foreign5": float(_rng(c + "f").normal(0, 2e6)), "trust5": float(_rng(c + "t").normal(0, 4e5))}
                                for c in prices if not c.startswith("00")])
    return {"names": names, "inds": inds, "prices": prices, "market": market,
            "valuation": pd.DataFrame(val), "flows": flows_stock, "revenue": rev, "dividends": [],
            "flows_mkt": flows_mkt, "margin": margin, "foi_hist": foi, "pc": pc, "sources": sources,
            "fred": _fred(), "demo": True,
            "demo_note": "預覽模式：個股最新價／52 週高低／本益比取自 Excel 2026-12-16 快照；歷史 K 線、產業分類、月營收、法人籌碼、融資、期權、全球市場與美債歷史序列為合成的示範資料。"
                         "部署到 GitHub 後由 Actions 自動改用證交所、櫃買中心、Yahoo Finance、FRED 真實資料。"}


def _index(dates, anchors: dict, vol, seed):
    rng = _rng(seed)
    n = len(dates)
    x = np.cumsum(rng.normal(0, vol, n))
    pos = {dates.get_indexer([pd.Timestamp(d)], method="nearest")[0]: np.log(v) for d, v in anchors.items()}
    ks = sorted(pos)
    adj = np.interp(np.arange(n), ks, [pos[k] - x[k] for k in ks])
    y = np.exp(x + adj)
    o = y * (1 + rng.normal(0, vol / 3, n))
    return pd.DataFrame({"o": o, "h": np.maximum(o, y) * (1 + vol / 2), "l": np.minimum(o, y) * (1 - vol / 2), "c": y,
                         "v": (1e9 * np.exp(rng.normal(0, 0.3, n))).astype(int)}, index=dates)


# 錨點來源：federalreserve.gov 2026-12-09 聲明（4.00–4.25%）；Advisor Perspectives 2026-12-11（10Y 4.88%、2Y 4.74%）；
# InsiderFinance 2026-12-08（10Y 5.01%、2Y 4.83%、3M 4.37%、30Y 5.38%、實質 2.88%、通膨預期 2.13%；一年前 10Y 4.17%、2Y 3.61%、
# 3M 3.73%；10Y 年內高 5.31%@10-05、低 3.97%@02-27）；BLS 2026-11 CPI 年增 3.7%。其餘為示範假設值。
ANCHORS = {
    "DGS10": {"2024-12-16": 4.40, "2025-12-08": 4.17, "2026-02-27": 3.97, "2026-10-05": 5.31, "2026-12-08": 5.01, "2026-12-10": 4.93, "2026-12-11": 4.88, "2026-12-15": 4.86},
    "DGS2": {"2024-12-16": 4.24, "2025-12-08": 3.61, "2026-03-01": 3.75, "2026-10-05": 4.95, "2026-12-08": 4.83, "2026-12-11": 4.74, "2026-12-15": 4.73},
    "DGS3MO": {"2024-12-16": 4.35, "2025-12-08": 3.73, "2026-06-01": 3.70, "2026-12-08": 4.37, "2026-12-15": 4.36},
    "DGS5": {"2024-12-16": 4.25, "2025-12-08": 3.75, "2026-10-05": 5.10, "2026-12-15": 4.80},
    "DGS30": {"2024-12-16": 4.60, "2025-12-08": 4.80, "2026-10-05": 5.62, "2026-12-08": 5.38, "2026-12-15": 5.27},
    "DFII10": {"2024-12-16": 2.10, "2025-12-08": 1.91, "2026-10-05": 3.10, "2026-12-08": 2.88, "2026-12-15": 2.80},
    "T10YIE": {"2024-12-16": 2.30, "2025-12-08": 2.26, "2026-12-08": 2.13, "2026-12-15": 2.12},
    "BAMLH0A0HYM2": {"2024-12-16": 2.9, "2025-12-08": 3.0, "2026-10-05": 3.9, "2026-12-15": 3.5},
    "MORTGAGE30US": {"2024-12-16": 6.7, "2025-12-08": 6.2, "2026-10-05": 7.4, "2026-12-15": 7.1},
    "VIXCLS": {"2024-12-16": 15, "2025-12-08": 16, "2026-10-05": 24, "2026-12-07": 27, "2026-12-15": 21.5},
    "DTWEXBGS": {"2024-12-16": 128, "2025-12-08": 121, "2026-12-15": 126},
    "SOFR": {"2024-12-16": 4.30, "2025-12-11": 3.65, "2026-10-29": 3.90, "2026-12-11": 4.13, "2026-12-15": 4.12},
    "EFFR": {"2024-12-16": 4.33, "2025-12-11": 3.64, "2026-10-29": 3.89, "2026-12-11": 4.12, "2026-12-15": 4.12},
}


def _fred() -> dict[str, pd.Series]:
    d = pd.bdate_range("2024-12-16", END)
    out = {}
    for sid, a in ANCHORS.items():
        rng = _rng(sid)
        pos = {d.get_indexer([pd.Timestamp(k)], method="nearest")[0]: v for k, v in a.items()}
        ks = sorted(pos)
        base = np.interp(np.arange(len(d)), ks, [pos[k] for k in ks])
        noise = np.convolve(rng.normal(0, 0.03 if sid not in ("VIXCLS", "DTWEXBGS") else 0.6, len(d)), np.ones(5) / 5, "same")
        y = base + noise
        for k in ks:
            y[k] = pos[k]
        out[sid] = pd.Series(y, index=d)
    # 政策利率：2025-12-11 起 3.50–3.75；2026-10-29 升至 3.75–4.00（示範假設）；2026-12-10 升至 4.00–4.25（官方）
    up = pd.Series(np.where(d >= "2026-12-10", 4.25, np.where(d >= "2026-10-29", 4.00, np.where(d >= "2025-12-11", 3.75, 4.00))), index=d)
    out["DFEDTARU"], out["DFEDTARL"] = up, up - 0.25
    out["T10Y2Y"] = out["DGS10"] - out["DGS2"]
    out["T10Y3M"] = out["DGS10"] - out["DGS3MO"]
    m = pd.date_range("2023-11-01", "2026-11-01", freq="MS")

    def idx_from_yoy(points, start):
        """依目標年增率（月）反推指數，使最後一期年增率等於錨點（11 月 CPI 3.7% 為 BLS 公布值，其餘示範）。"""
        yoy = np.interp(np.arange(len(m)), *zip(*points)) / 100
        v = list(start * (1 + yoy[0]) ** (np.arange(12) / 12))
        for i in range(12, len(m)):
            v.append(v[i - 12] * (1 + yoy[i]))
        return pd.Series(v, index=m)
    out["CPIAUCSL"] = idx_from_yoy([(0, 3.2), (24, 2.7), (30, 3.1), (36, 3.7)], 300)
    out["CPILFESL"] = idx_from_yoy([(0, 3.8), (24, 3.0), (36, 3.4)], 310)
    out["PCEPILFE"] = idx_from_yoy([(0, 3.0), (24, 2.8), (36, 3.1)], 120)
    out["UNRATE"] = pd.Series(np.interp(np.arange(len(m)), [0, 24, 30, 36], [3.9, 4.5, 4.3, 4.2]), index=m)
    out["PAYEMS"] = pd.Series(157000 + np.cumsum(np.full(len(m), 140)), index=m)
    w = pd.date_range("2024-12-18", END, freq="W-WED")
    out["WALCL"] = pd.Series(np.interp(np.arange(len(w)), [0, 50, len(w) - 1], [6.9e6, 6.55e6, 6.62e6]), index=w)
    out["WSHOMCB"] = pd.Series(np.linspace(2.25e6, 1.98e6, len(w)), index=w)
    out["RRPONTSYD"] = pd.Series(np.interp(np.arange(len(d)), [0, len(d) - 1], [200, 20]), index=d)
    out["MORTGAGE30US"] = out["MORTGAGE30US"].resample("W-THU").last()
    return out
