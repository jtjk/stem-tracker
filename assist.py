"""AI-muokkaus: käyttäjän omin sanoin antama pyyntö patternin tai samplen valitulle alueelle."""
import ai

NUM = {"type": "number"}
CHAIN = {"type": "array", "items": {"type": "object", "additionalProperties": False, "required": ["op"], "properties": {
    "op": {"type": "string", "enum": ["bake", "filter", "reverb", "delay", "pitch", "speed", "modulate", "drive", "crush", "reverse", "volume", "tremolo", "ring", "stutter", "compress", "width", "noise"]},
    "from": NUM, "to": NUM, "time_s": NUM, "feedback": NUM, "mix": NUM, "q": NUM, "rate_hz": NUM, "depth": NUM, "mode": {"type": "string"}}}}

OPS = """Audio operations (applied in order, at most 8; `from` glides to `to` over the region, omit `to` for a constant value):
- bake {time_s 0.1..12}: FIRST op when the source loops and loop_s is below about 0.5 s and you need anything time based (reverb, delay, reverse, speed,
  stutter, tremolo, glides): plays the note open into a one-shot of that length. Without it such a sample is one short wave cycle.
- filter {mode lowpass|highpass|bandpass|notch, from/to Hz, q 0.5..12, rate_hz + depth (octaves) for an LFO}
- reverb {time_s 0.1..8, mix 0..1}   - delay {time_s, feedback 0..0.9, mix, mode "pingpong" optional}
- pitch {from/to semitones -36..36, mix}: keeps duration   - speed {from/to 0.04..4}: tape speed, changes pitch and duration; 1 -> 0.05 is a tape stop
- modulate {rate_hz, depth ms 0.1..12, feedback, mix}: mix 0.5 slow = chorus, feedback 0.7 = flanger, mix 1 = vibrato
- drive {from/to 1..60, mix}   - crush {from/to bits 1..16, rate_hz 200..48000, mix}   - ring {from/to Hz, mix}: robot, metallic
- reverse {}   - volume {from/to linear gain 0..4}   - tremolo {from/to Hz, depth 0..1, mode "square" for a gate}
- stutter {from/to repeat length in s 0.01..1, time_s = start point}   - compress {from threshold dB, depth ratio}   - width {from 0..3}
- noise {from/to 0..1, mode "follow" to follow the sound's envelope}
Output level is managed automatically."""

SAMPLE_SCHEMA = {"type": "object", "additionalProperties": False, "required": ["chain", "name", "comment"],
                 "properties": {"chain": CHAIN, "name": {"type": "string"}, "comment": {"type": "string"}}}
SAMPLE_PROMPT = f"""You are the sound designer of a music tracker. The user selected a region of a sample and says in their own words what to do to it.
Turn the request into a chain of audio operations. Be bold enough that the result is clearly audible, musical, and fits the sound described by the
measurements. If the request is open ("some effect"), pick one characterful idea instead of piling up everything. Times should fit row_s (one tracker
row, four rows = one beat) when rhythm matters. If the request cannot be done with these operations, do the closest thing and say so in the comment.

{OPS}

name: new short Finnish sample name, max 24 characters. comment: 1-2 plain Finnish sentences telling what you did. No markdown.
"""

PATTERN_SCHEMA = {"type": "object", "additionalProperties": False, "required": ["cells", "new_samples", "comment"], "properties": {
    "cells": {"type": "array", "items": {"type": "object", "additionalProperties": False, "required": ["row", "ch", "note", "inst", "vol", "fx"], "properties": {
        "row": {"type": "integer"}, "ch": {"type": "integer"}, "note": {"type": "string"}, "inst": {"type": "integer"}, "vol": {"type": "string"}, "fx": {"type": "string"}}}},
    "new_samples": {"type": "array", "items": {"type": "object", "additionalProperties": False, "required": ["from_inst", "name", "chain"], "properties": {
        "from_inst": {"type": "integer"}, "name": {"type": "string"}, "chain": CHAIN}}},
    "comment": {"type": "string"}}}
