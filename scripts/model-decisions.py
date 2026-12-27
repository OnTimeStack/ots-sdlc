"""Optional offline MLX adapter. Only accept the public panel from the trusted core."""

import hashlib
import importlib.metadata
import json
import os
from pathlib import Path
import sys


def identity(root):
    files = {}
    for path in sorted(root.iterdir()):
        if path.is_symlink() or not path.is_file():
            raise ValueError()
        with path.open("rb") as stream:
            files[path.name] = hashlib.file_digest(stream, "sha256").hexdigest()
    if "model.safetensors" not in files or "tokenizer.json" not in files:
        raise ValueError()
    return hashlib.sha256(json.dumps(files, sort_keys=True).encode()).hexdigest()


def run():
    if len(sys.argv) != 2:
        raise ValueError()
    root = Path(sys.argv[1])
    if not root.is_absolute() or root.resolve(strict=True) != root:
        raise ValueError()
    model = identity(root)
    os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1",
                      HF_HUB_DISABLE_TELEMETRY="1", TOKENIZERS_PARALLELISM="false")
    from mlx_lm import generate, load
    from mlx_lm.models.cache import make_prompt_cache, trim_prompt_cache
    import mlx.core as mx

    versions = {p: importlib.metadata.version(p) for p in ("mlx", "mlx-lm", "transformers")}
    runtime = hashlib.sha256(json.dumps(versions).encode()).hexdigest()
    engine, tokenizer = load(root, trust_remote_code=False)
    groups = {}
    for i in range(433):
        line = sys.stdin.buffer.readline(32769)
        if not line:
            break
        if i >= 432 or len(line) > 32768:
            raise ValueError()
        row = json.loads(line)
        if set(row) != {"system", "user", "id"}:
            raise ValueError()
        groups.setdefault(row["system"], []).append((i, row))
    answers = {}
    for system, rows in groups.items():
        cache = make_prompt_cache(engine)
        prefix = []
        for i, row in rows:
            messages = [{"role": "system", "content": system},
                        {"role": "user", "content": row["user"]}]
            tokens = tokenizer.apply_chat_template(messages, tokenize=True,
                                                   add_generation_prompt=True)
            if hasattr(tokens, "input_ids"):
                tokens = tokens.input_ids
            if len(tokens) > 4096:
                raise ValueError()
            # Share only the exact system prefix. No previous user turn or answer.
            if not prefix:
                fixed = tokenizer.apply_chat_template(messages[:1], tokenize=True,
                                                       add_generation_prompt=False)
                prefix = list(getattr(fixed, "input_ids", fixed))
                if not prefix or list(tokens[:len(prefix)]) != prefix:
                    raise ValueError()
                engine(mx.array([prefix]), cache=cache)
                mx.eval([layer.state for layer in cache])
            if list(tokens[:len(prefix)]) != prefix:
                raise ValueError()
            answer = generate(engine, tokenizer, prompt=list(tokens[len(prefix):]),
                              prompt_cache=cache, max_tokens=8).strip()
            extra = cache[0].offset - len(prefix)
            if extra <= 0 or trim_prompt_cache(cache, extra) != extra:
                raise ValueError()
            if any(layer.offset != len(prefix) for layer in cache):
                raise ValueError()
            valid = answer in ("A", "B", "C", "D") or (len(answer) == 4 and set(answer) <= {"0", "1"})
            choice = answer if valid else "invalid"
            content = json.dumps([system, row["user"]], ensure_ascii=False,
                                 separators=(",", ":")).encode()
            answers[i] = dict(id=row["id"], content=hashlib.sha256(content).hexdigest(),
                              model=model, runtime=runtime, choice=choice)
        print("Decisions completed", len(answers), file=sys.stderr, flush=True)
    if model != identity(root):
        raise ValueError()
    for i in range(len(answers)):
        print(json.dumps(answers[i]))


if __name__ == "__main__":
    try:
        run()
    except Exception:
        sys.exit("Offline inference interrupted. No complete panel.")
