"""Käyttöliittymän kieli palvelimella. Selain kertoo sen evästeessä lang (fi tai en)."""
import threading
from http.cookies import SimpleCookie

_tl = threading.local()


def use(lang):
    _tl.lang = "en" if lang == "en" else "fi"


def en():
    return getattr(_tl, "lang", "fi") == "en"


def L(fi, en_):
    return en_ if en() else fi


def of(headers):
    c = SimpleCookie()
    try:
        c.load(headers.get("Cookie") or "")
    except Exception:
        return "fi"
    return c["lang"].value if "lang" in c else "fi"
