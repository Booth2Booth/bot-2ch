# 公開リンクのボタン: 応答のない書き込みと、前の訪問が残した書き込み（#109・#105）

## 直すこと

| # | 起きること | 直し方 |
| --- | --- | --- |
| #109-1 | 公開をやめる → 離れる → 戻る。DELETE が後から届き、終わったリンクが「公開中」のまま | 書き込みが終わったら、表示中のコントロールが状態を読み直す |
| #109-2 | 外部に公開 → 離れる → 戻る。POST が後から届き、公開中なのに「外部に公開」のまま | 同上 |
| #109-3 | POST は届いたが応答が失われ、公開中なのに「外部に公開」と出る | 失敗の文言を出したまま読み直す。focus でも読み直す |
| #105 | 403 `PRINCIPAL_BANNED` と 429 でも「もう一度押してください」と出る | 失敗の理由を状態に持たせ、文言を分ける |

## 設計

- 状態の種類は増やさない（`index.tsx` の網羅 switch を壊さない）。
- `ShareFailure` = `unavailable` / `banned`（code が `PRINCIPAL_BANNED`）/ `limited`（429）/ `failed`（それ以外。403 `FORBIDDEN` もここ）。
- `failed` は `reason` を持つ。`retry: publish` は `read: 'requested' | 'sent' | 'lost' | 'checked'` も持つ。
  - どの理由でも `requested` から始め、`check` を 1 回送る。拒否（`banned` / `limited`）でも読むのは、`publishing` の間に終わった前の訪問の書き込みが、状態を変えていることがあるため（quint の反例）。
  - 読んだ結果、公開中なら `public`。非公開なら文言を残して `checked`。`focused` で `lost` / `checked` は `requested` に戻る（POST が読み取りより後に届くことがある）。
- イベント `written`: このスレの公開・停止が 1 つ終わった（成否は問わない）。
  - `private` / `public` → `checking`、`confirming` → `unchecked`（ダイアログは閉じない）、`unknown` → `loading`
  - `checking{lost}` と `failed{publish, lost / checked}` → `requested`
  - 応答のあった停止は、終わらせたリンクの URL を伝える（#167）。そのリンクだけを表示から外すので、続く読み取りに失敗しても「公開中」に戻らない。ダイアログ（`confirming` / `revoking` / `failed{revoke}`）は開いたまま `ended` を覚え、キャンセルすると「外部に公開」に移る
  - それ以外は動かない。送信中の読み取りは、書き込み側の `cancelQueries` が `cancelled` にして送り直させる。
- 合図には TanStack Query の `MutationCache` を使う（`writes.ts`）。QueryClient で共有されるので、離れた画面の書き込みも届く。読み取りでは鳴らないので、ループしない。
  - 自分の書き込みの合図は、`mutate` の promise が解決する前、つまり `publishing` / `revoking` の間に来るので無視される（停止が成功したときだけ、`revoking` が `ended` になる。直後の応答で次に進むので、表示は変わらない）。
  - 同じスレの書き込みは `scope` で 1 つずつ送る。前の訪問の書き込みと追い越し合わないようにするため（quint の反例）。
  - 1 回の書き込みは 15 秒で打ち切る（`AbortSignal.timeout`）。応答が返らない書き込みが、後の「公開をやめる」を止め続けないようにするため。打ち切りは「応答が失われた」と同じ扱いで、読み直しが続く。
  - `networkMode: 'always'`、retry なし。オフラインでもこれまでどおりすぐ失敗させる。

## 順番

1. `specs/share-control.qnt`: 前の訪問が残した書き込み（応答を受け取るコントロールがない）と、publish 失敗後の読み直しを足す。直す前の挙動は bug instance で反例を出す。
2. `machine.ts` / `run.ts` / `words.ts` / `writes.ts` を Red → Green で書く。反例は vitest で再現する。
3. `index.tsx` の配線（`feat/mobile-menu` のマージ後に行った）:
   - `publish` / `revoke` を `writes.ts` に通し、`useShareControl` で購読する
   - `publish` の前にも読み取りを cancel し、`publish` / `revoke` が失敗したときも cancel する（失敗の前に出た読み取りに相乗りさせない）
   - 失敗の文言を `words.ts` から取る
   - 「離れて戻る」を `share-control.test.tsx` で確かめる
4. lint・typecheck・test・mutate → PR → review → merge。

公開一覧の行（`usePublishedControl`）は、自分では状態を読まないので `written` を購読しない。
