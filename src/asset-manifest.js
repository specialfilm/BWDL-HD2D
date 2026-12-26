// One HEAD per URL: the music sets below ask again for the BGM and phrases the audio list already looked for.
const seen = new Map();
export function exists(url) {
  if (!seen.has(url)) seen.set(url, fetch(url, { method: 'HEAD' }).then((r) => r.ok, () => false));
  return seen.get(url);
}

export async function portraitAsset(id) {
  for (const extension of ['mp4', 'MP4']) {
    const video = `assets/ai/portraits/${id}.${extension}`;
    if (await exists(video)) return { type: 'video', src: video };
  }
  const image = `assets/ai/portraits/${id}.webp`;
  if (await exists(image)) return { type: 'image', src: image };
  return null;
}

export async function loadManifest() {
  const m = await (await fetch('assets/manifest.json')).json();
  const found = { portraits: {}, portraitVideos: {}, sprites: {}, audio: {}, music: {} };
  const jobs = [];
  // Let the video element load listed clips directly; a transient HEAD miss would otherwise hide them for the whole session.
  Object.assign(found.portraitVideos, m.portraitVideos || {});
  // A list means "first existing wins": generated asset, then the local original-game placeholder.
  for (const group of ['sprites', 'audio']) for (const [k, urls] of Object.entries(m[group] || {})) {
    jobs.push((async () => {
      for (const url of [urls].flat()) if (await exists(url)) { found[group][k] = url; return; }
    })());
  }
  // Every BGM and phrase that exists, so the player can switch between the music sets (remix, original, San6).
  for (const [k, urls] of Object.entries(m.audio || {})) if (k.startsWith('bgm-') || k.startsWith('cue-')) {
    jobs.push((async () => {
      const ok = await Promise.all([urls].flat().map(exists));
      found.music[k] = [urls].flat().filter((_, i) => ok[i]);
    })());
  }
  await Promise.all(jobs);
  return found;
}
