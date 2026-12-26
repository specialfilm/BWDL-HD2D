import * as THREE from 'three';
import { canvasTex } from './pixel.js';
import { glowTex, sparkBurst, embers, animate } from './fx.js';

const PARK = -400;
const DIR = 'assets/ai/tactical';
const texture = (f) => new Promise((res) => new THREE.TextureLoader().load(`${DIR}/${f}`, (t) => { t.colorSpace = THREE.SRGBColorSpace; res(t); }, undefined, () => res(null)));

const groundTex = canvasTex(256, 64, (g) => {
  const gr = g.createLinearGradient(0, 0, 256, 0);
  gr.addColorStop(0, 'rgba(0,0,0,0)');
  gr.addColorStop(0.3, 'rgba(20,60,30,0.5)');
  gr.addColorStop(0.5, 'rgba(30,100,50,0.75)');
  gr.addColorStop(0.7, 'rgba(20,60,30,0.5)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  for (let i = 0; i < 256; i++) {
    const h = 6 + Math.sin(i * 0.25) * 3 + Math.random() * 3;
    g.fillRect(i, 32 - h / 2, 2, h);
  }
});
groundTex.magFilter = groundTex.minFilter = THREE.LinearFilter;

const flashTex = canvasTex(64, 64, (g) => {
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 30);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.2, 'rgba(200,255,210,0.95)');
  gr.addColorStop(0.5, 'rgba(80,220,100,0.4)');
  gr.addColorStop(1, 'rgba(30,180,60,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
});
flashTex.magFilter = flashTex.minFilter = THREE.LinearFilter;

