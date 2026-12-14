#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["demucs==4.0.1", "torch>=2.6,<2.9", "torchaudio>=2.6,<2.9", "soundfile", "numpy<3"]
# ///
"""Stem Tracker -palvelin: staattiset tiedostot, levykirjasto ja raitojen erottelu (Demucs)."""
import lang
import json, re, shutil, subprocess, sys, threading, time, traceback, webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

ROOT = Path(__file__).resolve().parent
LIB, SONGS = ROOT / "library", ROOT / "songs"
SAMPLES = ROOT / "samples"       # kaikille biiseille yhteinen samplekirjasto
AUDIO = {".stk", ".wav", ".aif", ".aiff", ".mp3", ".flac", ".m4a", ".ogg"}
REC = LIB / ".rec"            # käynnissä olevat äänitykset, raakaa float32-stereota
PORT = int(next((a for a in sys.argv[1:] if a.isdigit()), 8303))
MODELS = {"4": "htdemucs", "4ft": "htdemucs_ft", "6": "htdemucs_6s"}
ORDER = ["drums", "bass", "vocals", "guitar", "piano", "other"]
aijobs = {}
jobs = {}                      # id -> {status, progress, error}
gpu = threading.Lock()         # yksi erottelu kerrallaan
models = {}
reclock = threading.Lock()


def slug(s):
    s = re.sub(r"[^\w\-. ]+", "", s, flags=re.UNICODE).strip(" .")[:60]
    return s or "nimeton"


def entry(d):
    stems = [s for s in ORDER if (d / f"{s}.flac").exists()]
    job = jobs.get(d.name, {"status": "done" if stems else "idle", "progress": 0})
    return {"id": d.name, "stems": stems, "time": d.stat().st_mtime,
            "trimmed": (d / "orig" / "mix.flac").exists(), "origStems": any((d / "orig" / f"{s}.flac").exists() for s in ORDER), **job}


def aisample(job, body, q, lg="fi"):
    lang.use(lg)
    try:
        import io, soundfile as sf
        import ai
        x, sr = sf.read(io.BytesIO(body), dtype="float32", always_2d=True)
        job["result"] = ai.run_loops(x, sr, job) if q.get("mode") == "loops" else ai.run_auto(
            x, sr, job, (max(0, int(q.get("a", 0))), min(len(x), int(q.get("b", len(x))))), q.get("lane"), q.get("kind"))
        job["status"] = "done"
    except Exception as e:
        traceback.print_exc()
        job.update(status="error", error=str(e) or type(e).__name__)


def assisted(job, body, lg="fi"):
    lang.use(lg)
    try:
        import assist
        job["result"] = assist.run(json.loads(body), job)
        job["status"] = "done"
    except Exception as e:
        traceback.print_exc()
        job.update(status="error", error=lang.L("Claude ei vastannut: ", "Claude didn't respond: ") + str(e))


def every(change=None):
    """Samplet, jotka tulevat jokaiseen uuteen biisiin. change = (tiedosto, päällä)."""
    f = SAMPLES / ".every.json"
    names = json.loads(f.read_text()) if f.exists() else []
    if change:
        names = [n for n in names if n != change[0]] + ([change[0]] if change[1] else [])
        f.write_text(json.dumps(names, ensure_ascii=False))
    return names


def sample(p):
    return next((f for f in SAMPLES.iterdir() if f.suffix.lower() in AUDIO and slug(f.name) == p), None)


def newdir(name):
    base = id_ = slug(name)
    n = 2
    while (LIB / id_).exists():
        id_, n = f"{base} {n}", n + 1
    (LIB / id_).mkdir()
    return LIB / id_


