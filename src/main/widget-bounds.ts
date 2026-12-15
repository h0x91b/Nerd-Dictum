/** The floating widget: a one-line strip. */
export const WIDGET_SIZE = { width: 112, height: 28 };
/** Size while a flash message is shown, so the text fits on one line. */
export const WIDGET_EXPANDED_SIZE = { width: 256, height: 28 };

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ExpandResult {
  bounds: Rect;
  /** Which edge of the original box stayed put: content must hug that side. */
  anchorX: 'left' | 'right';
  anchorY: 'top' | 'bottom';
}

/**
 * Grow a window from `base` to `size` without moving the original box:
 * it grows right/down by default and flips to left/up when that would
 * leave the work area, so the part the user is looking at never jumps.
 */
export function expandWithinWorkArea(base: Rect, size: { width: number; height: number }, workArea: Rect): ExpandResult {
  const fitsRight = base.x + size.width <= workArea.x + workArea.width;
  const fitsDown = base.y + size.height <= workArea.y + workArea.height;

  const x = fitsRight ? base.x : base.x + base.width - size.width;
  const y = fitsDown ? base.y : base.y + base.height - size.height;

  return {
    bounds: { x, y, width: size.width, height: size.height },
    anchorX: fitsRight ? 'left' : 'right',
    anchorY: fitsDown ? 'top' : 'bottom',
  };
}

/**
 * Where the widget goes when the message disappears. If the user dragged the
 * expanded widget, carry that drag over instead of snapping back.
 */
export function collapseBounds(base: Rect, expandedAt: Rect, current: Rect): Rect {
  return {
    x: base.x + (current.x - expandedAt.x),
    y: base.y + (current.y - expandedAt.y),
    width: base.width,
    height: base.height,
  };
}
