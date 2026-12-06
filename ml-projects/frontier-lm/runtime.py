"""Shared reproducible CPU runtime."""
import platform
import sys

import torch
import transformers
from transformers import AutoModelForCausalLM, AutoTokenizer

def load_model(path, threads):
    torch.set_num_threads(threads)
    torch.manual_seed(29)
    model = AutoModelForCausalLM.from_pretrained(path, local_files_only=True, attn_implementation="eager").float().eval()
    tokenizer = AutoTokenizer.from_pretrained(path, local_files_only=True)
    return model, tokenizer

def environment(threads):
    return dict(python=sys.version.split()[0], torch=torch.__version__, transformers=transformers.__version__,
                machine=platform.machine(), os=platform.platform(), threads=threads, dtype="float32", device="cpu")
