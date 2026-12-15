import { describe, it, expect } from 'bun:test';
import { expandWithinWorkArea, collapseBounds, WIDGET_SIZE, WIDGET_EXPANDED_SIZE } from './widget-bounds';

const workArea = { x: 0, y: 25, width: 1440, height: 875 };

describe('expandWithinWorkArea', () => {
  it('grows to the right and keeps the top-left corner when there is room', () => {
    const base = { x: 100, y: 200, ...WIDGET_SIZE };
    const result = expandWithinWorkArea(base, WIDGET_EXPANDED_SIZE, workArea);
    expect(result.bounds).toEqual({ x: 100, y: 200, ...WIDGET_EXPANDED_SIZE });
    expect(result.anchorX).toBe('left');
    expect(result.anchorY).toBe('top');
  });

  it('grows to the left and keeps the right edge when parked at the right screen edge', () => {
    const base = { x: 1440 - WIDGET_SIZE.width, y: 200, ...WIDGET_SIZE };
    const result = expandWithinWorkArea(base, WIDGET_EXPANDED_SIZE, workArea);
    expect(result.bounds.x + result.bounds.width).toBe(base.x + base.width);
    expect(result.bounds.x).toBe(1440 - WIDGET_EXPANDED_SIZE.width);
    expect(result.anchorX).toBe('right');
  });

  it('grows upwards when there is no room below', () => {
    const base = { x: 100, y: 870, width: 52, height: 30 };
    const result = expandWithinWorkArea(base, { width: 200, height: 80 }, workArea);
    expect(result.bounds.y + result.bounds.height).toBe(900);
    expect(result.anchorY).toBe('bottom');
  });

  it('respects a work area that does not start at the origin (second display)', () => {
    const secondDisplay = { x: 1440, y: 0, width: 1920, height: 1080 };
    const base = { x: 1440 + 1920 - 120, y: 500, ...WIDGET_SIZE };
    const result = expandWithinWorkArea(base, WIDGET_EXPANDED_SIZE, secondDisplay);
    expect(result.anchorX).toBe('right');
    expect(result.bounds.x + result.bounds.width).toBe(base.x + base.width);
  });
});

describe('collapseBounds', () => {
  const base = { x: 100, y: 200, ...WIDGET_SIZE };
  const expandedAt = { x: 100, y: 200, ...WIDGET_EXPANDED_SIZE };

  it('returns to the original box when the widget was not moved', () => {
    expect(collapseBounds(base, expandedAt, expandedAt)).toEqual(base);
  });

  it('keeps a drag the user made while the message was showing', () => {
    const dragged = { ...expandedAt, x: 160, y: 140 };
    expect(collapseBounds(base, expandedAt, dragged)).toEqual({ x: 160, y: 140, ...WIDGET_SIZE });
  });

  it('restores the original position after a left-grown expansion', () => {
    const leftGrown = { x: 1440 - WIDGET_EXPANDED_SIZE.width, y: 200, ...WIDGET_EXPANDED_SIZE };
    const parked = { x: 1440 - WIDGET_SIZE.width, y: 200, ...WIDGET_SIZE };
    expect(collapseBounds(parked, leftGrown, leftGrown)).toEqual(parked);
  });
});
