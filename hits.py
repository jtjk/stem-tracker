"""Rummut ja muut iskut: lyönnin leikkaus ja puhdistus niin, että isku, kohina ja häntä säilyvät."""
import numpy as np

from phrases import H, W, spec, unspec

HO, WO = 128, 1024      # iskujen haun askel ja ikkuna
LEAD = 0.004            # ääntä ennen iskua (s)


def bands(sr, n=28):
    f = np.arange(WO // 2 + 1) * sr / WO
    e = np.geomspace(40, 15000, n + 1)
    M = np.array([(f >= a) & (f < max(b, a + sr / WO)) for a, b in zip(e[:-1], e[1:])], "float64")
    return M / np.maximum(M.sum(1), 1)[:, None]


def onsets(m, sr):
    """Kaikki iskut: [(näyte, voimakkuus)]. Tarkka kohta haetaan aaltomuodosta."""
    m = np.pad(m, (WO, WO))
    n = (len(m) - WO) // HO
    S = np.abs(np.fft.rfft(m[np.arange(WO)[None] + HO * np.arange(n)[:, None]] * np.hanning(WO)))
    B = np.log1p(300 * S @ bands(sr).T)
    d = np.zeros(n)
    d[4:] = np.maximum(0, B[4:] - B[:-4]).sum(1)
    w = int(0.4 * sr / HO)
    pad = np.pad(d, w, mode="edge")
    base = np.array([np.median(pad[i:i + 2 * w + 1:4]) for i in range(n)])
    thr = base + max(0.16 * np.percentile(d, 99.5), 1.5)
    g, out, last = int(0.045 * sr / HO), [], -10 ** 9
    for i in range(g, n - g):
        if d[i] > thr[i] and d[i] == d[i - g:i + g + 1].max() and i - last > g:
            c = i * HO - WO // 2                               # karkea kohta, tarkennetaan energian nousuun
            a, b = max(0, c - int(0.012 * sr)), c + int(0.022 * sr)
            e = np.abs(m[WO + a:WO + b])
            e = np.convolve(e, np.ones(24) / 24, "same")
            if len(e) < 100:
                continue
            lo, hi = np.percentile(e[: len(e) // 4], 50), e.max()
            k = int(np.argmax(e > lo + 0.25 * (hi - lo)))
            out.append((a + k, float(d[i])))
            last = i
    return out


def describe(m, sr, s, e):
    """Iskun sointi: kaistat alussa ja hännässä, kirkkaus, kesto."""
    M = bands(sr)
    seg = np.pad(m[s:min(e, s + int(0.25 * sr))], (0, WO * 2))
    F = []
    for a in (0, int(0.02 * sr), int(0.06 * sr)):
        F.append((np.abs(np.fft.rfft(seg[a:a + WO] * np.hanning(WO))) ** 2) @ M.T)
    F = np.array(F) * np.geomspace(1, 300, len(M))[None]     # ylärekisteri mukaan vertailuun, muuten basari peittää virvelin
    f = np.log10(F / (F.max() + 1e-15) + 1e-4).ravel()
    P = np.abs(np.fft.rfft(seg[:WO * 2] * np.hanning(WO * 2))) ** 2
    fr = np.arange(len(P)) * sr / (WO * 2)
    cen = float((P * fr).sum() / (P.sum() + 1e-12))
    low = float(P[fr < 160].sum() / (P.sum() + 1e-12))
    env = np.sqrt(np.convolve(m[s:e] ** 2, np.ones(256) / 256, "same") + 1e-14)
    pk = int(np.argmax(env[: int(0.05 * sr)])) if len(env) else 0
    below = np.flatnonzero(env[pk:] < 0.1 * env[pk])
    return {"f": f, "centroid": cen, "low": low, "decay": (below[0] if len(below) else len(env) - pk) / sr, "rms": float(np.sqrt((m[s:s + int(0.06 * sr)] ** 2).mean()) + 1e-9),
            "loud": float(np.sqrt(P[fr > 60] @ np.minimum(1, fr[fr > 60] / 1500) / len(P)) + 1e-9)}


def guess(h):
    if h["low"] > 0.45 and h["centroid"] < 900:
        return "basari"
    if h["centroid"] > 5200:
        return "haitsu" if h["decay"] < 0.12 else "avohaitsu"
    return "tom" if h["centroid"] < 900 else "virveli"


def find(m, sr):
    on = onsets(m, sr)
    top = max([p for _, p in on], default=0)
    hs = []
    for i, (s, p) in enumerate(on):
        e = min(on[i + 1][0] if i + 1 < len(on) else len(m), s + int(1.5 * sr), len(m))
        if e - s > 0.03 * sr:
            hs.append({"s": s, "e": e, "p": p / top, **describe(m, sr, s, e)})
    ref = np.percentile([h["loud"] for h in hs], 95) if hs else 0
    return [h for h in hs if h["loud"] > 0.06 * ref]           # hiljainen kolina ei ole lyönti


def alike(a, b):
    x, y = a["f"] - a["f"].mean(), b["f"] - b["f"].mean()
    return float((x * y).sum() / (np.linalg.norm(x) * np.linalg.norm(y) + 1e-12))


def group(hs, most=7, limit=0.84):
    """Samat rummut samaan ryhmään (keskiarvoketjutus)."""
    G = [[i] for i in range(len(hs))]
    C = np.array([[alike(a, b) for b in hs] for a in hs])
    while len(G) > 1:
        q, i, j = max((C[np.ix_(G[i], G[j])].mean(), i, j) for i in range(len(G)) for j in range(i))
        if q < limit and len(G) <= most:
            break
        G[j] += G[i]
        G.pop(i)
    return sorted(G, key=lambda g: -len(g)), C


def quiet(x, sr):
    """Taustan spektri raidan hiljaisimmista hetkistä."""
    S = np.abs(spec(x.mean(1)))[4:-4]
    e = (S ** 2).sum(1)
    e2 = e[e > e.max() * 1e-9]
    if len(e2) < 12:
        return np.zeros(S.shape[1])
    return np.median(S[e <= np.percentile(e2, 8)], axis=0)


def cut(x, sr, h, same, noise):
    """Yksi lyönti puhtaana. same = saman rummun muut lyönnit."""
    m, lead = x.mean(1), int(LEAD * sr)
    a = max(0, h["s"] - lead)
    n = h["e"] - int(0.006 * sr) - a if h["e"] < len(x) else h["e"] - a
    y = x[a:a + n].astype("float64")
    own = np.abs(spec(y.mean(1)))
    g = np.ones_like(own)
    used = 0
    mags = []
    for o in same:                                             # kohdista muut lyönnit tähän
        b = o["s"] - (h["s"] - a)
        w = int(0.03 * sr)
        if b - 200 < 0 or b + n + 200 > len(x):
            continue
        r = m[a:a + w]
        k = max(range(-160, 161, 4), key=lambda k: abs(float((r * m[b + k:b + k + w]).sum())))
        seg = m[b + k:b + k + n].copy()
        stop = o["e"] - (b + k)                                # seuraavan lyönnin yli ei verrata
        S = np.abs(spec(seg)) * h["rms"] / o["rms"]
        ok = np.arange(len(S)) * H < stop
        S[~ok] = np.nan
        mags.append(S)
    if len(mags) >= 3:
        Z = np.array(mags + [own])
        have = np.isfinite(Z).sum(0)
        ref = np.nan_to_num(np.nanmedian(Z, axis=0), nan=np.inf)
        ref = np.where(have >= 3, ref, np.inf)
        ref = np.maximum(ref, 0.8 * np.maximum(np.roll(ref, 1, 0), np.roll(ref, -1, 0)))
        ref = np.maximum(ref, 0.9 * np.maximum(np.roll(ref, 2, 1), np.roll(ref, -2, 1)))
        # Lyönti itse on satunnaista kohinaa, joten siihen saa jäädä runsaasti vaihtelua: vain selvästi ylimääräinen vaimenee
        q = np.minimum(1, 1.7 * ref / (own + 1e-12))
        g *= np.clip(q, 0.12, 1)
        used = len(mags)
    # Taustakohina pois samalla kun häntä hiljenee; iskun aikana ei kosketa mihinkään
    g *= np.clip(1 - (1.8 * noise[None] / (own + 1e-12)) ** 2, 0.05, 1) ** 0.5
    g = np.stack([np.convolve(r, [0.25, 0.5, 0.25], "same") for r in np.pad(g, ((0, 0), (1, 1)), mode="edge")])[:, 1:-1]
    z = np.stack([unspec(spec(y[:, c]) * g, n) for c in range(y.shape[1])], 1)
    k = min(n, lead + int(0.012 * sr))                         # itse isku suoraan alkuperäisestä, jotta terävyys säilyy
    r = np.clip((np.arange(n) - k) / (0.006 * sr) + 1, 0, 1)[:, None]
    z = y * (1 - r) + z * r
    env = np.sqrt(np.convolve((z ** 2).mean(1), np.ones(512) / 512, "same"))
    live = np.flatnonzero(env > env.max() * 0.003)
    end = int(min(n, (live[-1] if len(live) else n) + 0.01 * sr))
    z = z[:end]
    f = min(len(z) // 3, int((0.03 if end == n else 0.012) * sr))
    z[-f:] *= (np.cos(np.linspace(0, np.pi, f)) / 2 + 0.5)[:, None]
    z[:min(20, len(z))] *= np.linspace(0, 1, min(20, len(z)))[:, None]
    return z, used


def best(hs, g, C, sr):
    """Ryhmän edustavin lyönti: muiden kaltainen, voimakas ja rauhassa soiva."""
    top = max(hs[i]["rms"] for i in g)
    return max(g, key=lambda i: C[i, g].mean() + 0.25 * min(1, (hs[i]["e"] - hs[i]["s"]) / sr / 0.35) + 0.25 * hs[i]["rms"] / top)


def tonal(m, sr):
    """0 = isku tai kohina, 1 = soiva sävel. Sävel pysyy samoilla taajuuksilla iskun jälkeenkin."""
    hs = find(m, sr)
    if not hs:
        return 0.0
    v = []
    for h in sorted(hs, key=lambda h: -h["rms"])[:12]:
        a, b = h["s"] + int(0.03 * sr), min(h["e"], h["s"] + int(0.2 * sr))
        if b - a < 0.05 * sr:
            continue
        P = np.abs(np.fft.rfft(m[a:b] * np.hanning(b - a), 16384)) ** 2
        f = np.arange(len(P)) * sr / 16384
        k = (f > 170) & (f < 5000)
        P, e_all = P[k], (P[f > 40]).sum() + 1e-15
        pk = np.sort(np.array([P[i - 40:i + 40].sum() for i in np.argsort(P)[::-1][:400:40] if i >= 40]))[::-1][:4].sum() if len(P) > 100 else 0
        flat = np.exp(np.log(P + 1e-15).mean()) / (P.mean() + 1e-15)
        v.append((min(1, pk / e_all) * (1 - min(1, flat * 6)), h["rms"] * min(1, h["decay"] / 0.12)))
    return float(sum(a * b for a, b in v) / (sum(b for _, b in v) + 1e-12)) if v else 0.0
