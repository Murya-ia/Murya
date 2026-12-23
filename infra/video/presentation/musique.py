# Musique et effets du film Murya, composés et synthétisés ici (aucun échantillon extérieur).
# 100 battements par minute, ré majeur. Kalimba et kora (cordes pincées), nappe chaude, basse ronde,
# percussions légères (calebasse, shaker). Chaque section commence sur un changement de scène.
import json
import wave

import numpy as np

SR = 48000
cal = json.load(open('calage.json', encoding='utf-8'))
S = cal['scenes']
FIN = cal['fin']
B = 0.6  # un battement
N = int((FIN + 0.05) * SR)
rng = np.random.default_rng(7)

mots = {}
for m in cal['mots']:
    mots.setdefault(m['s'], []).append(m)
M = lambda s, i=0: mots[s][i]['t']
FM = lambda s: cal['phrases'][s][1]

mus = np.zeros((N, 2))   # instruments
rev = np.zeros((N, 2))   # envoi vers la réverbération
fx = np.zeros((N, 2))    # effets sonores
rfx = np.zeros((N, 2))


def pose(bus, t, x, g=1.0, pan=0.0, envoi=0.0, bus_rev=None):
    i = int(round(t * SR))
    if i >= N or i + len(x) <= 0:
        return
    if i < 0:
        x = x[-i:]
        i = 0
    x = x[: N - i]
    a = (pan + 1) * np.pi / 4
    st = np.stack([x * np.cos(a), x * np.sin(a)], 1) * g * 1.2 if x.ndim == 1 else x * g
    bus[i : i + len(x)] += st
    if envoi:
        (rev if bus_rev is None else bus_rev)[i : i + len(x)] += st * envoi


def hz(n):
    return 440.0 * 2 ** ((n - 69) / 12)


NOTES = {'C': 0, 'C#': 1, 'D': 2, 'D#': 3, 'E': 4, 'F': 5, 'F#': 6, 'G': 7, 'G#': 8, 'A': 9, 'A#': 10, 'B': 11}


def n(nom):
    return NOTES[nom[:-1]] + 12 * (int(nom[-1]) + 1)


def filtre(x, bas=None, haut=None, ordre=4):
    """Filtre passe-bas / passe-haut à phase nulle, par transformée de Fourier."""
    L = len(x)
    nf = 1 << int(np.ceil(np.log2(L + 2048)))
    X = np.fft.rfft(x, nf, axis=0)
    f = np.fft.rfftfreq(nf, 1 / SR)
    g = np.ones_like(f)
    if bas:
        g /= np.sqrt(1 + (f / bas) ** (2 * ordre))
    if haut:
        g *= np.sqrt((f / haut) ** (2 * ordre) / (1 + (f / haut) ** (2 * ordre)))
    return np.fft.irfft(X * (g[:, None] if x.ndim == 2 else g), nf, axis=0)[:L]


def env(L, att, dec):
    t = np.arange(L) / SR
    return np.minimum(1, t / max(att, 1e-4)) * np.exp(-t / dec)


# ------------------------------------------------------------------ instruments
_k = {}


def kalimba(note, v=1.0):
    """Lame de kalimba : fondamentale longue, partiels inharmoniques brefs, petit choc du pouce."""
    c = (note, round(v, 1))
    if c in _k:
        return _k[c]
    f = hz(note)
    L = int(1.9 * SR)
    t = np.arange(L) / SR
    d = 0.62 * (440 / f) ** 0.42
    x = np.sin(2 * np.pi * f * t + 0.18 * np.sin(2 * np.pi * f * t)) * np.exp(-t / d)
    x += 0.30 * np.sin(2 * np.pi * 2.0 * f * t + 0.4) * np.exp(-t / (d * 0.42))
    x += 0.17 * v * np.sin(2 * np.pi * 5.42 * f * t) * np.exp(-t / 0.075)
    x += 0.07 * v * np.sin(2 * np.pi * 8.9 * f * t) * np.exp(-t / 0.03)
    choc = filtre(rng.standard_normal(2400), bas=2600, haut=500) * np.exp(-np.arange(2400) / 260)
    x[:2400] += 0.16 * v * choc
    x *= np.minimum(1, t / 0.0016)
    _k[c] = x * 0.5
    return _k[c]


_c = {}


def kora(note, v=1.0):
    """Corde pincée (Karplus-Strong), douce et brillante à l'attaque."""
    c = (note, round(v, 1))
    if c in _c:
        return _c[c]
    f = hz(note)
    L = int(2.4 * SR)
    p = SR / f
    P = int(p)
    fr = p - P
    b = rng.uniform(-1, 1, P + 2)
    b = np.convolve(b, np.ones(5) / 5, 'same')  # médiator doux
    b -= b.mean()
    y = np.zeros(L)
    y[: P + 2] = b
    amort = 0.9965 - 0.0009 * (f / 440)
    # Récurrence par blocs : chaque période dépend de la précédente.
    i = P + 2
    while i < L:
        j = min(L, i + P - 1)
        k = np.arange(i, j)
        a0 = (1 - fr) * y[k - P] + fr * y[k - P - 1]
        a1 = (1 - fr) * y[k - P - 1] + fr * y[np.maximum(0, k - P - 2)]
        y[i:j] = amort * (0.62 * a0 + 0.38 * a1)
        i = j
    t = np.arange(L) / SR
    y *= np.minimum(1, t / 0.001) * np.exp(-t / 1.25)
    y = filtre(y, bas=5200, haut=130)
    y /= np.abs(y).max() + 1e-9
    _c[c] = y * 0.5
    return _c[c]


