"""資料來源（皆為免費公開來源，於 GitHub Actions 執行）。

- 證交所 / 櫃買中心 OpenAPI：上市櫃公司基本資料（產業別）、本益比/殖利率/淨值比、三大法人
- Yahoo Finance（yfinance）：個股與指數日 K、美股/匯率/VIX
- FRED（fredgraph.csv，免金鑰）：美債殖利率、聯邦基金利率、通膨、就業、信用利差、Fed 資產負債表
"""
from __future__ import annotations

import io
import json
import time
from datetime import datetime, timedelta

import pandas as pd
import requests

UA = {"User-Agent": "Mozilla/5.0 (tw-market-monitor; +https://github.com)"}

INDUSTRY = {
    "01": "水泥工業", "02": "食品工業", "03": "塑膠工業", "04": "紡織纖維", "05": "電機機械",
    "06": "電器電纜", "08": "玻璃陶瓷", "09": "造紙工業", "10": "鋼鐵工業", "11": "橡膠工業",
    "12": "汽車工業", "14": "建材營造", "15": "航運業", "16": "觀光餐旅", "17": "金融保險",
    "18": "貿易百貨", "19": "綜合", "20": "其他", "21": "化學工業", "22": "生技醫療",
    "23": "油電燃氣", "24": "半導體", "25": "電腦及週邊", "26": "光電業", "27": "通信網路",
    "28": "電子零組件", "29": "電子通路", "30": "資訊服務", "31": "其他電子", "32": "文化創意",
    "33": "農業科技", "34": "電子商務", "35": "綠能環保", "36": "數位雲端", "37": "運動休閒",
    "38": "居家生活", "80": "管理股票", "91": "存託憑證",
}

FRED_SERIES = {
    "DFEDTARU": "聯邦基金利率上限", "DFEDTARL": "聯邦基金利率下限", "EFFR": "有效聯邦基金利率",
    "SOFR": "SOFR", "DGS3MO": "3 個月美債", "DGS2": "2 年期美債", "DGS5": "5 年期美債",
    "DGS10": "10 年期美債", "DGS30": "30 年期美債", "T10Y2Y": "10Y-2Y 利差", "T10Y3M": "10Y-3M 利差",
    "DFII10": "10 年實質利率", "T10YIE": "10 年通膨預期", "BAMLH0A0HYM2": "高收益債利差",
    "MORTGAGE30US": "30 年房貸利率", "WSHOMCB": "Fed 持有 MBS", "WALCL": "Fed 資產負債表", "RRPONTSYD": "逆回購餘額",
    "CPIAUCSL": "CPI", "CPILFESL": "核心 CPI", "PCEPILFE": "核心 PCE", "UNRATE": "失業率",
    "PAYEMS": "非農就業", "DTWEXBGS": "美元指數(廣義)", "VIXCLS": "VIX",
}

MARKET_TICKERS = {
    "^TWII": "加權指數", "^TWOII": "櫃買指數", "^SOX": "費城半導體", "^GSPC": "S&P 500",
    "^IXIC": "那斯達克", "TWD=X": "美元/台幣", "^VIX": "VIX", "2330.TW": "台積電",
    "TLT": "美長債 ETF TLT", "VNQ": "美國 REITs VNQ",
    "^N225": "日經 225", "^KS11": "韓國 KOSPI", "^HSI": "恒生指數", "000001.SS": "上證指數", "^GDAXI": "德國 DAX",
    "NQ=F": "那斯達克期貨", "ES=F": "S&P 期貨", "CL=F": "WTI 原油", "GC=F": "黃金", "HG=F": "銅",
    "DX-Y.NYB": "美元指數", "JPY=X": "美元/日圓", "TSM": "台積電 ADR", "^TNX": "美 10 年債殖利率",
}


def _get(url: str, **kw):
    for i in range(3):
        try:
            r = requests.get(url, headers=UA, timeout=30, **kw)
            r.raise_for_status()
            return r
        except Exception as e:  # noqa: BLE001
            if i == 2:
                print(f"[warn] {url}: {e}")
                return None
            time.sleep(2 * (i + 1))


