/** What a cell can be filled with. Stored as its number, one byte per cell. */
export const Fill = {
  Air: 0,
  Grass: 1,
  Dirt: 2,
  Rock: 3,
  Brick: 4,
  Wood: 5,
  Metal: 6,
  Rubble: 7,
} as const;

export type FillId = (typeof Fill)[keyof typeof Fill];

export interface MaterialType {
  name: string;
  color: string;
  /** Damage it takes to break one cell. */
  toughness: number;
  /** How far, in cells, it holds itself up sideways from the nearest support. 0: it is loose, and lies where it lands. */
  reach: number;
}

/** Indexed by `FillId`. */
export const MATERIALS: readonly MaterialType[] = [
  { name: 'Air', color: '#000000', toughness: 0, reach: 0 },
  { name: 'Grass', color: '#6fa353', toughness: 3, reach: 2 },
  { name: 'Dirt', color: '#8a6748', toughness: 3, reach: 2 },
  { name: 'Rock', color: '#8b919b', toughness: 6, reach: 4 },
  { name: 'Brick', color: '#c98a63', toughness: 3, reach: 2 },
  { name: 'Wood', color: '#b9945a', toughness: 2, reach: 3 },
  { name: 'Metal', color: '#6f8fa8', toughness: 5, reach: 5 },
  { name: 'Rubble', color: '#a08c7c', toughness: 1, reach: 0 },
];