def nappe(accord, duree, brillance=1500, att=0.9, rel=1.2):
    """Accord tenu : dents de scie désaccordées, adoucies, lent mouvement stéréo."""
    L = int((duree + rel) * SR)
    t = np.arange(L) / SR
    st = np.zeros((L, 2))
    for note in accord:
        f = hz(note)
        for d, pan in ((-0.07, -0.8), (-0.025, 0.35), (0.03, -0.3), (0.075, 0.8)):
            ff = f * 2 ** (d / 12)
            ph = rng.uniform(0, 1)
            vib = 0.0016 * np.sin(2 * np.pi * (4.3 + d * 6) * t + ph * 6)
            w = np.zeros(L)
            phase = 2 * np.pi * (ff * t + ph) + vib * 2 * np.pi * ff / 4.5
            for h in range(1, 9):
                if ff * h > 6500:
                    break
                w += np.sin(h * phase) / h**1.25
            a = (pan + 1) * np.pi / 4
            st[:, 0] += w * np.cos(a)
            st[:, 1] += w * np.sin(a)
    e = np.minimum(1, t / att) ** 1.4 * np.where(t > duree, np.exp(-(t - duree) / (rel / 3.2)), 1)
    st *= e[:, None] / (len(accord) * 4)
    return filtre(st, bas=brillance, haut=150, ordre=2) * 0.9


def basse(note, duree, v=1.0):
    f = hz(note)
    L = int((duree + 0.12) * SR)
    t = np.arange(L) / SR
    x = np.sin(2 * np.pi * f * t) + 0.34 * np.sin(4 * np.pi * f * t) * np.exp(-t / 0.4) + 0.1 * np.sin(6 * np.pi * f * t) * np.exp(-t / 0.15)
    x = np.tanh(1.25 * x)
    e = np.minimum(1, t / 0.008) * np.exp(-t / (duree * 1.5)) * np.where(t > duree, np.exp(-(t - duree) / 0.03), 1)
    return x * e * 0.42 * v


def grosse_caisse(v=1.0):
    L = int(0.42 * SR)
    t = np.arange(L) / SR
    f = 47 + 88 * np.exp(-t / 0.032)
    x = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.13)
    x[:300] += 0.25 * filtre(rng.standard_normal(300), bas=3000) * np.exp(-np.arange(300) / 60)
    return np.tanh(1.5 * x) * 0.6 * v


def calebasse(grave=True, v=1.0):
    """Calebasse frappée : grave (paume) ou claire (doigts)."""
    L = int(0.26 * SR)
    t = np.arange(L) / SR
    f0 = 128 if grave else 318
    f = f0 * (1 + 0.35 * np.exp(-t / 0.018))
    x = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / (0.085 if grave else 0.05))
    x += 0.42 * np.sin(2 * np.pi * np.cumsum(f * 1.62) / SR) * np.exp(-t / 0.032)
    b = filtre(rng.standard_normal(L), bas=4200 if not grave else 1800, haut=700 if not grave else 250) * np.exp(-t / 0.014)
    return (x + 0.5 * b) * 0.42 * v


def shaker(v=1.0, long=0.05):
    L = int(0.14 * SR)
    t = np.arange(L) / SR
    b = filtre(rng.standard_normal(L), bas=11500, haut=5200, ordre=2)
    e = np.minimum(1, t / 0.012) * np.exp(-np.maximum(0, t - 0.012) / long)
    return b * e * 0.22 * v


def claquement(v=1.0):
    L = int(0.3 * SR)
    t = np.arange(L) / SR
    b = filtre(rng.standard_normal(L), bas=3600, haut=950, ordre=2)
    e = np.zeros(L)
    for d in (0, 0.011, 0.021):
        e += np.where(t >= d, np.exp(-(t - d) / 0.007), 0)
    e += 0.75 * np.where(t >= 0.028, np.exp(-(t - 0.028) / 0.06), 0)
    return b * e * 0.3 * v


# ------------------------------------------------------------------ effets sonores
def souffle(duree=0.7, montee=0.55, f0=350, f1=5200, v=1.0):
    """Souffle de transition : bruit dont la couleur monte puis redescend."""
    L = int(duree * SR)
    b = rng.standard_normal((L, 2))
    u = np.linspace(0, 1, L)
    prof = np.where(u < montee, (u / montee) ** 2.2, ((1 - u) / (1 - montee)) ** 1.5)
    fc = f0 * (f1 / f0) ** np.where(u < montee, u / montee, 1 - 0.5 * (u - montee) / (1 - montee))
    out = np.zeros((L, 2))
    n_b = 14
    bornes = np.geomspace(f0 * 0.6, f1 * 1.6, n_b + 1)
    for k in range(n_b):
        c = np.sqrt(bornes[k] * bornes[k + 1])
        bande = filtre(b, bas=bornes[k + 1], haut=bornes[k], ordre=3)
        out += bande * np.exp(-((np.log2(c / fc)) ** 2) / 0.9)[:, None]
    pan = np.linspace(-0.5, 0.5, L)
    out[:, 0] *= np.sqrt(0.5 - pan / 2) * 1.4
    out[:, 1] *= np.sqrt(0.5 + pan / 2) * 1.4
    out *= prof[:, None]
    return out / (np.abs(out).max() + 1e-9) * 0.5 * v


