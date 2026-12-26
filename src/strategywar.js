import * as THREE from 'three';

export const COMPOUND = ['公孙', '诸葛', '司马', '夏侯', '皇甫', '太史'];
export const surnameOf = (name) => COMPOUND.find((surname) => name.startsWith(surname)) ?? name[0];
export function paintBanner(g, color, surname) {
  g.fillStyle = color; g.fillRect(0, 0, 96, 128);
  g.fillStyle = '#0005'; g.fillRect(0, 0, 96, 6); g.fillRect(0, 0, 6, 128);
  g.fillStyle = '#e8c070';
  for (let y = 0; y < 128; y += 12) { g.beginPath(); g.moveTo(84, y); g.lineTo(96, y + 6); g.lineTo(84, y + 12); g.fill(); }
  for (let x = 6; x < 84; x += 12) { g.beginPath(); g.moveTo(x, 116); g.lineTo(x + 6, 128); g.lineTo(x + 12, 116); g.fill(); }
  g.fillStyle = '#f4ead2'; g.beginPath(); g.arc(45, 58, 34, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#0006'; g.lineWidth = 2; g.stroke();
  g.fillStyle = '#1a1008'; g.textAlign = 'center'; g.textBaseline = 'middle';
  if (surname.length > 1) { g.font = '28px "Ma Shan Zheng", "Noto Serif SC", serif'; g.fillText(surname[0], 45, 42); g.fillText(surname[1], 45, 72); }
  else { g.font = '52px "Ma Shan Zheng", "Noto Serif SC", serif'; g.fillText(surname, 45, 60); }
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (v) => v * v * (3 - 2 * v);

function createStandard(scene, faction, name, colorOf) {
  const canvas = document.createElement('canvas');
  canvas.width = 96; canvas.height = 128;
  paintBanner(canvas.getContext('2d'), colorOf(faction), surnameOf(name));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const root = new THREE.Group();
  const art = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.025, 1.18, 6), new THREE.MeshBasicMaterial({ color: '#49351f' }));
  pole.position.y = 0.58;
  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.045, 6, 4), new THREE.MeshBasicMaterial({ color: '#e8c878' }));
  finial.position.y = 1.2;
  const geometry = new THREE.PlaneGeometry(0.56, 0.74, 8, 4);
  const cloth = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide, depthWrite: false }));
  cloth.position.set(0.27, 0.85, 0);
  cloth.userData.base = geometry.attributes.position.array.slice();
  art.add(pole, finial, cloth); root.add(art);
  scene.add(root);
  return {
    root, art, cloth, texture, canvas,
    alpha: 1, lean: 0,
    setAlpha(alpha) {
      this.alpha = alpha; root.visible = alpha > 0;
      art.traverse((part) => { if (part.isMesh) { part.material.opacity = alpha; part.material.transparent = alpha < 1; } });
    },
    wave(time) {
      const attr = geometry.attributes.position, base = cloth.userData.base;
      for (let i = 0; i < attr.count; i++) {
        const x = base[i * 3];
        attr.setZ(i, base[i * 3 + 2] + Math.sin(time * 6 + x * 14) * 0.055 * clamp((x + 0.28) / 0.56, 0, 1));
      }
      attr.needsUpdate = true; geometry.computeVertexNormals();
    },
    dispose() {
      scene.remove(root);
      geometry.dispose(); texture.dispose();
      root.traverse((part) => { if (part.isMesh) part.material.dispose(); });
      canvas.width = canvas.height = 0;
    },
  };
}

