"""每日推播（選用）：設定 Secrets 後於 Actions 執行。

- Telegram：TELEGRAM_BOT_TOKEN、TELEGRAM_CHAT_ID
- Discord：DISCORD_WEBHOOK_URL
- SITE_URL（選用）：訊息末附網站連結
"""
from __future__ import annotations

import json
import os
from pathlib import Path

import requests

DATA = Path(__file__).resolve().parents[1] / "site" / "data"


def compose() -> str:
    a = json.loads((DATA / "analyst.json").read_text(encoding="utf-8"))
    al = json.loads((DATA / "alerts.json").read_text(encoding="utf-8")) if (DATA / "alerts.json").exists() else []
    rg = a["regime"]
    L = [f"📊 台股策略觀測台 {a['date']}", f"大盤：{rg['label']}（{rg['score']:+d}），建議持股 {rg['exposure']}", ""]
    if a["picks"]["bull"]:
        L.append("▲ 利多觀察：" + "、".join(f"{b['name']}{b['code']}({b['grade']})" for b in a["picks"]["bull"][:6]))
    if a["picks"]["bear"]:
        L.append("▼ 利空警示：" + "、".join(f"{b['name']}{b['code']}" for b in a["picks"]["bear"][:6]))
    hi = [x for x in al if x["level"] in ("high", "med")][:8]
    if hi:
        L += ["", "⚠ 追蹤／持股警示："] + [f"• {x['text']}" for x in hi]
    if os.environ.get("SITE_URL"):
        L += ["", os.environ["SITE_URL"]]
    L.append("（量化規則產出，非投資建議）")
    return "\n".join(L)


def main():
    msg = compose()
    sent = False
    tok, chat = os.environ.get("TELEGRAM_BOT_TOKEN"), os.environ.get("TELEGRAM_CHAT_ID")
    if tok and chat:
        r = requests.post(f"https://api.telegram.org/bot{tok}/sendMessage", json={"chat_id": chat, "text": msg}, timeout=30)
        print("telegram", r.status_code); sent = True
    hook = os.environ.get("DISCORD_WEBHOOK_URL")
    if hook:
        r = requests.post(hook, json={"content": msg[:1900]}, timeout=30)
        print("discord", r.status_code); sent = True
    if not sent:
        print("[notify] 未設定推播 Secrets，略過。訊息預覽：\n" + msg)


if __name__ == "__main__":
    main()