def impact(v=1.0, f0=62):
    L = int(1.6 * SR)
    t = np.arange(L) / SR
    f = f0 * (0.62 + 0.55 * np.exp(-t / 0.07))
    x = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.42)
    b = filtre(rng.standard_normal(L), bas=1500, haut=90) * np.exp(-t / 0.09)
    return np.tanh(1.3 * (x + 0.35 * b)) * 0.55 * v


def tape(v=1.0, f=1250):
    """Toucher d'écran : petit « toc » net."""
    L = int(0.09 * SR)
    t = np.arange(L) / SR
    x = np.sin(2 * np.pi * f * (1 + 0.5 * np.exp(-t / 0.004)) * t) * np.exp(-t / 0.011)
    x += 0.5 * np.sin(2 * np.pi * f * 0.42 * t) * np.exp(-t / 0.02)
    return x * 0.34 * v


def bulle(note, v=1.0):
    """« Pop » rond, accordé sur la musique."""
    f = hz(note)
    L = int(0.2 * SR)
    t = np.arange(L) / SR
    ff = f * (0.55 + 0.45 * np.minimum(1, t / 0.035))
    x = np.sin(2 * np.pi * np.cumsum(ff) / SR) * np.exp(-t / 0.045) * np.minimum(1, t / 0.002)
    return x * 0.36 * v


def montee(duree, v=1.0):
    L = int(duree * SR)
    u = np.linspace(0, 1, L)
    b = filtre(rng.standard_normal((L, 2)), bas=9000, haut=1800, ordre=2) * (u**2.6)[:, None]
    f = 220 * 2 ** (u * 2)
    s = np.sin(2 * np.pi * np.cumsum(f) / SR) * u**3 * 0.18
    return (b * 0.22 + s[:, None]) * v


def cloche(note, v=1.0):
    f = hz(note)
    L = int(2.6 * SR)
    t = np.arange(L) / SR
    x = sum(a * np.sin(2 * np.pi * f * r * t) * np.exp(-t / d) for r, a, d in ((1, 1, 1.0), (2.0, 0.45, 0.65), (3.01, 0.2, 0.35), (4.2, 0.12, 0.18)))
    return x * np.minimum(1, t / 0.002) * 0.3 * v


# ================================================================== partition
# Accords (ré majeur) : nappe, basse, réservoir de notes pour les motifs.
ACC = {
    'Bm': (['B3', 'D4', 'F#4', 'A4'], 'B1', ['B4', 'D5', 'F#5', 'A5', 'B5']),
    'G': (['G3', 'B3', 'D4', 'F#4'], 'G1', ['B4', 'D5', 'E5', 'G5', 'B5']),
    'D': (['A3', 'D4', 'F#4', 'E4'], 'D2', ['A4', 'D5', 'E5', 'F#5', 'A5']),
    'A': (['A3', 'C#4', 'E4', 'B4'], 'A1', ['A4', 'C#5', 'E5', 'B5', 'A5']),
    'Em': (['G3', 'B3', 'E4', 'D4'], 'E2', ['B4', 'E5', 'F#5', 'G5', 'B5']),
    'F#m': (['A3', 'C#4', 'F#4', 'E4'], 'F#1', ['A4', 'C#5', 'E5', 'F#5', 'A5']),
}


def joue_nappe(t, acc, battements, g=0.5, br=1500, att=0.5):
    x = nappe([n(k) for k in ACC[acc][0]], battements * B, brillance=br, att=att)
    pose(mus, t, x, g, envoi=0.35)


def joue_basse(t, acc, battements, g=0.62, motif=((0, 1.4), (1.5, 0.45), (2.5, 0.45), (3, 0.9))):
    k = n(ACC[acc][1])
    for d, l in motif:
        if d < battements - 0.05:
            note = k + (12 if d == 2.5 else 0)
            pose(mus, t + d * B, basse(note, min(l, battements - d) * B), g)


# Motif de kalimba sur 4 battements, en doubles croches (syncopé, 3+3+2).
MOTIF_A = [(0, 0, 1.0), (3, 2, 0.75), (6, 3, 0.9), (8, 1, 0.6), (10, 4, 0.8), (12, 2, 0.7), (14, 3, 0.55)]
MOTIF_B = [(0, 1, 1.0), (2, 3, 0.55), (3, 2, 0.8), (6, 4, 0.95), (9, 3, 0.6), (11, 2, 0.75), (14, 1, 0.6)]
MOTIF_DOUX = [(0, 0, 0.8), (4, 2, 0.6), (8, 3, 0.7), (12, 1, 0.55)]


def joue_motif(t, acc, battements, motif, inst=kalimba, g=0.5, octave=0, pan=0.25, envoi=0.3):
    r = ACC[acc][2]
    for d, i, v in motif:
        if d / 4 < battements - 0.05:
            h = rng.uniform(-0.004, 0.006)
            pose(mus, t + d * B / 4 + h, inst(n(r[i % len(r)]) + 12 * octave, v), g * v, pan=pan * (-1 if d % 2 else 1), envoi=envoi)