export function guandaoRig(scene) {
  const add = (o) => { o.position.set(PARK, PARK, PARK); o.userData.noSeason = true; scene.add(o); return o; };
  const sprite = (opt) => add(new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, fog: false, opacity: 0, ...opt })));
  const flat = (map, opt) => { const m = add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, fog: false, opacity: 0, polygonOffset: true, polygonOffsetFactor: -2, ...opt }))); m.rotation.x = -Math.PI / 2; return m; };

  const slash = sprite({ blending: THREE.AdditiveBlending });
  const slashCore = sprite({ blending: THREE.AdditiveBlending, depthTest: false });
  const slashTrail = sprite({ blending: THREE.AdditiveBlending });
  const boom = sprite({ map: null, color: '#90ff90', blending: THREE.AdditiveBlending, depthTest: false });
  const flash = sprite({ map: flashTex, color: '#c0ffc0', blending: THREE.AdditiveBlending, depthTest: false });
  const scorch = flat(groundTex);

  slash.renderOrder = 5; slashCore.renderOrder = 6; slashTrail.renderOrder = 4; boom.renderOrder = 8; flash.renderOrder = 9;

  const dots = add(new THREE.Points(
    new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3)),
    new THREE.PointsMaterial({ map: glowTex, size: 0.2, transparent: true, depthWrite: false, fog: false, opacity: 0 })
  ));
  dots.frustumCulled = true; dots.geometry.computeBoundingSphere();

  let currentTex = 'guandao';
  const variants = {};

  const ready = (async () => {
    variants.guandao = await Promise.all([
      texture('guandao-slash.webp'),
      texture('guandao-trail.webp'),
      texture('guandao-boom.webp'),
    ]);
    variants.zhangfei = await Promise.all([
      texture('weapon-zhangfei-slash.webp'),
      texture('weapon-zhangfei-trail.webp'),
      texture('weapon-zhangfei-boom.webp'),
    ]);
    applyTex('guandao');
  })();

  function applyTex(v) {
    currentTex = v;
    const [s, t, b] = variants[v] || variants.guandao;
    if (s) { slash.material.map = s; slash.material.needsUpdate = true; slashCore.material.map = s; slashCore.material.needsUpdate = true; }
    if (t) { slashTrail.material.map = t; slashTrail.material.needsUpdate = true; }
    if (b) { boom.material.map = b; boom.material.needsUpdate = true; }
  }

  const park = (...os) => { for (const o of os) { o.position.set(PARK, PARK, PARK); o.material.opacity = 0; } };

  let last = Promise.resolve();

  function play({ fromX, fromZ, dir, hits, d, shake, onHit, scaleOverride = 1, range = 8, variant = 'guandao', scaleFlip = false }) {
    const run = last.then(async () => {
      await ready;
      if (variant !== currentTex) applyTex(variant);

      const flip = dir < 0 ? Math.PI : 0;
      const S = scaleOverride;
      const sx = scaleFlip ? 5 * S : 1.25;
      const sy = scaleFlip ? 1.25 : 5 * S;
      const cx = scaleFlip ? 3.5 * S : 0.8;
      const cy = scaleFlip ? 0.8 : 3.5 * S;
      const tx = scaleFlip ? 3 * S : 1.0;
      const ty = scaleFlip ? 1.0 : 3 * S;

      slash.material.opacity = 0;
      slash.material.rotation = flip;
      slash.scale.set(sx, sy, 1);
      slash.position.set(fromX, 0.8, fromZ);

      slashCore.material.opacity = 0;
      slashCore.material.rotation = flip;
      slashCore.scale.set(cx, cy, 1);
      slashCore.position.copy(slash.position);

      slashTrail.material.opacity = 0;
      slashTrail.material.rotation = flip;
      slashTrail.scale.set(tx, ty, 1);
      slashTrail.position.copy(slash.position);

      await animate(d(200), (k) => {
        slash.material.opacity = k * 0.9;
        slashCore.material.opacity = k;
        slash.scale.set(sx * k, sy * k, 1);
        slashCore.scale.set(cx * k, cy * k, 1);
        slashTrail.material.opacity = k * 0.6;
        slashTrail.scale.set(tx * k, ty * k, 1);
      });

      slash.material.opacity = 0.9;
      slashCore.material.opacity = 1;
      slashTrail.material.opacity = 0.55;

      await animate(d(600), (k) => {
        slash.position.x = fromX + dir * k * range;
        slashCore.position.copy(slash.position);
        slashTrail.position.x = slash.position.x - dir * 0.6;
        slashTrail.position.y = slash.position.y;
        slash.material.opacity = 0.9 - k * 0.3;
        slashCore.material.opacity = 1 - k * 0.4;
        slashTrail.material.opacity = 0.55 * (1 - k * 0.7);
      });

      shake?.(0.5);

      const impactX = fromX + dir * (range - 0.5);
      const boomPos = new THREE.Vector3(impactX, 1.5, fromZ);

      boom.position.copy(boomPos);
      boom.scale.setScalar(1);
      boom.material.opacity = 1;

      flash.position.copy(boomPos);
      flash.scale.setScalar(1);
      flash.material.opacity = 1;

      await animate(d(500), (k) => {
        boom.scale.setScalar(1 + k * 5);
        boom.material.opacity = k < 0.1 ? k / 0.1 : (1 - k) * 0.6;
        flash.scale.setScalar(1.5 + k * 6);
        flash.material.opacity = k < 0.08 ? k / 0.08 : (1 - k) * 0.8;
      });

      park(boom, flash);

      scorch.position.set(fromX + dir * 4, 0.04, fromZ);
      scorch.scale.set(8.2, 1.4, 1);
      scorch.material.opacity = 0.75;

      if (hits && hits.length) {
        for (const h of hits) {
          const hp = new THREE.Vector3(h.u.x, 0.5, h.u.y);
          sparkBurst(scene, hp, 18, '#90ff90', animate, 0.16);
          sparkBurst(scene, hp, 10, '#ffffff', animate, 0.12);
          embers(scene, hp.clone().setY(0.3), 12, '#30d060', { spread: 0.5, rise: 1.2, size: 0.28, ms: d(900) });
        }
      }

      await animate(d(800), (k) => {
        slash.material.opacity = 0.6 * (1 - k);
        slashCore.material.opacity = 0.6 * (1 - k);
        slashTrail.material.opacity = 0.3 * (1 - k);
        scorch.material.opacity = 0.75 * (1 - k * 0.8);
      });

      park(slash, slashCore, slashTrail, scorch);

      onHit?.();
    });
    last = run.catch(() => {});
    return run;
  }

  function clear() { park(slash, slashCore, slashTrail, boom, flash, scorch); }

  return { play, clear, ready };
}