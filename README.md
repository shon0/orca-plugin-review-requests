# Review Requests（Orca プラグイン）

Orca の右サイドバーに、自分にレビュー依頼されている open な PR を一覧するパネルを出す。PR を押すと、その PR の head から worktree を作り、エージェントを起動して、そのワークスペースに移る。

## 前提

- `gh` にログインしている（`gh search prs --review-requested=@me` で取る）
- PR のリポジトリが Orca にプロジェクトとして登録されている（このマシンのもの）

## 設定（Orca の Settings → Plugins → Review Requests）

- エージェント: `claude` か `codex`
- 最初のプロンプト: `{url}` `{number}` `{title}` `{repo}` `{author}` `{branch}` を PR の値に置き換える。空なら送らない

## 動き

1. `git fetch origin +refs/pull/<番号>/head:refs/remotes/origin/pr/<番号>`（fork の PR でも取れる）
2. `origin/pr/<番号>` を base に `review-<番号>` という worktree を作り、エージェントを起動して開く

## 開発

```sh
orca plugin dev watch . --check --json   # 読み込んで、保存ごとに再読み込み
orca plugin test . --json
orca plugin validate . --json
```
