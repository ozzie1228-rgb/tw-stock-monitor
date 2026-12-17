"""官方收盤行情解析與覆蓋測試（不連網）。"""
import sys
from pathlib import Path
from unittest import mock
import pandas as pd
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from pipeline import sources as SRC, build  # noqa: E402

NEW = {"stat": "OK", "tables": [
    {"title": "價格指數(臺灣證券交易所)", "fields": ["指數", "收盤指數", "漲跌(+/-)", "漲跌點數", "漲跌百分比(%)", "特殊處理註記"],
     "data": [["寶島股價指數", "40,000.00", "+", "1", "0.1", ""], ["發行量加權股價指數", "37,512.34", "+", "1", "0.1", ""]]},
    {"title": "每日收盤行情(全部(不含權證、牛熊證))", "fields": ["證券代號", "證券名稱", "成交股數", "成交筆數", "成交金額", "開盤價", "最高價", "最低價", "收盤價", "漲跌(+/-)", "漲跌價差"],
     "data": [["2330", "台積電", "34,041,689", "1", "1", "2,080.00", "2,105.00", "2,060.00", "2,090.00", "+", "70.00"],
              ["9999", "停牌", "0", "0", "0", "--", "--", "--", "--", " ", "0.00"]]}]}
OLD = {"stat": "OK", "fields1": ["指數", "收盤指數"], "data1": [["發行量加權股價指數", "37,000.00"]],
       "fields9": ["證券代號", "證券名稱", "成交股數", "成交筆數", "成交金額", "開盤價", "最高價", "最低價", "收盤價"],
       "data9": [["0050", "元大台灣50", "1,000", "1", "1", "88.00", "90.00", "87.50", "89.10"]]}

def fake(j):
    m = mock.Mock(); m.json.return_value = j; return m

def test_parse_new_and_old():
    with mock.patch.object(SRC, "_get", return_value=fake(NEW)):
        q, t = SRC._twse_day("20261217")
    assert q["2330"] == (2080.0, 2105.0, 2060.0, 2090.0, 34041689.0) and "9999" not in q and t == 37512.34
    with mock.patch.object(SRC, "_get", return_value=fake(OLD)):
        q, t = SRC._twse_day("20261217")
    assert q["0050"][3] == 89.1 and t == 37000.0

def test_overlay_fills_missing_and_replaces_intraday():
    idx = pd.to_datetime(["2026-12-15", "2026-12-17"])  # 缺 12/16，12/17 為盤中值
    df = pd.DataFrame({"o": [86.0, 88.0], "h": [86.0, 90.0], "l": [84.6, 87.0], "c": [85.0, 89.7], "v": [1, 1]}, index=idx)
    tw = pd.DataFrame({"o": [1.0], "h": [1.0], "l": [1.0], "c": [38228.0], "v": [0]}, index=pd.to_datetime(["2026-12-17"]))
    data = {"prices": {"0050": df}, "market": {"^TWII": tw},
            "official": {"quotes": {"2026-12-16": {"0050": (84.1, 86.5, 82.05, 86.5, 2)}, "2026-12-17": {"0050": (88.0, 90.0, 87.5, 89.1, 3)}},
                         "taiex": {"2026-12-17": 37512.34}}}
    info = build.apply_official(data)
    out = data["prices"]["0050"]
    assert list(out.c) == [85.0, 86.5, 89.1] and info["added"] == 1 and info["replaced"] == 1
    assert out.c.iloc[-1] / out.c.iloc[-2] - 1 == 89.1 / 86.5 - 1
    assert data["market"]["^TWII"].c.iloc[-1] == 37512.34
