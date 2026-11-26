export const TOUCH_LONG_PRESS_MS = 1000;
export const TOUCH_DOUBLE_TAP_INTERVAL_MS = 320;
export const TOUCH_DOUBLE_TAP_DISTANCE_PX = 24;
export const TOUCH_MOVE_SLOP_PX = 10;
export const TOUCH_MAX_TAP_DURATION_MS = 500;
export const SYNTHETIC_CLICK_SUPPRESS_MS = 700;

export interface TapPointRecord {
  id: string;
  time: number;
  x: number;
  y: number;
}

const INTERACTIVE_SELECTOR = [
  'button',
  'a[href]',
  'a',
  'input',
  'select',
  'textarea',
  'label',
  'summary',
  '[role="button"]',
  '[role="link"]',
  '[role="checkbox"]',
  '[role="menuitem"]',
  '[role="option"]',
  '[role="switch"]',
  '[role="dialog"]',
  '[contenteditable="true"]',
  '[contenteditable=""]',
  '[data-selection-ignore="true"]'
].join(', ');

/**
 * Checks whether an event target lies inside a nested interactive control within
 * the selectable collection item boundary, so nested actions are never hijacked.
 */
export function isInteractiveSelectionTarget(
  target: EventTarget | null,
  boundaryRoot?: EventTarget | null
): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as {
    nodeType?: number;
    parentElement?: HTMLElement | null;
    closest?: (selector: string) => Element | null;
    isContentEditable?: boolean;
  };

  let element: HTMLElement | null = null;
  if (el.nodeType === 3) {
    element = el.parentElement ?? null;
  } else if (typeof el.closest === 'function') {
    element = target as HTMLElement;
  }

  if (!element) return false;

  // Allow explicit opt-out on any ancestor inside the item
  const matched = element.closest(INTERACTIVE_SELECTOR);
  if (!matched) {
    return Boolean(element.isContentEditable);
  }

  // If boundaryRoot itself matched (should not happen on cards/rows, but guard anyway)
  if (boundaryRoot && matched === boundaryRoot) {
    return false;
  }

  return true;
}

/**
 * Returns true if pointer movement stayed within acceptable touch-hold slop.
 */
export function isWithinTouchMoveSlop(
  startX: number,
  startY: number,
  currentX: number,
  currentY: number,
  slopPx: number = TOUCH_MOVE_SLOP_PX
): boolean {
  return Math.hypot(currentX - startX, currentY - startY) <= slopPx;
}

/**
 * Returns true when two stationary taps on the same item fall within the
 * double-tap interval and spatial distance thresholds.
 */
export function isDoubleTapMatch(
  lastTap: TapPointRecord | null,
  currentTap: TapPointRecord,
  maxIntervalMs: number = TOUCH_DOUBLE_TAP_INTERVAL_MS,
  maxDistancePx: number = TOUCH_DOUBLE_TAP_DISTANCE_PX
): boolean {
  if (!lastTap) return false;
  if (lastTap.id !== currentTap.id) return false;

  const deltaTime = currentTap.time - lastTap.time;
  if (deltaTime < 0 || deltaTime > maxIntervalMs) return false;

  const distance = Math.hypot(currentTap.x - lastTap.x, currentTap.y - lastTap.y);
  return distance <= maxDistancePx;
}

/**
 * Prunes any stale/deleted IDs from a selection Set against the authoritative
 * collection of valid IDs, returning the original Set reference if unchanged.
 */
export function pruneSelectionSet(
  selectedIds: Set<string>,
  validIds: Iterable<string>
): Set<string> {
  if (selectedIds.size === 0) return selectedIds;
  const validSet = validIds instanceof Set ? validIds : new Set(validIds);
  let changed = false;
  const next = new Set<string>();
  selectedIds.forEach((id) => {
    if (validSet.has(id)) {
      next.add(id);
    } else {
      changed = true;
    }
  });
  return changed ? next : selectedIds;
}