def universe() -> pd.DataFrame:
    """上市 + 上櫃公司清單與產業別。失敗時回退 config/universe_seed.json（僅上市、無產業）。"""
    rows = []
    r = _get("https://openapi.twse.com.tw/v1/opendata/t187ap03_L")
    if r is not None:
        for x in r.json():
            rows.append({"code": x.get("公司代號", "").strip(), "name": x.get("公司簡稱", "").strip(),
                         "ind": INDUSTRY.get(str(x.get("產業別", "")).zfill(2), "其他"), "mkt": "TW"})
    r = _get("https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O")
    if r is not None:
        for x in r.json():
            code = (x.get("SecuritiesCompanyCode") or x.get("公司代號") or "").strip()
            rows.append({"code": code, "name": (x.get("CompanyAbbreviation") or x.get("公司簡稱") or "").strip(),
                         "ind": INDUSTRY.get(str(x.get("SecuritiesIndustryCode") or x.get("產業別") or "").zfill(2), "其他"),
                         "mkt": "TWO"})
    df = pd.DataFrame(rows)
    if df.empty:
        seed = json.load(open("config/universe_seed.json", encoding="utf-8"))
        df = pd.DataFrame(seed).assign(ind="未分類", mkt="TW")
    return df[df.code.str.len() == 4].drop_duplicates("code")


def valuation() -> pd.DataFrame:
    """本益比、殖利率、股價淨值比（上市 + 上櫃）。"""
    out = []
    r = _get("https://openapi.twse.com.tw/v1/exchangeReport/BWIBBU_ALL")
    if r is not None:
        for x in r.json():
            out.append({"code": x.get("Code"), "pe": _num(x.get("PEratio")), "dy": _num(x.get("DividendYield")),
                        "pb": _num(x.get("PBratio"))})
    r = _get("https://www.tpex.org.tw/openapi/v1/tpex_mainboard_peratio_analysis")
    if r is not None:
        for x in r.json():
            out.append({"code": x.get("SecuritiesCompanyCode"), "pe": _num(x.get("PriceEarningRatio")),
                        "dy": _num(x.get("YieldRatio")), "pb": _num(x.get("PriceBookRatio"))})
    return pd.DataFrame(out).drop_duplicates("code") if out else pd.DataFrame(columns=["code", "pe", "dy", "pb"])


def institutional(days: int = 5) -> pd.DataFrame:
    """近 N 個交易日上市三大法人買賣超（股數）。"""
    frames, d, got = [], datetime.now(), 0
    for _ in range(days * 3):
        if got >= days:
            break
        ds = d.strftime("%Y%m%d"); d -= timedelta(days=1)
        r = _get(f"https://www.twse.com.tw/rwd/zh/fund/T86?date={ds}&selectType=ALLBUT0999&response=json")
        if r is None:
            continue
        j = r.json()
        if j.get("stat") != "OK" or not j.get("data"):
            continue
        f = j["fields"]
        ic, iforeign, itrust, itotal = f.index("證券代號"), 4, 10, len(f) - 1
        for row in j["data"]:
            frames.append({"code": row[ic].strip(), "date": ds, "foreign": _num(row[iforeign]),
                           "trust": _num(row[itrust]), "total": _num(row[itotal])})
        got += 1
        time.sleep(1.5)  # 證交所有頻率限制
    if not frames:
        return pd.DataFrame(columns=["code", "foreign5", "trust5", "total5"])
    df = pd.DataFrame(frames)
    g = df.groupby("code")[["foreign", "trust", "total"]].sum()
    g.columns = ["foreign5", "trust5", "total5"]
    return g.reset_index()


