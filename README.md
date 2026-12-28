# GitHub Review Requests（Orca プラグイン）

Orca の右サイドバーに、レビューする PR と自分が作った PR を一覧するパネルを出す。レビューする PR を押すと、その PR の head から worktree を作り、エージェントを起動して、そのワークスペースに移る。

![見本のデータを表示したパネル](images/screenshot.png)

見本のデータを表示したパネル。画像では「Reviews」と「My PRs」を横に並べているが、実際のパネルでは縦に並ぶ。

## 前提

- Orca 1.4.259 以降
- `gh` にログインしている（`gh api graphql` の検索で PR を取る）
- PR のリポジトリが Orca にプロジェクトとして登録されている（このマシンのもの）

## インストール

ターミナルで次の順に実行する。

1. プラグインを入れる

   ```sh
   orca plugin install shon0/orca-plugin-review-requests
   ```

   このプラグインはコードを動かすので、初回は承認が要ると言われて止まる（`approval_required`）。プラグインに与える権限と、`--approve <fingerprint>` を付けたコマンドが表示される
2. 表示された権限を確かめ、表示されたコマンドをそのまま実行する

   ```sh
   orca plugin install shon0/orca-plugin-review-requests --approve <表示された fingerprint>
   ```

3. 入ったことを確かめる。`shon0.review-requests` が `running` か `idle` になっていればよい

   ```sh
   orca plugin list
   ```

### うまくいかないとき

- `git_auth_failed` と出る: Git がリポジトリを読めていない。`gh auth status` でログインを確かめてから、`gh` の認証を Git でも使うように次のコマンドを実行し、手順 1 をやり直す

  ```sh
  gh auth setup-git
  ```

- `plugin_system_disabled` と出る: Orca のプラグインが切ってある。Settings → Plugins で「Turn on plugins」を押してから、手順 1 をやり直す

### 更新と削除

更新と削除は次のコマンドで行う。更新で新しい権限が要るときは、インストールのときと同じく `--approve` を付けたコマンドが表示される。

```sh
orca plugin update shon0.review-requests
orca plugin uninstall shon0.review-requests
```

## 使いかた

1. パネルを開く。右サイドバーの「GitHub Review Requests」を押すか、次のコマンドを実行する

   ```sh
   orca plugin open shon0.review-requests
   ```