PATTERN_PROMPT = f"""You are an expert FastTracker II musician working inside a tracker. The user selected a block of a pattern and says in their own words what to
do to it. Rewrite cells so that the request is fulfilled musically and clearly audibly.

Cells: note "C-4", "F#3", "===" (note off) or "" ; inst number or 0 ; vol "" or hex "00".."40", or a letter and a hex digit: Dx/Ux slide down/up per tick,
-x/+x fine once, Px pan (0 left, F right), Vx vibrato depth, Mx tone portamento ; fx "" or three characters, effect + hex parameter.
Every cell you list REPLACES the whole old cell, so repeat the parts you want to keep. Cells you do not list stay as they are. Rows and channels are the
numbers shown in the grid (rows are decimal). You may write only to rows {{r0}}..{{r1}} and channels {{chs}}; channels {{free}} are empty there and may be
used for echoes, layers and answers. Keep existing notes unless the request implies changing them.

Effects (a row has `speed` ticks; slides act on every tick except the first, and only on rows where the effect is written):
0xy arpeggio (+x, +y semitones) | 1xx/2xx pitch slide up/down, 16 units = 1 semitone per tick | 3xx slide towards the row's note | 4xy vibrato speed/depth |
5xy tone slide + volume slide | 6xy vibrato + volume slide | 7xy tremolo | 8xx pan 00..FF | 9xx start sample at xx*256 | Ax0/A0y volume slide up/down per tick (volume 0..64) |
Cxx volume 00..40 | E1x/E2x fine pitch | E9x retrigger every x ticks | EAx/EBx fine volume | ECx cut after x ticks | EDx delay x ticks | Rxy multi retrigger every y ticks,
x volume change (1..5 quieter, 9..D louder) | Pxy pan slide | Kxx key off at tick xx. Do not use B, D, E6x, EEx, F, G or H: they would change the whole song.
A note without inst keeps the current volume; with inst it resets to the sample's volume. Instruments marked "kuviot" play a different recorded phrase per white
key (C D E ...) at fixed pitch: do not transpose them. Instruments with "looppi" keep sounding until the next note, a note off, or their envelope ends.

new_samples: only when tracker effects are not enough (reverb, reverse, filters, distortion...). Each makes a processed COPY of from_inst; refer to the first one as
inst 901, the second as 902, and so on, in cells. Often a processed copy plus new cells is the strongest answer to "make a sound effect". At most 3.
{OPS}

Instruments with "original_recording" hold the original audio of one stem cut into consecutive slices of slice_beats beats: note C-0 plays slice 1, C#0 slice 2, D-0 slice 3 ... one semitone
per slice, always at the original pitch and tempo (never transpose them; they fit only the current bpm). levels: loudness of each slice 0..9, alike: slices with the same letter sound alike, "-" is silence.
Remix them by repeating, reordering, muting, cutting (ECx), retriggering (E9x) and starting inside the slice with effect Zxx = position xx/256 of the slice
(in a one bar slice Z40 is beat 2, Z80 beat 3, ZC0 beat 4, Z10 one row). Cells with Zxx are such pieces: move, repeat and drop them freely.
If the request is open ("some effect"), choose one characterful idea that suits the material. comment: 1-3 plain Finnish sentences telling what you did; call samples
by name, never by number 901. No markdown.
"""


CELL = {"type": "object", "additionalProperties": False, "required": ["pattern", "row", "ch", "note", "inst", "vol", "fx"], "properties": {
    "pattern": {"type": "integer"}, "row": {"type": "integer"}, "ch": {"type": "integer"}, "note": {"type": "string"}, "inst": {"type": "integer"}, "vol": {"type": "string"}, "fx": {"type": "string"}}}
