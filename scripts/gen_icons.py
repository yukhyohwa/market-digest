"""Generate simple PWA icons (dark background + green trend line) using matplotlib."""
import os

import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(BASE, 'web', 'icons')
os.makedirs(OUT, exist_ok=True)

for size in (192, 512):
    fig = plt.figure(figsize=(size / 100, size / 100), dpi=100)
    ax = fig.add_axes([0, 0, 1, 1])
    ax.set_facecolor('#0d1117')
    ax.plot([0.15, 0.35, 0.5, 0.65, 0.85], [0.28, 0.45, 0.36, 0.58, 0.76],
            color='#22c55e', lw=size / 30, solid_capstyle='round')
    ax.set_xlim(0, 1)
    ax.set_ylim(0, 1)
    ax.axis('off')
    fig.savefig(os.path.join(OUT, f'icon-{size}.png'), dpi=100, facecolor='#0d1117')
    plt.close(fig)
    print(f'icon-{size}.png generated')