def rythme(t0, t1, niveau=1.0, caisse=True, clap=True, pas=0):
    """Percussions entre deux instants, comptées en doubles croches depuis t0."""
    k = 0
    t = t0
    while t < t1 - 0.02:
        q = k % 16
        acc = [1.0, 0.35, 0.6, 0.42][k % 4]
        pose(mus, t + (0.012 if k % 2 else 0), shaker(acc * niveau), 0.5, pan=0.35, envoi=0.08)
        if caisse and q in (0, 8, 11):
            pose(mus, t, grosse_caisse([1, 0, 0, 0, 0, 0, 0, 0, 0.92, 0, 0, 0.5][q] * niveau), 0.62)
        if q in (3, 6, 14):
            pose(mus, t, calebasse(False, (0.5 if q != 6 else 0.75) * niveau), 0.5, pan=-0.4, envoi=0.16)
        if q in (10,):
            pose(mus, t, calebasse(True, 0.7 * niveau), 0.5, pan=-0.2, envoi=0.12)
        if clap and q in (4, 12):
            pose(mus, t, claquement(0.8 * niveau), 0.4, pan=0.1, envoi=0.3)
        k += 1
        t = t0 + k * B / 4


def grille(t0, suite, **o):
    """Enchaîne des accords : [(accord, battements), …] ; renvoie l'instant de fin."""
    t = t0
    for acc, bt in suite:
        yield t, acc, bt
        t += bt * B


def signature(t, g=0.62):
    """Le « logo sonore » : un point, puis trois arcs."""
    for d, note, v in ((0, 'D5', 1.0), (0.12, 'F#5', 0.8), (0.25, 'A5', 0.85), (0.38, 'D6', 1.0)):
        pose(mus, t + d, kalimba(n(note), v), g * v, pan=-0.3 + d, envoi=0.55)
        pose(mus, t + d, cloche(n(note), v), g * 0.34 * v, pan=0.3 - d, envoi=0.6)


# --- 1. Le constat : presque rien, un pouls, une tension douce.
joue_nappe(0.0, 'Bm', 6, g=0.42, br=700, att=0.6)
joue_nappe(6 * B, 'G', 3.6, g=0.40, br=620, att=0.4)
for k in range(9):
    pose(mus, k * B, calebasse(True, 0.42), 0.42, envoi=0.25)
    if k % 2 == 0:
        pose(mus, k * B + 0.45, kalimba(n('F#4') if k < 6 else n('D4'), 0.4), 0.26, pan=0.3, envoi=0.5)
pose(mus, 0.0, basse(n('B1'), 5.6 * B, 0.7), 0.42)
pose(mus, 6 * B, basse(n('G1'), 3.2 * B, 0.7), 0.42)

# --- 2. Murya : le thème s'ouvre.
t = S['s04']
signature(t - 0.02)
for a, acc, bt in grille(t, [('D', 4), ('A', 3), ('Bm', 2)]):
    joue_nappe(a, acc, bt, g=0.5, br=1700, att=0.12)
    joue_basse(a, acc, bt)
    joue_motif(a + (0 if a > t else 2 * B), acc, bt if a > t else 2, MOTIF_A, g=0.44)
rythme(t, S['s07'], 0.85)

# --- 3. Ce que Murya fera : trois usages.
# 3a : l'application, puis la conversation WhatsApp. Léger, souriant.
t = S['s07']
for i, (a, acc, bt) in enumerate(grille(t, [('G', 4), ('D', 4), ('A', 4)])):
    joue_nappe(a, acc, bt, g=0.42, br=1400, att=0.25)
    joue_basse(a, acc, bt, g=0.55)
    joue_motif(a, acc, bt, MOTIF_B if i % 2 else MOTIF_A, inst=kora, g=0.40, pan=-0.3)
    joue_motif(a, acc, bt, MOTIF_DOUX, g=0.26, octave=0, pan=0.4)
rythme(t, S['t1'] - B / 2, 0.75)
# 3b : on vous parle français, vous ne comprenez pas (la musique se retient), puis Murya répète (elle repart).
t = S['t1']
for i, (a, acc, bt) in enumerate(grille(t, [('Bm', 4), ('G', 4), ('D', 4)])):
    joue_nappe(a, acc, bt, g=0.46, br=1600 if i else 850, att=0.25)
    if i:
        joue_basse(a, acc, bt, g=0.57)
        joue_motif(a, acc, bt, MOTIF_A if i == 1 else MOTIF_B, g=0.42)
        joue_motif(a, acc, bt, MOTIF_B, inst=kora, g=0.26, pan=-0.4)
    else:
        pose(mus, a, basse(n('B1'), 3.6 * B, 0.8), 0.5)
        joue_motif(a, acc, bt, MOTIF_DOUX, g=0.32, pan=0.3)
rythme(t, t + 4 * B, 0.55, caisse=False, clap=False)
rythme(t + 4 * B, S['p1'] - B / 2, 0.85)
# 3c : l'affiche (on se retient encore), la photo, puis la lecture à voix haute.
t = S['p1']
for i, (a, acc, bt) in enumerate(grille(t, [('Em', 4), ('G', 3), ('A', 4)])):
    joue_nappe(a, acc, bt, g=0.46, br=(850, 1300, 1800)[i], att=0.25)
    if i == 2:
        joue_basse(a, acc, bt, g=0.57)
        joue_motif(a, acc, bt, MOTIF_A, g=0.42)
        joue_motif(a, acc, bt, MOTIF_B, inst=kora, g=0.28, pan=-0.4)
    else:
        pose(mus, a, basse(n(ACC[acc][1]), (bt - 0.4) * B, 0.8), 0.5)
        joue_motif(a, acc, bt, MOTIF_DOUX, inst=kalimba if i == 0 else kora, g=0.33, pan=0.3)
