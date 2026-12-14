"""Nuottien tunnistus raidasta ja lyhyen, viritetyn, loopattavan samplen rakennus."""
import numpy as np

HOP, WIN, NFFT, LO, HI = 512, 4096, 8192, 36, 96
NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]


def name(m):
    return f"{NAMES[m % 12]}{m // 12 - 1}"


def hz(m, tune=0.0):
    return 440 * 2 ** ((m + tune - 69) / 12)


def stft(x):
    x = np.pad(x, (WIN // 2, WIN))
    n = (len(x) - WIN) // HOP
    idx = np.arange(WIN)[None] + HOP * np.arange(n)[:, None]
    return np.abs(np.fft.rfft(x[idx] * np.hanning(WIN), NFFT)).T.astype("float32")


def tuning(S, sr):
    """Koko raidan poikkeama A=440-virityksestä puolisävelaskeleina."""
    m = S[:, S.sum(0) > np.percentile(S.sum(0), 40)].mean(1)
    f = np.arange(len(m)) * sr / NFFT
    pk = [i for i in range(3, len(m) - 2) if m[i] > m[i - 1] and m[i] >= m[i + 1] and 150 < f[i] < 3000]
    z = 0
    for i in pk:
        a, b, c = np.log(m[i - 1:i + 2] + 1e-9)
        p = i + 0.5 * (a - c) / (a - 2 * b + c - 1e-12)
        z += m[i] * np.exp(2j * np.pi * (69 + 12 * np.log2(p * sr / NFFT / 440)))
    return float(np.angle(z) / 2 / np.pi) if pk else 0.0


def transcribe(x, sr):
    """Harmoninen NMF: jokaisella sävelellä on vain omat kerrannaisensa, ja niiden suhteet opitaan raidasta."""
    S = stft(x)
    tune = tuning(S, sr)
    top = int(6000 / sr * NFFT)
    V = np.sqrt(S[:top]) + 1e-6
    f = np.arange(top) * sr / NFFT
    ms = np.arange(LO, HI + 1)
    W = np.full((top, len(ms)), 0.0, "float32")
    for j, m in enumerate(ms):
        for h in range(1, 13):
            c = hz(m, tune) * h
            if c > f[-1]:
                break
            W[:, j] += 0.75 ** (h - 1) * np.maximum(0, 1 - np.abs(f - c) / (1.9 * sr / WIN)) ** 1
    noise = np.ones((top, 2), "float32")                       # kohina ja iskut eivät kuulu nuoteille
    noise[:, 1] = np.linspace(1, 0.05, top)
    W = np.hstack([W, noise])
    W /= W.sum(0) + 1e-9
    H = np.full((W.shape[1], V.shape[1]), V.mean(), "float32")
    for it in range(90):
        H *= (W.T @ (V / (W @ H + 1e-6))) / (W.sum(0)[:, None] + 0.12)
        if it > 25 and it % 3 == 0:
            W *= ((V / (W @ H + 1e-6)) @ H.T) / (H.sum(1) + 1e-6)
            W /= W.sum(0) + 1e-9
    A = H[:-2]
    ref = np.percentile(A.max(0), 90) + 1e-9
    found = []
    for j, m in enumerate(ms):
        a = np.convolve(A[j], np.ones(3) / 3, "same")
        d = np.zeros_like(a)
        d[4:] = a[4:] - a[:-4]
        k = 1
        while k < len(a) - 1:
            if d[k] > 0.13 * ref and d[k] >= d[k - 1] and d[k] >= d[k + 1]:
                pk = k + int(np.argmax(a[k:k + 8]))
                if a[pk] > 0.25 * ref:
                    e = pk
                    while e < len(a) - 1 and a[e] > 0.35 * a[pk] and not (e > pk + 5 and d[e] > 0.13 * ref and d[e] >= d[e + 1]):
                        e += 1
                    found.append({"m": int(m), "t": max(0, k - 2) * HOP / sr, "dur": max(0.04, (e - k + 2) * HOP / sr), "v": float(a[pk] / ref)})
                    k = max(pk, k + 5)
                    continue
            k += 1
    found.sort(key=lambda n: (n["t"], -n["v"]))
    out = []
    for n in found:                                            # oktaavi- ja kvinttihaamut pois
        if any(o is not n and abs(o["t"] - n["t"]) < 0.05 and n["m"] - o["m"] in (12, 19, 24, 28) and n["v"] < 0.6 * o["v"] for o in found):
            continue
        out.append(n)
    return tidy(out), tune


def tidy(notes):
    """Heikot haamut, saman nuotin kaksoisalut ja viereisten sävelten vuodot pois."""
    keep = []
    for n in sorted(notes, key=lambda n: -n["v"]):
        near = [o for o in notes if abs(o["t"] - n["t"]) < 0.5]
        if n["v"] < 0.45 * max(o["v"] for o in near):
            continue
        if any((o["m"] == n["m"] and abs(o["t"] - n["t"]) < 0.12) or (abs(o["m"] - n["m"]) <= 1 and abs(o["t"] - n["t"]) < 0.07) for o in keep):
            continue
        keep.append(n)
    return sorted(keep, key=lambda n: n["t"])


def grid(notes):
    """Nuottien rytmiyksikkö sekunteina. Mitataan nuottien väleistä eikä koko raidan vaiheesta, jolloin leikkauskohdat eivät haittaa."""
    t = np.array([n["t"] for n in notes])
    w = np.array([min(1.0, n["v"]) ** 2 for n in notes])
    if len(t) < 4:
        return 0.125, 0.0
    i, j = np.triu_indices(len(t), 1)
    d = t[j] - t[i]
    ok = (d > 0.06) & (d < 1.6)
    d, p = d[ok], (w[i] * w[j])[ok]
    if not len(d):
        return 0.125, 0.0
    qs = np.geomspace(0.085, 0.42, 1400)
    s = np.array([(p * np.cos(2 * np.pi * d / q)).sum() for q in qs]) / p.sum()
    k = np.flatnonzero(s >= 0.72 * s.max())[-1]                # pisin yksikkö, joka selittää välit lähes yhtä hyvin kuin paras
    while k > 0 and s[k - 1] > s[k]:
        k -= 1
    return float(qs[k]), float(s[k])


def clean(x, sr, m, tune, t, dur):
    """Yksi nuotti erilleen: säilytä vain sen omat kerrannaiset sekä alun isku."""
    a = max(0, int((t - 0.012) * sr))
    seg = x[a:a + int((dur + 0.05) * sr)]
    n, hop, pad = 2048, 256, 2048
    y = np.pad(seg, ((pad, pad), (0, 0)))
    win, out, norm = np.hanning(n), np.zeros_like(y), np.zeros(len(y))
    f = np.arange(8192 // 2 + 1) * sr / 8192
    f0 = hz(m, tune)
    h = np.maximum(1, np.round(f / f0))
    width = np.maximum(0.62 * sr / n * 1.6, f * 0.006)
    mask = np.clip(1.6 - np.abs(f - h * f0) / width, 0, 1) * (f > f0 * 0.7)
    for s in range(0, len(y) - n, hop):
        early = np.clip(1 - (s + n / 2 - pad - 0.012 * sr) / (0.02 * sr), 0, 1)     # iskun kohdalla päästetään kirkkaat äänet läpi
        g = np.maximum(mask, early * 0.7 * (f > 2.5 * f0))
        for c in range(y.shape[1]):
            out[s:s + n, c] += np.fft.irfft(np.fft.rfft(y[s:s + n, c] * win, 8192) * g)[:n] * win
        norm[s:s + n] += win ** 2
    out = (out / np.maximum(norm, 0.2)[:, None])[pad:pad + len(seg)]
    e = np.abs(out).max(1)
    i = int(np.argmax(e > 0.2 * np.percentile(e, 95)))        # ikkunoinnin levittämä esikaiku pois, jotta isku on terävä
    return out[max(0, i - 40):]


def exact_hz(y, sr, f0):
    """Nuotin tarkka perustaajuus autokorrelaatiolla."""
    s = y.mean(1)[int(0.02 * sr):]
    s = s[:int(0.35 * sr)]
    if len(s) < 4 * sr / f0:
        return f0
    ac = np.fft.irfft(np.abs(np.fft.rfft(s, 1 << 17)) ** 2)
    k = max(1, min(8, int(len(s) / (sr / f0) / 3)))            # mitataan k jakson päästä, jolloin tarkkuus paranee
    L = k * sr / f0
    r = np.arange(int(L * 0.985), int(L * 1.015) + 2)
    i = int(r[np.argmax(ac[r])])
    a, b, c = ac[i - 1:i + 2]
    p = i + (0.5 * (a - c) / (a - 2 * b + c) if a - 2 * b + c else 0)
    return float(sr / p * k) if abs(12 * np.log2(sr / p * k / f0)) < 0.3 else f0


def steady(s, P, a, b):
    """Pisin jakso, jossa aaltomuoto pysyy samana. Seuraavan nuotin alku näkyy heti muodon muutoksena."""
    n = int(round(P * 2))
    win = np.hanning(n)
    starts = np.arange(a, max(a + 1, b - n - int(P)), P)
    per = []
    for q in starts:                                           # sama vaihe joka jaksolle, pieni siirto sallitaan
        q = int(round(q))
        per.append(np.abs(np.fft.rfft(s[q:q + n] * win, 4 * n))[: 4 * n // 4])
    if len(per) < 3:
        return a, b
    M = np.array(per)
    M /= np.linalg.norm(M, axis=1)[:, None] + 1e-9
    C = M @ M.T
    best = (0, 0, len(per) - 1)
    for limit in (0.97, 0.95, 0.92, 0.88):
        for i in range(len(per)):
            j = i
            while j + 1 < len(per) and C[i:j + 1, j + 1].min() > limit:
                j += 1
            if j - i > best[0]:
                best = (j - i, i, j)
        if best[0] * P >= 0.03 * 44100 or best[0] >= 8:
            break
    return int(starts[best[1]]), int(min(b, starts[best[2]] + n))


def make_sample(x, sr, note, tune, loop=True):
    """Palauttaa (ääni, taajuus, loopin alku, loopin loppu, vaimenemisaika s)."""
    y = clean(x, sr, note["m"], tune, note["t"], note["dur"])
    f = exact_hz(y, sr, hz(note["m"], tune))
    P = sr / f
    mono = y.mean(1)
    k = max(1, int(0.01 * sr))
    env = np.sqrt(np.convolve(mono ** 2, np.ones(int(P) * 2) / (int(P) * 2), "same")) + 1e-6
    pk = int(np.argmax(env))
    tail = np.arange(pk, len(env) - k)
    tail = tail[env[tail] > 0.15 * env[pk]]
    slope = np.polyfit(tail / sr, np.log(env[tail]), 1)[0] if len(tail) > 0.05 * sr else -4.0
    decay = float(np.clip(-1 / min(slope, -0.2), 0.08, 5))     # aikavakio
    ls = le = per = 0
    if loop:
        # Vaimeneminen oikaistaan ennen looppia, ja sama vaimeneminen palautetaan verhokäyrällä soitettaessa.
        on = int(np.argmax(env > 0.6 * env[pk]))               # loopin saa aloittaa heti, kun nuotti on syttynyt
        flat = np.clip(env[pk] / env, 1, 8)
        flat[:on] = flat[on]
        z = y * flat[:, None]
        end = int(min(len(z) - k, max(on + 6 * P, (note["dur"] + 0.01) * sr)))
        first = int(max(P, min(on + 0.015 * sr, end - 5 * P)))
        s = z.mean(1)
        first, end = steady(s, P, first, end)
        best = (-2, 0, 0, 0)
        for per in range(max(2, int(min(0.015 * sr, 0.5 * (end - first)) / P)), max(2, int((end - first) / P)) + 1):
            ln = int(round(per * P))
            if end - ln < first or ln < 32:
                break
            w = int(min(P * 1.5, 0.01 * sr) + 8)
            for b in range(end, max(first + ln, end - int(P * 2)), -max(1, int(P / 24))):
                u, v = s[b - ln - w:b - ln], s[b - w:b]
                if len(u) < w:
                    continue
                q = float((u * v).sum() / (np.sqrt((u * u).sum() * (v * v).sum()) + 1e-9)) + 0.006 * np.log(per + 1)
                if q > best[0]:
                    best = (q, b - ln, b, per)
        _, ls, le, per = best
        if le - ls > 32:
            n = int(min((le - ls) * 0.8, 0.04 * sr, ls))       # ristihäivytys: loopin loppu liukuu loopin alkua edeltävään ääneen
            r = np.linspace(0, 1, n)[:, None]
            z[le - n:le] = z[le - n:le] * np.cos(r * np.pi / 2) ** 2 + z[ls - n:ls] * np.sin(r * np.pi / 2) ** 2
            y = z[:le + 4]
            f = per * sr / (le - ls)                           # looppi määrää soivan sävelen, joten viritys lasketaan siitä
        else:
            ls = le = 0
    if not le:
        r = min(len(y) // 3, int(0.03 * sr))
        y[-r:] *= np.linspace(1, 0, r)[:, None]
    y = y / (np.abs(y).max() + 1e-9) * 0.9
    n = min(30, len(y) // 8)
    y[:n] *= np.linspace(0, 1, n)[:, None]
    return y.astype("float32"), f, int(ls), int(le), decay


def quantize(notes, unit):
    """Nuotit riveille. Vaihe seuraa soittoa, joten pieni tempon vaellus ei kasaudu."""
    rows, row, at = {}, 0, None
    for i, n in enumerate(notes):
        if at is None:
            at = n["t"]
        step = round((n["t"] - at) / unit)
        row += step
        at += step * unit
        at += 0.25 * min(1, n["v"]) * (n["t"] - at)
        k = (row, n["m"])
        if k not in rows or rows[k]["vel"] < n["v"]:
            rows[k] = {"row": row, "midi": n["m"], "name": name(n["m"]), "vel": round(min(1.0, n["v"]), 2), "rows": max(1, round(n["dur"] / unit)), "time_s": round(n["t"], 2), "id": i}
    return sorted(rows.values(), key=lambda n: (n["row"], n["midi"]))


def candidates(x, sr, notes, tune, count=8):
    """Parhaat lähdenuotit mittareineen: eristys, harmonisuus, loopin laatu."""
    from collections import Counter
    common = Counter(n["m"] for n in notes)
    mid = float(np.median([n["m"] for n in notes]))
    rated = []
    for i, n in enumerate(notes):
        a, b = int(n["t"] * sr), int((n["t"] + n["dur"]) * sr)
        seg = x[a:b]
        if len(seg) < 0.06 * sr:
            continue
        c = clean(x, sr, n["m"], tune, n["t"], n["dur"])
        clarity = float(min(1, (c ** 2).sum() / ((seg ** 2).sum() + 1e-9)))
        before = float(np.sqrt((x[max(0, a - int(0.04 * sr)):max(1, a - int(0.005 * sr))] ** 2).mean() + 1e-12) / (np.sqrt((seg ** 2).mean()) + 1e-9))
        score = clarity + 0.5 * min(n["dur"], 0.5) / 0.5 + 0.25 * min(1, n["v"]) - 0.25 * min(1, before) - 0.012 * abs(n["m"] - mid) + 0.03 * min(4, common[n["m"]])
        rated.append({"id": i, "note": name(n["m"]), "midi": n["m"], "time_s": round(n["t"], 2), "length_s": round(n["dur"], 2), "level": round(min(1, n["v"]), 2),
                      "clarity": round(clarity, 2), "bleed_before": round(before, 2), "score": round(score, 2)})
    rated.sort(key=lambda r: -r["score"])
    best, seen = [], Counter()
    for r in rated:                                            # enintään kolme samasta sävelestä, jotta valikoima kattaa rekisterin
        if seen[r["midi"]] < 3:
            best.append(r)
            seen[r["midi"]] += 1
    return best[:count]
