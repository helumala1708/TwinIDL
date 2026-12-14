import type { Bridge } from '../shared/types';
import { loadCharacter } from './character/loadCharacter';
import type { CompanionCharacter } from './character/types';
import { runCompanion } from './companion';
import { paintBackdrop } from './qaBackdrop';
import { Stage } from './stage';
import { runViewer } from './viewer';
import { runInspector } from './inspector';

declare global {
  interface Window { kannamma: Bridge }
}

const $ = (id: string) => document.getElementById(id)!;

async function main() {
  const bridge = window.kannamma;
  const cfg = await bridge.config();
  if (cfg.qa !== 'none') paintBackdrop($('backdrop'), cfg.qa);

  const stage = new Stage($('stage') as HTMLCanvasElement, 1.72, cfg.sizeFraction);
  let ch: CompanionCharacter;
  try {
    ch = await loadCharacter(cfg, stage.camera);
  } catch (e) {
    // Never pop an error over the user's work in companion mode; the viewer may show it.
    if (cfg.mode === 'viewer') { $('error').textContent = `Kannamma could not load: ${(e as Error).message}`; $('error').hidden = false; }
    bridge.setHitRects([]);
    bridge.log(`character failed to load: ${(e as Error).message}`);
    throw e;
  }
  if (/\/(phase(8|9)|kannamma_master)\//.test(cfg.characterUrl)) stage.useStudioLook();   // EXPERIMENTAL: Phase 8+ only
  else if (/kannamma_(final_v2|face_v3|hair_v1|face_v5|face_v6|head_v21|head_v23|head_v24|head_v73|head_v73_cloth|head_v73_hair\d?c?)_candidate\.glb$/.test(cfg.characterUrl)) stage.setLook('pbr');   // final v2 candidate: Blender-matched PBR look
  stage.scene.add(ch.object3d);
  stage.shadow.visible = !ch.hasOwnShadow;
  stage.setCharacterHeight(ch.height);
  bridge.log(`loaded ${cfg.characterKind} ${cfg.characterUrl}: ${ch.available.length} clips, height ${ch.height.toFixed(2)} m`);

  if (cfg.mode === 'inspect') runInspector(ch, stage, bridge, cfg);   // EXPERIMENTAL (--inspect)
  else if (cfg.mode === 'viewer') runViewer(ch, stage, bridge, cfg);
  else runCompanion(ch, stage, bridge, cfg);
}

main().catch((e) => console.error(e));
