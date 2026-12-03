"""Tilawa tajweed checker: a small local web service around the Quran Muaalem model.

The app (http://localhost:5173/app/) sends one ayah of the learner's audio (mono float32, 16 kHz) to
POST /check?surah=S&ayah=A and gets back, word by word, what should be said, what was heard, and
plain-language issues (madd length, ghunnah, qalqalah, heavy/light letters, wrong or missing sounds).

Runs on the graphics card when there is one. Only listens on 127.0.0.1: nothing leaves this computer.
"""

from __future__ import annotations

import difflib
import json
import sys
import threading
import time
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

import numpy as np

PORT = 8765
ALLOWED_ORIGINS = {"http://localhost:5173", "http://127.0.0.1:5173", "http://localhost:4173", "http://localhost:3000"}

state = {"ready": False, "error": None, "device": None}
model_lock = threading.Lock()
muaalem = None


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


def load_model():
    global muaalem
    try:
        import os

        # On a Mac, any operation the Apple chip can't run falls back to the processor instead of failing.
        os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
        import torch
        from quran_muaalem import Muaalem

        # TILAWA_DEVICE=cpu forces the processor (e.g. if the Mac's chip gives odd results).
        device = os.environ.get("TILAWA_DEVICE") or (
            "cuda" if torch.cuda.is_available() else "mps" if torch.backends.mps.is_available() else "cpu")
        dtype = torch.float32  # half precision overflows on longer ayahs (blank output)
        where = {"cuda": "NVIDIA graphics card", "mps": "Apple chip"}.get(device, "processor, a few seconds per ayah")
        log(f"Loading the tajweed model on {device} ({where})...")
        muaalem = Muaalem(device=device, dtype=dtype)
        state["device"] = device
        # Warm up so the first real check is quick.
        with model_lock:
            muaalem([np.zeros(16000, dtype=np.float32)], [reference(1, 1)[0]], sampling_rate=16000)
        state["ready"] = True
        log("Ready. Leave this window open while you practise.")
    except Exception as e:  # noqa: BLE001
        state["error"] = f"{type(e).__name__}: {e}"
        traceback.print_exc()


# ---------------------------------------------------------------------------------------------- Reference

_moshaf = None


def moshaf():
    global _moshaf
    if _moshaf is None:
        from quran_transcript import MoshafAttributes

        # Hafs, as taught most commonly: munfasil 4, muttasil 4, aarid 4 (any of 2/4/6 is valid; 4 is the middle).
        _moshaf = MoshafAttributes(
            rewaya="hafs",
            madd_monfasel_len=4,
            madd_mottasel_len=4,
            madd_mottasel_waqf=4,
            madd_aared_len=4,
        )
    return _moshaf


_ref_cache: dict[tuple[int, int], tuple] = {}


def reference(surah: int, ayah: int):
    """(phonetizer output for the whole ayah, list of per-word phoneme strings, uthmani words)."""
    key = (surah, ayah)
    if key in _ref_cache:
        return _ref_cache[key]
    from quran_transcript import Aya, quran_phonetizer

    aya = Aya(surah, ayah)
    uthmani = aya.get().uthmani
    full = quran_phonetizer(uthmani, moshaf(), remove_spaces=True)
    spaced = quran_phonetizer(uthmani, moshaf(), remove_spaces=False)
    word_phons = [w for w in spaced.phonemes.split(" ") if w]
    out = (full, word_phons, uthmani.split())
    _ref_cache[key] = out
    return out


# ---------------------------------------------------------------------------------------------- Analysis

# Letters of the phonetic script that carry length (a madd is the vowel letter repeated).
MADD_CHARS = set("اۥۦ")
# Ghunnah is written as the nasal letter repeated (نّ → نننن, ikhfāʾ → ںںں).
GHUNNAH_CHARS = set("نںم")
QALQALA_LETTERS = set("قطبجد")


def word_spans(word_phons: list[str]) -> list[tuple[int, int]]:
    spans, pos = [], 0
    for w in word_phons:
        spans.append((pos, pos + len(w)))
        pos += len(w)
    return spans


def word_of(spans, i: int) -> int:
    for k, (a, b) in enumerate(spans):
        if a <= i < b:
            return k
    return len(spans) - 1 if i >= spans[-1][1] else 0


def describe_sounds(s: str) -> str:
    return s if s.strip() else "nothing"


