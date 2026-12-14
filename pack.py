"""Biisitiedoston häviötön pakkaus: samplet FLAC-muotoon. Selain näkee aina tavallisen STK1-tiedoston."""
import io, json, struct
from concurrent.futures import ThreadPoolExecutor

import numpy as np, soundfile as sf

MAGIC = b"STKF"


def flac(x):
    o = io.BytesIO()
    with sf.SoundFile(o, "w", 44100, x.shape[1], subtype="PCM_16", format="FLAC", compression_level=0.8) as f:
        for i in range(0, len(x), 65536):
            f.write(x[i:i + 65536])
    return o.getvalue()


def vorbis(x):
    """Häviöllinen, mutta näytteelleen oikeassa kohdassa. MP3 ei kelpaa: se siirtää ääntä ja sotkisi loopit ja tahtien saumat."""
    o = io.BytesIO()
    with sf.SoundFile(o, "w", 44100, x.shape[1], subtype="VORBIS", format="OGG", compression_level=0.3) as f:
        for i in range(0, len(x), 4096):                       # libsndfile kaatuu, jos Vorbisille antaa pitkän pätkän kerralla
            f.write(x[i:i + 4096])
    return o.getvalue()


def layout(raw):
    """(alkuosa ennen ääntä, [(kanavien tavumäärät)]) tai None, jos tiedosto ei ole odotetun muotoinen."""
    if raw[:4] != b"STK1":
        return None
    n = struct.unpack("<I", raw[4:8])[0]
    h = json.loads(raw[8:8 + n])
    head = 8 + n + sum(p["n"] for p in h["patterns"])
    parts = [[i[c]["n"] for c in "LR" if i[c]] for i in h["insts"] if i]
    return (head, parts) if head + sum(map(sum, parts)) == len(raw) else None


def pack(raw, small=False):
    """Palauttaa pakatun tiedoston, tai alkuperäisen, jos pakkaus ei auta tai purettu tulos poikkeaisi tavunkaan vertaa.
    small: pitkät samplet häviöllisesti, lyhyet ja loopit yhä häviöttömästi."""
    try:
        at_parts = layout(raw)
        if not at_parts or len(raw) < 200_000:
            return raw
        at, parts = at_parts
        head, jobs = raw[:at], []
        for p in parts:
            blocks = []
            for n in p:
                blocks.append(raw[at:at + n])
                at += n
            jobs.append(blocks)

        def one(b):
            if len(b[0]) < 8192 or len({len(x) for x in b}) > 1:
                return {"raw": [len(x) for x in b]}, b"".join(b)
            x = np.stack([np.frombuffer(x, "<i2") for x in b], 1)
            best = flac(x)
            if small and len(x) > 60000:                       # lyhyen loopin sauma ei siedä häviöllistä pakkausta
                v = vorbis(x)
                y = wave(v, len(x))
                err = ((y.astype("float64") - x) ** 2).sum() / ((x.astype("float64") ** 2).sum() + 1)
                if len(v) < 0.8 * len(best) and err < 0.1:
                    return {"ch": len(b), "frames": len(x)}, v
            return {"ch": len(b)}, best

        with ThreadPoolExecutor(8) as ex:
            done = list(ex.map(one, jobs))
        meta = json.dumps({"head": len(head), "blobs": [{**m, "n": len(d)} for m, d in done]}).encode()
        out = b"".join([MAGIC, struct.pack("<I", len(meta)), meta, head, *[d for _, d in done]])
        back = unpack(out)
        good = len(back) == len(raw) and back[:len(head)] == head if small else back == raw
        return out if len(out) < 0.95 * len(raw) and good else raw
    except Exception as e:
        print("pakkaus ohitettu:", e, flush=True)
        return raw


def wave(d, n):
    with sf.SoundFile(io.BytesIO(d)) as f:
        x = np.concatenate([b for b in f.blocks(65536, dtype="float32", always_2d=True)])
    x = x[:n] if len(x) >= n else np.pad(x, ((0, n - len(x)), (0, 0)))
    return np.clip(np.round(x * 32768), -32768, 32767).astype("<i2")


def unpack(data):
    if data[:4] != MAGIC:
        return data
    n = struct.unpack("<I", data[4:8])[0]
    meta = json.loads(data[8:8 + n])
    at = 8 + n + meta["head"]
    head, jobs = data[8 + n:at], []
    for b in meta["blobs"]:
        jobs.append((b, data[at:at + b["n"]]))
        at += b["n"]

    def one(job):
        b, d = job
        if "raw" in b:
            return d
        x = wave(d, b["frames"]) if "frames" in b else sf.read(io.BytesIO(d), dtype="int16", always_2d=True)[0]
        return x.T.astype("<i2").tobytes()                     # ensin koko vasen, sitten koko oikea, kuten STK1:ssä

    with ThreadPoolExecutor(8) as ex:
        return b"".join([head, *ex.map(one, jobs)])