rythme(t, t + 7 * B, 0.55, caisse=False, clap=False)
rythme(t + 7 * B, S['s10'] - B / 2, 0.85)

# --- 4. La carte : on grandit jusqu'à « toute l'Afrique ».
t = S['s10']
zoom = S['s10'] + 7 * B - 0.34  # l'Afrique apparaît pile sur le temps
for i, (a, acc, bt) in enumerate(grille(t, [('Bm', 4), ('G', 3)])):
    joue_nappe(a, acc, bt, g=0.46, br=1500 + 500 * i, att=0.2)
    joue_basse(a, acc, bt, g=0.6)
    joue_motif(a, acc, bt, MOTIF_A, g=0.42)
    joue_motif(a, acc, bt, MOTIF_B, inst=kora, g=0.3, pan=-0.4)
rythme(t, zoom - 0.35, 0.9)
a = t + 7 * B
joue_nappe(a, 'D', 3, g=0.66, br=3000, att=0.2)
joue_basse(a, 'D', 3, g=0.7)
for k, note in enumerate(['D5', 'E5', 'F#5', 'A5', 'B5', 'D6', 'E6', 'F#6']):
    pose(mus, zoom + 0.34 + k * B / 4, kora(n(note), 0.85), 0.36, pan=-0.6 + k * 0.17, envoi=0.5)
    pose(mus, zoom + 0.34 + k * B / 4, kalimba(n(note) - 12, 0.7), 0.26, pan=0.5 - k * 0.12, envoi=0.4)
rythme(a, S['s13'] - B / 2, 0.95)

# --- 5. « Elle a besoin de vos voix » : on se rapproche, sans percussions.
t = S['s13']
for a, acc, bt in grille(t, [('G', 3), ('A', 2)]):
    joue_nappe(a, acc, bt, g=0.5, br=1100, att=0.3)
    joue_motif(a, acc, bt, MOTIF_DOUX, g=0.40)
    pose(mus, a, basse(n(ACC[acc][1]), bt * B * 0.9, 0.8), 0.5)
for k in range(4):
    pose(mus, t + k * B, calebasse(True, 0.36), 0.36, envoi=0.2)

# --- 6. Comment faire : le rythme revient, régulier et entraînant.
t = S['s15']
for i, (a, acc, bt) in enumerate(grille(t, [('D', 4), ('G', 4), ('A', 4)])):
    joue_nappe(a, acc, bt, g=0.40, br=1500, att=0.15)
    joue_basse(a, acc, bt, g=0.6)
    joue_motif(a, acc, bt, MOTIF_A if i % 2 == 0 else MOTIF_B, g=0.42)
    if i >= 1:
        joue_motif(a, acc, bt, MOTIF_B, inst=kora, g=0.24, pan=-0.45)
rythme(t, S['s21'], 0.85)

# --- 7. Téléphone et ordinateur : on respire, toujours en marche.
t = S['s21']
for i, (a, acc, bt) in enumerate(grille(t, [('Bm', 3), ('A', 3)])):
    joue_nappe(a, acc, bt, g=0.42, br=1500, att=0.2)
    joue_basse(a, acc, bt, g=0.56)
    joue_motif(a, acc, bt, MOTIF_B, inst=kora, g=0.38, pan=-0.3)
    joue_motif(a, acc, bt, MOTIF_DOUX, g=0.28)
rythme(t, S['s24'] - B / 2, 0.78)

# --- 8. Chaque voix compte : une à une, les notes se rassemblent.
t = S['s24']
pose_pt = M('s25', 2) - 0.02
joue_nappe(t, 'G', 3, g=0.5, br=1300, att=0.5)
joue_nappe(t + 3 * B, 'A', 2, g=0.56, br=1900, att=0.3)
pose(mus, t, basse(n('G1'), 2.7 * B, 0.8), 0.5)
pose(mus, t + 3 * B, basse(n('A1'), 1.8 * B, 0.8), 0.5)
gamme = ['D5', 'E5', 'F#5', 'A5', 'B5', 'D6', 'E6', 'F#6']
for k in range(22):
    u = k / 22
    pose(mus, t + 0.12 + 2.25 * u**0.8, kalimba(n(gamme[rng.integers(0, 8)]), 0.5), 0.15 + 0.13 * u, pan=rng.uniform(-0.8, 0.8), envoi=0.6)

# --- 9. Signature : dernier accord, le logo sonore revient.
t = S['s26']
signature(t, 0.66)
joue_nappe(t, 'D', 7.2, g=0.6, br=2000, att=0.1)
pose(mus, t, basse(n('D2'), 4 * B, 1.0), 0.6)
pose(mus, t + 4.5 * B, basse(n('D2'), 3.2 * B, 0.8), 0.5)
for k, (d, note) in enumerate([(M('s27'), 'A4'), (M('s28'), 'B4'), (M('s29'), 'D5')]):
    pose(mus, d, kalimba(n(note), 0.8), 0.4, pan=-0.25 + 0.25 * k, envoi=0.5)
    pose(mus, d + 0.15, kalimba(n(note) + 5, 0.5), 0.26, pan=0.3 - 0.2 * k, envoi=0.5)
