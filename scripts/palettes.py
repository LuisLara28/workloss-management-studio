#!/usr/bin/env python3
"""
Theme palettes of Workloss Management Studio, in one place.

Every style (Settings > Appearance) has its own palette for dark and light: interface accent, chart series, the
colour of a bar above target, and the status colours (good, warning, bad). Everything else is derived here, so a
theme always matches itself: soft backgrounds and readable inks of the status colours, the sequential ramp of the
heatmaps, the diverging scale, extra categorical hues and the unexplained-cost colour.

Run:  python3 scripts/palettes.py            -> writes src/styles/palettes.css and prints the final colours
The base colours below are intentions. solve() keeps each one as close as possible to its intention while it
enforces, for every style and mode (the script stops when a rule cannot be met):
  - bars (series 1), rate line (--chart-line, also series 2) and above-target bars (--chart-over, also --bad)
    are pairwise distinct for colour-blind readers (protan/deutan, Machado 2009, OKLab dE >= 8) and for everyone
    (dE >= 15): an above-target bar is never confused with a normal bar or with the line;
  - categories 1..7 are distinct from the next one in the same way (the order charts assign them), categories
    1..5 stay apart from every earlier one for everyone (dE >= 12), and
    categories 3..7 stay clearly different from the above-target colour for everyone (dE >= 12 / >= 10);
  - primary chart colours sit in the original OKLCH lightness band; secondary categories can use a wider
    lightness and chroma range to stay within a coherent hue family; all marks
    reach 3:1 on the base card surface; text inks (status, accent) reach 4.5:1.
Studio and Swiss draw bars in ink on purpose (neutral_s1). The same checks were run with the dataviz palette
validator (scripts/validate_palette.js of the dataviz skill): all styles pass in dark and light.
"""
from __future__ import annotations
from functools import lru_cache

import math
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'src' / 'styles' / 'palettes.css'

