import { describe, expect, it } from 'vitest';
import { fitSize } from './image-compress';

describe('fitSize', () => {
  it('велика горизонтальна зменшується пропорційно до довшої сторони', () => {
    expect(fitSize(4000, 2000, 1280)).toEqual({ w: 1280, h: 640 });
  });
  it('велика вертикальна зменшується пропорційно', () => {
    expect(fitSize(1500, 3000, 1280)).toEqual({ w: 640, h: 1280 });
  });
  it('менша за ліміт не збільшується', () => {
    expect(fitSize(800, 600, 1280)).toEqual({ w: 800, h: 600 });
  });
  it('рівно по ліміту лишається як є', () => {
    expect(fitSize(1280, 720, 1280)).toEqual({ w: 1280, h: 720 });
  });
  it('дуже витягнута не дає нульової сторони', () => {
    expect(fitSize(10000, 3, 1280)).toEqual({ w: 1280, h: 1 });
  });
  it('нульові розміри не ламають розрахунок', () => {
    expect(fitSize(0, 0, 1280)).toEqual({ w: 1, h: 1 });
  });
});
