// A roll on the bench opens at whichever step it is waiting for.
import { go } from './core.js';
import { Develop } from './develop.js';
import { Hang, Cut, Sleeve, Table } from './post.js';
export function openStation(dir, roll) {
  const s = roll.stage || 'loaded';
  go(s === 'loaded' ? Develop(dir, roll) : s === 'wet' ? Hang(dir, roll) : s === 'dry' ? Cut(dir, roll) : s === 'cut' ? Sleeve(dir, roll) : Table(dir, roll));
}