2. Reviews の PR のカードを押す。worktree ができ、エージェントが起動する
3. 必要なら、[設定](#設定)で自動起動や最初のプロンプトを決める

プラグインを直す人は `orca plugin install` を使わずに、[開発](#開発)の手順でこのリポジトリのフォルダを読み込む。

## Reviews（レビューする PR）

### 一覧に出る PR

自分にレビュー依頼されている open な PR（`review-requested:@me`）と、自分がレビューした open な PR（`reviewed-by:@me`）を、リポジトリごとにまとめて出す。Draft と、自分が作った PR（`-author:@me`）は除く。

PR は最後に更新した時刻が新しい順に並べ、リポジトリは一番新しい PR がある順に並べる。エージェントの状態では並べ替えない（カードを押すと状態が変わるので、押したカードが動いてしまうため）。

### カードの見かた

カードには作者、最後に更新した時刻、エージェントの状態を出す。カードの左端の色とバッジで、エージェントの状態がわかる。

- 橙の `blocked`: エージェントが許可を待っている
- 青の `unread`: エージェントが終わり、まだ見ていない結果がある
- 灰色の `running`: エージェントが作業中で、worktree にコメントがない（最初のレビューの途中）
- 灰色の `見張り中`: エージェントが作業中で、worktree にコメントがある（最初のレビューを終え、PR を見張っている）

`unread` は `running` と `見張り中` より先に見る。PR を裏で見張り続けるエージェントは、結果を出したあとも作業中のままなので、まだ見ていない結果があれば `unread` を出す。`見張り中` を出すには、最初のプロンプトで、レビューが終わったら worktree にコメントを書くよう頼んでおく。再レビューの最中も `見張り中` と出る

自分がレビューした PR には、最新の判定が Approve なら緑の「Approve 済み」、そうでなければ灰色の「レビュー済み」のバッジを付ける。

エージェントが worktree にコメント（`orca worktree set --comment`）を書いていれば、カードの下にその一言を出す。たとえば「最初のプロンプト」で、レビューが終わったら指摘の件数を書くよう頼んでおくと、カードで件数がわかる。コメントがなければ何も出さない。

### カードの操作

- カードを押す: その PR の worktree を開く。worktree がなければ、作ってから開く（[worktree の作られかた](#worktree-の作られかたと片付け)）
- `#<番号>` を押す: PR をブラウザで開く
- 右上の「⋯」のメニュー
  - ブラウザで開く: PR をいつものブラウザで開く
  - ワークツリー内のブラウザで開く: PR の worktree を開き、その中の Orca のブラウザのタブで PR を開く。worktree がなければ先に作る
  - ワークツリーを消す: このプラグインが作った worktree を消す。誤って押さないように、もう一度押したときに消す。自動で消すときと同じく、`--force` は付けない。未 commit の変更がある worktree と、エージェントが作業中の worktree は消えない

### スタックになった PR

base のブランチが Draft ではない別の open な PR の head になっている PR は、スタックとしてまとめる。

- リポジトリの中に「Stacked PR - <チケット ID>」の小見出しを立てる。チケット ID は一番下の PR のタイトルから取り、なければ「#<番号>」にする
- 下の PR から順に番号を付けて並べる
- スタックの一番下の PR が一覧にない PR の上に乗っているときは、「#<番号> の次」のバッジを付ける
- Draft の PR は feature ブランチの PR とみなし、その上の PR はスタックにしない

## My PRs（自分が作った PR）

### 一覧に出る PR

自分が作った open な PR を、Draft も含めて、リポジトリごとにまとめて出す。

### カードの見かた

カードには次のバッジを出す。

- レビューの判定: 緑の「Approve 済み」、橙の「修正依頼」、灰色の「レビュー待ち」（Draft では出さない）
- 灰色のコメントの数: PR の会話とレビューのスレッドのコメントを合わせた数。自分と bot のコメントも数える。0 なら出さない
- 橙の「CI 失敗」、灰色の「CI 実行中」: 最後のコミットの CI。成功したときは出さない
- 橙の「コンフリクト」: base とコンフリクトしている
- 灰色の「Draft」: Draft の PR

修正依頼、CI の失敗、コンフリクトのどれかがあるカードは、左端を橙にして上に並べる。どれもなく Approve 済みなら、左端を緑にする。

### カードの操作

カードを押すと、PR をブラウザで開く。worktree は作らず、自動起動と自動削除の対象にもしない。

## 設定

Orca の Settings → Plugins → GitHub Review Requests で変える。

| 項目 | 内容 | 既定 |
| --- | --- | --- |
| 新しいレビュー依頼で自動起動する | 一覧を取るたびに（定期の確認、パネルを開いたとき、再読み込み）、まだセッションを作っていない PR の worktree とエージェントを起動する。対象はレビュー依頼されている PR だけで、レビュー済みで一覧に残っている PR は起動しない。画面は切り替えず、通知で知らせる。1 回に 5 件まで | オフ |
| マージされた PR の worktree を自動で消す | 詳しくは[片付け](#片付け) | オン |
| 確認する間隔（分） | 一覧を取り直す間隔。ステータスバーの件数もこの間隔で更新する。1〜120 | 5 |
| 最初のプロンプト | エージェントに最初に送るプロンプト。`{url}` `{number}` `{title}` `{repo}` `{author}` `{branch}` を PR の値に置き換える。空なら送らない | `{url} をレビューしてください。` |
| worktree を置く bot | 作った worktree を、この bot のホームの下に移す。bot の名前か id を入れる。空なら移さず、worktree はプロジェクトの下に残る。詳しくは [bot の下にまとめる](#bot-の下にまとめる) | 空 |
| 見本のデータを表示する | 本物の PR の代わりに、見本の PR（`src/sample.ts`）をパネルに出す。パネルの見た目を確かめるためのもので、見本の PR では自動起動も worktree の自動削除もしない | オフ |

## worktree の作られかたと片付け

### 作るまでの手順

1. PR のリポジトリと `origin` の URL が一致する Orca のプロジェクトを探す。URL は HTTPS でも SSH（`git@github.com:owner/repo.git` や `ssh://git@ssh.github.com:443/owner/repo.git`）でもよい。`~/.ssh/config` の Host の別名（`git@github-work:owner/repo.git` など）は、`ssh -G` で引いたホスト名が `github.com` か `ssh.github.com` なら GitHub のものとみなす
2. この PR のためにプラグインが作った worktree か、同じプロジェクトの `review-<番号>` の worktree がすでにあれば、新しく作らずにそれを開く（自動起動では何もしない）
3. `git fetch origin +refs/pull/<番号>/head:refs/remotes/origin/pr/<番号>` で PR の head を取る（fork の PR でも取れる）
4. `origin/pr/<番号>` を base に worktree を作り（名前は[次の節](#名前の決めかた)）、エージェントを起動して開く
5. 設定の「worktree を置く bot」に bot を入れてあれば、作った worktree をその bot のホームの下に移す（[bot の下にまとめる](#bot-の下にまとめる)）

### 名前の決めかた

PR のタイトルの先頭のチケット ID（`[ABC-2618] …` や `ABC-2806 …`）とリポジトリ名から付ける。

| 場合 | 名前 |
| --- | --- |
| タイトルにチケット ID がある | `<リポジトリ名>_ABC-2618` |
| タイトルにチケット ID がない | `<リポジトリ名>_<番号>` |
| 同じプロジェクトに同じ名前の worktree がもうある（同じチケットの別の PR のものなど） | `<リポジトリ名>_ABC-2618-<番号>` |

### bot の下にまとめる

レビューの worktree はプロジェクトの下に作るので、レビューが増えるとプロジェクトの一覧が埋もれる。設定の「worktree を置く bot」に Orca の bot を入れておくと、作った worktree をその bot のホームの下に移し、レビューの worktree を 1 か所にまとめられる。

入れる値は `orca bot list` の出力から写す。たとえば次のように出る。

```text
bot:CodeReview (claude)  id address: bot:1a2b3c4d-0000-0000-0000-000000000000
```

- 名前で入れるとき: `CodeReview`
- id で入れるとき: `1a2b3c4d-0000-0000-0000-000000000000`

先頭の `bot:` は付けても付けなくてもよい。名前は大文字と小文字も合わせる。id で入れておけば、あとで bot の名前を変えても移せる。

- 設定が空のとき（空白だけのときも含む）は bot を探さず、worktree をプロジェクトの下に作ったままにする。Orca でふつうに worktree を作ったときと同じ場所で、ログにも何も残さない
- 移すのは、設定を入れたあとに作る worktree だけで、作ってある worktree は移さない
- bot が見つからないときや、bot のホームが見つからないとき、移す操作が失敗したときは、worktree をプロジェクトの下に残す。わけは `orca plugin logs shon0.review-requests` で見られる

### 片付け

- ターミナルのタブ: worktree と一緒に Orca が開くタブを閉じる。最初のシェル（タブ名が worktree のフォルダ名か Terminal 1 のもの）はすぐに閉じる。セットアップのタブは、終わってもシェルが残り、終わったことを知る手段がないので、出力が 2 分止まったら、次の確認のときに閉じる。作ってから 30 分たったら閉じるのをやめる
- マージされた PR の worktree: 設定の「マージされた PR の worktree を自動で消す」がオンなら、このプラグインが作った（または開いた）worktree を、PR がマージされたときに `orca worktree rm` で消す。マージを確かめるのは、定期の確認のときと、パネルの再読み込みボタン（失敗したときの「再試行」も同じ）を押したときで、パネルを開いただけでは確かめない。プラグイン本体を読み込み直したときは、起動直後に定期の確認が 1 回走る。PR を見張り続けるエージェントがいれば、見張りが終わったあとの確認で消える。Approve しただけでは消さない。`--force` は付けないので、未 commit の変更がある worktree は消えない。エージェントが作業中の worktree も飛ばす。ブランチは残る。消せなかったときは、その worktree のセッションにメッセージを送り、エージェントがチャットで知らせる。知らせるのは PR ごとに 1 回
- 一度セッションを作った PR は記録し、自動起動では二度と起動しない。再レビューを依頼されても起動しない

## 開発

```sh
orca plugin dev watch . --check --json   # 読み込んで、保存ごとに再読み込み
orca plugin test . --json
orca plugin validate . --json
npm ci && npm run typecheck               # 型検査（Orca の型を .orca/types に書き出してから tsc）
```

パネルは Orca の components ではなく、自前の HTML（`panel/index.html` と `panel/panel.css`）で描く。色は Orca のテーマの変数から取るので、テーマとライト・ダークの切り替えに合わせて変わる。コードは 3 つに分けてある。

- `src/ui/view.ts`: 状態から HTML の文字列を作る
- `src/ui/state.ts`: クリックで状態がどう変わり、どの処理を呼ぶかを決める
- `src/ui/main.ts`: DOM と Orca につなぐ

`view.ts` と `state.ts` は純粋な関数なので、ブラウザなしでテストできる（`src/ui/*.test.ts`）。

Orca の画面で確かめるときは、設定の「見本のデータを表示する」をオンにする。見本にはエージェントの状態ごとの PR、スタック、レビュー済みの PR が入っている。パネルの PNG は次のコマンドで撮れる。`dev watch` で読み込んだプラグインのキーは `local.review-requests` になる。HTML のパネルでは `--scenario` と `--act` は使えない。

```sh
orca plugin shot local.review-requests --panel review-requests --out /tmp/panel.png --json
```