SIFA_TEXT = {
    "ghonna": ("ghunnah", "Ghunnah", "the nasal hum (ghunnah)"),
    "qalqla": ("qalqalah", "Qalqalah", "the echo (qalqalah)"),
    "tafkheem_or_taqeeq": ("heavy", "Heavy / light", "heavy or light (tafkhīm / tarqīq)"),
    "hams_or_jahr": ("quality", "Breath (hams / jahr)", "whispered or voiced (hams / jahr)"),
    "shidda_or_rakhawa": ("quality", "Strength (shiddah / rakhāwah)", "stopped or flowing (shiddah / rakhāwah)"),
    "itbaq": ("quality", "Iṭbāq", "the tongue raised to the palate (iṭbāq)"),
    "safeer": ("quality", "Ṣafīr", "the whistle (ṣafīr)"),
    "tikraar": ("quality", "Takrīr", "the roll of the rāʾ (takrīr)"),
    "tafashie": ("quality", "Tafashshī", "the spread of the shīn (tafashshī)"),
    "istitala": ("quality", "Istiṭālah", "the extension of the ḍād (istiṭālah)"),
}


def run_lengths(s: str, a: int, b: int, ch: str) -> int:
    n = 0
    for k in range(a, b):
        if s[k] == ch:
            n += 1
    return n


def analyse(surah: int, ayah: int, wave: np.ndarray) -> dict:
    full, word_phons, uthmani_words = reference(surah, ayah)
    with model_lock:
        out = muaalem([wave], [full], sampling_rate=16000)[0]
    ref = full.phonemes
    heard = out.phonemes.text
    spans = word_spans(word_phons)
    n_words = len(word_phons)
    issues: list[list[dict]] = [[] for _ in range(n_words)]
    heard_by_word: list[list[str]] = [[] for _ in range(n_words)]

    sm = difflib.SequenceMatcher(a=ref, b=heard, autojunk=False)
    ops = sm.get_opcodes()
    # Sound before the first matched sound and after the last one is the neighbouring ayah: ignore it.
    first_eq = next((o for o in ops if o[0] == "equal"), None)
    last_eq = next((o for o in reversed(ops) if o[0] == "equal"), None)
    correct = 0
    for tag, i1, i2, j1, j2 in ops:
        if tag == "equal":
            correct += i2 - i1
            for i, j in zip(range(i1, i2), range(j1, j2)):
                heard_by_word[word_of(spans, i)].append(heard[j])
            continue
        edge = (first_eq and j2 <= first_eq[3] and i1 == 0) or (last_eq and j1 >= last_eq[4] and i1 >= len(ref))
        if tag == "insert" and edge:
            continue
        if i1 == i2:  # pure insertion
            w = word_of(spans, min(i1, len(ref) - 1))
            heard_by_word[w].append(heard[j1:j2])
            it = classify("", heard[j1:j2], ref, i1, i2, n_words, w)
            if it:
                issues[w].append(it)
            continue
        # At the very start or end, extra heard sound is the neighbouring ayah: keep only as much as the
        # reference had there.
        if i2 == len(ref) and j2 == len(heard) and j2 - j1 > i2 - i1:
            j2 = j1 + (i2 - i1)
        elif i1 == 0 and j1 == 0 and j2 - j1 > i2 - i1:
            j1 = j2 - (i2 - i1)
        # Cut the reference range at word edges; what was heard goes with the first piece.
        cuts, a = [], i1
        while a < i2:
            w = word_of(spans, a)
            b = min(i2, spans[w][1])
            cuts.append((w, a, b))
            a = b
        for n, (w, a, b) in enumerate(cuts):
            h_part = heard[j1:j2] if n == 0 else ""
            heard_by_word[w].append(h_part)
            it = classify(ref[a:b], h_part, ref, a, b, n_words, w)
            if it:
                issues[w].append(it)
            else:
                correct += b - a  # an allowed variation (e.g. a madd length) counts as right

    # Sifat: compare each phoneme group's attributes, where the model's groups line up with the reference.
    ref_sifat = full.sifat
    hyp_sifat = out.sifat or []
    if len(hyp_sifat) == len(ref_sifat):
        pos = 0
        for rs, hs in zip(ref_sifat, hyp_sifat):
            group = getattr(rs, "phonemes", None) or getattr(rs, "phonemes_group", "") or ""
            idx = ref.find(group, pos) if group else pos
            if idx < 0:
                idx = pos
            pos = idx + max(1, len(group))
            w = word_of(spans, min(idx, len(ref) - 1))
            for field, (kind, title, what) in SIFA_TEXT.items():
                want = getattr(rs, field, None)
                got_u = getattr(hs, field, None)
                got = getattr(got_u, "text", got_u)
                if want is None or got is None or str(want) == str(got):
                    continue
                if str(got).strip("[]<>").lower() in ("pad", "unk", "blank", "", "none"):
                    continue  # the model had no answer for this sound
                prob = getattr(got_u, "prob", 1.0) or 1.0
                if prob < 0.6:
                    continue  # unsure: don't nag
                issues[w].append({
                    "kind": kind,
                    "title": f"{title}: {pretty(got)} instead of {pretty(want)}",
                    "detail": f"On “{group}”, {what} should be {pretty(want)}; it sounded {pretty(got)}.{FIX.get(field, '')}",
                    "severity": 2 if kind in ("ghunnah", "qalqalah", "heavy") else 1,
                })

    words = []
    for k in range(n_words):
        # Keep the most useful few per word, and no exact repeats.
        seen, uniq = set(), []
        for it in sorted(issues[k], key=lambda x: -x["severity"]):
            if it["title"] in seen:
                continue
            seen.add(it["title"])
            uniq.append(it)
        words.append({"index": k, "ref": word_phons[k], "heard": "".join(heard_by_word[k]), "issues": uniq[:4]})
    score = round(100 * correct / max(1, len(ref)))
    return {"surah": surah, "ayah": ayah, "words": words, "score": score, "uthmaniWords": len(uthmani_words)}


