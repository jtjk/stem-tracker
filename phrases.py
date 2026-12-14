"""Toistuvat kuviot loopeiksi alkuperäisellä äänellä: tarkka leikkaus, puhdistus toistoja vertaamalla ja saumaton looppi."""
import numpy as np

W, H = 2048, 256
PRE = 0.06      # ääntä ennen kuviota (s): sauman ristihäivytystä varten


def spec(y):
    win = np.hanning(W)
    y = np.pad(y, (W, W))
    n = 1 + (len(y) - W) // H
    return np.fft.rfft(y[np.arange(W)[None] + H * np.arange(n)[:, None]] * win)


def unspec(F, length):
    win = np.hanning(W)
    f = np.fft.irfft(F, W) * win
    o, d = np.zeros(W + H * len(f)), np.zeros(W + H * len(f))
    for i, r in enumerate(f):
        o[i * H:i * H + W] += r
        d[i * H:i * H + W] += win ** 2
    return (o / np.maximum(d, 1e-3))[W:W + length]


def attack(m, sr, t):
    """Iskun tarkka alku kohdan t lähellä (näytteinä)."""
    h, w = 64, 512
    a = max(0, int((t - 0.05) * sr))
    seg = m[a:a + int(0.13 * sr) + w]
    if len(seg) < w * 3:
        return int(t * sr)
    n = (len(seg) - w) // h
    S = np.log1p(200 * np.abs(np.fft.rfft(seg[np.arange(w)[None] + h * np.arange(n)[:, None]] * np.hanning(w)))[:, 2:])
    k = 4
    d = np.maximum(0, S[k:] - S[:-k]).sum(1) * np.exp(-((np.arange(n - k) * h / sr - 0.06) / 0.045) ** 2)
    return a + (int(np.argmax(d)) + k) * h + w // 2 - int(0.012 * sr)


def flux(m, sr):
    h, w = 128, 1024
    n = (len(m) - w) // h
    S = np.log1p(100 * np.abs(np.fft.rfft(m[np.arange(w)[None] + h * np.arange(n)[:, None]] * np.hanning(w)))[:, 3:120])
    f = np.maximum(0, S[4:] - S[:-4]).sum(1)
    return f - np.convolve(f, np.ones(101) / 101, "same"), h / sr


def period(m, sr, t0, t1, cycle):
    """Kierron tarkka pituus: millä siirrolla iskut osuvat toistensa päälle 1-4 kierron päässä."""
    f, dt = flux(m[int(max(0, t0) * sr):int(t1 * sr)], sr)
    f = np.convolve(f, np.hanning(9) / np.hanning(9).sum(), "same")
    best = (-1, cycle)
    i = np.arange(len(f))
    for T in np.linspace(cycle * 0.96, cycle * 1.04, 161):
        q = c = 0
        for k in (1, 2, 3, 4):
            g = np.interp(i + k * T / dt, i, f, right=0)
            ok = i + k * T / dt < len(f)
            if ok.sum() > T / dt:
                q += (f[ok] * g[ok]).sum() / (np.sqrt((f[ok] ** 2).sum() * (g[ok] ** 2).sum()) + 1e-9)
                c += 1
        if c and q / c > best[0]:
            best = (q / c, float(T))
    return best[1]


def features(m, a, n, sr):
    """Kuvion sointi ajassa, äänenvoimakkuudesta riippumatta."""
    a = max(0, a)
    S = np.abs(spec(m[a:a + n]))[:, 5:220] ** 0.5
    return S / (np.linalg.norm(S) + 1e-9)


