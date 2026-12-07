# Neural networks from scratch

Two models trained from random initialization using NumPy. The training scripts implement both forward passes, both backward passes, and the optimizer. [Open the browser demos](https://minpark830.github.io/ml/from-scratch/).

| Model | Parameters | Held-out result from the published checkpoint | Baseline |
| --- | ---: | --- | --- |
| Character Transformer | 128,960 | 6.17 perplexity, 46.29% next-character accuracy | Smoothed bigram, 12.07 perplexity |
| Deep digit classifier | 174,394 | 97.98% accuracy on 10,000 official MNIST test digits | Linear classifier, 92.20% accuracy |

## Reproduce the training

Run from the repository root with Python 3.12 and NumPy 2.3.5. The download helper verifies the SHA-256 of each dataset and stores it in an ignored cache. These commands retrain both models and overwrite the published checkpoints and result files. CPU math libraries can cause small numerical differences across machines.

```sh
python -m venv .venv
source .venv/bin/activate
python -m pip install numpy==2.3.5
OPENBLAS_NUM_THREADS=1 python -m unittest discover -s ml-projects/from-scratch
OPENBLAS_NUM_THREADS=2 python ml-projects/from-scratch/digits.py
OPENBLAS_NUM_THREADS=3 python ml-projects/from-scratch/transformer.py
npm ci
npm run test:unit
npm run build
```

To regenerate the portfolio previews, install Pillow and DejaVu Sans, then run `python ml-projects/from-scratch/render_previews.py`.

## Character Transformer

- Train on the first 90% of Tiny Shakespeare. Use the next 5% for validation and the last 5% for test. The vocabulary comes from the training segment.
- Use learned token and position embeddings, two pre-normalized decoder blocks, 80-wide states, four masked attention heads, and 192-wide ReLU feedforward layers. Predictions are over 65 characters.
- Draw 24 random 64-character training windows per step for 2,200 steps. Choose the checkpoint by validation cross-entropy on a fixed 8,192-target validation slice.
- Compare against a bigram with additive 0.5 smoothing. Score both on the same 55,744 held-out targets in non-overlapping 64-target windows with varying context positions. Perplexity is the exponential of mean next-character cross-entropy.
- The float32 checkpoint scored 6.170 perplexity. Dequantizing the published checkpoint into float32 at inference scored 6.173. The model is small and learns patterns of a single corpus. Generated text can be incoherent.

## Digit classifier

- The dense network has widths 784 → 192 → 96 → 48 → 10. It uses ReLU hidden layers and a softmax cross-entropy loss. A single affine layer with softmax cross-entropy provides the baseline.
- Both models train on the same random 55,000-image development subset and validate on the same other 5,000 training images. Both use the same example order per epoch and select by validation accuracy. The official 10,000-image test split is held out.
- The reported accuracy uses the quantized checkpoint. The deep model got 97.98% there and 97.97% before quantization. The result file includes the confusion matrix and examples of both directions of disagreement. Sketches made in the browser are a different input distribution.

## Checkpoints and implementation checks

The `public/assets/ml/from-scratch/` directory contains downloadable checkpoints. Each `.bin` file concatenates row-major signed INT8 tensors. The result JSON in `src/data/ml/` includes names, byte offsets, shapes, and per-tensor scales. Reconstruct each weight as the integer multiplied by the stored scale. The TypeScript runtime runs inference locally with these reconstructed weights, without server calls after downloading the static checkpoint.

The Python tests compare explicit gradients with central finite differences for every tensor in reduced-size models and check causal prefix invariance. The TypeScript tests compare published checkpoint logits and predictions with the NumPy results.

## Data attribution

- [Tiny Shakespeare](https://github.com/karpathy/char-rnn/blob/6f9487a6fe5b420b7ca9afb0d7c078e37c1d1b4e/data/tinyshakespeare/input.txt), Shakespeare text prepared in Andrej Karpathy’s char-rnn project.
- [MNIST](https://keras.io/api/datasets/mnist/), Yann LeCun and Corinna Cortes. The embedded test excerpts retain the [CC BY-SA 3.0 license](https://creativecommons.org/licenses/by-sa/3.0/).
