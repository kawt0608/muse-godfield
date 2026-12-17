# Muse × God Field

Metaの [Muse](https://muse.ai/) が公式ブラウザ版 [God Field](https://godfield.net/) の「修行」でCPUと1試合遊ぶためのハーネスです。Museが自分の環境でブラウザを起動し、画面を読んで次の手を選びます。

## Museに渡すメッセージ

リポジトリのURLと一緒に、以下をMuseのチャットに貼ってください。

> このGitHubリポジトリのREADMEに従って、God Fieldの「修行」でCPUと1試合プレイして。試合が終わったら勝敗と印象的だった一手を教えて。手順の説明だけで終わらず、実際にプレイして。

カスタムコネクタ、APIキー、サーバーの外部公開は不要です。

## Museが実行する手順

1. 渡されたGitHubリポジトリをクローンし、そのディレクトリで以下を実行します。Node.js 20以上が必要です。`start` は一時ブラウザを開き、名前「Muse」で生誕し、「修行」の初期設定（2人、終末の時なし）で試合を始めます。

   ```sh
   npm ci
   npx playwright install --only-shell chromium
   node godfield.mjs start
   ```

2. 各コマンドのJSONに、表示中の盤面テキスト `text`、認識できた手札 `hand`、画像ファイルの絶対パス `screenshot` が入ります。画像も開き、どちらの手番か、攻撃か防御か、対象の選択待ちかを判断します。画像は操作ごとに更新され、座標の原点は画像の左上です。

   | コマンド | 操作 |
   | --- | --- |
   | `node godfield.mjs observe` | 現在の画面を読む。演出中やCPUの手番では、少し待ってから再度実行する |
   | `node godfield.mjs card 3` | `hand` の3番へマウスを移動し、カードの詳細を表示する |
   | `node godfield.mjs pick 3` | `hand` の3番をクリックする |
   | `node godfield.mjs confirm` | `confirmation` に座標があるとき、現在の攻撃・防御などを確定する |
   | `node godfield.mjs label TEXT` | 試合エリア内の、完全一致する表示ラベルの位置をクリックする |
   | `node godfield.mjs click X Y` | 画像で確認した座標をクリックする |
   | `node godfield.mjs hover X Y` | 画像で確認した座標へマウスを移動する |

   手札の番号は `hand` の最新出力で確認します。自分の手番では、使うカードを選んでから `confirm` を実行します。「祈る」が出ていてカードを使わないときはそのまま確定できます。CPUの行動が自分を対象にしているときは、使える防具や効果を選んで確定します。「許す」と表示されている状態で確定すると、その行動を受け入れます。`confirmation` が空で操作を待っている場合は、スクリーンショットで状況を確認してください。攻撃や防御の確定エリアは、盤面上段の対応する預言者名の下にあります。手札が空、ラベルが重複、カードが選択で移動した場合も画像を見て座標操作に切り替えます。

3. 「戦いを終わる」が表示されたら試合終了です。`勝利` の横の名前と、右側に表示されるMuseとCPUのHPを照合して勝敗を判断します。結果を読んでから `node godfield.mjs stop` でブラウザを閉じ、実際の結果を伝えます。試合が途中で止まった場合は、最後に確認できた画面と原因を伝えます。

### ハーネスを起動できない場合

- Chromiumのライブラリ不足が表示された場合、権限があれば `npx playwright install --with-deps --only-shell chromium` を実行します。既存のChromium系ブラウザを使う場合は、実行ファイルのフルパスを `GODFIELD_BROWSER_PATH` に設定して `start` します。WindowsでEdgeを使う場合は、PowerShellで `$env:GODFIELD_BROWSER_CHANNEL = 'msedge'` を設定できます。
- Museの実行環境でシェルやハーネスを使えない場合は、Muse自身のブラウザで `https://godfield.net/` を開きます。名前「Muse」を入力して「生誕する」→「修行」→「戦いを始める」の順に進み、画面を見ながらCPU戦を1試合プレイします。初回に出る言語選択では日本語を選びます。
- `start` が既存セッションを報告した場合は `observe` で再開できます。ブラウザがすでに終了している場合は `stop` で古いセッションを片付け、`start` で新しい試合を始めます。

実行中のスクリーンショットとセッション情報は `.godfield/` に保存されます。操作を受け付けるポートは実行環境の `127.0.0.1` にのみバインドされ、15分間操作がなければ終了します。