FIX = {
    "ghonna": " Hold the sound in your nose for two counts.",
    "qalqla": " Let the letter bounce lightly as you stop on it.",
    "tafkheem_or_taqeeq": " Heavy letters fill the mouth (tongue back raised); light ones are thin.",
}

PRETTY = {
    "maghnoon": "with ghunnah", "not_maghnoon": "without ghunnah",
    "moqalqal": "with qalqalah", "not_moqalqal": "without qalqalah",
    "mofakham": "heavy", "moraqaq": "light", "low_mofakham": "slightly heavy",
    "mahmoos": "whispered", "majhoor": "voiced",
    "shadeed": "stopped (shadīd)", "rikhw": "flowing (rikhw)", "between": "in between",
    "motbaq": "with iṭbāq", "monfateh": "without iṭbāq",
    "safeer": "with ṣafīr", "no_safeer": "without ṣafīr",
    "mokarar": "rolled", "not_mokarar": "not rolled",
    "motafashie": "spread", "not_motafashie": "not spread",
    "mostateel": "extended", "not_mostateel": "not extended",
}


def pretty(v) -> str:
    v = str(getattr(v, "value", v))
    return PRETTY.get(v, v.replace("_", " "))


def classify(r: str, h: str, ref: str, i1: int, i2: int, n_words: int = 0, word: int = -1) -> dict | None:
    """Turns one difference between what should be said (r) and what was heard (h) into a plain issue."""
    rs, hs = set(r), set(h)
    # Madd: the same vowel letter, more or fewer of it.
    if rs and rs <= MADD_CHARS and (not h or hs <= MADD_CHARS):
        # Count the whole run of this vowel in the reference around the difference.
        ch = next(iter(rs))
        a, b = i1, i2
        while a > 0 and ref[a - 1] == ch:
            a -= 1
        while b < len(ref) and ref[b] == ch:
            b += 1
        want = b - a
        got = want - len(r) + len(h)
        short = got < want
        last_word = word == n_words - 1 and b >= len(ref) - 2
        # Lengths that are all correct in Hafs: a madd before a stop at the end of the ayah (ʿāriḍ) may be
        # 2, 4 or 6; long madds (muttaṣil, munfaṣil, lāzim) are 4 to 6. A natural madd is exactly 2.
        if want >= 4 and (last_word or want == 4):
            lo, hi = (2, 6) if last_word else (4, 6)
            if lo <= got <= hi:
                return None
            if got < lo:
                want = lo
        elif want == 2 and got == 2:
            return None
        elif want >= 4 and want - 1 <= got <= 6:
            return None
        return {
            "kind": "madd",
            "title": "Madd too short" if short else "Madd too long",
            "detail": f"This long vowel should last {'at least ' if short and want >= 4 else 'about '}{want} counts; you held it about {max(1, got)}. "
                      + ("Hold it longer: count it out on your fingers." if short else "Shorten it to match the rule."),
            "severity": 3 if short and got <= want / 2 else 2,
        }
    # Ghunnah: the nasal letter held for more or fewer counts.
    if rs and rs <= GHUNNAH_CHARS and (not h or hs <= GHUNNAH_CHARS):
        ch = next(iter(rs))
        a, b = i1, i2
        while a > 0 and ref[a - 1] == ch:
            a -= 1
        while b < len(ref) and ref[b] == ch:
            b += 1
        want = b - a
        if want >= 2:
            got = want - len(r) + len(h)
            short = got < want
            return {
                "kind": "ghunnah",
                "title": "Ghunnah too short" if short else "Ghunnah too long",
                "detail": f"The nasal hum here should last about {want - 1} counts; yours was about {max(0, got - 1)}. "
                          + ("Hold the sound in your nose longer." if short else "Shorten the hum."),
                "severity": 2,
            }
    if not r and h and hs <= MADD_CHARS:
        return {"kind": "madd", "title": "Madd where there is none", "detail": "You lengthened a vowel that should be short.", "severity": 2}
    if not h:
        return {"kind": "missing", "title": "Missed sound", "detail": f"“{r}” wasn't heard. Say every letter clearly.", "severity": 3 if len(r) > 1 else 2}
    if not r:
        return {"kind": "extra", "title": "Added sound", "detail": f"An extra “{h}” was heard here.", "severity": 1}
    if any(c in "َُِ" for c in r + h) and len(r) == len(h) == 1:
        return {"kind": "vowel", "title": "Wrong vowel", "detail": f"“{r}” was heard as “{h}”. Check the ḥarakah on this letter.", "severity": 2}
    if len(r) == 1 and len(h) == 1 and r in QALQALA_LETTERS:
        return {"kind": "qalqalah", "title": "Letter not clear", "detail": f"“{r}” sounded like “{h}”.", "severity": 2}
    return {"kind": "letter", "title": "Different sound", "detail": f"“{r}” sounded like “{h}”. Practise where this letter is made (its makhraj).", "severity": 2}


