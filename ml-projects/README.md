# Applied machine learning experiments

The portfolio replays results from these AI-assisted Python experiments. Both scripts fetch checksummed inputs and regenerate the JSON that the Astro pages consume. Neither page sends visitor data to a model service.

## Reproduce

Use Python 3.12. The retrieval experiment runs on CPU with the pinned ONNX encoder and indexes the corpus from scratch. Delete the local `.cache/scifact-minilm-1110a243.npz` file when an encoder or preprocessing change requires fresh embeddings.

```sh
python -m venv .venv
source .venv/bin/activate
python -m pip install -r ml-projects/requirements.txt
OPENBLAS_NUM_THREADS=2 OMP_NUM_THREADS=2 python ml-projects/forecast.py
OPENBLAS_NUM_THREADS=2 OMP_NUM_THREADS=2 python ml-projects/retrieval.py
python -m unittest discover -s ml-projects
npm run build
```

Generated files are `src/data/ml/demand.json` and `src/data/ml/retrieval.json`. The former contains the backtest summaries and four sample weeks. The latter contains full-benchmark aggregates and a few examples chosen to explain distinct ranking errors.

## Next-hour bike demand

- Grid hourly observations before shifting lags, so an absent hour never changes the meaning of “one hour ago.”
- Use only past counts and calendar values. Both baselines and the model are evaluated on the same 2,844 observed target hours with the required lag history.
- Select the baseline blend and tree size on May–June 2012, refit before July, calibrate interval widths in July–August, and score the final model on September–December.
- Compute finite-sample split-conformal widths from absolute residuals. The seasonal time series can violate exchangeability, so interval coverage is reported empirically by month and demand regime.

Data: Hadi Fanaee-T (2013), [Bike Sharing, UCI](https://doi.org/10.24432/C5W894), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The published JSON contains derived forecasts and a subset of observed counts.

## Scientific evidence retrieval

- Index 5,183 documents from the BEIR SciFact release. Use its 300 labeled test queries and binary document judgments.
- Run BM25 with k1 = 1.2 and b = 0.75. Use unigrams and IDF from the fixed search corpus.
- Embed titles plus abstracts using the quantized ONNX version of `all-MiniLM-L6-v2` at revision `1110a243fdf4706b3f48f1d95db1a4f5529b4d41`. Use attention-mask mean pooling, ℓ₂ normalization, and exact cosine ranking.
- Compare those two rankers and reciprocal rank fusion with an offset of 60. Macro average Recall@10, nDCG@10, and MRR@10. Estimate nDCG differences with 4,000 paired query bootstrap resamples.
- Measure cases where fusion recovers another ranker's misses and where it loses their hits. Claims serve as search queries and the labeled ranking results speak only to retrieval quality.

Data: David Wadden et al. (2020), [Fact or Fiction: Verifying Scientific Claims](https://aclanthology.org/2020.emnlp-main.609/). [Original SciFact license](https://github.com/allenai/scifact/blob/master/LICENSE.md). Claim and evidence annotations are CC BY 4.0. Corpus paper metadata is from Semantic Scholar S2ORC under ODC-By 1.0. The published JSON contains aggregate scores, reproduction IDs, paraphrased example topics, paper titles and associated judgment indicators. See the [BEIR benchmark](https://github.com/beir-cellar/beir) and [MiniLM model card](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2) for distribution and model details.
