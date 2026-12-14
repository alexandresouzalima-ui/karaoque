import { MusicalMode } from '../types/karaoke';
import { CatalogSeedRow, GOSPEL_SONGS } from './catalog/gospel';
import { SERTANEJO_SONGS } from './catalog/sertanejo';
import { PAGODE_SAMBA_SONGS } from './catalog/pagodeSamba';
import { ROCK_SONGS } from './catalog/rock';
import { CLASSICOS_90_2000_SONGS } from './catalog/classicos90e2000';
import { MPB_FORRO_POP_SONGS } from './catalog/mpbForroPop';
import { KPOP_SONGS } from './catalog/kpop';
import { TRENDING_HITS_SONGS } from './catalog/trendingHits';
import {
  CLASSICOS_90_2000_EXTRA_SONGS,
  GOSPEL_EXTRA_SONGS,
} from './catalog/catalogExpansion';

export interface TopKaraokeItem {
  id: string;
  title: string;
  artist: string;
  genre: string;
  bpm: number;
  baseKeyIndex: number;
  mode: MusicalMode;
}

export const MUSIC_STYLE_FILTERS = [
  'Todos',
  'Em Alta & Hits',
  'Gospel',
  'Sertanejo',
  'Pagode & Samba',
  'Rock',
  'Anos 90 & 2000',
  'MPB & Românticas',
  'Forró & Pop',
  'K-Pop',
] as const;

export type MusicStyleFilter = (typeof MUSIC_STYLE_FILTERS)[number];

function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const ALL_RAW_SEEDS: CatalogSeedRow[] = [
  ...GOSPEL_SONGS,
  ...SERTANEJO_SONGS,
  ...PAGODE_SAMBA_SONGS,
  ...ROCK_SONGS,
  ...CLASSICOS_90_2000_SONGS,
  ...MPB_FORRO_POP_SONGS,
  ...KPOP_SONGS,
  ...TRENDING_HITS_SONGS,
  ...GOSPEL_EXTRA_SONGS,
  ...CLASSICOS_90_2000_EXTRA_SONGS,
];

function buildUniqueCatalog(rows: CatalogSeedRow[]): TopKaraokeItem[] {
  const seen = new Set<string>();
  const items: TopKaraokeItem[] = [];

  for (const [title, artist, genre, bpm = 104, baseKeyIndex = 0, mode = 'Maior'] of rows) {
    const key = `${slugify(title)}::${slugify(artist)}`;
    if (seen.has(key)) continue;
    seen.add(key);

    items.push({
      id: `cat-${items.length + 1}-${slugify(title)}`,
      title,
      artist,
      genre,
      bpm,
      baseKeyIndex,
      mode,
    });
  }
  return items;
}

export const KARAOKE_CATALOG_1000: TopKaraokeItem[] = buildUniqueCatalog(ALL_RAW_SEEDS);

// Backward-compatible export alias
export const TOP_200_KARAOKE: TopKaraokeItem[] = KARAOKE_CATALOG_1000;
