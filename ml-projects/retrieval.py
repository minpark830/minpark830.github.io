"""Compare lexical, embedding, and hybrid retrieval on all labeled SciFact test queries."""
import csv
import io
import json
from time import perf_counter
from zipfile import ZipFile

import numpy as np
import onnxruntime as ort
from sklearn.feature_extraction.text import CountVectorizer
from tokenizers import Tokenizer

from io_utils import DATA, fetch, save

SCIFACT = "https://public.ukp.informatik.tu-darmstadt.de/thakur/BEIR/datasets/scifact.zip"
SCIFACT_SHA = "536e14446a0ba56ed1398ab1055f39fe852686ecad24a6306c80c490fa8e0165"
MODEL = "https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2/resolve/1110a243fdf4706b3f48f1d95db1a4f5529b4d41"
MODEL_SHA = "b941bf19f1f1283680f449fa6a7336bb5600bdcd5f84d10ddc5cd72218a0fd21"
TOKENIZER_SHA = "be50c3628f2bf5bb5e3a7f17b1f74611b2561a3a27eeab05e5aa30f411572037"
K = 10
RRF = 60
METHODS = ("bm25","dense","hybrid")
EXAMPLES = {
    "575": "Chromosome counts in domesticated yeast",
    "128": "Relative vessel diameters",
    "1": "Inductive properties of zero-dimensional biomaterials",
    "820": "Finding transcription start sites",
}


def corpus_and_queries():
    with ZipFile(fetch("scifact.zip",SCIFACT,SCIFACT_SHA)) as z:
        with z.open("scifact/corpus.jsonl") as file:
            corpus = [json.loads(row) for row in file]
        with z.open("scifact/queries.jsonl") as file:
            queries = {row["_id"]:row["text"] for row in map(json.loads,file)}
        relevant = {}
        with z.open("scifact/qrels/test.tsv") as file:
            for row in csv.DictReader(io.TextIOWrapper(file,encoding="utf-8"),delimiter="\t"):
                if int(row["score"]) > 0:
                    relevant.setdefault(row["query-id"],set()).add(row["corpus-id"])
    assert len(corpus) == 5183 and len(relevant) == 300
    ids = {doc["_id"] for doc in corpus}
    assert all(qid in queries and documents <= ids for qid,documents in relevant.items())
    return corpus, {qid:queries[qid] for qid in relevant}, relevant


def bm25(documents, queries):
    vectorizer = CountVectorizer(lowercase=True,token_pattern=r"(?u)\b\w+\b",dtype=np.float32)
    counts = vectorizer.fit_transform(documents).tocoo()
    size = counts.shape[0]
    length = np.asarray(counts.tocsr().sum(axis=1)).ravel()
    document_freq = np.bincount(counts.col,minlength=counts.shape[1])
    idf = np.log1p((size-document_freq+.5)/(document_freq+.5))
    k1, b = 1.2, .75
    norm = k1*(1-b+b*length/length.mean())
    counts.data = idf[counts.col]*(counts.data*(k1+1))/(counts.data+norm[counts.row])
    weighted = counts.tocsr()
    return (vectorizer.transform(queries) @ weighted.T).toarray()


def embedding_session():
    tokenizer = Tokenizer.from_file(str(fetch("tokenizer.json",MODEL+"/tokenizer.json",TOKENIZER_SHA)))
    tokenizer.enable_padding(pad_id=0,pad_token="[PAD]")
    tokenizer.enable_truncation(max_length=256)
    options = ort.SessionOptions()
    options.intra_op_num_threads = 4
    options.inter_op_num_threads = 1
    model = fetch("model.onnx",MODEL+"/onnx/model_quint8_avx2.onnx",MODEL_SHA)
    session = ort.InferenceSession(str(model),sess_options=options,providers=["CPUExecutionProvider"])
    return tokenizer, session


def embed(texts, tokenizer, session):
    entries = []
    expected_inputs = {item.name for item in session.get_inputs()}
    for start in range(0,len(texts),24):
        batch = tokenizer.encode_batch(texts[start:start+24])
        attrs = {"input_ids":"ids","attention_mask":"attention_mask","token_type_ids":"type_ids"}
        inputs = {name:np.asarray([getattr(t,attr) for t in batch],dtype=np.int64)
                  for name,attr in attrs.items() if name in expected_inputs}
        hidden, = session.run(["last_hidden_state"],inputs)
        mask = inputs["attention_mask"][:,:,None]
        pooled = np.sum(hidden*mask.astype(np.float32),axis=1,dtype=np.float32)/mask.sum(axis=1,dtype=np.float32)
        entries.append(pooled/np.maximum(np.linalg.norm(pooled,axis=1,keepdims=True),1e-12))
        if start % (24*40) == 0:
            print(f"Embedded through {min(start+24,len(texts))}/{len(texts)} texts",flush=True)
    return np.concatenate(entries)


