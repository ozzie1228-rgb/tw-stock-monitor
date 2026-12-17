"""確認前端 engine.js 與 Python 管線的指標、評分與回測結果一致。需先跑 `python -m pipeline.build --demo` 或正式 build。"""
import json, subprocess, sys
from pathlib import Path
import numpy as np, pandas as pd
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from pipeline import indicators as IND, backtest as BT  # noqa: E402

def load(code):
    j = json.loads((ROOT / "site/data/prices" / f"{code}.json").read_text())
    return pd.DataFrame({k: j[k] for k in "ohlcv"}, index=pd.to_datetime(j["d"]))

def test_parity(codes=("2330", "2353", "2002", "0050", "6669", "2603")):
    bj = json.loads((ROOT / "site/data/prices/_TAIEX.json").read_text())
    bench = pd.Series(bj["c"], index=pd.to_datetime(bj["d"]))
    ok = (bench > bench.rolling(60).mean())
    checked = 0
    for code in codes:
        f = ROOT / "site/data/prices" / f"{code}.json"
        if not f.exists():
            continue
        df = load(code)
        rows = BT.to_rows(IND.compute(df, bench), ok)
        js = json.loads(subprocess.check_output(["node", str(ROOT / "tests/parity.js"), str(f), str(ROOT / "site/data/prices/_TAIEX.json")]))
        py = [None if np.isnan(r["score"]) else r["score"] for r in rows]
        diff = [i for i, (a, b) in enumerate(zip(py, js["score"])) if (a is None) != (b is None) or (a is not None and abs(a - b) > 1e-6)]
        assert not diff, f"{code} 評分不一致於 {diff[:5]}"
        for name, (a, g) in {"v2": (True, True), "legacy": (False, False), "kd_low": (False, False), "breakout": (True, True), "ma_cross": (False, False)}.items():
            pt = [[t["in"], t["out"], round(t["ret"], 8)] for t in BT.backtest(rows, name, atr_exit=a, regime=g)["trades"]]
            assert len(pt) == len(js["bt"][name]), f"{code}/{name} 交易數 py={len(pt)} js={len(js['bt'][name])}"
            for x, y in zip(pt, js["bt"][name]):
                assert x[:2] == y[:2] and abs(x[2] - y[2]) < 1e-6, f"{code}/{name} {x} vs {y}"
        checked += 1
    assert checked, "找不到測試標的"
    print(f"parity OK：{checked} 檔")

if __name__ == "__main__":
    test_parity()
