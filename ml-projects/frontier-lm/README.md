# Language model inference and interpretability

Two CPU experiments on the same public GPT-2 small checkpoint. One measures the cost of generating a fixed answer. The other intervenes inside the model to locate evidence for a particular answer. Each study includes its input prompts, per-example results and an offline explorer.

## Reproduce the results

Explore the [inference results](https://minpark830.github.io/ml/exact-decoding/) and [attention-head interventions](https://minpark830.github.io/ml/attention-patching/) on the portfolio. Each explorer uses the recorded experiment data in this folder. To verify the headline numbers locally, run from `ml-projects/frontier-lm`:

```bash
python3 verify.py
```

To rerun both models from the original checkpoint, use Python 3.13 and the commands below. The recorded environment was Python 3.13.7 on macOS arm64, CPU float32, four PyTorch threads. The weights download is about 548 MB and requires internet access. The forward passes run locally.

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python fetch_model.py model
(cd model && shasum -a 256 -c ../SHA256SUMS)
export TOKENIZERS_PARALLELISM=false
python benchmark.py model --threads 4 --tokens 32 --repeats 3
python patch_heads.py model --threads 4
python verify.py
```

On Linux, `sha256sum -c ../SHA256SUMS` also works inside the model directory. Run timing experiments serially on an idle machine. Request latency changes with CPU, thread count and background load. The scripts overwrite the respective results JSON. GPT-2 uses the Hugging Face revision `607a30d783dfa663caf39e06633721c8d4cfcd7e`. All four inputs have checksums in `SHA256SUMS`.

## 1. Exact greedy decoding with prompt lookup

A cached baseline scores one token at a time. The optimized decoder finds an earlier occurrence of the latest two to four tokens, proposes up to four tokens that followed it, and scores the proposed continuation in one forward pass. It keeps the matching prefix, emits GPT-2's correction at the first disagreement and trims the KV cache. If every proposal matches, the same pass supplies the next token. Both methods use the same model, precision, greedy rule and output limits.

Each method generated 32 tokens on six deliberately repetitive prompts and six open-ended prompts. Each prompt and method ran three times in a seeded shuffled order after warmup. Request times include prefill and generation, exclude tokenization and model loading, and use a batch size of one. Throughput is total generated tokens divided by total request time. The p95 is a descriptive percentile of just 18 runs per cell.

| Workload | Decoder | Tokens/s | Median request | p95 request | Mean model calls |
|---|---|---:|---:|---:|---:|
| Repeated text | Cached greedy | 31.8 | 871 ms | 2,507 ms | 32.0 |
| Repeated text | Prompt lookup | 87.4 | 423 ms | 608 ms | 8.0 |
| Open-ended prose | Cached greedy | 38.5 | 482 ms | 1,913 ms | 32.0 |
| Open-ended prose | Prompt lookup | 43.0 | 341 ms | 1,950 ms | 28.5 |

Every token matched the baseline for all 12 prompts across all repeats. Prompt lookup accepted 432 of 432 proposed tokens on repetitive text and 63 of 204 on prose, counted across three repeats. The repetitive benchmark is intentionally favorable. The prose workload illustrates the cost of rejected proposals and its measured p95 increased slightly. These timings characterize short, single-request CPU inference. Production decisions would require representative traces, batched GPU runs and a larger tail-latency sample.

**Resume bullet** — Implemented KV-cached speculative greedy decoding for GPT-2 and benchmarked 72 CPU requests. Preserved token-for-token output while reducing target calls from 32 to 8 on repetitive prompts and from 32 to 28.5 on open-ended prose.

Implementation and evidence are in `benchmark.py` and `inference/results.json`. Each row includes the prompt, completion, generated token IDs, wall time, proposal counts and cache rollbacks.

## 2. Causal attention head patching for recipient prediction

Consider “When John and Mary went to the store, John gave a drink to …”. Swapping the second John to Mary changes the expected recipient. We score the logit for the original recipient minus the logit for the other name. We then copy one attention head's output from the original run into the swapped run, immediately before the attention output projection. The rest of the model computes forward from that intervention.

We screened all 48 individual heads in the final four layers at the last prompt token on 32 development examples. Selection maximized the mean change in the two-name logit margin. We froze the selected head and evaluated on 32 examples with four different templates and eight new names. Each split balances both giver choices for every name pair and template. Layer and head indices start at zero. This is a focused replication on the indirect object identification task studied by Wang et al.

| Held-out intervention | Mean change in margin | Fraction of original gap restored |
|---|---:|---:|
| Layer 8, head 10 at the final token | +1.8382 logits | 22.93% |
| Same-layer control, head 4 | +0.0003 logits | 0.004% |
| Head 10 one position earlier | +0.0053 logits | 0.066% |

The original model preferred the expected recipient over the other name on 32/32 examples. Mean margin was +4.008 on the original prompts and −4.008 after the swap, both relative to the original recipient. Recovery is the aggregate patch gain divided by that 8.016-logit gap. The head improved the margin in each of four held-out templates, with mean gains ranging from 1.63 to 2.06 logits. The intervention transfers part of the model's preference. Its average effect leaves the swapped prompt favoring its own recipient. A same-input patch must reproduce the original logits within numerical tolerance. The same-layer control was fixed by a six-head offset from the selected head.

The 32 cases share templates and names. The scope of the result is a two-candidate preference on controlled prompts in one small model. The experiment establishes a causal contribution at a site and leaves open how upstream components construct its input and how other heads share the computation.

**Resume bullet** — Screened 48 GPT-2 attention heads with counterfactual activation patching. On 32 held-out prompts with unseen names and templates, layer 8 head 10 restored 22.9% of the recipient-name logit gap, compared with less than 0.1% for either control.

Implementation and per-example evidence are in `patch_heads.py` and `interpretability/results.json`. The viewer exposes every held-out example and the full development grid.

## References

- [GPT-2 small checkpoint and model card](https://huggingface.co/openai-community/gpt2/tree/607a30d783dfa663caf39e06633721c8d4cfcd7e)
- [Transformers generation strategies, including prompt lookup](https://huggingface.co/docs/transformers/generation_strategies)
- [Wang et al., Interpretability in the Wild](https://arxiv.org/abs/2211.00593)
