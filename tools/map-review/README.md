# 構成マップ見直し提案

呼吸循環スライドの構成マップ（`tools/outline-map`）に対する査読のまとめ。
地図そのものは変更せず、提案だけを集めたもの。

## 成果物

- `site/index.html` … 対話的な一覧ページ（要点・変更後の章立て案・提案174件の絞り込み・レベル分け表・略語）。`site/proposals.json` を読む2ファイル構成。
- `../../drafts/構成マップ_見直し提案.md` … 同じ内容の Markdown（全文）。

## 作り方

7つの担当範囲に分けて査読し（`src/r1_findings.json`）、根拠文献を PubMed と機械照合し（`src/pubmed_check.json`、書誌は `src/refs.json`）、別の担当が中身を再点検した（`src/verify.json`。無くても組める）。
まとめ役の文章と章立て案は `synthesis.py` にある。

```bash
python3 -I tools/map-review/build.py
```

で `site/` と `drafts/構成マップ_見直し提案.md` を作り直す。`template.html` が枠、`synthesis.py` が中身。

## 注意

- 文献の抄録本文はリポジトリに保存していない（`src/` には書誌と照合結果だけ）。
- 「機械照合」は数値が抄録に出てくるかの照合で、向きや文脈までは機械では確かめていない。各提案の「検証」ラベルが、別の担当による中身の再点検の結果。
- 医学的な判断は、必ず原著と最新の指針で確かめること。
