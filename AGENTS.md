# AGENTS.md

仕様、開発のコマンド、コードの分け方は README.md にある。作業を始める前に読む。

## 変更と一緒に直すもの

- README.md: 仕様は README.md に書く。挙動や設定を変えたら、同じコミットで README.md も直す
- `orca-plugin.json` の設定の `description`: 設定の挙動を変えたら、README.md の「設定」と食い違わないように直す
- テスト: 変えたロジックのテストを `src/**/*.test.ts` に足すか直す。Orca の API は `orca/testing` の `mockHost` と `mountWorker` で差し替えられる（`worker.test.ts` に例がある）。`gh` と `git` は `execFile` で直に呼んでいて差し替えられないので、その結果から判断するロジックを純粋な関数に切り出してテストする
- `src/sample.ts`: パネルに出すものを変えたら、見本の PR でも見えるようにする

## 確かめ方

- `.claude/settings.json` の Stop hook が返答を終える前に `orca plugin test .`、`npm run typecheck`、`orca plugin validate .` を走らせる。失敗したら出力を読んで直す
- パネルの見た目を変えたら、README.md の「開発」にある `orca plugin shot` で PNG を撮って見る
- `@types/node` の major は `worker.ts` が動く Orca に組み込みの Node に合わせる。その Node のバージョンは `ELECTRON_RUN_AS_NODE=1 /Applications/Orca.app/Contents/MacOS/Orca -v` で出る
- `node_modules` があると、`orca plugin inspect .` とフォルダからの `orca plugin install` は `node_modules/.bin` のシンボリックリンクで落ちる。開発用の読み込み（`orca plugin dev`）と Git からのインストールは `node_modules` を含めないので落ちない
