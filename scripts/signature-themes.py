#!/usr/bin/env python3
"""
Signature themes (Obsidian, Nordic, Ultraviolet, Porcelain, Deep Ocean, Eucalyptus, Cobalt, Ember).

Each theme is given as base colours for both modes (background, surface, primary text, secondary text, accent) and
five chart colours; the dark and light variants are designed separately, not inverted. Everything else is derived
here with the same token names as src/styles/palettes.css, so every component, chart and report picks them up:
  - text inks (secondary text, accent ink, status inks) reach 4.5:1 on the surface;
  - chart marks reach 3:1 on the surface (nudged in OKLCH lightness when a given colour does not);
  - the above-target colour (also "bad") is picked from a fixed set of reds/magentas as the candidate farthest from
    the bars and the rate line, for everyone (OKLab dE) and for protan/deutan readers (Machado 2009);
  - status colours keep their meaning in every theme (good green, warning amber, bad red/magenta);
  - Unexplained cost keeps its salmon.

Run:  python3 scripts/signature-themes.py   -> writes src/styles/signature-themes.css and prints the checks.
"""
from __future__ import annotations

import math
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'src' / 'styles' / 'signature-themes.css'

# canvas, surface, ink, ink2, accent, s1..s5 per mode. The given mode follows the brief exactly; the other one is
# designed for that mode (lighter accents on dark, deeper ones on light).
THEMES: dict[str, dict[str, tuple[str, ...]]] = {
    'obsidian': {
        'dark': ('#101214', '#1b1f23', '#f2f5f5', '#abb6bd', '#c9f85b', '#c9f85b', '#75b8e9', '#a998f5', '#f4af78', '#71d6ba'),
        'light': ('#eef0ec', '#ffffff', '#15191c', '#56616a', '#4a7a00', '#5f8f14', '#2f7db8', '#6e5ad0', '#b8692f', '#16917a'),
    },
    'nordic': {
        'light': ('#f1f3ee', '#ffffff', '#25342f', '#62766d', '#4d8069', '#4d8069', '#7195b8', '#b29acd', '#dba878', '#b4c99d'),
        'dark': ('#141a18', '#1c2421', '#e8eeea', '#a8b7b0', '#8cc2a6', '#7fb99b', '#93b5d6', '#c5b0de', '#e5bc8f', '#c2d6aa'),
    },
    'ultraviolet': {
        'dark': ('#121122', '#201e33', '#f1eefc', '#b3aec9', '#b3a1ff', '#b3a1ff', '#67d7e8', '#e8a0c9', '#ebcb77', '#85d7a5'),
        'light': ('#f2f0fa', '#ffffff', '#1f1b38', '#5d5878', '#5b44d6', '#6a52e0', '#1b93a8', '#b5508a', '#9c7a12', '#2e8f5c'),
    },
    'porcelain': {
        'light': ('#f4f0ea', '#fffcf8', '#302923', '#776a60', '#b85c3f', '#b85c3f', '#668a83', '#b99b58', '#888db7', '#6f99be'),
        'dark': ('#1a1715', '#25201d', '#f3ece4', '#bbaea3', '#e08c6e', '#e08c6e', '#8db3ab', '#d4b676', '#a9aed6', '#8fb7da'),
    },
    'deep-ocean': {
        'dark': ('#0b1826', '#14283a', '#e8f4fb', '#9db6c9', '#61d7ed', '#61d7ed', '#6b9ef0', '#a8e4bf', '#b3a2eb', '#f4bf79'),
        'light': ('#eaf2f7', '#ffffff', '#0e2233', '#4a6274', '#0b7a93', '#0e8aa6', '#3d6fd0', '#2e8f5e', '#7a64c8', '#b9741c'),
    },
    'eucalyptus': {
        'dark': ('#10211c', '#1c342c', '#e5f3ec', '#aac3b8', '#9de7be', '#9de7be', '#b6d4a0', '#81bfd4', '#d9b4e2', '#e6c494'),
        'light': ('#ecf3ef', '#ffffff', '#12291f', '#4f6a5e', '#1e7a52', '#23845a', '#6e8f3e', '#2b80a0', '#9a5fa8', '#a8781e'),
    },
    'cobalt': {
        'light': ('#edf1f8', '#ffffff', '#18233c', '#5f6e8b', '#345fe0', '#345fe0', '#439c92', '#9275d4', '#ce875c', '#758fb8'),
        'dark': ('#0f1524', '#18213a', '#eaf0ff', '#a7b3ce', '#7c9cff', '#7c9cff', '#5fc2b6', '#ae95ec', '#e7a47c', '#93aad3'),
    },
    'ember': {
        'dark': ('#201a18', '#2d2522', '#f8ece5', '#cab4aa', '#f0a16c', '#f0a16c', '#d4c28c', '#93c9bd', '#a3b9e4', '#d9a1bd'),
        'light': ('#f5efea', '#fffbf8', '#2b211c', '#6e5c53', '#b4592a', '#b4592a', '#8f7a2c', '#2f8a7c', '#4c6fb5', '#a8577f'),
    },
}

