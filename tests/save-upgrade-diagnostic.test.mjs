import { describe, it, expect } from 'vitest';
import { upgrade, samePack } from '../src/core/game.js';

describe('Save upgrade diagnosis', () => {
  it('tells us which ok check fails for a 1.3.0 save', () => {
    const g = {
      version: 25, pack: { id: 'unpack-expansion', version: '1.3.0' },
      level: 0, player: 0, year: 189, month: 0, seed: 1, order: [0, 1, 2, 3, 4], turnIdx: -1,
      monthDone: false, current: null, books: 0, over: null, searchableAfterLoss: {},
      specialItemOwners: {}, individualMobility: false, disasterMode: 'standard',
      disasterHistory: { last: Array(42).fill(-1e6), flood: Array(42).fill(-1e6), snow: Array(42).fill(-1e6), lastKind: Array(42).fill(null) },
      cities: Array.from({ length: 42 }, (_, i) => ({ id: i, faction: i < 7 ? i : 0, gold: 1000, rice: 1000, pop: 10000, land: 100, industry: 100, disaster: 50, gov: 80, reserve: 1000, treasure: 0, officers: [], riot: 0 })),
      officers: Array.from({ length: 301 }, (_, i) => ({ id: i, hp: 100, war: 80, int: 80, loyalty: 80, virtue: 80, exp: 0, soldiers: 1000, gear: [null, null], weapon: null, armor: null, level: 1, army: 1, status: 2, loc: 0 })),
      factions: Array.from({ length: 15 }, (_, i) => ({ id: i, ruler: null, city: null, ai: true, alliance: Array(15).fill(0), specialInventory: {} })),
      aiCursor: Array(15).fill(0), clones: [],
    };
    for (let i = 0; i < 7; i++) { g.factions[i].ruler = i; g.factions[i].city = i; g.cities[i].officers = [i]; g.officers[i].loc = i; }

    const r = upgrade(g);
    console.log('upgrade result:', r ? 'OK' : 'NULL');
    if (r) {
      console.log('cities:', r.cities.length, 'factions:', r.factions.length, 'officers:', r.officers.length, 'pack.version:', r.pack?.version);
    }
    expect(r).toBeTruthy();
  });
});