REVIEW_SCHEMA = {"type": "object", "additionalProperties": False, "required": ["summary", "strengths", "suggestions"], "properties": {
    "summary": {"type": "string"}, "strengths": {"type": "string"},
    "suggestions": {"type": "array", "items": {"type": "object", "additionalProperties": False, "required": ["title", "why", "listen_position", "listen_row"], "properties": {
        "title": {"type": "string"}, "why": {"type": "string"}, "listen_position": {"type": "integer"}, "listen_row": {"type": "integer"}, "bpm": NUM,
        "mix": {"type": "array", "items": {"type": "object", "additionalProperties": False, "required": ["inst"], "properties": {"inst": {"type": "integer"}, "volume": NUM, "pan": NUM, "chain": CHAIN}}},
        "new_samples": {"type": "array", "items": {"type": "object", "additionalProperties": False, "required": ["from_inst", "name", "chain"], "properties": {"from_inst": {"type": "integer"}, "name": {"type": "string"}, "chain": CHAIN}}},
        "new_patterns": {"type": "array", "items": {"type": "object", "additionalProperties": False, "required": ["copy_of"], "properties": {"copy_of": {"type": "integer"}}}},
        "order_changes": {"type": "array", "items": {"type": "object", "additionalProperties": False, "required": ["position", "pattern", "insert_after"], "properties": {"position": {"type": "integer"}, "pattern": {"type": "integer"}, "insert_after": {"type": "boolean"}}}},
        "cells": {"type": "array", "items": CELL}}}}}}
REVIEW_PROMPT = f"""You are an experienced, honest music producer and FastTracker II veteran reviewing a hobbyist's song. You cannot hear it: you have the complete
pattern data and measurements of every channel rendered alone. Base every claim on that data and never pretend to have listened.

Judge composition (harmony, clashing notes, melody, rhythm, variation, tension, structure) and mix (levels, masking between channels in the same band, tone
balance, stereo, limiter). Be direct and kind. Praise only what the data shows. Respect the style: do not push the song towards average; unusual choices may be
intentional, so call something an error only when it clearly is one. Harmony check: before calling a note wrong, compare it to the chord formed by all channels
at that row. Percussion pitch is irrelevant to harmony. Instruments with "kuviot" play a recorded phrase per white key at fixed pitch.

Instruments with "original_recording" hold the original audio of one stem cut into consecutive slices of slice_beats beats: note C-0 plays slice 1, C#0 slice 2, D-0 slice 3 ... one semitone
per slice, always at the original pitch and tempo (never transpose them; they fit only the current bpm). levels: loudness of each slice 0..9, alike: slices with the same letter sound alike, "-" is silence.
Remix them by repeating, reordering, muting, cutting (ECx), retriggering (E9x) and starting inside the slice with effect Zxx = position xx/256 of the slice
(in a one bar slice Z40 is beat 2, Z80 beat 3, ZC0 beat 4, Z10 one row). Cells with Zxx are such pieces: move, repeat and drop them freely.
Give 3-5 suggestions, the most important first, each independent, small and clearly audible, and each WITH its implementation:
- mix: new instrument volume 0..64, pan 0..255 and/or an effect chain applied to the sample. Cells with a vol value override the instrument volume, so if a part's
  level is set in the vol column, change the cells instead.
- cells: every listed cell REPLACES the whole old cell; repeat what you keep. note "C-4", "F#3", "===" or ""; inst number or 0; vol "" or hex "00".."40" or letter + hex
  digit (Dx/Ux slide, Px pan, Vx vibrato); fx "" or 3 characters: 0xy arpeggio, 1xx/2xx/3xx slides, 4xy vibrato, Ax0/A0y volume slide, 8xx pan, 9xx offset, Cxx volume, E9x
  retrigger, ECx cut, EDx delay, Rxy multi retrigger. No B, D, F, G, H effects.
- new_patterns: copies for variation; refer to the first as pattern 901, the second as 902 in cells and order_changes. Use a copy when only one occurrence should change.
- order_changes: position (0-based in `order`) gets `pattern`, or with insert_after true the pattern is added after that position. Positions refer to the original order.
- new_samples: processed copies, inst 901, 902... in cells.   - bpm: new tempo, only if it really helps.
Leave unused fields out. If the best advice cannot be implemented with these, give it without an implementation, at most one such suggestion.
listen_position and listen_row: order position and row where the change is heard best (about 14 s is played from there).

{OPS}

All texts in plain Finnish without markdown, speaking to the maker. summary: 2-4 sentences, the overall verdict and the biggest weakness. strengths: 1-2 sentences.
title: at most 60 characters. why: 1-3 sentences, with the measurement or rows it is based on; channels are numbered from 1 and positions/rows as hex in the
user interface, so write e.g. "raita 4", "pattern 02, rivi 1C". Never mention numbers 901 and up.
If user_wish is not empty, focus on it.
"""