# Shape and surface of each theme (the identity layer); colours above stay independent from these.
SHAPE = {
    'obsidian': dict(card=18, panel=18, control=11, button=12, badge=8, bar=8, shadow='0 1px 0 rgb(255 255 255 / .03) inset, 0 16px 32px -24px rgb(0 0 0 / .6)',
                     light_shadow='0 1px 2px rgb(16 18 20 / .05), 0 14px 30px -22px rgb(16 18 20 / .22)',
                     texture="radial-gradient(color-mix(in srgb,var(--ink) 7%,transparent) 1px,transparent 1.2px)", texture_size='14px 14px',
                     wash="radial-gradient(ellipse at 100% 0%,color-mix(in srgb,var(--series-1) 9%,transparent),transparent 46%)"),
    'nordic': dict(card=14, panel=14, control=9, button=10, badge=6, bar=4, shadow='0 0 0 0 transparent', light_shadow='0 1px 2px rgb(37 52 47 / .05)',
                   texture='none', texture_size='auto', wash="linear-gradient(180deg,color-mix(in srgb,var(--series-1) 5%,transparent),transparent 30%)"),
    'ultraviolet': dict(card=20, panel=22, control=12, button=12, badge=10, bar=7, shadow='inset 0 1px 0 rgb(255 255 255 / .06), 0 18px 36px -26px rgb(40 20 120 / .7)',
                        light_shadow='0 16px 34px -26px rgb(70 40 180 / .35)',
                        texture="radial-gradient(color-mix(in srgb,var(--series-1) 14%,transparent) 0.9px,transparent 1.1px)", texture_size='10px 10px',
                        wash="radial-gradient(ellipse at 0% 0%,color-mix(in srgb,var(--series-1) 16%,transparent),transparent 50%),radial-gradient(ellipse at 100% 100%,color-mix(in srgb,var(--series-2) 10%,transparent),transparent 50%)"),
    'porcelain': dict(card=4, panel=4, control=3, button=3, badge=2, bar=0, shadow='0 0 0 0 transparent', light_shadow='0 0 0 0 transparent',
                      texture='none', texture_size='auto', wash='none'),
    'deep-ocean': dict(card=10, panel=10, control=6, button=6, badge=4, bar=2, shadow='inset 0 1px 0 rgb(97 215 237 / .06), 0 12px 26px -20px rgb(0 0 0 / .6)',
                       light_shadow='0 10px 24px -20px rgb(14 34 51 / .3)',
                       texture="repeating-linear-gradient(0deg,transparent 0 31px,color-mix(in srgb,var(--series-1) 6%,transparent) 31px 32px)", texture_size='auto',
                       wash="radial-gradient(ellipse at 100% 0%,color-mix(in srgb,var(--series-1) 11%,transparent),transparent 52%)"),
    'eucalyptus': dict(card=22, panel=24, control=14, button=14, badge=12, bar=999, shadow='0 14px 30px -24px rgb(0 0 0 / .55)', light_shadow='0 12px 28px -22px rgb(18 41 31 / .25)',
                       texture="url('/forest-contours.svg')", texture_size='620px 400px',
                       wash="radial-gradient(ellipse at 0% 100%,color-mix(in srgb,var(--series-1) 12%,transparent),transparent 55%)"),
    'cobalt': dict(card=12, panel=12, control=8, button=8, badge=6, bar=5, shadow='0 1px 2px rgb(0 0 0 / .25), 0 10px 24px -18px rgb(0 0 0 / .45)', light_shadow='0 1px 2px rgb(24 35 60 / .06), 0 8px 20px -16px rgb(24 35 60 / .2)',
                   texture='none', texture_size='auto', wash='none'),
    'ember': dict(card=10, panel=12, control=8, button=8, badge=6, bar=4, shadow='inset 0 1px 0 rgb(255 255 255 / .05), 0 14px 28px -22px rgb(0 0 0 / .6)', light_shadow='0 12px 26px -22px rgb(43 33 28 / .28)',
                  texture="repeating-linear-gradient(90deg,color-mix(in srgb,var(--ink) 2.5%,transparent) 0 1px,transparent 1px 3px)", texture_size='auto',
                  wash="radial-gradient(ellipse at 100% 0%,color-mix(in srgb,var(--series-1) 12%,transparent),transparent 48%)"),
}