signature(FM('s29') + 0.1, 0.42)

# ================================================================== effets, calés sur l'image
def fxp(t, x, g, pan=0.0, envoi=0.15):
    pose(fx, t, x, g, pan, envoi, rfx)


# 1 : les trois langues, puis le silence.
for i, note in ((3, 'D4'), (4, 'F#4'), (5, 'A4')):
    fxp(M('s01', i) - 0.03, bulle(n(note), 0.9), 0.5)
plat = np.sin(2 * np.pi * np.cumsum(np.geomspace(330, 62, int(0.75 * SR))) / SR) * np.linspace(1, 0, int(0.75 * SR)) ** 1.6
fxp(M('s03') - 0.04, plat * 0.4, 0.55, envoi=0.4)
fxp(S['s04'] - 0.46, montee(0.46), 0.6)
fxp(S['s04'] - 0.02, impact(1.0), 0.75, envoi=0.35)
fxp(S['s04'] - 0.05, souffle(0.8, 0.2, 500, 6000), 0.42)
fxp(M('s06') - 0.06, impact(0.6, 74), 0.5, envoi=0.4)
# 3a : le téléphone arrive, se retourne ; les messages partent, Murya répond.
def recu(t, g=0.6):
    """Un message arrive : deux notes claires, douces."""
    fxp(t, bulle(n('A5'), 1.0), g, pan=-0.2)
    fxp(t + 0.085, bulle(n('D6'), 0.9), g * 0.9, pan=-0.2)
    fxp(t + 0.085, cloche(n('D6'), 0.6), g * 0.3, envoi=0.5)


def envoye(t, note, g=0.6):
    """Un message part : un petit souffle, un « pop »."""
    fxp(t - 0.1, souffle(0.3, 0.45, 500, 3200), 0.24, pan=0.3, envoi=0.1)
    fxp(t, bulle(n(note), 1.0), g, pan=0.3)


def flou(t, g=0.4):
    """On ne comprend plus : un son qui glisse et s'éteint."""
    L = int(0.55 * SR)
    f = np.geomspace(410, 170, L)
    x = np.sin(2 * np.pi * np.cumsum(f) / SR) + 0.5 * np.sin(2 * np.pi * np.cumsum(f * 1.03) / SR)
    fxp(t, x * np.sin(np.pi * np.linspace(0, 1, L)) ** 0.7 * np.linspace(1, 0.25, L) * 0.2, g, envoi=0.5)


def declic():
    """Déclencheur d'appareil photo : deux claquements mécaniques rapprochés."""
    L = int(0.2 * SR)
    t = np.arange(L) / SR
    b = filtre(rng.standard_normal(L), bas=7500, haut=1300, ordre=2)
    x = np.zeros(L)
    for d, v, k in ((0.0, 1.0, 0.006), (0.012, 0.55, 0.01), (0.082, 0.85, 0.007), (0.095, 0.5, 0.016)):
        x += np.where(t >= d, np.exp(-(t - d) / k), 0) * v * b
        x += np.where(t >= d, np.exp(-(t - d) / 0.012) * np.sin(2 * np.pi * 330 * (t - d)), 0) * v * 0.22
    return x * 0.5


tour1 = M('s07', 4) - 0.1
tour2 = S['t1'] - 0.1
photo = S['p1'] + 5 * B
fxp(S['s07'] - 0.26, souffle(0.95, 0.45, 260, 5200), 0.52)
fxp(S['s07'] + 0.42, impact(0.5, 70), 0.36, envoi=0.25)
fxp(M('s07', 3) - 0.03, bulle(n('D5'), 1.0), 0.5)
fxp(tour1 - 0.02, souffle(0.98, 0.52, 260, 4600), 0.5, envoi=0.2)
fxp(M('s07', 7) - 0.04, bulle(n('F#5'), 1.0), 0.6)
fxp(M('s07', 7) + 0.05, bulle(n('A5'), 0.9), 0.5)
envoye(M('s08', 2) - 0.03, 'E5')
envoye(M('s08', 6) - 0.03, 'F#5')
recu(M('s09', 3) - 0.05)
# 3b : quelqu'un parle français, puis Murya répète dans trois langues ; on choisit la sienne.
fxp(tour2 - 0.02, souffle(1.0, 0.5, 260, 5000), 0.52, envoi=0.2)
fxp(S['t1'] + 0.12, bulle(n('D4'), 1.0), 0.5, pan=-0.4)
fxp(M('t1', 0) + 0.1, bulle(n('F#4'), 1.0), 0.45, pan=0.2)
flou(M('t1', 7))
fxp(M('t2') - 0.06, souffle(0.6, 0.45, 300, 3000), 0.3)
for i, note in ((5, 'D5'), (7, 'F#5'), (9, 'A5')):
    fxp(M('t2', i) - 0.05, bulle(n(note), 1.0), 0.55)
    fxp(M('t2', i) - 0.05, cloche(n(note), 0.8), 0.26, envoi=0.5)
