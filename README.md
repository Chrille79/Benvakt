# Benvakt

Följ stigen genom skogen till kyrkogården. Där brinner en lykta som de döda vill släcka. Håll den vid liv i fem klockslag,
med katapulten, bågen, svärdet och det du hinner laga däremellan. Sedan är vägen till kyrkan fri.

Grenen `stigen` är den första platsen på en stig genom skogen. Den öppna världen finns på `main` (taggen `oppen-varld`), och
ett försök med en spiral upp för ett berg i grenen `spiral`.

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
- `src/layout.ts`: stigen, kyrkogården, var man får gå och var vapnet står
- `src/bolts.ts`: magikernas kulor, mot den som klättrar
- `src/bow.ts`: bågen och pilarna
- `src/vigil.ts`: natten på kyrkogården: grindarna, klockslagen och lyktan
- `src/eyes.ts`: ögonen mellan träden
- `src/scenery.ts`, `src/night.ts`: miljön, ljuset och dimman
- `src/hero.ts`, `src/horde.ts`, `src/weapons.ts`: hjälten, skeletten och vapnen
- `src/fx.ts`, `src/audio.ts`: rök, eld, ben och ljud
- `tools/bot.js`: en robot som spelar kyrkogården, för att hitta fel och mäta svårigheten

## Tack till

Modeller: Kay Lousberg (KayKit: Skeletons, Halloween Bits, Forest Nature, Adventurers, Character Animations, Medieval
Hexagon), CC0. Ljud: Kenney, CC0. Licenserna ligger bredvid filerna. Haubitsen och kulsprutan är byggda i kod.
