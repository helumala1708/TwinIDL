# Theme engine

**Status:** schema, five theme files, live switching, lazy loading and disposal are built. The environments are **placeholders** made of simple shapes (`environment.status: "placeholder"`). Garments and accessories are names only.

| Theme | Fierceness | Interface | Environment | Finish | Effect | Notification |
|---|---|---|---|---|---|---|
| Rebel | 5 | black, crimson | urban rooftop | leather, steel | embers | angular, snap |
| Noir | 4 | black, silver, charcoal | skyline apartment | stone, silver | rain | sharp, slide |
| Muse | 3 | earthy neutrals | sunlit studio | linen, oak, clay | dust | soft, fade |
| Bloom | 2 | lavender, greenery | cozy room | knit, wood, leaf | petals | rounded, drift |
| Dream | 1 | ivory, blush, pastel | pastel sky garden | satin, tulle, pearl | sparkles | pill, float |

Each `contracts/themes/*.json` defines all eight required areas: environment, lighting, interface colours, materials, wardrobe, accessories, notifications and effects. Wardrobe and accessories must be non-empty for **both** bases.

## Identity safety

- The theme schema rejects unknown fields and has none for face, skin, hair, body or identity. Tests try to add each one and must fail.
- Avatar parameters have no theme field. Outfits are a separate document.
- Switching recommends clothes; it never changes what the user wears without their choice.
- Materials and lighting apply to the **environment**. Skin needs its own restrained light rig so coloured lights (Rebel's crimson rim, for example) do not make a face unrecognizable. This is a Phase 4 requirement with a render comparison test.

## Loading

1. Three.js is a separate chunk, loaded only when an environment is shown.
2. One scene exists at a time. Switching disposes the old scene before mounting the new one.
3. Minimizing, hiding or closing releases the scene and its GL context.
4. Pixel ratio is capped at 1.25 for integrated graphics. Reduced-motion is respected.

## Budgets for final environments

- 60,000 triangles, 40 draw calls, 40 MB of GPU textures (compressed), one shadow-casting light or baked lighting.
- With the avatar (92,000 triangles) on screen: about 60 FPS on Intel UHD; otherwise lower resolution first, then effects.

## Readability

Text on both surface colours and on the accent must reach 4.5:1 contrast. Tests enforce it.
