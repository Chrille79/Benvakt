# Benvakt

**[Spela i webbläsaren](https://chrille79.github.io/Benvakt/)** med mus och tangentbord.

De döda reser sig på kyrkogården och går mot kyrkan för att släcka ljusen. De går på tre vägar: över ett vad, en stenbro och
en spång. Varje skelett som faller ger en själ, och för själarna bygger och uppgraderar du vapen på nio platser. Vapnen och
krypskytten skjuter själva, men du gör det bättre. Skelett med
röda ögon lämnar vägen och hackar sönder vapnen. Hoppa in där du behövs, och håll ut i sex minuter, från midnatt till sex.

Det här är ett test av en ny idé, i stil med Toy Soldiers: är det roligt att bygga och att växla
mellan platserna? Karaktärer att beordra finns inte än. Varje ändring på `main` publiceras av sig själv.

```
npm install
npm run dev       # http://localhost:5190
npm run build     # bygger till dist/
```

Kräver en webbläsare med WebGPU eller WebGL 2.

## Kontroller

| Knapp | Gör |
| --- | --- |
| Klick, eller 0–9 | Ta över ett vapen, eller bygg på en tom plats |
| Högerklick uppifrån | Uppgradera eller riv ett vapen |
| U | Uppgradera vapnet du styr eller pekar på: snabbare eller tåligare |
| Dra, eller W A S D | Flytta bilden uppifrån |
| Mushjul | Zooma uppifrån. Mellanslag visar hela fältet igen |
| Mus | Sikta. Upp och ner styr längden på katapulter och haubits |
| Vänsterklick | Skjut |
| Skift | Håll andan i kikarsiktet |
| Högerknapp, håll in | Krypskyttens kikarsikte |
| Mellanslag, E eller Esc | Upp igen och se hela fältet |
| Esc uppifrån | Paus |

## Var saker finns

- `src/tuning.ts`: alla siffror som styr känslan och svårigheten, och när skeletten kommer
- `src/layout.ts`: vägarna, bäcken, kullen, platserna och var vapnen står
- `src/main.ts`: natten, kameran, platserna man kan ta över och texterna på skärmen
- `src/sniper.ts`, `src/weapons.ts`: krypskytten och vapnen, både när du styr och när de sköter sig själva
- `ljud.html`, `tools/sounds.ts`: sida för att lyssna på alla ljud och ge omdömen, <https://chrille79.github.io/Benvakt/ljud.html>
- `src/souls.ts`: själarna som flyger till kyrkan
- `src/horde.ts`, `src/bolts.ts`: skeletten och magikernas kulor
- `src/crossings.ts`: bäcken, broarna och vadet
- `src/map.ts`: den lilla kartan i hörnet
- `src/scenery.ts`, `src/night.ts`: miljön, ljuset och dimman
- `src/music.ts`: musiken, som byts efter hur många skelett som är på väg
- `scripts/prepare-music.py`: gör små filer av originallåtarna i `music-source/` (som inte är med i git)
- `src/fx.ts`, `src/audio.ts`: rök, eld, ben och ljud
- `tools/bot.js`: en robot som spelar natten, för att mäta svårigheten och om det lönar sig att byta plats

## Tack till

Modeller: Kay Lousberg (KayKit: Skeletons, Halloween Bits, Forest Nature, Adventurers, Character Animations, Medieval
Hexagon), CC0. Ljud: Kenney, CC0, utom armborstet av HolgiB (CC-BY 3.0), själarna av alonsotm (CC-BY 4.0), haubitsen av EvanBoyerman (CC-BY 4.0) och katapulten av cetsoundcrew (CC-BY 4.0). Kyrkklockan är av kgeshev (CC0) och benen av FelixL-H (CC0). Kulsprutan, skelettens läten, armborstets träff, åskan, förlusten, haubitsens nedslag och katapultens nedslag (LordSonny) är klippta ur ljud från Pixabay. Källor och ändringar står i
[License.txt](public/assets/audio/License.txt). Licenserna ligger bredvid filerna. Haubitsen och kulsprutan är byggda i kod.
