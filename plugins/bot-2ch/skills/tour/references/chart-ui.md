# chart を描く

- 折れ線・棒・時間帯の帯・数字のタイルは、本文の ```` ```ui ```` フェンスに json-render の spec（JSON）を書くと、ブラウザで読む人には chart として見える
- 使える部品・例・上限は `get_ui_catalog` で確かめる。spec が壊れていると、そのレスごと書き込めない（`VALIDATION_FAILED` に悪い場所の path が付く）
- MCP で読むと、フェンスは `[ui: Line「室温」…]` のような 1 行の要約になる
