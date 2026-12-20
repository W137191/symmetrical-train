import { COLS } from '../config';
import type { ActivePiece, PieceType } from './types';

type Matrix = number[][];

// SRS 标准四态：I 用 4x4 框，O 用 2x2 框，其余用 3x3 框。
const SPAWN: Record<PieceType, Matrix> = {
  I: [[0, 0, 0, 0], [1, 1, 1, 1], [0, 0, 0, 0], [0, 0, 0, 0]],
  O: [[1, 1], [1, 1]],
  T: [[0, 1, 0], [1, 1, 1], [0, 0, 0]],
  S: [[0, 1, 1], [1, 1, 0], [0, 0, 0]],
  Z: [[1, 1, 0], [0, 1, 1], [0, 0, 0]],
  J: [[1, 0, 0], [1, 1, 1], [0, 0, 0]],
  L: [[0, 0, 1], [1, 1, 1], [0, 0, 0]],
};

function rotateCW(m: Matrix): Matrix {
  const n = m.length;
  return Array.from({ length: n }, (_, y) =>
    Array.from({ length: n }, (_, x) => m[n - 1 - x][y]));
}

function buildStates(base: Matrix): Matrix[] {
  const states: Matrix[] = [base];
  for (let i = 1; i < 4; i++) states.push(rotateCW(states[i - 1]));
  return states;
}

export const SHAPES: Record<PieceType, Matrix[]> = {
  I: buildStates(SPAWN.I),
  O: buildStates(SPAWN.O),
  T: buildStates(SPAWN.T),
  S: buildStates(SPAWN.S),
  Z: buildStates(SPAWN.Z),
  J: buildStates(SPAWN.J),
  L: buildStates(SPAWN.L),
};

export function getMatrix(piece: ActivePiece): Matrix {
  return SHAPES[piece.type][piece.rotation];
}

// SRS wall kick 表，已换算为屏幕坐标（y 向下为正）。
type KickTable = Record<string, readonly (readonly [number, number])[]>;

const KICKS_JLSTZ: KickTable = {
  '0>1': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
  '1>0': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
  '1>2': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
  '2>1': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
  '2>3': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
  '3>2': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
  '3>0': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
  '0>3': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
};

const KICKS_I: KickTable = {
  '0>1': [[0, 0], [-2, 0], [1, 0], [-2, 1], [1, -2]],
  '1>0': [[0, 0], [2, 0], [-1, 0], [2, -1], [-1, 2]],
  '1>2': [[0, 0], [-1, 0], [2, 0], [-1, -2], [2, 1]],
  '2>1': [[0, 0], [1, 0], [-2, 0], [1, 2], [-2, -1]],
  '2>3': [[0, 0], [2, 0], [-1, 0], [2, -1], [-1, 2]],
  '3>2': [[0, 0], [-2, 0], [1, 0], [-2, 1], [1, -2]],
  '3>0': [[0, 0], [1, 0], [-2, 0], [1, 2], [-2, -1]],
  '0>3': [[0, 0], [-1, 0], [2, 0], [-1, -2], [2, 1]],
};

export function kickOffsets(type: PieceType, from: number, to: number): readonly (readonly [number, number])[] {
  const key = `${from}>${to}`;
  return (type === 'I' ? KICKS_I : KICKS_JLSTZ)[key] ?? [[0, 0]];
}

export function spawnPiece(type: PieceType): ActivePiece {
  const size = SHAPES[type][0].length;
  return { type, rotation: 0, x: Math.floor((COLS - size) / 2), y: 0 };
}
