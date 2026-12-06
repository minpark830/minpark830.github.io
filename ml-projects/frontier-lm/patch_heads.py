"""Measure recipient-name evidence transferred by individual GPT-2 attention heads."""
import argparse
from contextlib import contextmanager
import itertools
import json
from pathlib import Path

import numpy as np
import torch
from runtime import environment, load_model

ROOT = Path(__file__).resolve().parent
SPLITS = {
    "development": (
        [("John","Mary"), ("James","Sarah"), ("Tom","Anna"), ("Jack","Alice")],
        ["When {a} and {b} went to the store, {s} gave a drink to",
         "After {a} and {b} arrived at school, {s} passed a note to",
         "While {a} and {b} were at the park, {s} threw a ball to",
         "When {a} and {b} met at the office, {s} handed a file to"]),
    "test": (
        [("Paul","Kate"), ("Mark","Jane"), ("Peter","Emma"), ("David","Lucy")],
        ["Yesterday {a} and {b} visited the market together. Then {s} gave a flower to",
         "Before lunch, {a} and {b} stopped at the library. There {s} handed a book to",
         "During the trip, {a} and {b} shared a table. Later {s} passed a cup to",
         "At the station, {a} and {b} bought tickets. Afterwards {s} gave a map to"]),
}
LAYERS = (8,9,10,11)

@contextmanager
def hook(module, callback):
    handle = module.register_forward_pre_hook(callback)
    try:
        yield
    finally:
        handle.remove()

def examples(tok, names, template):
    batch = []
    for pair_id,(a,b) in enumerate(names):
        for subject,recipient in [(a,b),(b,a)]:
            donor = template.format(a=a,b=b,s=subject)
            receiver = template.format(a=a,b=b,s=recipient)
            correct, other = [tok.encode(" "+name) for name in (recipient,subject)]
            assert len(correct)==len(other)==1
            clean, corrupt = tok.encode(donor), tok.encode(receiver)
            assert len(clean)==len(corrupt) and sum(x!=y for x,y in zip(clean,corrupt))==1
            batch.append(dict(pair=pair_id, clean=clean, corrupt=corrupt, target=correct[0],
                              alternate=other[0], prompt=donor, counterfactual=receiver, recipient=recipient))
    return batch

@torch.inference_mode()
def measure(model, batch, sites, position=-1):
    clean = torch.tensor([ex["clean"] for ex in batch])
    corrupt = torch.tensor([ex["corrupt"] for ex in batch])
    width = model.config.n_embd // model.config.n_head
    # The two candidate logits suffice. GPT-2's LM head has no bias.
    weights = model.lm_head.weight
    contrast = weights[[e["target"] for e in batch]] - weights[[e["alternate"] for e in batch]]
    def margin(inputs):
        final = model.transformer(inputs, use_cache=False).last_hidden_state[:,-1]
        return (final * contrast).sum(-1)
    clean_margin, corrupt_margin = margin(clean), margin(corrupt)
    scores = {}
    for layer,heads in itertools.groupby(sorted(sites), key=lambda x:x[0]):
        projection = model.transformer.h[layer].attn.c_proj
        saved = {}
        def capture(module,args):
            saved["donor"] = args[0][:,position].clone()
        with hook(projection, capture):
            margin(clean)
        for _,head in heads:
            indices = slice(head*width, (head+1)*width)
            def intervene(module,args):
                values = args[0].clone()
                values[:,position,indices] = saved["donor"][:,indices]
                return (values,)
            with hook(projection, intervene):
                scores[f"{layer}.{head}"] = margin(corrupt).tolist()
            if len(sites) == 1 and position == -1:
                with hook(projection, intervene):
                    assert torch.allclose(margin(clean),clean_margin,atol=1e-5,rtol=0)
    rows=[]
    for i,example in enumerate(batch):
        rows.append(dict(prompt=example["prompt"], counterfactual=example["counterfactual"], pair=example["pair"],
                         recipient=example["recipient"], clean=clean_margin[i].item(), corrupt=corrupt_margin[i].item(),
                         patched={key:value[i] for key,value in scores.items()}))
    return rows

def evaluate(model,tok,split,sites,position=-1):
    names,templates = SPLITS[split]
    rows=[]
    for i,template in enumerate(templates):
        batch = examples(tok,names,template)
        for row in measure(model,batch,sites,position):
            rows.append(dict(template=i, **row))
    return rows

def effect(rows,key):
    gains = [r["patched"][key]-r["corrupt"] for r in rows]
    gaps = [r["clean"]-r["corrupt"] for r in rows]
    return float(np.mean(gains)), float(np.sum(gains)/np.sum(gaps))

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("model"); parser.add_argument("--threads", type=int, default=4)
    args=parser.parse_args()
    model,tok=load_model(args.model,args.threads)
    sites = list(itertools.product(LAYERS,range(model.config.n_head)))
    dev=evaluate(model,tok,"development",sites)
    ranking=sorted([(effect(dev,f"{l}.{h}")[0],l,h) for l,h in sites],reverse=True)
    _,layer,head=ranking[0]
    key=f"{layer}.{head}"
    control=(layer,(head+6)%model.config.n_head)
    held=evaluate(model,tok,"test",[(layer,head)])
    other=evaluate(model,tok,"test",[control])
    earlier=evaluate(model,tok,"test",[(layer,head)],position=-2)
    control_key=f"{control[0]}.{control[1]}"
    for a,b,c in zip(held,other,earlier):
        assert a["prompt"]==b["prompt"]==c["prompt"]
        a["patched"]["other_head"]=b["patched"][control_key]
        a["patched"]["previous_position"]=c["patched"][key]
    def summarize(k):
        gain,recovery=effect(held,k)
        return dict(delta_logits=gain, recovery=recovery)
    report=dict(selected=key, control=control_key, heldout_prompts=len(held),
                clean_accuracy=np.mean([r["clean"]>0 for r in held]).item(),
                clean_mean=np.mean([r["clean"] for r in held]).item(),corrupt_mean=np.mean([r["corrupt"] for r in held]).item(),
                selected_effect=summarize(key), other_head=summarize("other_head"), previous_position=summarize("previous_position"),
                by_template=[effect([r for r in held if r["template"]==i],key)[0] for i in range(4)],
                dev_grid={f"{l}.{h}":score for score,l,h in ranking})
    data=dict(environment=environment(args.threads), summary=report, development=dev, test=held)
    (ROOT/"interpretability"/"results.json").write_text(json.dumps(data,indent=2))
    print(json.dumps(report,indent=2))

if __name__=="__main__":
    main()
