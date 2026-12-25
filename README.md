# Benvakt

Kyrkan ligger uppe på berget, men kanten är för brant att klättra uppför. Hitta vägen runt, genom skogen, kyrkogården och
byn, och leta kristaller vid sidan av stigen. De gör dig starkare, men de döda sover runt dem.

Grenen `rundan` är den här banan. Den första öppna världen finns på `main` (taggen `oppen-varld`), en spiral upp för ett berg
i grenen `spiral` och en natt på kyrkogården i grenen `stigen`.

```
npm install
npm run dev       # http://localhost:5190
npm run build     # bygger till dist/
```

Kräver en webbläsare med WebGPU eller WebGL 2.

## Kontroller

| Knapp | Gör |
| --- | --- |
| W A S D | Spring |
| Mus | Se dig om och sikta |
| Vänsterklick | Hugg, eller skjut med vapnet (katapulten: håll in och släpp) |
| Mellanslag | Hoppa, håll in för att komma högre. Även ut ur ett vapen |
| Skift eller högerklick | Rulla undan |
| E | Hoppa in i ett vapen (från upp till 7 meter), eller ur |
| R | Håll in för att veva igång ett vapen, eller laga det |

## Var saker finns

- `src/tuning.ts`: alla siffror som styr känslan och svårigheten
- `src/layout.ts`: berget, stigen, platserna och var vapnen står
- `src/bolts.ts`: magikernas kulor
- `src/bow.ts`: bågen och pilarna
- `src/cliff.ts`: bergväggen, byggd som KayKits stenar
- `src/journey.ts`: rundan: kristallerna, de som vaktar dem, lyktorna och kyrkan
- `src/eyes.ts`: ögonen mellan träden
- `src/scenery.ts`, `src/night.ts`: miljön, ljuset och dimman
- `src/hero.ts`, `src/horde.ts`, `src/weapons.ts`: hjälten, skeletten och vapnen
- `src/music.ts`: musiken, som byts efter hur många skelett som är vakna i närheten
- `scripts/prepare-music.py`: gör små filer av originallåtarna i `music-source/` (som inte är med i git)
- `src/fx.ts`, `src/audio.ts`: rök, eld, ben och ljud
- `tools/bot.js`: en robot som går rundan, för att hitta fel och mäta svårigheten

## Tack till

Modeller: Kay Lousberg (KayKit: Skeletons, Halloween Bits, Forest Nature, Adventurers, Character Animations, Medieval
Hexagon), CC0. Ljud: Kenney, CC0. Licenserna ligger bredvid filerna. Haubitsen och kulsprutan är byggda i kod.
