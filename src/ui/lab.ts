import { AI_GENERATIONS } from '../config';
import { curveData, type LabState } from '../ai/lab';
import { GRID_LINE } from '../render/palette';

export interface LabElements {
  curve: HTMLCanvasElement;
  gen: HTMLElement;
  best: HTMLElement;
  lines: HTMLElement;
  start: HTMLButtonElement;
  pause: HTMLButtonElement;
  reset: HTMLButtonElement;
  watch: HTMLButtonElement;
  tune: HTMLButtonElement;
  levels: HTMLButtonElement;
  rules: HTMLButtonElement;
  code: HTMLButtonElement;
  out: HTMLElement;
  apply: HTMLButtonElement;
  copy: HTMLButtonElement;
}

export function bindLab(): LabElements {
  const el = (id: string) => document.getElementById(id)!;
  return {
    curve: el('ui-curve') as HTMLCanvasElement,
    gen: el('lab-gen'),
    best: el('lab-best'),
    lines: el('lab-lines'),
    start: el('lab-start') as HTMLButtonElement,
    pause: el('lab-pause') as HTMLButtonElement,
    reset: el('lab-reset') as HTMLButtonElement,
    watch: el('lab-watch') as HTMLButtonElement,
    tune: el('lab-tune') as HTMLButtonElement,
    levels: el('lab-levels') as HTMLButtonElement,
    rules: el('lab-rules') as HTMLButtonElement,
    code: el('lab-code') as HTMLButtonElement,
    out: el('lab-out'),
    apply: el('lab-apply') as HTMLButtonElement,
    copy: el('lab-copy') as HTMLButtonElement,
  };
}

// 绘制训练曲线：best 与 average 归一化到画布高度。
export function renderCurve(el: LabElements, lab: LabState): void {
  const ctx = el.curve.getContext('2d')!;
  const w = el.curve.width;
  const h = el.curve.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#0f0f0f';
  ctx.fillRect(0, 0, w, h);

  const { best, average } = curveData(lab);
  if (best.length === 0) {
    ctx.fillStyle = '#555';
    ctx.font = '11px monospace';
    ctx.fillText('未训练', 8, h / 2);
    return;
  }
  const max = Math.max(...best, ...average, 1);
  const min = Math.min(0, ...average);
  const span = Math.max(max - min, 1);
  const px = (i: number) => 4 + (i / Math.max(AI_GENERATIONS - 1, 1)) * (w - 8);
  const py = (v: number) => h - 4 - ((v - min) / span) * (h - 8);

  ctx.strokeStyle = GRID_LINE;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, h - 4);
  ctx.lineTo(w, h - 4);
  ctx.stroke();

  const line = (data: number[], color: string) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    data.forEach((v, i) => {
      const x = px(i), y = py(v);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  };
  line(average, '#666');
  line(best, '#5fa8b0');
}

export function renderLabStats(el: LabElements, lab: LabState): void {
  el.gen.textContent = `${lab.generation} / ${lab.totalGenerations}`;
  const last = lab.records[lab.records.length - 1];
  el.best.textContent = last ? Math.round(last.best).toString() : '—';
  el.lines.textContent = last ? last.bestLines.toString() : '—';
  el.start.disabled = lab.running || lab.generation >= lab.totalGenerations;
  el.pause.disabled = !lab.running;
  el.watch.classList.toggle('on', false);
}

export function setWatchButton(el: LabElements, on: boolean): void {
  el.watch.classList.toggle('on', on);
  el.watch.textContent = on ? '观赏中' : '观赏模式';
}

// 显示 AI 产出内容，并决定是否启用「应用 / 复制」。
export function showOutput(el: LabElements, text: string, apply: boolean, copy: boolean): void {
  el.out.textContent = text;
  el.apply.disabled = !apply;
  el.copy.disabled = !copy;
}