# Base colours per style and mode. surface/canvas/ink come from the style's own blocks in index.css; they are
# repeated here only to check contrast and to mix the derived tokens.
# s1 bars, line = rate line (also series 2), s3..s5 further categories, over = bar above target (also "bad").
PALETTES: dict[str, dict[str, dict[str, str]]] = {
    'glass': {
        'dark': dict(surface='#142b28', ink='#e8f5f1', accent='#79d7b9', s1='#69c6a9', line='#69b4d3', s3='#a4a1d6', s4='#7da89b', s5='#b77cf2', over='#ee6a55', good='#75d7aa', warn='#e9a91f'),
        'light': dict(surface='#f7fbfa', ink='#162925', accent='#09634d', s1='#147c65', line='#287d9a', s3='#756eac', s4='#377f71', s5='#96678b', over='#d9472f', good='#137c52', warn='#98670d'),
    },
    'studio': {  # graphite bars, cobalt rate line
        'dark': dict(surface='#131518', ink='#ecedef', accent='#ecedef', s1='#c9ced8', line='#5b8cff', s3='#e58a35', s4='#2fb08e', s5='#b07cf0', over='#ff6a4d', good='#3cc98d', warn='#e8a93a', neutral_s1='1'),
        'light': dict(surface='#ffffff', ink='#17191d', accent='#17191d', s1='#2f343d', line='#2f66f0', s3='#c06c1c', s4='#13866a', s5='#8a55df', over='#e14b2d', good='#16875a', warn='#ad7309', neutral_s1='1'),
    },
    'field': {  # lime on graphite, violet rate line
        'dark': dict(surface='#1e2124', ink='#eceef0', accent='#c7ed45', s1='#9fc93a', line='#a58bf6', s3='#e09a3a', s4='#3fb4d2', s5='#e86fa4', over='#ff6a43', good='#58c98a', warn='#e3ab3d'),
        'light': dict(surface='#ffffff', ink='#17191b', accent='#5b8300', s1='#5c8a12', line='#6b4fd6', s3='#b06c0c', s4='#0b84a2', s5='#c0407c', over='#dd4a2c', good='#15875a', warn='#a8700b'),
    },
    'data-flow': {  # indigo, cyan, green (Delta-like)
        'dark': dict(surface='#1b2130', ink='#eef0ff', accent='#7b78ff', s1='#7d79f5', line='#20b5d6', s3='#2fb586', s4='#e5a23a', s5='#e370b3', over='#ff6b6e', good='#35c48d', warn='#e8aa3c'),
        'light': dict(surface='#ffffff', ink='#161a33', accent='#5551d6', s1='#5551d6', line='#0a84a5', s3='#138867', s4='#ad6e0d', s5='#b5408a', over='#d93b4b', good='#14875d', warn='#a8700a'),
    },
    'swiss': {  # ink bars, electric blue line, Swiss red above target
        'dark': dict(surface='#202020', ink='#f2f2f2', accent='#4c80ff', s1='#d6d6d6', line='#4c80ff', s3='#d9a128', s4='#22ad9b', s5='#a98bf5', over='#ff5236', good='#3bc488', warn='#e0a52e', neutral_s1='1'),
        'light': dict(surface='#ffffff', ink='#111111', accent='#1f5cff', s1='#1c1c1c', line='#1f5cff', s3='#b07612', s4='#0d877a', s5='#7a4ce8', over='#e8371c', good='#11865a', warn='#a8700b', neutral_s1='1'),
    },
    'bento': {  # soft lavender, sage, sand
        'dark': dict(surface='#222636', ink='#eceef7', accent='#958ff0', s1='#958ff0', line='#56b892', s3='#d79e62', s4='#68a5e6', s5='#cf86c0', over='#f07b62', good='#56c195', warn='#e0a75a'),
        'light': dict(surface='#ffffff', ink='#1d2030', accent='#6c62c6', s1='#6c62c6', line='#2d8769', s3='#a5672a', s4='#3670b0', s5='#a24e8d', over='#cf553a', good='#1d855f', warn='#a36c18'),
    },
    'command': {  # petroleum blue, mint, amber alarms
        'dark': dict(surface='#1b2833', ink='#e8f2f7', accent='#33b1da', s1='#33a8d4', line='#4fc79d', s3='#e5a832', s4='#9a88ee', s5='#e384a3', over='#ff6c52', good='#45c992', warn='#e8ac34'),
        'light': dict(surface='#ffffff', ink='#10222d', accent='#1a7fa8', s1='#1a78a5', line='#0c876a', s3='#ad7210', s4='#6853c2', s5='#ae4d72', over='#d9452e', good='#15875c', warn='#a86f0c'),
    },
    'frosted': {  # steel-blue glass, ice bars, sand line, coral above target
        'dark': dict(surface='#1c3341', ink='#f1f8fb', accent='#5fbde6', s1='#5db4dd', line='#e2b765', s3='#58c4ad', s4='#a294ee', s5='#e3a361', over='#ec6276', good='#55c99a', warn='#e9b25a'),
        'light': dict(surface='#f7fbfc', ink='#142b38', accent='#1f78a4', s1='#1f76a3', line='#108a62', s3='#a26a16', s4='#6652b7', s5='#ab4c72', over='#d4503a', good='#16835b', warn='#a26a16'),
    },
    'verdant': {  # forest, lime bars, gold line, terracotta above target
        'dark': dict(surface='#172b20', ink='#edf5e6', accent='#a5d24f', s1='#97c74a', line='#dfb24e', s3='#4dbf9d', s4='#9592ea', s5='#e889c8', over='#f37658', good='#64cf8f', warn='#e5b24c'),
        'light': dict(surface='#fbfdf8', ink='#1b3421', accent='#4b7c1f', s1='#4b7c1f', line='#9e6b0c', s3='#11826a', s4='#5d54b0', s5='#ac4762', over='#c2384a', good='#1b7f4f', warn='#9a660c'),
    },
    'carbon': {  # smoked graphite, periwinkle and amber
        'dark': dict(surface='#1c2231', ink='#f0f2fc', accent='#8c9ff8', s1='#8c9ff8', line='#e5b154', s3='#45bfb2', s4='#c08ced', s5='#ea86a5', over='#ff6c60', good='#4fc99b', warn='#e5b154'),
        'light': dict(surface='#fbfbfe', ink='#20283b', accent='#4a5ec3', s1='#4a5ec3', line='#a16a0d', s3='#0e8a62', s4='#8050b6', s5='#b5486a', over='#d4423a', good='#15845d', warn='#a16a0d'),
    },
    'aurora': {  # mint bars, sky rate line, gold, lilac, lime; coral above target
        'dark': dict(surface='#1b3933', ink='#e5f6ec', accent='#4fcfac', s1='#4ccaa6', line='#7aa6e8', s3='#e3b456', s4='#b995e6', s5='#a8cc5c', over='#ff7b6c', good='#5ad49f', warn='#e3b456'),
        'light': dict(surface='#fbfefc', ink='#133b32', accent='#14866b', s1='#14866b', line='#3d6cb2', s3='#a26b12', s4='#7a52ae', s5='#5f8a1f', over='#d0473c', good='#12814f', warn='#9c6a10'),
    },
    'blueprint': {
        'dark': dict(surface='#142d46', ink='#e3f2ff', accent='#72b9ed', s1='#72b9ed', line='#72d2d8', s3='#8d9fd0', s4='#5d9ebc', s5='#b597d8', over='#e46c91', good='#6acfa1', warn='#e0b775'),
        'light': dict(surface='#f5faff', ink='#173754', accent='#286eb0', s1='#286eb0', line='#237e89', s3='#607eaf', s4='#477c92', s5='#8a6aa3', over='#c34c70', good='#167653', warn='#98601b'),
    },
    'ember-slate': {
        'dark': dict(surface='#29252d', ink='#f5eae4', accent='#e09572', s1='#e09572', line='#78b5bd', s3='#a99ac8', s4='#83b3a0', s5='#ca90b5', over='#e46c91', good='#6acfa1', warn='#e0b775'),
        'light': dict(surface='#fbf6f2', ink='#352b2b', accent='#ae5839', s1='#ae5839', line='#4a7785', s3='#887796', s4='#6b8c7c', s5='#a36c88', over='#c34c70', good='#167653', warn='#98601b'),
    },
    'dune': {
        'dark': dict(surface='#302c25', ink='#f5ecdc', accent='#cfad7d', s1='#cfad7d', line='#83bcaa', s3='#b9a2d5', s4='#9fb4ce', s5='#d29ca9', over='#e46c91', good='#6acfa1', warn='#e0b775'),
        'light': dict(surface='#fdf9f1', ink='#493e31', accent='#9a754b', s1='#9a754b', line='#4d8274', s3='#8f749c', s4='#78869d', s5='#ae7080', over='#c34c70', good='#167653', warn='#98601b'),
    },
    'midnight-neon': {
        'dark': dict(surface='#1b1b35', ink='#efedff', accent='#a591f3', s1='#a591f3', line='#67d4de', s3='#83a9ec', s4='#72c7a8', s5='#e08cc9', over='#e46c91', good='#6acfa1', warn='#e0b775'),
        'light': dict(surface='#f9f7ff', ink='#282344', accent='#6655c7', s1='#6655c7', line='#187e91', s3='#627fbc', s4='#528b7e', s5='#b35e9b', over='#c34c70', good='#167653', warn='#98601b'),
    },
}