# ---------------------------------------------------------------------------------------------- HTTP


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):  # quiet
        pass

    def cors(self):
        origin = self.headers.get("Origin", "")
        if origin in ALLOWED_ORIGINS or origin.startswith("http://localhost:") or origin.startswith("http://127.0.0.1:"):
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Cross-Origin-Resource-Policy", "cross-origin")

    def reply(self, code: int, body: dict):
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        self.send_response(204)
        self.cors()
        self.end_headers()

    def do_GET(self):
        if urlparse(self.path).path == "/health":
            return self.reply(200, {"ready": state["ready"], "error": state["error"], "device": state["device"]})
        self.reply(404, {"error": "not found"})

    def do_POST(self):
        url = urlparse(self.path)
        if url.path != "/check":
            return self.reply(404, {"error": "not found"})
        if not state["ready"]:
            return self.reply(503, {"error": state["error"] or "still loading"})
        q = parse_qs(url.query)
        try:
            surah, ayah = int(q["surah"][0]), int(q["ayah"][0])
            n = int(self.headers.get("Content-Length", "0"))
            wave = np.frombuffer(self.rfile.read(n), dtype="<f4").astype(np.float32)
            peak = float(np.max(np.abs(wave))) if wave.size else 0
            if peak > 0:
                wave = wave * (0.9 / peak)  # loudness doesn't matter, only the sounds
            t0 = time.time()
            res = analyse(surah, ayah, wave)
            log(f"{surah}:{ayah}  {len(wave) / 16000:.1f}s audio  score {res['score']}  "
                f"{sum(len(w['issues']) for w in res['words'])} issues  ({time.time() - t0:.1f}s)")
            self.reply(200, res)
        except Exception as e:  # noqa: BLE001
            traceback.print_exc()
            self.reply(500, {"error": f"{type(e).__name__}: {e}"})


def main():
    threading.Thread(target=load_model, daemon=True).start()
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    log(f"Tilawa tajweed checker on http://127.0.0.1:{PORT}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    sys.exit(main())