export function createStrategyWar({ frame, focusCity, attention, scene, pathOf, cityPos, groundY, camera, colorOf }) {
  let warShow = null;
  function aiWar({ from, to, att, def, attName, defName }) {
    warShow?.dispose();
    const points = from != null && from !== to && cityPos[from] && cityPos[to]
      ? pathOf(from, to).map((p) => new THREE.Vector3(p.x, groundY(p.x, p.z) + 0.05, p.z))
      : cityPos[to] ? [cityPos[to].clone()] : [];
    if (points.length < 2 && cityPos[to]) {
      const end = cityPos[to];
      points.unshift(new THREE.Vector3(end.x - 1.6, groundY(end.x - 1.6, end.z + 1.2) + 0.05, end.z + 1.2));
    }
    const runs = [0];
    for (let i = 1; i < points.length; i++) runs.push(runs[i - 1] + points[i].distanceTo(points[i - 1]));
    const length = runs.at(-1) ?? 0;
    const at = (distance) => {
      if (points.length < 2) return points[0]?.clone() ?? new THREE.Vector3();
      distance = clamp(distance, 0, length);
      let i = 1; while (i < runs.length - 1 && runs[i] < distance) i++;
      const u = (distance - runs[i - 1]) / (runs[i] - runs[i - 1] || 1);
      return points[i - 1].clone().lerp(points[i], u);
    };
    const A = createStandard(scene, att, attName, colorOf), D = createStandard(scene, def, defName, colorOf);
    D.root.visible = false;
    let stage = null, t = 0, len = 1, attWins = false, side = 1;
    const place = (S, distance) => {
      S.root.position.copy(at(distance));
      S.root.lookAt(camera.position.x, S.root.position.y + 0.8, camera.position.z);
    };
    const show = warShow = {
      march(ms) {
        stage = 'march'; t = 0; len = ms / 1000;
        if (from != null && from !== to) frame([from, to]); else focusCity(to);
        A.setAlpha(0); place(A, 0);
      },
      clash(ms) {
        stage = 'clash'; t = 0; len = ms / 1000;
        A.setAlpha(1); D.setAlpha(1); D.root.visible = true;
        const a = at(length * 0.88), d = at(length * 0.98);
        side = Math.sign(d.x - a.x) || 1;
      },
      end(wins, ms) { stage = 'end'; t = 0; len = ms / 1000; attWins = wins; },
      update(dt, time) {
        if (!stage) return;
        t += dt;
        A.wave(time); D.wave(time);
        const marchEnd = Math.max(0, length - Math.min(0.55, length * 0.12));
        if (stage === 'march') {
          const e = smooth(clamp((t - 0.12) / Math.max(0.1, len * 0.88 - 0.12), 0, 1));
          A.setAlpha(clamp(t / 0.3, 0, 1));
          place(A, marchEnd * e);
        } else if (stage === 'clash') {
          const beat = Math.sin(t * Math.PI * 2 * 2.6);
          const lungeA = Math.max(0, beat), lungeD = Math.max(0, -beat);
          place(A, length * (0.88 + lungeA * 0.07));
          place(D, length * (0.98 - lungeD * 0.07));
          A.art.rotation.z = 0.12 * lungeA * side;
          D.art.rotation.z = -0.12 * lungeD * side;
        } else {
          const loser = attWins ? D : A, winner = attWins ? A : D, fall = clamp(t / 0.55, 0, 1);
          loser.art.rotation.z = (attWins ? side : -side) * Math.PI / 2 * fall * fall;
          loser.setAlpha(1 - clamp((t - 0.45) / 0.6, 0, 1));
          if (attWins) place(A, marchEnd + (length - marchEnd) * clamp(t / 0.9, 0, 1));
          winner.art.rotation.z = 0;
          winner.setAlpha(t > len - 0.35 ? Math.max(0, (len - t) / 0.35) : 1);
        }
        for (const S of [A, D]) if (S.root.visible) {
          S.root.scale.setScalar(clamp(camera.position.distanceTo(S.root.position) * 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 36 / innerHeight / 0.56, 0.65, 1.7));
          S.root.lookAt(camera.position.x, S.root.position.y + 0.8, camera.position.z);
        }
      },
      debug: () => ({ stage, a: A.root.position.toArray(), d: D.root.position.toArray(), defenderVisible: D.root.visible }),
      dispose() {
        if (warShow !== show) return;
        warShow = null; A.dispose(); D.dispose(); attention();
      },
    };
    attention();
    return show;
  }
  return { aiWar, get active() { return !!warShow; }, update(dt, time) { warShow?.update(dt, time); } };
}
