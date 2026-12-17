#!/bin/zsh
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
echo '學生 http://127.0.0.1:5416/peer-review/#key=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
echo '教師 http://127.0.0.1:5416/grading/#key=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
echo '演練期間保留本視窗，按 Control+C 停止。'
exec node tools/preview.cjs