REMAKE_SCHEMA = {"type": "object", "additionalProperties": False, "required": ["plan", "bpm", "speed", "channels", "samples", "clips", "patterns", "order", "comment"], "properties": {
    "plan": {"type": "string"}, "bpm": NUM, "speed": {"type": "integer"}, "channels": {"type": "integer"},
    "samples": {"type": "array", "items": {"type": "object", "additionalProperties": False, "required": ["id", "source", "name", "volume", "pan"], "properties": {
        "id": {"type": "integer"}, "source": {"type": "integer"}, "name": {"type": "string"}, "volume": NUM, "pan": NUM, "chain": CHAIN}}},
    "clips": {"type": "array", "items": {"type": "object", "additionalProperties": False, "required": ["id", "rows", "events"], "properties": {"id": {"type": "string"}, "rows": {"type": "integer"}, "events": {"type": "string"}}}},
    "patterns": {"type": "array", "items": {"type": "object", "additionalProperties": False, "required": ["rows", "tracks"], "properties": {"rows": {"type": "integer"}, "tracks": {"type": "array", "items": {
        "type": "object", "additionalProperties": False, "required": ["ch", "clip"], "properties": {"ch": {"type": "integer"}, "clip": {"type": "string"}, "at": {"type": "integer"}, "times": {"type": "integer"}, "transpose": {"type": "integer"}}}}}}},
    "order": {"type": "array", "items": {"type": "integer"}}, "comment": {"type": "string"}}}