# Intentional hue families; solver still validates marks and colour-blind separation.
# Semantic metrics below are independent of categorical chart ordering.
INTENT = {
    'glass':   ('#66b1d1', '#8c85c6', '#529783', '#ba80ad'),
    'studio':  ('#5b8cff', '#8298b2', '#2fb08e', '#af83d3'),
    'field':   ('#55afa0', '#8593b8', '#8e72cf', '#bc7495'),
    'data-flow': ('#20b5d6', '#58a77c', '#5b8de2', '#d17dbc'),
    'swiss':   ('#4c80ff', '#7e8eae', '#22ad9b', '#a98bf5'),
    'bento':   ('#56b892', '#699ed4', '#a39abc', '#cf86c0'),
    'command': ('#4fc79d', '#7297d1', '#a094df', '#d17da4'),
    'frosted': ('#69cfbd', '#8497d3', '#2f8cab', '#bd80b5'),
    'verdant': ('#4dbf9d', '#7ca2c8', '#b5b66a', '#c88cae'),
    'carbon':  ('#45bfb2', '#7090cf', '#aa89dd', '#d17baf'),
    'aurora':  ('#7aa6e8', '#a48ad7', '#6b9a9b', '#c88fbd'),
    'blueprint': ('#72d2d8', '#8d9fd0', '#5d9ebc', '#b597d8'),
    'ember-slate': ('#78b5bd', '#a99ac8', '#83b3a0', '#ca90b5'),
    'dune': ('#83bcaa', '#b9a2d5', '#9fb4ce', '#d29ca9'),
    'midnight-neon': ('#67d4de', '#83a9ec', '#72c7a8', '#e08cc9'),
}
for style, modes in PALETTES.items():
    for mode, p in modes.items():
        p.update(zip(('line', 's3', 's4', 's5'), INTENT[style]))
        # Pink/coral exceptions are reserved for alert and unexplained; amber only for warning semantics.
        p['over'] = '#e46c91' if mode == 'dark' else '#c34c70'


