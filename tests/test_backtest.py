"""回測機制單元測試：次日開盤成交、停損、成本。"""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from pipeline import backtest as BT  # noqa: E402

def mk(rows):
    base = dict(ma5=10, ma20=10, ma60=9, atr=1.0, score=0, turnover20=1e9, bench_ok=True, k=50, d=50, macd=0, macd_sig=0)
    return [{**base, "date": f"2026-01-{i+1:02d}", **r} for i, r in enumerate(rows)]

def test_next_open_entry_and_stop():
    rows = mk([dict(o=10, h=10, l=10, c=10, score=50), dict(o=10, h=10, l=10, c=10, score=70),
               dict(o=11, h=11, l=11, c=11, score=70), dict(o=10, h=10, l=8.5, c=9, score=70)])
    t = BT.backtest(rows, "v2", {"threshold": 65})["trades"]
    assert t[0]["in"] == "2026-01-03" and t[0]["entry"] == 11      # 訊號隔日開盤進場
    assert t[0]["exit"] == 9 and t[0]["why"] == "停損"              # 11 - 2*ATR = 9
    assert t[0]["ret"] < 9 / 11 - 1                                 # 含成本後更差

def test_regime_filter_blocks_entry():
    rows = mk([dict(o=10, h=10, l=10, c=10, score=50), dict(o=10, h=10, l=10, c=10, score=70, bench_ok=False),
               dict(o=11, h=11, l=11, c=11, score=70)])
    assert BT.backtest(rows, "v2", {"threshold": 65})["trades"] == []

def test_liquidity_filter():
    rows = mk([dict(o=10, h=10, l=10, c=10, score=50), dict(o=10, h=10, l=10, c=10, score=70, turnover20=1e5),
               dict(o=11, h=11, l=11, c=11, score=70)])
    assert BT.backtest(rows, "v2", {"threshold": 65})["trades"] == []
