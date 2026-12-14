# Stem Tracker

FastTracker-henkinen tracker, johon voi äänittää biisin, erotella sen raidoiksi ja poimia pätkät sampleiksi.
Leikkikalu. Käyttöliittymä ja dokumentaatio ovat toistaiseksi suomeksi.

*In English: a FastTracker-style music tracker that records any audio playing on your computer, splits it into stems (Demucs) and lets you sample from them, with optional AI features via the local Claude Code CLI. The UI is Finnish for now. Contributions, including translations, are welcome.*

![Pattern-editori](docs/pattern.png)

![Studio ja erotellut raidat](docs/studio.png)

## Vaatimukset

- macOS (testattu; Linuxin pitäisi toimia), Python-ympäristöön [uv](https://docs.astral.sh/uv/) (asentaa Demucsin ja PyTorchin ensimmäisellä käynnistyksellä, n. 2 Gt)
- **Google Chrome** (tai muu Chromium-selain)
- Valinnainen: [Claude Code](https://claude.com/claude-code) -komento `claude`, jos haluat AI-toiminnot (AI-sample, AI-muokkaa, AI-arvio, AI-versio)

## Miksi AI kulkee Claude Code CLI:n kautta

AI-toiminnot kutsuvat paikallista `claude -p` -komentoa eivätkä Anthropicin API:a suoraan. API-avainta ei tarvita, ja kutsut menevät oman Claude-tilauksesi kautta.
Tokeneita säästyy myös siksi, että Claudelle ei lähetetä ääntä. Mukaan menevät vain patternit tekstinä sekä nuottilistat ja mittausluvut, ja raskas äänenkäsittely tehdään koneella paikallisesti.
Kutsu ajetaan rajattuna: ei työkaluja, ei MCP:tä eikä istuntohistoriaa (`--tools "" --strict-mcp-config --no-session-persistence`).

## Käynnistys

    ./server.py              # avaa http://localhost:8303

## Selaimet

| | Chrome | Safari | Firefox |
|---|---|---|---|
| Tracker, samplet, tallennus | ✓ | ✓ | ✓ |
| Koneen äänen äänitys ja sämpläys | ✓ | ✗ | ✗ |
| Mikrofoni ja tiedoston tuonti | ✓ | ✓ | ✓ |

Koneen äänen kaappaus (`getDisplayMedia` äänen kanssa) toimii vain Chromessa. Safarissa ja Firefoxissa voi tuoda äänitiedoston tai käyttää mikrofonia.

Äänitä ja sämplää vain materiaalia, johon sinulla on oikeus. Monen suoratoistopalvelun käyttöehdot kieltävät äänittämisen.

## Rakenne

- `web/engine.js`: tracker-moottori (sama koodi soitossa ja WAV-viennissä), ajetaan AudioWorkletissa
- `web/pattern.js`, `sample.js`, `studio.js`: kolme näkymää
- `web/formats.js`: .stk (oma), .mod ja .xm (vain luku), WAV
- `server.py`: staattiset tiedostot, levykirjasto ja Demucs-erottelu (MPS/CUDA/CPU)
- `songs/` ja `library/`: omat biisit ja äänitteet, eivät mene gitiin

Ei buildia: muokkaa tiedostoa ja lataa sivu uudelleen.

## AI-sample

`notes.py` tunnistaa raidan nuotit ja rakentaa samplen, `ai.py` kysyy päätökset paikalliselta `claude`-komennolta
(malli `STEM_AI_MODEL`, oletus `sonnet`). Claudelle lähtevät vain nuottilista ja mittausluvut, ei ääntä.
Jos komento ei vastaa, sample tehdään pelkän paikallisen analyysin perusteella.

Kaksi tapaa: `phrases.py` leikkaa toistuvat kuviot loopeiksi alkuperäisellä äänellä (yksi kuvio per valkoinen kosketin, `inst.slices`),
`notes.py` tekee yhdestä nuotista soittimen.

## Samplekirjasto

`samples/` on yhteinen kaikille biiseille. Sinne voi pudottaa myös tavallisia äänitiedostoja (wav, aiff, mp3, flac, m4a, ogg) Finderissa.

Iskut (`hits.py`): rummut ja muut sävelettömät äänet tunnistetaan itse. Lyönti säilyy alkuperäisenä ja vain se, mikä ei toistu saman rummun muissa lyönneissä, vaimenee.

## AI-muokkaus

Valitulle alueelle omin sanoin: `assist.py` pyytää Claudelta patternin solut ja efektiketjun, `web/fx.js` laskee efektit selaimessa.
Claude ei aja koodia, vaan valitsee vain valmiista efekteistä.

## Tracker-kopio

`web/copy.js` leikkaa erotellut raidat ja erottelun jäännöksen tahdeittain patterneihin (`inst.keys = "all"`, yksi kosketin per pätkä). Summa vastaa alkuperäistä näytteelleen.

## Tiedostokoko

`pack.py` pakkaa tallennetun biisin samplet häviöttömästi FLACiksi ja tarkistaa tuloksen tavu tavulta ennen tallennusta. Selain saa aina tavallisen `STK1`-tiedoston.

`web/compact.js` tekee kopiosta tiiviin remix-version: samanlaiset tahdit yhdistetään ja saumat ristihäivytetään (`inst.soft`).

"Tallenna pieni versio" käyttää pitkille sampleille Ogg Vorbisia (MP3 siirtää ääntä 676 näytettä, joten se ei sovi looppeihin).

`web/chop.js` pilkkoo tahdit riveiksi efektillä Zxx (kohta xx/256 pätkästä), uutta ääntä ei synny.

## Kuvia

| | |
|---|---|
| ![AI-sample](docs/ai-sample.png) AI-sample tekee kuvioista loopit | ![Sample-editori](docs/sample.png) Sample-editori |
| ![AI-muokkaus](docs/ai-muokkaus.png) AI-muokkaus omin sanoin | ![AI-arvio](docs/ai-arvio.png) AI-arvio ja ehdotukset |
| ![AI-versio](docs/ai-versio.png) AI-versio koko biisistä | ![Tracker-kopio](docs/tracker-kopio.png) Äänitteestä tehty tracker-kopio |

## Kontribuutiot

Kontribuutiot ovat tervetulleita: issuet, pull requestit ja ideat. Erityisesti englanninkielinen käyttöliittymä, Linux- ja Windows-tuki sekä Safarin äänityksen kiertotiet kiinnostavat.
Projektissa ei ole buildia eikä automaattitestejä: muokkaa, lataa sivu uudelleen ja kokeile.

## Lisenssi

MIT. Raitojen erottelu käyttää [Demucsia](https://github.com/facebookresearch/demucs) (MIT).