# ---------- colour math (sRGB, WCAG contrast, OKLab/OKLCH) ----------
def hex_rgb(h: str) -> tuple[float, float, float]:
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))  # type: ignore[return-value]


def rgb_hex(c: tuple[float, float, float]) -> str:
    return '#' + ''.join(f'{max(0, min(255, round(v * 255))):02x}' for v in c)


def lin(v: float) -> float:
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4


def lum(h: str) -> float:
    r, g, b = (lin(v) for v in hex_rgb(h))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(a: str, b: str) -> float:
    la, lb = sorted((lum(a), lum(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


def oklab(h: str) -> tuple[float, float, float]:
    r, g, b = (lin(v) for v in hex_rgb(h))
    l = (0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b) ** (1 / 3)
    m = (0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b) ** (1 / 3)
    s = (0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b) ** (1 / 3)
    return (0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
            1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
            0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s)


def oklch(h: str) -> tuple[float, float]:
    L, a, b = oklab(h)
    return L, math.hypot(a, b)


def from_oklch(L: float, C: float, H: float) -> tuple[tuple[float, float, float], bool]:
    a, b = C * math.cos(H), C * math.sin(H)
    l_ = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
    m_ = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
    s_ = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3
    rgb = (4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
           -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
           -0.0041960863 * l_ - 0.7034186147 * m_ + 1.7076147010 * s_)
    ok = all(-0.0005 <= v <= 1.0005 for v in rgb)
    enc = tuple((12.92 * v if v <= 0.0031308 else 1.055 * max(v, 0) ** (1 / 2.4) - 0.055) for v in rgb)
    return tuple(max(0.0, min(1.0, v)) for v in enc), ok  # type: ignore[return-value]


MACHADO = {
    'protan': ((0.152286, 1.052583, -0.204868), (0.114503, 0.786281, 0.099216), (-0.003882, -0.048116, 1.051998)),
    'deutan': ((0.367322, 0.860646, -0.227968), (0.280085, 0.672501, 0.047413), (-0.011820, 0.042940, 0.968881)),
}


def _oklab_lin(r: float, g: float, b: float) -> tuple[float, float, float]:
    l = max(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b, 0) ** (1 / 3)
    m = max(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b, 0) ** (1 / 3)
    s_ = max(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b, 0) ** (1 / 3)
    return (0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s_,
            1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s_,
            0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s_)


@lru_cache(maxsize=250000)
def delta_e(a: str, b: str, kind: str | None = None) -> float:
    """OKLab distance x100, unsimulated or under protan/deutan simulation (Machado 2009, severity 1)."""
    def lab(h: str) -> tuple[float, float, float]:
        r, g, bl = (lin(v) for v in hex_rgb(h))
        if kind:
            M = MACHADO[kind]
            r, g, bl = (max(0.0, min(1.0, M[i][0] * r + M[i][1] * g + M[i][2] * bl)) for i in range(3))
        return _oklab_lin(r, g, bl)
    return 100 * math.dist(lab(a), lab(b))


def separated(a: str, b: str) -> bool:
    """Distinct for colour-blind readers (>= 8) and for everyone (>= 15)."""
    return min(delta_e(a, b, 'protan'), delta_e(a, b, 'deutan')) >= 8 and delta_e(a, b) >= 15


def fit(h: str, mode: str) -> str:
    """Same hue, lightness moved inside the mode's band and chroma at least 0.105 (reduced only to stay in sRGB)."""
    lo, hi = (0.49, 0.69) if mode == 'dark' else (0.44, 0.77)
    L, a, b = oklab(h)
    C, H = math.hypot(a, b), math.atan2(b, a)
    L = min(max(L, lo), hi)
    C = max(C, 0.105)
    for _ in range(200):
        rgb, ok = from_oklch(L, C, H)
        if ok:
            return rgb_hex(rgb)
        C -= 0.002
    return rgb_hex(from_oklch(L, C, H)[0])


def dist(a: str, b: str) -> float:
    return math.dist(oklab(a), oklab(b))


def mix(a: str, b: str, t: float) -> str:
    """t of a, 1 - t of b (sRGB, like color-mix(in srgb, a t%, b))."""
    ca, cb = hex_rgb(a), hex_rgb(b)
    return rgb_hex(tuple(x * t + y * (1 - t) for x, y in zip(ca, cb)))  # type: ignore[arg-type]


def readable(base: str, surface: str, dark: bool, target: float = 4.6) -> str:
    """The base colour moved toward white (dark mode) or black (light mode) until it reads as text."""
    toward = '#ffffff' if dark else '#000000'
    for i in range(0, 101):
        c = mix(base, toward, 1 - i / 100)
        if contrast(c, surface) >= target:
            return c
    return toward


# ---------- derived tokens ----------
def tokens(style: str, mode: str, p: dict[str, str]) -> dict[str, str]:
    dark = mode == 'dark'
    sf, ink = p['surface'], p['ink']
    soft = 0.2 if dark else 0.12
    t: dict[str, str] = {}
    # Interface accent of the style ("Theme" accent).
    t['theme-accent'] = p['accent']
    # White text on the accent when it reads (4.5:1), otherwise whichever of white and near-black reads better.
    white, black = contrast('#ffffff', p['accent']), contrast('#0c0f14', p['accent'])
    t['theme-accent-ink'] = '#ffffff' if white >= 4.5 or white >= black else '#0c0f14'
    t['theme-accent-strong'] = readable(p['accent'], sf, dark)
    t['theme-accent-soft'] = mix(p['accent'], sf, soft)
    # Chart series.
    for k in ('s1', 's2', 's3', 's4', 's5'):
        t[f'series-{k[1]}'] = p[k]
    t['series-neutral'] = mix(ink, sf, 0.22)
    t['series-neutral-strong'] = mix(ink, sf, 0.6)
    for i in range(1,6): t[f'viz-cat-{i}'] = p[f's{i}']
    t['viz-cat-8'] = t['series-neutral-strong']
    t['chart-line'] = p['line']
    t['chart-over'] = p['over']
    t['viz-cat-6'] = p['c6']
    t['viz-cat-7'] = p['c7']
    t['viz-unexplained'] = readable('#ed9b98' if dark else '#a94f51', sf, dark)
    t['viz-workloss'] = p['s1']
    t['viz-rate'] = p['line']
    t['viz-alert'] = p['over']
    t['viz-finished'] = mix(p['s1'], ink, 0.64)
    t['viz-prelam'] = mix(p['line'], ink, 0.70)
    t['viz-orders'] = mix(p['s1'], p['line'], 0.65)
    t['viz-neutral'] = mix(ink, sf, 0.48)
    t['viz-savings'] = p['good']
    # Status: base colour for marks, ink for text, soft for backgrounds. Bad is the above-target colour.
    for name, base in (('good', p['good']), ('warn', p['warn']), ('bad', p['over'])):
        t[name] = base
        t[f'{name}-ink'] = readable(base, sf, dark)
        t[f'{name}-soft'] = mix(base, sf, soft)
    # Sequential ramp of the bar colour and diverging scale bar colour <-> above-target colour.
    for i, w in enumerate((0.1, 0.22, 0.36, 0.52, 0.68, 0.84, 1.0)):
        t[f'seq-{i}'] = mix(p['s1'] if not p.get('neutral_s1') else p['s2'], sf, w)
    cool = p['s1'] if not p.get('neutral_s1') else p['s2']
    t['div-cool-3'], t['div-cool-2'], t['div-cool-1'] = cool, mix(cool, sf, 0.62), mix(cool, sf, 0.32)
    t['div-warm-1'], t['div-warm-2'], t['div-warm-3'] = mix(p['over'], sf, 0.32), mix(p['over'], sf, 0.62), p['over']
    t['div-mid'] = mix(ink, sf, 0.16)
    t['div-on-strong'] = '#0b0f17' if dark else '#ffffff'
    t['neg'] = mix(cool, ink, 0.5)
    return t


def check(style: str, mode: str, p: dict[str, str], t: dict[str, str]) -> list[str]:
    problems: list[str] = []
    sf = p['surface']
    lo, hi = (0.48, 0.70) if mode == 'dark' else (0.43, 0.78)
    for k in ('good-ink', 'warn-ink', 'bad-ink', 'theme-accent-strong', 'viz-unexplained'):
        if contrast(t[k], sf) < 4.5:
            problems.append(f'{k} {t[k]} text contrast {contrast(t[k], sf):.2f}')
    marks = ['s1', 's2', 's3', 's4', 's5', 'c6', 'c7', 'line', 'over', 'good', 'warn']
    for k in marks:
        if contrast(p[k], sf) < 3:
            problems.append(f'{k} {p[k]} mark contrast {contrast(p[k], sf):.2f}')
    for k in ('s1', 's2', 's3', 's4', 's5', 'line', 'over'):
        if k == 's1' and p.get('neutral_s1'):
            continue
        L, C = oklch(p[k])
        if k in ('s3','s4','s5'):
            lo1,hi1 = (0.48,0.82) if mode == 'dark' else (0.36,0.78)
            if not lo1 - .005 <= L <= hi1 + .005 or C < .028:
                problems.append(f'{k} {p[k]} outside categorical band')
            continue
        if not lo - 0.005 <= L <= hi + 0.005 or C < 0.095:
            problems.append(f'{k} {p[k]} outside band (L {L:.3f}, C {C:.3f})')
    for a, b in (('s1', 'line'), ('s1', 'over'), ('line', 'over'), ('s2', 's3'), ('s3', 's4'), ('s4', 's5'), ('s5', 'c6'), ('c6', 'c7')):
        if not separated(p[a], p[b]):
            problems.append(f'{a} {p[a]} and {b} {p[b]} not separated')
    if not p.get('neutral_s1') and not separated(p['s1'], p['s2']):
        problems.append(f's1 {p["s1"]} and s2 {p["s2"]} not separated')
    return problems


def candidates(h: str, mode: str, surface: str) -> list[str]:
    """Colours near an intended one: hue within +-24 degrees, lightness across the band, chroma kept (>= 0.105)."""
    lo, hi = (0.49, 0.69) if mode == 'dark' else (0.44, 0.77)
    L0, a, b = oklab(h)
    C0, H0 = max(math.hypot(a, b), 0.105), math.atan2(b, a)
    out: list[tuple[float, str]] = []
    for dh in range(-24, 25, 4):
        for i in range(0, 21):
            L = lo + (hi - lo) * i / 20
            C = C0
            while C >= 0.105:
                rgb, ok = from_oklch(L, C, H0 + math.radians(dh))
                if ok:
                    break
                C -= 0.004
            if C < 0.105:
                continue
            c = rgb_hex(rgb)
            if contrast(c, surface) < 3:
                continue
            out.append((dist(c, h) + abs(dh) * 0.0008, c))
    out.sort()
    return [c for _, c in out]


def solve(p: dict[str, str], mode: str) -> None:
    """
    Final chart colours, as close as possible to the intended ones while:
    bars (s1), rate line and above-target colour are all mutually separated, and each categorical series is
    separated from the next one (the order charts use). Neutral bars (Studio, Swiss) are kept as designed.
    """
    if p.get('_solved'):
        return
    sf = p['surface']
    pick = lambda key, ok: next((c for c in candidates(p[key], mode, sf) if ok(c)), None)  # noqa: E731
    if not p.get('neutral_s1'):
        p['s1'] = pick('s1', lambda c: True) or p['s1']
    line = pick('line', lambda c: separated(c, p['s1']))
    if not line:
        raise SystemExit(f'no rate line colour for {p}')
    p['line'] = line
    over = pick('over', lambda c: separated(c, p['s1']) and separated(c, p['line']))
    if not over:
        raise SystemExit(f'no above-target colour for {p}')
    p['over'] = over
    p['s2'] = p['line']
    # Categorical colours may vary in lightness and saturation as well as hue. Keep them in the
    # intended cool / botanical family, rather than inventing a mustard hue to fill the widest hue gap.
    # This preserves the original adjacent normal/protan/deutan separation and mark contrast checks.
    lo, hi = (0.48, 0.82) if mode == 'dark' else (0.36, 0.78)
    pool = set()
    for h in range(112, 360, 12):
        for j in range(10):
            for chroma in (.035,.065,.105,.145,.185):
                rgb, ok = from_oklch(lo+(hi-lo)*j/9,chroma,math.radians(h))
                if ok:
                    c=rgb_hex(rgb)
                    if contrast(c,sf)>=3: pool.add(c)
    keys=('s3','s4','s5','c6','c7')
    preferred=[p[k] for k in keys[:3]]+['#779ca9','#b0a4d3']
    ranked=[sorted(pool,key=lambda c: (dist(c,h),c)) for h in preferred]
    used=[p['s1'],p['s2']]
    def assign(i):
        if i==len(keys): return []
        count=0
        for c in ranked[i]:
            if not separated(c,used[-1]) or delta_e(c,p['over']) < (12 if i<3 else 10): continue
            if any(delta_e(c,x)<(12 if i<3 else 10) for x in used): continue
            used.append(c)
            rest=assign(i+1)
            used.pop()
            if rest is not None: return [c]+rest
            count+=1
            if count>=35: break
        return None
    chosen=assign(0)
    if chosen is None: raise SystemExit(f'no coherent categorical palette for {p}')
    p.update(zip(keys,chosen))
    p['_solved'] = '1'


def css() -> str:
    out = [
        '/*',
        ' * Theme palettes, generated by scripts/palettes.py. Do not edit by hand: change the base colours in the',
        ' * script and run it again. One block per style and mode. It is imported after index.css, whose style blocks',
        ' * keep surfaces, type, radii and shadows only; the selectors carry no html prefix so a miniature with its own',
        ' * data-style (Settings > Appearance) shows that style\'s palette.',
        ' */',
    ]
    failed: list[str] = []
    for style, modes in PALETTES.items():
        for mode, p in modes.items():
            solve(p, mode)
            t = tokens(style, mode, p)
            problems = check(style, mode, p, t)
            failed += [f'{style}/{mode}: {x}' for x in problems]
            body = ' '.join(f'--{k}: {v};' for k, v in t.items())
            out.append(f"[data-style='{style}'][data-theme='{mode}'] {{ {body} }}")
    if failed:
        print('\n'.join(failed))
        sys.exit(1)
    out += [
        '',
        "/* The Theme accent (default of every style) takes the style's own accent; the named accents still override it. */",
        "[data-accent='theme'], [data-accent='theme'] [data-style] { --accent: var(--theme-accent); --accent-ink: var(--theme-accent-ink); --accent-strong: var(--theme-accent-strong); --accent-soft: var(--theme-accent-soft); }",
        '',
        '/* Categorical order of every chart: the five series, two extra hues, then neutral. */',
        ':root { --viz-cat-1: var(--series-1); --viz-cat-2: var(--series-2); --viz-cat-3: var(--series-3); --viz-cat-4: var(--series-4); --viz-cat-5: var(--series-5); --viz-cat-8: var(--series-neutral-strong); }',
        '',
        '/* Kanban lanes follow the palette of the style. */',
        "[data-kanban-status='backlog'] { --lane: var(--series-neutral-strong); }",
        "[data-kanban-status='pending'] { --lane: var(--series-4); }",
        "[data-kanban-status='in_progress'] { --lane: var(--series-1); }",
        "[data-kanban-status='blocked'] { --lane: var(--bad); }",
        "[data-kanban-status='in_validation'] { --lane: var(--warn); }",
        "[data-kanban-status='completed'] { --lane: var(--good); }",
        "[data-kanban-status='cancelled'] { --lane: var(--series-neutral); }",
        '',
    ]
    return '\n'.join(out)


if __name__ == '__main__':
    text = css()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(text)
    for style, modes in PALETTES.items():
        for mode, p in modes.items():
            solve(p, mode)
            series = ','.join(p[k] for k in ('s1', 's2', 's3', 's4', 's5') if not (k == 's1' and p.get('neutral_s1')))
            print(f'{style:10} {mode:5} bars/series {series}  line {p["line"]}  above target {p["over"]}  extra {p["c6"]},{p["c7"]}')
    print(f'wrote {OUT.relative_to(ROOT)}')
