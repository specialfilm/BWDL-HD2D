// Optional generated assets (GPT portraits, PixelLab/GPT sprites, ElevenLabs BGM and SFX).
// assets/manifest.json lists the expected paths; anything missing falls back to placeholders.
import * as THREE from 'three';
export { exists, loadManifest, portraitAsset } from './asset-manifest.js';

// The painted icon of a piece of equipment (tools/gen_equip_icons_codex.sh): 0-23 weapons, 24-31 armour, as D.equipment.
export const equipIcon = (id) => `assets/ai/icon/equip/${id}.webp`;

export function loadPixelTexture(url) {
  return new Promise((res, rej) => new THREE.TextureLoader().load(url, (t) => {
    t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestMipmapNearestFilter;
    t.colorSpace = THREE.SRGBColorSpace; res(t);
  }, undefined, rej));
}