def build(x, sr, variants, cycle):
    """variants: lista alkuaikalistoja. Palauttaa (ääni, viipaleet, kuvion pituus, tiedot)."""
    m = x.mean(1)
    hits = [sorted({attack(m, sr, t) for t in v}) for v in variants]
    ts = [h / sr for v in hits for h in v]
    cycle = period(m, sr, min(ts) - 0.1, min(max(ts) + cycle, min(ts) + 16 * cycle), cycle)
    n, pre = int(round(cycle * sr)), int(PRE * sr)
    out, slices, info = [], [], []
    for v in hits:
        ok = [h for h in v if h - pre >= 0 and h + n + pre <= len(x)] or [h for h in v if h + n <= len(x)]
        if not ok:
            continue
        # Kohdista toistot toisiinsa ja pudota ne, jotka eivät ole samaa kuviota
        F = [features(m, h, n, sr) for h in ok]
        C = np.array([[float((a[:min(len(a), len(b))] * b[:min(len(a), len(b))]).sum()) for b in F] for a in F])
        mid = int(np.argmax(np.median(C, axis=1)))
        step = int(0.004 * sr)
        for i, h in enumerate(ok):
            if i != mid:
                s = [(float((features(m, h + k * step, n, sr) * F[mid]).sum()) if 0 <= h + k * step <= len(x) - n else -1, k) for k in range(-10, 11)]
                q, k = max(s)
                ok[i], C[mid, i] = h + k * step, q
        if len(ok) > 1:                                        # vertailukohta ei saa voittaa vain siksi, että se on täysin itsensä kaltainen
            C[mid, mid] = float(np.mean([C[mid, i] for i in range(len(ok)) if i != mid]))
        keep = [i for i in range(len(ok)) if C[mid, i] > 0.75 * np.median(C[mid])]
        rms = {i: float(np.sqrt((m[ok[i]:ok[i] + n] ** 2).mean()) + 1e-9) for i in keep}

        def seam(h):
            """Paras looppipituus ja sauman laatu: kuvion loppu vastaan ääni juuri ennen kuvion alkua."""
            w = int(0.03 * sr)
            if h - w < 0:
                return -1.0, n
            u = m[h - w:h]
            best = (-1.0, n)
            for L in range(n - int(0.006 * sr), n + int(0.006 * sr)):
                z = m[h + L - w:h + L]
                if len(z) == w:
                    q = float((u * z).sum() / (np.sqrt((u * u).sum() * (z * z).sum()) + 1e-9))
                    if q > best[0]:
                        best = (q, L)
            return best

        top = max(rms.values())
        seams = {i: seam(ok[i]) for i in keep}
        crest = {i: float(np.abs(m[ok[i]:ok[i] + n]).max() / rms[i]) for i in keep}      # kolahdus nostaa huippua mutta ei tehoa
        low = min(crest.values())
        score = {i: C[mid, i] + 0.35 * seams[i][0] + 0.15 * rms[i] / top - 0.06 * max(0, crest[i] - 1.3 * low) for i in keep}
        b = max(score, key=score.get)
        h, (q, L) = ok[b], seams[b]
        a0 = max(0, h - pre)
        y = x[a0:h + L + 64].astype("float64")
        removed = 0.0
        others = [i for i in keep if ok[i] - (h - a0) >= 0 and ok[i] - (h - a0) + len(y) <= len(x)]
        if len(others) >= 3:
            # Mikä toistuu joka kerralla, on soitinta. Muu (puhe, kolina, vuoto) vaimennetaan, sointiin ei kosketa.
            mags = np.array([np.abs(spec(m[ok[i] - (h - a0):ok[i] - (h - a0) + len(y)])) / rms[i] for i in others])
            ref = np.median(mags, axis=0)
            ref = np.maximum(ref, np.maximum(np.roll(ref, 1, 0), np.roll(ref, -1, 0)) * 0.8)     # pieni ajoitusero ei saa syödä iskuja
            ref = np.maximum(ref, np.maximum(np.roll(ref, 1, 1), np.roll(ref, -1, 1)) * 0.8)
            own = np.abs(spec(y.mean(1))) / rms[b]
            g = np.clip(1.4 * ref / (own + 1e-9), 0.1, 1)
            g = (np.roll(g, 1, 0) + 2 * g + np.roll(g, -1, 0)) / 4
            e0 = (y ** 2).sum()
            y = np.stack([unspec(spec(y[:, c]) * g, len(y)) for c in range(y.shape[1])], 1)
            removed = float(1 - (y ** 2).sum() / (e0 + 1e-12))
        ls, le = h - a0, h - a0 + L
        k = min(int(0.02 * sr), ls)
        if k > 16:
            c = float((y[le - k:le] * y[ls - k:ls]).sum() / (np.sqrt((y[le - k:le] ** 2).sum() * (y[ls - k:ls] ** 2).sum()) + 1e-12))
            r = np.linspace(0, 1, k)[:, None]
            c = min(1, max(0, c))
            fi, fo = r, 1 - r
            g = np.sqrt(fi ** 2 + fo ** 2 + 2 * c * fi * fo)   # äänenvoimakkuus pysyy saumassa tasaisena
            y[le - k:le] = (y[le - k:le] * fo + y[ls - k:ls] * fi) / g
        y = y[: le + 4]
        y /= np.sqrt((y[ls:le] ** 2).mean()) + 1e-9            # kuviot samalle voimakkuudelle
        at = sum(len(o) for o in out)
        out.append(y)
        slices.append({"s": at + ls, "ls": at + ls, "le": at + le})
        info.append({"time": h / sr, "repeats": len(keep), "cleaned": len(others) if len(others) >= 3 else 0, "seam": round(q, 2), "removed": round(removed, 2),
                     "all": [[round(ok[i] / sr, 3), round(C[mid, i], 2), round(seams[i][0], 2), round(rms[i] / top, 2), round(crest[i], 1)] for i in keep]})
    if not out:
        raise RuntimeError("Kuviosta ei löytynyt yhtään kokonaista toistoa")
    z = np.concatenate(out)
    z *= 0.9 / (np.abs(z).max() + 1e-9)
    return z.astype("float32"), slices, cycle, info
