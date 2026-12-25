"""Makes small files that go round without a seam from the original songs in music-source/.

Run from the project folder: python scripts/prepare-music.py   (needs numpy and soundfile)
src/music.ts relies on the tempo and the number of bars here.
"""
from pathlib import Path

import numpy as np
import soundfile as sf

OUT = Path('public/assets/music')
# name in the game: (original file, seconds in a bar, bars in a round)
SONGS = {
    'calm': ('Midnight Graveyard.wav', 2, 92),
    # The same song twice, in step with each other, so that one can fade into the other anywhere
    'fight': ('Legion of Bones.wav', 12 / 7, 60),
    'battle': ('Legion of Bones tempo.wav', 12 / 7, 60),
}
LOUDNESS = -19  # dB

OUT.mkdir(parents=True, exist_ok=True)
for name, (file, bar, bars) in SONGS.items():
    audio, rate = sf.read(Path('music-source') / file)
    length = round(bar * bars * rate)
    loop = audio[:length].copy()
    # The last notes ring out over the start of the next round
    tail = audio[length:]
    loop[:len(tail)] += tail
    loop *= 10 ** (LOUDNESS / 20) / np.sqrt((loop ** 2).mean())
    path = OUT / f'{name}.ogg'
    with sf.SoundFile(path, 'w', rate, 2, format='OGG', subtype='VORBIS', compression_level=0.65) as out:
        for block in range(0, len(loop), 4096):  # libsndfile can crash on large OGG writes
            out.write(loop[block:block + 4096])
    back, _ = sf.read(path)
    print(f'{name}: {path.stat().st_size / 1e6:.1f} MB, peak {abs(loop).max():.2f}, {len(back) - length} samples off, step at the seam {abs(loop[0] - loop[-1]).max():.4f}')