fxp(M('t3') - 0.2, souffle(0.36, 0.4, 400, 3000), 0.2)
fxp(M('t3', 3) + 0.06, tape(0.9), 0.42)
fxp(FM('t3') - 0.02, cloche(n('D6'), 0.7), 0.24, envoi=0.5)
# 3c : l'affiche, la photo, la lecture ligne par ligne.
fxp(S['p1'] - 0.26, souffle(0.95), 0.5)
fxp(S['p1'] + 0.34, impact(0.45, 82), 0.32, envoi=0.2)
flou(M('p1', 7) - 0.05)
fxp(M('p2') - 0.3, souffle(0.7, 0.55, 300, 4200), 0.4)
fxp(M('p2') + 0.24, tape(0.5, 1900), 0.3)
fxp(photo, declic(), 0.9, envoi=0.2)
fxp(photo + 0.14, souffle(0.6, 0.5, 400, 3600), 0.3)
envoye(photo + 0.7, 'E5', 0.5)
recu(M('p3') + 0.02)
for i, note in enumerate(['D5', 'E5', 'F#5', 'A5', 'B5', 'D6']):
    fxp(M('p3', 3) - 0.05 + i * 0.235, bulle(n(note), 0.7), 0.26, pan=-0.35 + 0.14 * i, envoi=0.3)
# 4 : la carte.
fxp(S['s10'] - 0.15, souffle(0.95, 0.55, 260, 3200), 0.5)
fxp(S['s10'] + 0.62, impact(0.7, 58), 0.55, envoi=0.3)
fxp(M('s10', 8) - 0.06, bulle(n('D5'), 1.0), 0.6, pan=-0.4)
for i in range(10):
    fxp(M('s11', 1) - 0.06 + i * 0.105, bulle(n(['F#5', 'A5', 'B5', 'D6', 'E6'][i % 5]), 0.7), 0.3, pan=rng.uniform(-0.6, 0.6))
fxp(zoom - 0.5, montee(0.84), 0.55)
fxp(zoom + 0.02, souffle(1.5, 0.35, 220, 5200), 0.55, envoi=0.3)
fxp(zoom + 0.34, impact(1.0, 55), 0.7, envoi=0.4)
# 5 : l'ordinateur, les voix qui arrivent.
fxp(S['s13'] - 0.2, souffle(0.95), 0.5)
fxp(S['s13'] + 0.86, tape(0.7, 700), 0.4)
for k in range(9):
    fxp(M('s14') - 0.02 + k * 0.115, souffle(0.34, 0.5, 700 + 90 * k, 3400), 0.16, pan=rng.uniform(-0.8, 0.8), envoi=0.2)
# 6 : le téléphone.
fxp(S['s15'] - 0.62, souffle(1.25, 0.5, 240, 5600), 0.62, envoi=0.2)
fxp(S['s15'] + 0.38, impact(0.6, 66), 0.45, envoi=0.25)
lien = M('s15', 2) + 0.42
cases = [M('s16') + 0.1 + i * 0.2 for i in range(4)]
micro = M('s18') + 0.1
stop = M('s19') - 0.24
valider = M('s19') + 0.36
fxp(lien, tape(1.0), 0.62)
fxp(lien + 0.06, souffle(0.36, 0.35, 500, 3000), 0.24)
for i, c in enumerate(cases):
    fxp(c, tape(0.9, 1100 + 130 * i), 0.55)
fxp(FM('s16') + 0.28, souffle(0.36, 0.35, 500, 3000), 0.24)
fxp(M('s17', 1) - 0.1, souffle(0.55, 0.5, 350, 3000), 0.34, envoi=0.25)
fxp(M('s17', 2) + 0.05, bulle(n('F#5'), 1.0), 0.5)
fxp(micro, tape(1.0), 0.62)
fxp(micro + 0.1, bulle(n('A4'), 0.9), 0.5)
fxp(stop, tape(1.0), 0.6)
for d, note in ((0.14, 'A5'), (0.23, 'D6')):  # « C'est bien ! »
    fxp(stop + d, cloche(n(note), 0.9), 0.36, envoi=0.5)
fxp(valider, tape(1.0), 0.62)
fxp(valider + 0.06, souffle(0.32, 0.35, 500, 3200), 0.24)
for k in range(2):
    fxp(M('s20') + 0.13 + k * 0.26, souffle(0.28, 0.4, 600, 3800), 0.26)
fxp(M('s20', 1), cloche(n('D6'), 0.8), 0.3, envoi=0.5)
# 7 : téléphone et ordinateur.
fxp(S['s21'] - 0.28, souffle(0.95), 0.52)
for d, note in ((M('s21', 0) - 0.05, 'D5'), (M('s22', 1) - 0.1, 'F#5')):
    fxp(d + 0.1, bulle(n(note), 1.0), 0.55, pan=-0.3)
fxp(M('s22', 4) + 0.02, tape(0.9, 900), 0.45, pan=0.25)
# 8 : votre voix rejoint les autres.
fxp(S['s24'] - 0.26, souffle(0.9), 0.5)
fxp(pose_pt - 0.95, montee(0.95), 0.6)
fxp(pose_pt, impact(1.0, 60), 0.8, envoi=0.45)
for d, note in ((0, 'D5'), (0.0, 'A5'), (0.05, 'D6')):
    fxp(pose_pt + d, cloche(n(note), 0.9), 0.34, envoi=0.6)
