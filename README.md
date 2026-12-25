# Benvakt

Kristallerna lyser bara på natten, och skeletten vaktar dem. Samla så många du hinner mellan midnatt och gryningen.
Varje del av kartan sover tills du kommer dit. Vapnen står på klippor med en smal väg upp: därifrån kan du skjuta, veva
igång dem så att de skjuter själva, eller knuffa skeletten över kanten.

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
- `src/layout.ts`: banan: vägar, klippor, områden och vapen
- `src/bolts.ts`: magikernas kulor, mot den som klättrar
- `src/areas.ts`: kristallerna, och skeletten som vaknar område för område
- `src/scenery.ts`, `src/night.ts`: miljön, ljuset och dimman
- `src/hero.ts`, `src/horde.ts`, `src/weapons.ts`: hjälten, skeletten och vapnen
- `src/fx.ts`, `src/audio.ts`: rök, eld, ben och ljud
- `tools/bot.js`: robotar som spelar nätter, för att hitta fel och mäta svårigheten

## Tack till

Modeller: Kay Lousberg (KayKit: Skeletons, Halloween Bits, Forest Nature, Adventurers, Character Animations, Medieval
Hexagon), CC0. Ljud: Kenney, CC0. Licenserna ligger bredvid filerna. Haubitsen och kulsprutan är byggda i kod.
