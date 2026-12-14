# Phase 4 report: five immersive 3D themes (2026-11-29)

> **Correction (2026-11-29).** Where this report says that walking, waving, dancing, reactions or the desktop companion "work", that meant a re-creation written for this platform, not the original Kannamma's behaviour: it used 5 of her 21 clips, walked too slowly for its own feet, and had no arrival, confetti, startle, sad, shocked or stern scenes. It has been replaced by the original's own engine. See [MIGRATION.md](MIGRATION.md).

**Built:** Rebel (urban loft), Noir (skyline apartment), Muse (studio), Bloom (bedroom), Dream (lounge). Original geometry and textures, made in code (`three/kit.ts`, `three/rooms.ts`). Each changes environment, furniture, lighting, materials, interface colours, notification shape, atmosphere. Four named places per room; stand, walk, wave, dance, idle, blink, gaze. Orbit and zoom. Previews rendered from the real rooms. Live switching, persisted. One room and one avatar in memory at a time. No sitting: there is no sitting animation.

**Tested:** full application test passed, 19 unit tests. 60 FPS in all five rooms. Identity fingerprint equal in all themes for both bases. 24 to 54 draw calls for a room alone, 43 to 92 with an avatar. Geometry and textures released on leaving the Studio. Renderer errors: 0 (the plant-leaf fix is verified).

**Memory:** 800 to 930 MB in a room with an avatar (was 1,110 to 1,180); companion only 312 MB. Causes fixed: oversized lookup grid for body shape, two avatars alive during a switch, detail maps larger than needed, 1.25x resolution.

**Remaining:** memory is still high for 8 GB; no cast shadows (a soft contact shadow only); furniture does not collide, the named places avoid it.
