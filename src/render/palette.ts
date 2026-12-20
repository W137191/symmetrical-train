import type { PieceType } from '../core/types';

export const BG = '#141414';
export const GRID_LINE = '#1e1e1e';

export const PIECE_COLORS: Record<PieceType, { fill: string; edge: string }> = {
  I: { fill: '#5fa8b0', edge: '#8fd4da' },
  O: { fill: '#c9a227', edge: '#e8c65a' },
  T: { fill: '#8a6fa0', edge: '#b394c4' },
  S: { fill: '#6f9a5c', edge: '#96c07f' },
  Z: { fill: '#b85448', edge: '#d98074' },
  J: { fill: '#5578a8', edge: '#7fa0cc' },
  L: { fill: '#c47a35', edge: '#e0a05f' },
};

export const GHOST_COLOR = '#2a3a3c';
export const STRIKE_RED = '#cc0000';