STATUS = {
    'dark': dict(good='#6acfa1', warn='#e0b775', salmon='#ed9b98'),
    'light': dict(good='#167653', warn='#98601b', salmon='#a94f51'),
}
BAD = {
    'dark': ['#e46c91', '#ef7b86', '#d85f6f', '#f0708f', '#e06aa8', '#ff8a7a', '#ec6fcf', '#f2559a', '#ff5c8a', '#e45bb8'],
    'light': ['#b94368', '#c2445a', '#a83a72', '#cd3f4f', '#9e2f5f', '#b83a3a', '#a3307a', '#9e1f3f', '#8a1c44', '#b0206a'],
}


# ---------- colour math ----------
def hex_rgb(h: str) -> tuple[float, float, float]:
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))  # type: ignore[return-value]


def rgb_hex(c) -> str:
    return '#' + ''.join(f'{max(0, min(255, round(v * 255))):02x}' for v in c)


def lin(v: float) -> float:
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4


def delin(v: float) -> float:
    return 12.92 * v if v <= 0.0031308 else 1.055 * max(v, 0) ** (1 / 2.4) - 0.055


def lum(h: str) -> float:
    r, g, b = (lin(v) for v in hex_rgb(h))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(a: str, b: str) -> float:
    la, lb = sorted((lum(a), lum(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


def oklab_lin(r: float, g: float, b: float):
    l = max(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b, 0) ** (1 / 3)
    m = max(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b, 0) ** (1 / 3)
    s = max(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b, 0) ** (1 / 3)
    return (0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
            1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
            0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s)


def oklab(h: str):
    return oklab_lin(*(lin(v) for v in hex_rgb(h)))


def from_oklab(L: float, a: float, b: float) -> str:
    l_ = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
    m_ = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
    s_ = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3
    rgb = (4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
           -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
           -0.0041960863 * l_ - 0.7034186147 * m_ + 1.7076147010 * s_)
    return rgb_hex(tuple(max(0.0, min(1.0, delin(v))) for v in rgb))


MACHADO = {
    'protan': ((0.152286, 1.052583, -0.204868), (0.114503, 0.786281, 0.099216), (-0.003882, -0.048116, 1.051998)),
    'deutan': ((0.367322, 0.860646, -0.227968), (0.280085, 0.672501, 0.047413), (-0.011820, 0.042940, 0.968881)),
}


def de(a: str, b: str, kind: str | None = None) -> float:
    def lab(h: str):
        r, g, bl = (lin(v) for v in hex_rgb(h))
        if kind:
            M = MACHADO[kind]
            r, g, bl = (max(0.0, min(1.0, M[i][0] * r + M[i][1] * g + M[i][2] * bl)) for i in range(3))
        return oklab_lin(r, g, bl)
    x, y = lab(a), lab(b)
    return 100 * math.dist(x, y)


def mix(a: str, b: str, t: float) -> str:
    """t = share of b (0 → a, 1 → b), in OKLab."""
    x, y = oklab(a), oklab(b)
    return from_oklab(*(x[i] + (y[i] - x[i]) * t for i in range(3)))


def shift_l(h: str, dl: float) -> str:
    L, a, b = oklab(h)
    return from_oklab(max(0.0, min(1.0, L + dl)), a, b)


def reach(h: str, bg: str, ratio: float) -> str:
    """Moves the lightness away from the background until the contrast ratio is met (hue and chroma kept)."""
    step = 0.01 if lum(h) > lum(bg) else -0.01
    out = h
    for _ in range(80):
        if contrast(out, bg) >= ratio:
            return out
        out = shift_l(out, step)
    return out


def ink_on(bg: str) -> str:
    return '#0c0f14' if contrast('#0c0f14', bg) >= contrast('#ffffff', bg) else '#ffffff'


# ---------- derivation ----------
def build(theme: str, mode: str):
    canvas, surface, ink, ink2, accent, *series = THEMES[theme][mode]
    dark = mode == 'dark'
    checks: list[str] = []
    ink2 = reach(ink2, surface, 4.5)
    ink3 = reach(mix(ink2, surface, 0.18), surface, 4.5)
    accent_strong = reach(accent, surface, 4.5)
    s = [reach(c, surface, 3.0) for c in series]
    # The rate line is the given chart colour most distinct from the bars (the given order when it already is).
    def sep(a: str, b: str) -> tuple[bool, float]:
        n, p, d = de(a, b), de(a, b, 'protan'), de(a, b, 'deutan')
        return (n >= 15 and min(p, d) >= 8, min(n, p * 1.6, d * 1.6))
    if not sep(s[0], s[1])[0]:
        best = max(range(1, 5), key=lambda i: (sep(s[0], s[i])[0], sep(s[0], s[i])[1]))
        s = [s[0], s[best]] + [c for i, c in enumerate(s[1:], 1) if i != best]
    st = STATUS[mode]
    good = reach(st['good'], surface, 3.0)
    warn = reach(st['warn'], surface, 3.0)
    # Above target: the candidate farthest from bars and line for every reader.
    def score(c: str) -> float:
        return min(de(c, s[0]), de(c, s[1]), de(c, s[0], 'protan'), de(c, s[0], 'deutan'), de(c, s[1], 'protan'), de(c, s[1], 'deutan'))
    bad = reach(max(BAD[mode], key=score), surface, 3.0)
    for name, (x, y) in {'bars/line': (s[0], s[1]), 'bars/over': (s[0], bad), 'line/over': (s[1], bad)}.items():
        n, p, d = de(x, y), de(x, y, 'protan'), de(x, y, 'deutan')
        checks.append(f'{name} dE {n:.0f} protan {p:.0f} deutan {d:.0f}' + ('' if n >= 15 and min(p, d) >= 8 else '  << below target'))
    surface2 = mix(surface, ink, 0.035 if dark else 0.025)
    surface3 = mix(surface, ink, 0.08 if dark else 0.06)
    line = mix(surface, ink, 0.12 if dark else 0.1)
    line_strong = mix(surface, ink, 0.24 if dark else 0.2)
    panel = mix(canvas, surface, 0.6)
    soft = mix(surface, accent, 0.2 if dark else 0.1)
    neutral = mix(surface, ink, 0.2 if dark else 0.16)
    neutral_strong = reach(mix(surface, ink, 0.55), surface, 3.0)
    seq = [mix(surface, s[0], t) for t in (0.08, 0.22, 0.36, 0.5, 0.66, 0.83, 1.0)]
    div_mid = mix(surface, ink, 0.14 if dark else 0.1)
    tokens = {
        # base
        'canvas': canvas, 'surface': surface, 'surface-2': surface2, 'surface-3': surface3, 'panel': panel,
        'line': line, 'line-strong': line_strong, 'ink': ink, 'ink-2': ink2, 'ink-3': ink3, 'target': ink,
        # accent
        'theme-accent': accent, 'theme-accent-ink': ink_on(accent), 'theme-accent-strong': accent_strong, 'theme-accent-soft': soft,
        # series and categories
        **{f'series-{i + 1}': c for i, c in enumerate(s)},
        'series-neutral': neutral, 'series-neutral-strong': neutral_strong,
        **{f'viz-cat-{i + 1}': c for i, c in enumerate(s)},
        'viz-cat-6': reach(mix(s[1], s[4], 0.5), surface, 3.0), 'viz-cat-7': reach(mix(s[2], s[3], 0.5), surface, 3.0), 'viz-cat-8': neutral_strong,
        'chart-line': s[1], 'chart-over': bad,
        'viz-unexplained': st['salmon'], 'viz-workloss': s[0], 'viz-rate': s[1], 'viz-alert': bad,
        'viz-finished': mix(s[0], ink if dark else surface, 0.3) if dark else mix(s[0], '#000000', 0.25),
        'viz-prelam': mix(s[1], ink if dark else surface, 0.3) if dark else mix(s[1], '#000000', 0.25),
        'viz-orders': reach(mix(s[0], s[1], 0.5), surface, 3.0), 'viz-neutral': mix(surface, ink, 0.45), 'viz-savings': good,
        # status
        'good': good, 'good-ink': reach(good, surface, 4.5), 'good-soft': mix(surface, good, 0.16 if dark else 0.1),
        'warn': warn, 'warn-ink': reach(warn, surface, 4.5), 'warn-soft': mix(surface, warn, 0.16 if dark else 0.1),
        'bad': bad, 'bad-ink': reach(bad, surface, 4.5), 'bad-soft': mix(surface, bad, 0.16 if dark else 0.1),
        # scales
        **{f'seq-{i}': c for i, c in enumerate(seq)},
        'div-cool-3': s[0], 'div-cool-2': mix(div_mid, s[0], 0.6), 'div-cool-1': mix(div_mid, s[0], 0.3),
        'div-warm-1': mix(div_mid, bad, 0.3), 'div-warm-2': mix(div_mid, bad, 0.6), 'div-warm-3': bad,
        'div-mid': div_mid, 'div-on-strong': '#0b0f17' if dark else '#ffffff', 'neg': mix(s[0], ink, 0.45),
    }
    for k in ('ink-2', 'ink-3', 'theme-accent-strong', 'good-ink', 'warn-ink', 'bad-ink'):
        r = contrast(tokens[k], surface)
        if r < 4.5:
            checks.append(f'{k} {r:.2f}:1 on surface  << below 4.5')
    for i, c in enumerate(s):
        r = contrast(c, surface)
        if r < 3:
            checks.append(f'series-{i + 1} {r:.2f}:1  << below 3')
    return tokens, checks


def css() -> str:
    out = ['/* Generated by scripts/signature-themes.py. Do not edit by hand: change the base colours there and run it. */']
    for theme in THEMES:
        sh = SHAPE[theme]
        for mode in ('dark', 'light'):
            tokens, checks = build(theme, mode)
            print(f'{theme:12} {mode:5}', '; '.join(checks) or 'ok')
            body = ' '.join(f'--{k}: {v};' for k, v in tokens.items())
            shadow = sh['shadow'] if mode == 'dark' else sh['light_shadow']
            shape = (f"--r-card: {sh['card']}px; --r-panel: {sh['panel']}px; --r-control: {sh['control']}px; --r-button: {sh['button']}px; "
                     f"--r-segment: {sh['control']}px; --r-badge: {sh['badge']}px; --shadow-card: {shadow}; "
                     "--nav-active-bg: var(--accent-soft); --nav-active-ink: var(--accent-strong);")
            out.append(f"[data-style='{theme}'][data-theme='{mode}'] {{ {body} {shape} }}")
        bar = 'calc(var(--r-card) / 2)' if sh['bar'] == 999 else f"{sh['bar']}px"
        out.append(
            f"[data-style='{theme}'][data-theme] {{ --identity-radius: {sh['card']}px; --identity-panel-radius: {sh['panel']}px; --identity-control: {sh['control']}px; "
            f"--identity-texture: {sh['texture']}; --identity-texture-size: {sh['texture_size']}; --identity-wash: {sh['wash']}; "
            f"--identity-bar-radius: {bar}; --identity-label-radius: {sh['badge']}px; --identity-shadow: var(--shadow-card); }}"
        )
    return '\n'.join(out) + '\n'


if __name__ == '__main__':
    OUT.write_text(css())
    print('wrote', OUT.relative_to(ROOT))