def prices(symbols: list[str], period: str = "2y") -> dict[str, pd.DataFrame]:
    import yfinance as yf
    out: dict[str, pd.DataFrame] = {}
    for i in range(0, len(symbols), 80):
        chunk = symbols[i:i + 80]
        try:
            raw = yf.download(chunk, period=period, interval="1d", group_by="ticker", auto_adjust=False,
                              progress=False, threads=True)
        except Exception as e:  # noqa: BLE001
            print("[warn] yfinance", e); continue
        for s in chunk:
            try:
                lv0 = raw.columns.get_level_values(0) if isinstance(raw.columns, pd.MultiIndex) else []
                d = raw[s] if s in lv0 else raw
                d = d.rename(columns={"Open": "o", "High": "h", "Low": "l", "Close": "c", "Volume": "v"})[["o", "h", "l", "c", "v"]]
                d = d.dropna(subset=["c"])
                d = d[d["v"] > 0] if not s.startswith("^") and "=" not in s else d
                if len(d) > 60:
                    d.index = pd.to_datetime(d.index).tz_localize(None)
                    out[s] = d
            except Exception:  # noqa: BLE001
                pass
        time.sleep(1)
    return out


def fred(series: list[str], start: str = "2018-01-01") -> dict[str, pd.Series]:
    out = {}
    for sid in series:
        r = _get(f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={sid}&cosd={start}")
        if r is None:
            continue
        df = pd.read_csv(io.StringIO(r.text))
        df.columns = ["date", "v"]
        df["v"] = pd.to_numeric(df["v"], errors="coerce")
        s = df.dropna().set_index("date")["v"]
        s.index = pd.to_datetime(s.index)
        out[sid] = s
    return out


def _num(x):
    try:
        return float(str(x).replace(",", "").strip())
    except Exception:  # noqa: BLE001
        return None


# ------------------------------------------------------------------ 擴充資料
def _pick(row: dict, *keys):
    """以子字串比對欄位名稱（證交所/櫃買 OpenAPI 欄位命名不一致，中英文皆可能）。"""
    for k in keys:
        for kk, v in row.items():
            if k.lower() in str(kk).lower():
                return v
    return None


def _roc(d) -> str | None:
    """民國/西元日期字串 -> YYYY-MM-DD。"""
    if d is None:
        return None
    t = "".join(ch for ch in str(d) if ch.isdigit())
    if len(t) == 7:
        return f"{int(t[:3]) + 1911}-{t[3:5]}-{t[5:]}"
    if len(t) == 8:
        return f"{t[:4]}-{t[4:6]}-{t[6:]}"
    return None


def revenue() -> pd.DataFrame:
    """上市櫃最新月營收：月增、年增、累計年增。"""
    out = []
    for url in ("https://openapi.twse.com.tw/v1/opendata/t187ap05_L",
                "https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap05_O"):
        r = _get(url)
        if r is None:
            continue
        for x in r.json():
            code = str(_pick(x, "公司代號", "CompanyCode") or "").strip()
            if not code:
                continue
            ym = str(_pick(x, "資料年月", "DataYearMonth", "YearMonth") or "")
            out.append({"code": code, "rev_month": ym,
                        "rev": _num(_pick(x, "營業收入-當月營收", "當月營收", "MonthlyRevenue", "Revenue")),
                        "rev_mom": _num(_pick(x, "上月比較增減", "MoM", "LastMonth")),
                        "rev_yoy": _num(_pick(x, "去年同月增減", "YoY", "SamePeriodLastYear")),
                        "rev_cum_yoy": _num(_pick(x, "前期比較增減", "AccumulatedRevenue", "Cumulative"))})
    df = pd.DataFrame(out)
    return df.drop_duplicates("code") if len(df) else pd.DataFrame(columns=["code", "rev_yoy", "rev_mom", "rev_cum_yoy", "rev_month", "rev"])


def dividends() -> list[dict]:
    """證交所除權除息預告表。"""
    r = _get("https://openapi.twse.com.tw/v1/exchangeReport/TWT48U_ALL")
    if r is None:
        return []
    out = []
    for x in r.json():
        out.append({"date": _roc(_pick(x, "除權除息日期", "Date")), "code": str(_pick(x, "股票代號", "Code") or "").strip(),
                    "name": _pick(x, "名稱", "Name"), "type": _pick(x, "除權息", "Exdividend", "Type"),
                    "cash": _num(_pick(x, "現金股利", "CashDividend")), "stock": _num(_pick(x, "無償配股", "StockDividend"))})
    return [o for o in out if o["date"] and o["code"]]


def _twse_days(n: int):
    d = datetime.now()
    for _ in range(n * 2 + 10):
        if d.weekday() < 5:
            yield d.strftime("%Y%m%d")
        d -= timedelta(days=1)


def market_flows(days: int = 20) -> list[dict]:
    """三大法人買賣金額統計（BFI82U），單位：元。"""
    out = []
    for ds in _twse_days(days):
        if len(out) >= days:
            break
        r = _get(f"https://www.twse.com.tw/rwd/zh/fund/BFI82U?type=day&dayDate={ds}&response=json")
        time.sleep(1.2)
        if r is None:
            continue
        j = r.json()
        if j.get("stat") != "OK" or not j.get("data"):
            continue
        row = {"date": f"{ds[:4]}-{ds[4:6]}-{ds[6:]}", "foreign": 0.0, "trust": 0.0, "dealer": 0.0, "total": 0.0}
        for name, buy, sell, net in (x[:4] for x in j["data"]):
            v = _num(net) or 0.0
            if "外資" in name:
                row["foreign"] += v
            elif "投信" in name:
                row["trust"] += v
            elif "自營" in name:
                row["dealer"] += v
            elif "合計" in name:
                row["total"] = v
        out.append(row)
    return sorted(out, key=lambda r: r["date"])


def margin(days: int = 20) -> list[dict]:
    """融資餘額（仟元）與融券餘額（張）。"""
    out = []
    for ds in _twse_days(days):
        if len(out) >= days:
            break
        r = _get(f"https://www.twse.com.tw/rwd/zh/marginTrading/MI_MARGN?date={ds}&selectType=MS&response=json")
        time.sleep(1.2)
        if r is None:
            continue
        j = r.json()
        tables = j.get("tables") or [{"fields": j.get("fields", []), "data": j.get("data", [])}]
        rec = {"date": f"{ds[:4]}-{ds[4:6]}-{ds[6:]}"}
        for t in tables:
            f = t.get("fields") or []
            idx = next((i for i, n in enumerate(f) if "今日餘額" in str(n)), None)
            for row in t.get("data") or []:
                if idx is None:
                    continue
                if "融資金額" in str(row[0]):
                    rec["margin_amt"] = _num(row[idx])
                elif "融券" in str(row[0]) and "交易單位" in str(row[0]):
                    rec["short_units"] = _num(row[idx])
                elif "融資" in str(row[0]) and "交易單位" in str(row[0]):
                    rec["margin_units"] = _num(row[idx])
        if "margin_amt" in rec:
            out.append(rec)
    return sorted(out, key=lambda r: r["date"])


def taifex_foreign_oi() -> dict | None:
    """期交所：外資臺股期貨多空淨額未平倉口數（僅最新一日，歷史由 state/ 累積）。"""
    r = _get("https://openapi.taifex.com.tw/v1/MarketDataOfMajorInstitutionalTradersDetailsOfFuturesContractsBytheDate")
    if r is None:
        raise RuntimeError("期交所 OpenAPI 無回應")
    rows = r.json()
    for x in rows:
        vals = " ".join(str(v) for v in x.values())
        name = str(_pick(x, "商品名稱", "ContractName", "Contract") or vals)
        who = str(_pick(x, "身份別", "Item", "Identity", "Institutional") or vals)
        if ("臺股期貨" in name or "台股期貨" in name or name.strip().upper() in ("TX", "TXF")) and ("外資" in who or "Foreign" in who):
            net = _num(_pick(x, "多空淨額未平倉口數", "未平倉口數多空淨額", "NetOpenInterest", "OpenInterest(Net)", "OINet"))
            if net is None:  # 以多方減空方未平倉口數推算
                lo = _num(_pick(x, "多方未平倉口數", "LongOpenInterest"))
                sh = _num(_pick(x, "空方未平倉口數", "ShortOpenInterest"))
                net = lo - sh if lo is not None and sh is not None else None
            if net is not None:
                return {"date": _roc(_pick(x, "日期", "Date")), "net_oi": net}
    sample = rows[0] if rows else {}
    raise RuntimeError(f"找不到外資臺股期貨列；共 {len(rows)} 列，欄位：{list(sample.keys())[:14]}；首列：{str(sample)[:220]}")


def put_call() -> list[dict]:
    r = _get("https://openapi.taifex.com.tw/v1/PutCallRatio")
    if r is None:
        return []
    out = []
    for x in r.json():
        out.append({"date": _roc(_pick(x, "日期", "Date")),
                    "pc_oi": _num(_pick(x, "未平倉量比率", "OpenInterestRatio", "PutCallOIRatio")),
                    "pc_vol": _num(_pick(x, "成交量比率", "VolumeRatio", "PutCallVolumeRatio"))})
    return sorted([o for o in out if o["date"]], key=lambda o: o["date"])


# ------------------------------------------------------------ 官方收盤行情（覆蓋 Yahoo，確保收盤價與漲跌正確）
def _f2(x):
    v = _num(x)
    return v if v is not None and v > 0 else None


def _twse_day(ds: str) -> tuple[dict, float | None]:
    """證交所 MI_INDEX：回傳 ({代號: (開,高,低,收,量)}, 加權指數收盤)。支援 tables 新格式與 fieldsN/dataN 舊格式。"""
    r = _get(f"https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date={ds}&type=ALLBUT0999&response=json")
    if r is None:
        return {}, None
    j = r.json()
    if j.get("stat") != "OK":
        return {}, None
    tables = list(j.get("tables") or [])
    for k in list(j.keys()):
        if k.startswith("fields") and k[6:].isdigit():
            tables.append({"fields": j[k], "data": j.get("data" + k[6:], [])})
    quotes, taiex = {}, None
    for t in tables:
        f = [str(x) for x in (t.get("fields") or [])]
        data = t.get("data") or []
        if "證券代號" in f and "收盤價" in f:
            ic, io, ih, il, ix, iv = (f.index(n) for n in ("證券代號", "開盤價", "最高價", "最低價", "收盤價", "成交股數"))
            for row in data:
                c = _f2(row[ix])
                if c is None:
                    continue
                quotes[str(row[ic]).strip()] = (_f2(row[io]) or c, _f2(row[ih]) or c, _f2(row[il]) or c, c, _num(row[iv]) or 0)
        elif "收盤指數" in f:
            ii, ix = f.index("指數") if "指數" in f else 0, f.index("收盤指數")
            for row in data:
                if "發行量加權股價指數" in str(row[ii]):
                    taiex = _f2(row[ix])
    return quotes, taiex


def _tpex_latest() -> tuple[str | None, dict]:
    r = _get("https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes")
    if r is None:
        return None, {}
    out, day = {}, None
    for x in r.json():
        code = str(_pick(x, "SecuritiesCompanyCode", "代號") or "").strip()
        c = _f2(_pick(x, "Close", "收盤"))
        if not code or c is None:
            continue
        day = day or _roc(_pick(x, "Date", "日期"))
        out[code] = (_f2(_pick(x, "Open", "開盤")) or c, _f2(_pick(x, "High", "最高")) or c, _f2(_pick(x, "Low", "最低")) or c, c,
                     _num(_pick(x, "TradingShares", "TradeVolume", "成交股數")) or 0)
    return day, out


def official_eod(days: int = 5) -> dict:
    """近 N 個交易日的上市官方收盤行情＋最新一日上櫃收盤行情。"""
    by_date, taiex = {}, {}
    for ds in _twse_days(days):
        if len(by_date) >= days:
            break
        q, ti = _twse_day(ds)
        time.sleep(1.5)
        if q:
            d = f"{ds[:4]}-{ds[4:6]}-{ds[6:]}"
            by_date[d] = q
            if ti:
                taiex[d] = ti
    tday, tq = _tpex_latest()
    if tday and tq:
        by_date.setdefault(tday, {}).update(tq)
    return {"quotes": by_date, "taiex": taiex} if by_date else {}