def finish(pcm, name):
    """Raaka äänite kirjastoon. Raakatiedosto poistuu vasta, kun FLAC on levyllä."""
    import numpy as np, soundfile as sf
    with reclock:
        if not pcm.exists():
            return None
        x = np.fromfile(pcm, dtype="<f4")
        x = x[: len(x) // 2 * 2].reshape(-1, 2)
        d = newdir(name)
        sf.write(d / "part.flac", np.clip(x, -1, 1), 44100, subtype="PCM_16")
        (d / "part.flac").rename(d / "mix.flac")
        pcm.unlink()
        return entry(d)


def trim(d, a, b):
    """Rajaa miksauksen ja raidat samasta kohdasta. Alkuperäiset jäävät orig-kansioon."""
    import numpy as np, soundfile as sf
    new, orig = d / "new", d / "orig"
    shutil.rmtree(new, ignore_errors=True)
    new.mkdir()
    for f in d.glob("*.flac"):
        x, sr = sf.read(f, dtype="float32", always_2d=True, start=a, stop=b)
        n = min(len(x) // 2, 220)
        if n:
            ramp = np.linspace(0, 1, n, dtype="float32")[:, None]
            x[:n] *= ramp
            x[-n:] *= ramp[::-1]
        sf.write(new / f.name, x, sr, subtype="PCM_16")
    orig.mkdir()
    for f in list(new.glob("*.flac")):
        (d / f.name).rename(orig / f.name)
        f.rename(d / f.name)
    new.rmdir()


def untrim(d):
    for s in ORDER:
        (d / f"{s}.flac").unlink(missing_ok=True)
    for f in list((d / "orig").glob("*.flac")):
        f.replace(d / f.name)
    (d / "orig").rmdir()


def recover():
    """Sivu sulkeutui kesken äänityksen: pelastetaan se, mitä ehti tulla."""
    for f in REC.glob("*.pcm"):
        if time.time() - f.stat().st_mtime > 20 and f.stat().st_size > 44100 * 8:
            finish(f, f.stem + " (keskeytyi)")


def separate(id_, kind):
    job = jobs[id_] = {"status": "queued", "progress": 0}
    d = LIB / id_
    try:
        with gpu:
            job["status"] = "loading"
            import numpy as np, soundfile as sf, torch
            import demucs.apply as da
            from demucs.pretrained import get_model
            name = MODELS[kind]
            if name not in models:
                models[name] = get_model(name).eval()
            model = models[name]
            wav, sr = sf.read(d / "mix.flac", dtype="float32", always_2d=True)
            x = torch.from_numpy(wav.T.copy())
            if x.shape[0] == 1:
                x = x.repeat(2, 1)
            ref = x.mean(0)
            mean, std = ref.mean(), ref.std() + 1e-8
            parts = len(getattr(model, "models", [model]))
            state = {"pass": 0}

            class Progress:            # demucs raportoi vain tqdm:lle, joten napataan se
                def __init__(self, it, **_):
                    self.it = list(it)

                def __iter__(self):
                    n = len(self.it)
                    for i, f in enumerate(self.it):
                        yield f
                        job["progress"] = min(0.99, (state["pass"] + (i + 1) / n) / parts)
                    state["pass"] += 1

            da.tqdm = type("T", (), {"tqdm": Progress})
            job["status"] = "running"
            t0 = time.time()
            devs = ["mps"] if torch.backends.mps.is_available() else ["cuda"] if torch.cuda.is_available() else []
            for dev in devs + ["cpu"]:
                try:
                    state["pass"] = 0
                    with torch.no_grad():
                        out = da.apply_model(model, ((x - mean) / std)[None], device=dev, shifts=0,
                                             split=True, overlap=0.25, progress=True)[0]
                    break
                except Exception:
                    if dev == "cpu":
                        raise
                    traceback.print_exc()
            out = (out.cpu() * std + mean).numpy()
            for s in ORDER:
                (d / f"{s}.flac").unlink(missing_ok=True)
            for s, a in zip(model.sources, out):
                sf.write(d / f"{s}.flac", np.clip(a.T, -1, 1), sr, subtype="PCM_16")
            print(f"{id_}: {name} / {dev}, {x.shape[1] / sr:.0f} s ääntä, {time.time() - t0:.1f} s", flush=True)
        jobs.pop(id_, None)
    except Exception as e:
        traceback.print_exc()
        job.update(status="error", error=f"{type(e).__name__}: {e}")


class H(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".flac": "audio/flac"}

    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(ROOT / "web"), **k)

    def log_message(self, *a):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def out(self, obj, code=200):
        b = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def bytes(self, b):
        self.send_response(200)
        self.send_header("Content-Type", "application/octet-stream")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def file(self, p):
        if not p.is_file():
            return self.out({"error": lang.L("ei löydy", "not found")}, 404)
        self.send_response(200)
        self.send_header("Content-Type", self.guess_type(str(p)))
        self.send_header("Content-Length", str(p.stat().st_size))
        self.end_headers()
        with p.open("rb") as f:
            shutil.copyfileobj(f, self.wfile)

    def ok(self):  # vain oma sivu saa puhua palvelimelle
        hosts = {f"localhost:{PORT}", f"127.0.0.1:{PORT}"}
        o = self.headers.get("Origin")
        return self.headers.get("Host") in hosts and (not o or urlparse(o).netloc in hosts)

    def body(self):
        return self.rfile.read(int(self.headers.get("Content-Length", 0)))

    def route(self, method):
        lang.use(lang.of(self.headers))
        if not self.ok():
            self.close_connection = True
            return self.out({"error": lang.L("kielletty", "forbidden")}, 403)
        u = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        p = [slug(unquote(x)) for x in u.path.strip("/").split("/")]
        if p[0] != "api":
            return super().do_GET() if method == "GET" else self.out({"error": "?"}, 405)
        match (method, *p[1:]):
            case ("GET", "library"):
                recover()
                ds = [d for d in LIB.iterdir() if (d / "mix.flac").exists()]
                return self.out([entry(d) for d in sorted(ds, key=lambda d: -d.stat().st_mtime)])
            case ("POST", "library"):
                import io, soundfile as sf
                wav, sr = sf.read(io.BytesIO(self.body()), dtype="float32", always_2d=True)
                d = newdir(q.get("name", ""))
                sf.write(d / "mix.flac", wav, sr, subtype="PCM_16")
                return self.out(entry(d))
            case ("POST", "rec", name, "append"):
                b, f = self.body(), REC / f"{name}.pcm"
                if int(q.get("at", -1)) != (f.stat().st_size if f.exists() else 0):
                    return self.out({"error": lang.L("äänitteestä puuttuu pala", "a chunk of the recording is missing")}, 409)
                with f.open("ab") as h:
                    h.write(b)
                return self.out({})
            case ("POST", "rec", name, "finish"):
                self.body()
                e = finish(REC / f"{name}.pcm", name)
                return self.out(e) if e else self.out({"error": lang.L("äänitettä ei löydy", "recording not found")}, 404)
            case ("GET", "library", id_) if (LIB / id_).is_dir():
                return self.out(entry(LIB / id_))
            case ("GET", "library", id_, f):
                return self.file(LIB / id_ / f)
            case ("DELETE", "library", id_) if (LIB / id_ / "mix.flac").exists():
                if jobs.get(id_, {}).get("status") in ("queued", "loading", "running"):
                    return self.out({"error": lang.L("erottelu kesken", "separation in progress")}, 409)
                shutil.rmtree(LIB / id_)
                jobs.pop(id_, None)
                return self.out({})
            case ("POST", "separate", id_) if (LIB / id_ / "mix.flac").exists():
                self.body()
                if jobs.get(id_, {}).get("status") not in ("queued", "loading", "running"):
                    jobs[id_] = {"status": "queued", "progress": 0}
                    kind = q.get("model") if q.get("model") in MODELS else "4"
                    threading.Thread(target=separate, args=(id_, kind), daemon=True).start()
                return self.out(entry(LIB / id_))
            case ("POST", "trim" | "untrim", id_) if (LIB / id_ / "mix.flac").exists():
                self.body()
                d, cut = LIB / id_, p[1] == "trim"
                if jobs.get(id_, {}).get("status") in ("queued", "loading", "running"):
                    return self.out({"error": lang.L("erottelu kesken", "separation in progress")}, 409)
                if cut == (d / "orig").exists():
                    return self.out({"error": lang.L("äänite on jo rajattu", "the recording is already trimmed") if cut else lang.L("äänitettä ei ole rajattu", "the recording is not trimmed")}, 409)
                trim(d, int(q["a"]), int(q["b"])) if cut else untrim(d)
                return self.out(entry(d))
            case ("POST", "ai"):
                id_ = str(time.time_ns())
                aijobs[id_] = {"status": "odottaa"}
                for old in list(aijobs)[:-8]:
                    aijobs.pop(old)
                threading.Thread(target=aisample, args=(aijobs[id_], self.body(), q, lang.of(self.headers)), daemon=True).start()
                return self.out({"job": id_})
            case ("POST", "assist"):
                id_ = str(time.time_ns())
                aijobs[id_] = {"status": "odottaa"}
                for old in list(aijobs)[:-8]:
                    aijobs.pop(old)
                threading.Thread(target=assisted, args=(aijobs[id_], self.body(), lang.of(self.headers)), daemon=True).start()
                return self.out({"job": id_})
            case ("GET", "ai", id_) if id_ in aijobs:
                return self.out(aijobs[id_])
            case ("GET", "samples"):
                on = every()
                fs = sorted((f.name for f in SAMPLES.iterdir() if f.suffix.lower() in AUDIO), key=str.lower)
                return self.out([{"file": n, "every": n in on} for n in sorted(fs, key=lambda n: on.index(n) if n in on else len(on))])
            case ("GET", "samples", n) if sample(n):
                return self.file(sample(n))
            case ("PUT", "samples", n) if n.endswith(".stk"):
                tmp = SAMPLES / f"{n}.tmp"
                tmp.write_bytes(self.body())
                tmp.replace(SAMPLES / n)
                return self.out({"file": n})
            case ("POST", "samples", n, "every") if sample(n):
                self.body()
                every((sample(n).name, q.get("on") == "1"))
                return self.out({})
            case ("DELETE", "samples", n) if sample(n):
                f = sample(n)
                every((f.name, False))
                f.unlink()
                return self.out({})
            case ("GET", "songs"):
                fs = sorted(SONGS.glob("*.stk"), key=lambda f: -f.stat().st_mtime)
                return self.out([f.stem for f in fs])
            case ("GET", "songs", name):
                import pack
                f = SONGS / f"{name}.stk"
                return self.bytes(pack.unpack(f.read_bytes())) if f.is_file() else self.out({"error": lang.L("ei löydy", "not found")}, 404)
            case ("POST", "unpack"):
                import pack
                return self.bytes(pack.unpack(self.body()))
            case ("PUT", "songs", name):
                import pack
                raw = self.body()
                small = pack.pack(raw, q.get("small") == "1")    # oletuksena häviötön: purettu tulos on jo verrattu alkuperäiseen
                tmp = SONGS / f"{name}.tmp"
                tmp.write_bytes(small)
                tmp.replace(SONGS / f"{name}.stk")
                return self.out({"name": name, "bytes": len(small), "raw": len(raw)})
        self.body()
        self.out({"error": lang.L("ei löydy", "not found")}, 404)

    def handle_any(self):
        try:
            self.route(self.command)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception as e:
            traceback.print_exc()
            self.close_connection = True
            self.out({"error": f"{type(e).__name__}: {e}"}, 500)

    do_GET = do_POST = do_PUT = do_DELETE = handle_any


if __name__ == "__main__":
    LIB.mkdir(exist_ok=True)
    REC.mkdir(exist_ok=True)
    SONGS.mkdir(exist_ok=True)
    SAMPLES.mkdir(exist_ok=True)
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), H)
    url = f"http://localhost:{PORT}"
    print(f"Stem Tracker: {url}  (lopeta Ctrl+C)", flush=True)
    if "--no-open" not in sys.argv:
        # Vain Chrome antaa koneen äänen ruudunjaossa, joten ensisijaisesti se eikä oletusselain
        chrome = sys.platform == "darwin" and subprocess.run(["open", "-a", "Google Chrome", url], capture_output=True).returncode == 0
        if not chrome:
            webbrowser.open(url)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
