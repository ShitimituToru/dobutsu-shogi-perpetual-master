# シン・どうぶつしょうぎ名人

どうぶつしょうぎを、先手・後手どちらでも「どうぶつ将棋永世名人」（完全プレイのAI）と指せるブラウザアプリです。
遊ぶ: https://shitimitutoru.github.io/dobutsu-shogi-perpetual-master/

mame さんの [どうぶつしょうぎ名人](https://github.com/mame/dobutsu-shogi-master)（MIT）を改造しました。

- **先手で指す**: 元アプリと同じく、後手の永世名人には勝てません（元アプリのデータを使用）。
- **後手で指す**: 先手の永世名人は、負けている局面ではいちばん長く粘り、あなたが最善を外すと必ず咎めます。後手は最善を指し続ければ必ず勝てます。
- 駒をつかむと、動かせるマスにその手の結果（あと何手で負け／「勝N」／「分」＝引き分け）が出ます。
- 盤面反転、まった、棋譜表示つき。

## Androidアプリ

インターネットなしで動くAndroidアプリ版があります（全局面データ込み、約80MB）。

- **入れ方**: スマホで [Releases の android-latest](https://github.com/ShitimituToru/dobutsu-shogi-perpetual-master/releases/tag/android-latest) を開き、`shin-dobutsu-shogi.apk` をダウンロードしてインストール（「提供元不明のアプリ」の許可が要ります）。master に push するたびに GitHub Actions（`.github/workflows/android.yml`）が作り直します。
- 中身は `client/` のWebアプリを [Capacitor](https://capacitorjs.com/) で包んだもの（`client/android/`）。手元で作るなら Node 24 と Android SDK を用意して `cd client && npm ci && npx vite build && npx cap sync android && cd android && ./gradlew assembleRelease`。
- 署名: 何も設定しなければ、リポジトリ内の公開鍵 `client/android/app/sideload.keystore`（パスワード sideload）で署名します。誰でも同じ鍵で署名できるので、自分で入れる用です。
- Google Play に出すとき: アップロード鍵を作り、リポジトリの Secrets に `ANDROID_KEYSTORE_BASE64`（鍵ファイルを base64 にしたもの）、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD` を入れると、その鍵で署名した `.aab` が Actions の成果物にできます。

## 仕組み

1. `precomp/`（Rust）で全 246,803,167 局面を後退解析（元アプリと同じ）。
   `cargo build --release && ./target/release/1-enum > 1.txt && ./target/release/2-analyze < 1.txt > 2.txt`（4コア・15GBで約20分）
2. `x-bext < 2.txt > b3.txt`: 後手は全手、先手AIは方針どおり1手を選んで到達する先手番局面（35,646,661）を抽出。
   方針は「勝ちなら最短、負けなら最長、引分なら引分を保つ」。同じ条件の手が複数あるときは、後手の応手のうち悪手（先手勝ちになる手、負け局面では引分になる手も）の割合が最も高い手を選ぶ。3手以内に勝てる局面はブラウザで探索するので除外。
3. `x-phf < b3.txt > db.bin`: 3ハッシュの完全ハッシュ表にする。
4. db.bin を3面（値の種類・手の番号・ハッシュ補助）に分け、グレースケールPNG 7枚（計55MB）として `client/src/public/data/` に置く。ブラウザで自前デコードする。
5. `client/`: `npm ci && npx vite build`。GitHub Actions が master への push ごとに GitHub Pages へ公開する。

同じ局面（盤・持ち駒・手番）が3回現れると千日手で引き分け。

制限: 永世名人のライオンを取れる局面では、ライオンを取る手しか選べません（取らずに進んだ局面は元の全局面列挙に含まれないため）。

## クレジット
- 元アプリ: Yusuke Endoh (mame) / MIT
- 顔のアイコン: [いらすとや](https://www.irasutoya.com/)
- 駒の絵・盤のデザイン: このリポジトリで新規作成
