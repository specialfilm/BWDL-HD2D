const OCEAN_MONTHS = new Set([2, 3, 4, 8, 9, 10]); // zero-based game months 3–5 and 9–11
const WIND_CITIES = new Set(['单于庭', '乌丸山', '河湟']);

export function ambientSeasonLatitude(city) {
  return Number.isFinite(city?.seasonalLatitude) ? city.seasonalLatitude : city?.lat;
}

export function ambientWeatherForMap(weather) {
  if (weather === '雷雨') return 'ambient-thunderstorm';
  if (weather === '小雨' || weather === '雨') return 'ambient-rain';
  return null;
}

export function ambientSoundFor({ weather, city, ready, citySounds = [] }) {
  const citySound = city != null && ready ? citySounds[0] ?? null : null;
  const disasterSound = city != null && ready
    ? citySounds.find((sound) => sound === 'ambient-cicada' || sound === 'ambient-flood')
    : null;
  if (disasterSound) return disasterSound;
  return weather ?? citySound;
}

export function ambientSoundsForCity({ cityName, ambience = [], month, snowing, rainy = false, disasterKind }) {
  const sounds = [];
  if (snowing) sounds.push('ambient-north-wind');
  else if (ambience.includes('ocean') && OCEAN_MONTHS.has(month)) sounds.push('ambient-ocean');
  if (disasterKind === 'drought') sounds.push('ambient-cicada');
  if (disasterKind === 'flood') sounds.push('ambient-flood');
  if (!snowing && !rainy && WIND_CITIES.has(cityName)) sounds.push('ambient-wind');
  for (const kind of ['valley', 'stream']) if (ambience.includes(kind)) sounds.push(`ambient-${kind}`);
  return sounds;
}