def dense(documents, queries):
    cache = DATA/"scifact-minilm-1110a243.npz"
    if cache.exists():
        with np.load(cache) as saved:
            return saved["queries"] @ saved["corpus"].T
    tokenizer, session = embedding_session()
    started = perf_counter()
    corpus_embeddings = embed(documents,tokenizer,session)
    query_embeddings = embed(queries,tokenizer,session)
    np.savez(cache,corpus=corpus_embeddings,queries=query_embeddings)
    print(f"Embedding run completed in {perf_counter()-started:.1f} s on CPU",flush=True)
    return query_embeddings @ corpus_embeddings.T


def ranking(scores):
    return np.argsort(-scores,axis=1,kind="stable")


def fuse(lexical, semantic):
    inverse_lexical = np.argsort(lexical,axis=1)
    inverse_semantic = np.argsort(semantic,axis=1)
    return 1/(RRF+inverse_lexical+1) + 1/(RRF+inverse_semantic+1)


def measure(order, relevant, document_ids):
    denominator = 1/np.log2(np.arange(2,K+2))
    hits = np.asarray([document_ids[idx] in relevant for idx in order[:K]])
    first = np.flatnonzero(hits)
    ideal = denominator[:min(K,len(relevant))].sum()
    return [float(hits.sum()/len(relevant)),float(hits@denominator[:len(hits)]/ideal),float(1/(first[0]+1)) if len(first) else 0]


def resample_delta(a,b):
    rng = np.random.default_rng(204)
    samples = rng.integers(len(a),size=(4000,len(a)))
    values = (a-b)[samples].mean(axis=1)
    return [float(x) for x in np.quantile(values,[.025,.975])]


def evaluate():
    corpus, queries, relevant = corpus_and_queries()
    ids = [d["_id"] for d in corpus]
    docs = [d["title"]+" "+d["text"] for d in corpus]
    texts = list(queries.values())
    lexical = ranking(bm25(docs,texts))
    semantic = ranking(dense(docs,texts))
    hybrid = ranking(fuse(lexical,semantic))
    rankings = dict(zip(METHODS,(lexical,semantic,hybrid)))
    rows = {method:np.asarray([measure(order,relevant[qid],ids) for qid,order in zip(queries,values)])
            for method,values in rankings.items()}
    summary = {}
    for method, values in rows.items():
        recall,ndcg,mrr = values.mean(axis=0)
        summary[method] = {"recall":float(recall),"ndcg":float(ndcg),"mrr":float(mrr),
                           "missed":int((values[:,0]==0).sum())}
    misses = {method:int(((rows[method][:,0]==0)&(rows["hybrid"][:,0]>0)).sum()) for method in ("bm25","dense")}
    reversals = {method:int(((rows["hybrid"][:,0]==0)&(rows[method][:,0]>0)).sum()) for method in ("bm25","dense")}
    selection = []
    for i,qid in enumerate(queries):
        ranks = {}
        for method, order in rankings.items():
            ranks[method] = [int(p+1) for p,idx in enumerate(order[i]) if ids[idx] in relevant[qid]]
        selection.append((qid,queries[qid],ranks))
    (DATA/"case-index.json").write_text(json.dumps(selection,ensure_ascii=False))
    by_query = {record[0]:record for record in selection}
    cases = []
    for qid,label in EXAMPLES.items():
        i = list(queries).index(qid)
        cases.append({"id":qid,"label":label,"ranks":by_query[qid][2],"judgments":len(relevant[qid]),
                      "lists":{m:[{"id":ids[idx],"title":corpus[idx]["title"],"relevant":ids[idx] in relevant[qid]}
                                  for idx in r[i][:5]] for m,r in rankings.items()}})
    return {"documents":len(corpus),"queries":len(queries),"k":K,"rrf":RRF,"metrics":summary,
            "hybridRescues":misses,"hybridLosses":reversals,
            "ndcgDeltaCI":{m:resample_delta(rows["hybrid"][:,1],rows[m][:,1]) for m in ("bm25","dense")},
            "examples":cases}


if __name__ == "__main__":
    results = evaluate()
    save("retrieval.json",results)
    print(results["metrics"],results["ndcgDeltaCI"],results["hybridRescues"],results["hybridLosses"])
