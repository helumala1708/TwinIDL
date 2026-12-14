# Phase 5 report: theme-based wardrobe (2026-11-29)

**Built:** 73 garments and accessories as real skinned meshes: 36 generated plus the 8 original pieces for the feminine base, 29 for the masculine. All items on the roadmap exist. Garments follow the skeleton and body shape; skin under them is not drawn. Wardrobe page: live preview on the companion, pictures rendered from the real garments, colours, favourites, per-theme outfits, theme defaults, optional "follow the theme", persistence. A dress replaces top and bottom; nobody can be left undressed. The feminine Bloom default is the original outfit; the newly made crochet cardigan, crop top, skirt, floral stockings and platform loafers are alternatives.

**Tested:** `KP_ONLY=wardrobe npm run smoke`: every check passed. 21 unit tests (every garment a theme names exists as an asset). Outfits were looked at from the front, side and back, walking and dancing.

**Remaining:** clipping was judged by eye, not measured; the original cardigan is tight, so thick tops show through it; small gap at some armholes; hats and scarves are not made (they would need hair handling); low shoes show faint toe shapes; knit patterns shimmer at a distance; earrings exist for the feminine base only.