fxp(M('s29') + 0.16, bulle(n('A5'), 0.9), 0.45)


# ================================================================== mixage
def reverb(x, duree=2.4, predelai=0.018, bas=5200, haut=260):
    L = int(duree * SR)
    t = np.arange(L) / SR
    ir = rng.standard_normal((L, 2)) * np.exp(-t / (duree / 5.2))[:, None]
    ir[: int(0.02 * SR)] *= np.linspace(0.1, 1, int(0.02 * SR))[:, None]
    ir = filtre(ir, bas=bas, haut=haut, ordre=1)
    ir /= np.sqrt((ir**2).sum(0))
    nf = 1 << int(np.ceil(np.log2(len(x) + L)))
    y = np.fft.irfft(np.fft.rfft(x, nf, axis=0) * np.fft.rfft(ir, nf, axis=0), nf, axis=0)[: len(x)]
    p = int(predelai * SR)
    return np.concatenate([np.zeros((p, 2)), y])[: len(x)]


def suivre(x, att=0.012, rel=0.28):
    """Enveloppe lissée d'un signal mono, à 1 kHz, ramenée à la fréquence du son."""
    pas = 48
    e = np.sqrt(np.maximum(0, np.convolve(x**2, np.ones(480) / 480, 'same')))[::pas]
    y = np.zeros_like(e)
    a, r = np.exp(-pas / SR / att), np.exp(-pas / SR / rel)
    v = 0.0
    for i, k in enumerate(e):
        c = a if k > v else r
        v = c * v + (1 - c) * k
        y[i] = v
    return np.interp(np.arange(len(x)), np.arange(len(y)) * pas, y)


np.savez('pistes.npz', mus=mus.astype(np.float32), rev=rev.astype(np.float32), fx=fx.astype(np.float32), rfx=rfx.astype(np.float32))
w = wave.open('voix/piste.wav')
voix = np.frombuffer(w.readframes(w.getnframes()), dtype='<i2').astype(float) / 32768
voix = np.pad(voix, (0, max(0, N - len(voix))))[:N]
# Voix : on enlève le grave inutile, un peu de présence, compression douce.
vx = filtre(voix, haut=75, ordre=3)
vx = vx + 0.16 * filtre(vx, haut=2600, bas=9500, ordre=1)
e = suivre(vx, 0.006, 0.12)
seuil = 0.075
gain = np.where(e > seuil, (seuil / np.maximum(e, 1e-6)) ** 0.42, 1.0)
vx = vx * gain
niv = lambda x: np.sqrt((x[np.abs(x) > 0.004] ** 2).mean())
vx *= 10 ** (-18.2 / 20) / niv(vx)

m = mus + 0.55 * reverb(rev)
# La musique s'écarte un peu dans les fréquences de la parole et se baisse quand la voix parle.
parle = np.clip(suivre(vx, 0.03, 0.42) / 0.07, 0, 1)
creux = filtre(m, bas=3600, haut=420, ordre=1)
m = m - creux * (0.42 * parle)[:, None]
m *= 10 ** (-27.0 / 20) / np.sqrt((m**2).mean())
m *= (1 - 0.56 * parle)[:, None]
# La signature finale respire : la musique y remonte un peu.
m *= (1 + 0.4 * np.clip((np.arange(N) / SR - (FM('s26') + 0.05)) / 0.5, 0, 1))[:, None]
f = fx + 0.5 * reverb(rfx, 1.9)
f *= 0.46 * (1 - 0.42 * parle)[:, None]

mix = m + f + vx[:, None] * np.array([1.0, 1.0])
mix *= 10 ** (float(__import__('os').environ.get('GAIN', '0')) / 20)
# Fin : on laisse mourir la résonance.
u = np.arange(N) / SR
mix *= np.clip((FIN - u) / 0.55, 0, 1)[:, None] ** 0.8
mix *= np.clip(u / 0.02, 0, 1)[:, None]
# Limiteur doux, avec anticipation.
cr = np.abs(mix).max(1)
fen = 240
pic = np.lib.stride_tricks.sliding_window_view(np.pad(cr, (fen, fen)), 2 * fen + 1).max(1)
g = np.minimum(1, 0.84 / np.maximum(pic, 1e-6))
g = np.convolve(np.pad(g, (fen, fen), mode='edge'), np.hanning(2 * fen + 1) / np.hanning(2 * fen + 1).sum(), 'valid')
mix = np.clip(mix * g[:, None], -0.97, 0.97)


def ecrire(nom, x):
    with wave.open(nom, 'wb') as o:
        o.setnchannels(2)
        o.setsampwidth(2)
        o.setframerate(SR)
        o.writeframes((np.clip(x, -1, 1) * 32767).astype('<i2').tobytes())


ecrire('mix.wav', mix)
ecrire('musique.wav', np.clip(m + f, -1, 1))
dB = lambda x: 20 * np.log10(np.sqrt((x**2).mean()) + 1e-9)
act = parle > 0.6
print(f'durée {N / SR:.2f} s, crête {20 * np.log10(np.abs(mix).max()):.1f} dB, limiteur au plus {20 * np.log10(g.min()):.1f} dB')
print(f'voix {dB(vx[act]):.1f} dB | musique sous la voix {dB(m[act]):.1f} dB | musique seule {dB(m[~act]):.1f} dB | effets {dB(f):.1f} dB')