REMAKE_PROMPT = f"""You are a brilliant tracker musician and arranger. You get a hobbyist's song (complete note data, measurements, sample descriptions) and their wish for
a style. Compose a NEW, complete, finished song that uses the original as its lead: its strongest motif, chord progression, mood and characteristic samples must
be recognisable, but rhythm, bass line, harmony voicing, arrangement and structure are composed anew and much better. You cannot hear audio; use the data.

What makes it good:
- Form: 1.5 to 3 minutes. Intro, build, main theme, contrast/breakdown, varied return, ending. Something changes every 4 or 8 bars. 8-16 patterns of 64 rows, order 12-24.
- Melody with shape: motif, answer, variation, rests. Develop the original's motif (sequence, inversion, new ending) instead of copying it for minutes.
- Harmony: chords voiced over 2-4 channels with smooth voice leading; bass that has its own rhythm and passing notes; avoid accidental semitone clashes.
- Groove: kick/snare/hat patterns fitting the style, ghost notes, dynamics in the vol column, fills every 4 or 8 bars, offbeat accents.
- Tracker craft: echo channel (same notes 2-3 rows later, quieter, other side), arpeggio 0xy, vibrato 4xy on long notes, slides 3xx, volume slides, EDx delays, E9x rolls.
- Mix: drums and bass centred, bass out of the kick's way, pads quiet (volume 14-26), hats quiet (12-24), lead clear (30-44), kick 50-64, bass 36-52. Pan other parts moderately (60..196).

Sounds: `samples` define your instruments: id (1, 2, 3...) is used in clips; source is an inst number from the song, or a number from `palette` (800+). Prefer the song's own
characteristic samples for identity and fill gaps (drums, bass, pads) from the palette. chain processes the sound (same source can appear several times with different chains).
pitch_at_C4 tells the real pitch when the cell says C-4: if it says A3, write notes 3 semitones HIGHER than the pitch you want (C-4 sounds A3, D#4 sounds C4).
"unclear" samples are percussive, noisy or chords: do not use them for melody or harmony. Instruments with "kuviot" play a looping recorded phrase per white key (C-4 first, D-4 second...)
at fixed pitch and fixed tempo: use them only if bpm fits phrase_seconds (phrase length = a whole number of rows; row seconds = speed*2.5/bpm) and their notes fit the harmony.
Instruments with "original_recording" hold the original audio of one stem cut into consecutive slices of slice_beats beats: note C-0 plays slice 1, C#0 slice 2, D-0 slice 3 ... one semitone
per slice, always at the original pitch and tempo (never transpose them; they fit only the current bpm). levels: loudness of each slice 0..9, alike: slices with the same letter sound alike, "-" is silence.
Remix them by repeating, reordering, muting, cutting (ECx), retriggering (E9x) and starting inside the slice with effect Zxx = position xx/256 of the slice
(in a one bar slice Z40 is beat 2, Z80 beat 3, ZC0 beat 4, Z10 one row). Cells with Zxx are such pieces: move, repeat and drop them freely.
A sample that does not loop ends after its length; looping ones sound until the next note, "===" or their envelope ends, so end them with "===" where they should stop.

Format:
- clips: reusable one-channel phrases. events: "row note inst vol fx" separated by ";", "." for an empty field, trailing fields may be left out. Rows from 0, below `rows`.
  Example, a 16 row beat: "0 C-4 1 40; 8 C-4 1 3C; 10 C-4 1 28". Example melody: "0 A-4 4 24; 3 C-5 4 26; 6 . . . 463; 8 E-5 4 28 305; 14 ==="
  note: C-0..B-7 with sharps as C#4, vol: hex 00..40 or letter + hex digit (Dx/Ux slide, Px pan, Vx vibrato), fx: 0xy 1xx 2xx 3xx 4xy 5xy 6xy 7xy 8xx 9xx Axy Cxx E1x E2x E9x EAx EBx ECx EDx Rxy Pxy.
  Never B, D, F, G, H. Always give inst on every note.
- patterns: rows (normally 64; 16 rows = one 4/4 bar at speed 6) and tracks: clip placed on channel ch (0-based) from row `at` (default 0), repeated `times`, transposed by semitones.
  Later tracks overwrite earlier ones on the same cells, so a fill clip can be laid over the last bar. Vary: do not make all patterns from the same loops.
- order: 0-based pattern indices. channels: 8-16. speed 6 is normal; bpm by style (synthwave 90-110, techno 126-138, drum and bass 170-176, ballad 70-90).

{OPS}

plan: think here first in a few short lines: key, chords with bass notes, motif taken from the original, form, instruments. comment: 3-5 plain Finnish sentences to the maker: what you kept
from the original, what is new, how the song proceeds. No markdown. Make it something its maker would be proud of.
"""


def run(req, job):
    job["status"] = "claude"
    data, kind = req["data"], req["kind"]
    data["request"] = str(req["prompt"])[:1000]
    if kind == "sample":
        return ai.ask(data, SAMPLE_PROMPT + "\nThe request and measurements:\n", SAMPLE_SCHEMA)
    if kind == "remake":
        return ai.ask(data, REMAKE_PROMPT + "\nThe wish is in `request`; if it is empty, choose the style that suits the original best. The original song:\n", REMAKE_SCHEMA)
    if kind == "polish":
        return ai.ask(data, REVIEW_PROMPT + "\nSPECIAL TASK: you composed this song yourself a moment ago and all your suggestions will be applied automatically. Fix only real problems: clashing or wrong notes, parts that are too loud or inaudible, masking, a lead that drowns, peak_before_limiter above 1.1, notes left hanging. Use only `mix` and `cells` (no new patterns, samples or order changes). At most 5 suggestions, titles at most 40 characters. If everything is fine, return no suggestions.\nThe song:\n", REVIEW_SCHEMA)
    if kind == "review":
        return ai.ask(data, REVIEW_PROMPT + "\nThe song:\n", REVIEW_SCHEMA)
    p = PATTERN_PROMPT.replace("{r0}", str(data["rows"][0])).replace("{r1}", str(data["rows"][1])).replace("{chs}", str(data["channels"])).replace("{free}", str(data["free_channels"]))
    return ai.ask(data, p + "\nThe request and the pattern:\n", PATTERN_SCHEMA)
