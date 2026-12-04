#!/bin/sh
# Stop hook: 返答を終える前にテスト、型検査、manifest の検証を走らせ、失敗したら exit 2 で続けさせる
input=$(cat)
# 失敗で続けさせた直後の Stop では止める（直せないときに回り続けないように）
case "$input" in *'"stop_hook_active":true'*|*'"stop_hook_active": true'*) exit 0 ;; esac
cd "$CLAUDE_PROJECT_DIR" || exit 0
if ! out=$(orca plugin test . 2>&1); then
  { echo 'orca plugin test が失敗しました。直してください。'; printf '%s\n' "$out" | tail -40; } >&2
  exit 2
fi
if ! out=$(npm run --silent typecheck 2>&1); then
  { echo '型検査（npm run typecheck）が失敗しました。直してください。node_modules がなければ npm install を実行してください。'; printf '%s\n' "$out" | tail -40; } >&2
  exit 2
fi
if ! out=$(orca plugin validate . --json 2>&1); then
  { echo 'orca plugin validate が失敗しました。直してください。'; printf '%s\n' "$out" | tail -40; } >&2
  exit 2
fi
exit 0
