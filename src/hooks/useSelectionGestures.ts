import { useRef, useEffect, useCallback, MouseEvent, PointerEvent } from 'react';
import {
  TOUCH_LONG_PRESS_MS,
  TOUCH_MAX_TAP_DURATION_MS,
  SYNTHETIC_CLICK_SUPPRESS_MS,
  TapPointRecord,
  isInteractiveSelectionTarget,
  isWithinTouchMoveSlop,
  isDoubleTapMatch
} from '../utils/selectionGestureUtils';
import { triggerHaptic } from '../utils/haptics';
import { MultiSelectToggleEvent } from './useMultiSelect';

interface ActiveTouchState {
  id: string;
  index: number;
  pointerId: number;
  startX: number;
  startY: number;
  startTime: number;
  timerId: number | null;
  longPressFired: boolean;
  targetEl: HTMLElement | null;
}

export interface UseSelectionGesturesOptions {
  onToggle: (id: string, index: number, event?: MultiSelectToggleEvent) => void;
  disabled?: boolean;
}

export interface ItemGestureHandlers {
  onDoubleClick: (e: MouseEvent<HTMLElement>) => void;
  onPointerDown: (e: PointerEvent<HTMLElement>) => void;
  onPointerMove: (e: PointerEvent<HTMLElement>) => void;
  onPointerUp: (e: PointerEvent<HTMLElement>) => void;
  onPointerCancel: (e: PointerEvent<HTMLElement>) => void;
  onClickCapture: (e: MouseEvent<HTMLElement>) => void;
  onContextMenu: (e: MouseEvent<HTMLElement>) => void;
}

/**
 * Shared gesture selection hook for collection views (Songs, Saved Line-ups, Members).
 * - Desktop: double-click on non-interactive item surface toggles selection.
 * - Touch: double-tap OR ~1000ms continuous press-and-hold toggles selection.
 * - Single click/tap never accidentally selects.
 */
export function useSelectionGestures({
  onToggle,
  disabled = false
}: UseSelectionGesturesOptions) {
  const onToggleRef = useRef(onToggle);
  onToggleRef.current = onToggle;

  const isMountedRef = useRef(true);
  const activeTouchRef = useRef<ActiveTouchState | null>(null);
  const lastTapRef = useRef<TapPointRecord | null>(null);
  const suppressNextClickRef = useRef<{ id: string; until: number } | null>(null);
  const lastTouchToggleAtRef = useRef<number>(0);
  const interruptCleanupRef = useRef<(() => void) | null>(null);

  const clearInterruptListeners = useCallback(() => {
    if (interruptCleanupRef.current) {
      interruptCleanupRef.current();
      interruptCleanupRef.current = null;
    }
  }, []);

  const clearActiveTouch = useCallback(() => {
    const active = activeTouchRef.current;
    if (active) {
      if (active.timerId !== null && typeof window !== 'undefined') {
        window.clearTimeout(active.timerId);
      }
      if (active.targetEl) {
        try {
          active.targetEl.removeAttribute('data-gesture-pressing');
        } catch {
          // Ignore detached element cleanup
        }
      }
      activeTouchRef.current = null;
    }
    clearInterruptListeners();
  }, [clearInterruptListeners]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      clearActiveTouch();
      lastTapRef.current = null;
      suppressNextClickRef.current = null;
    };
  }, [clearActiveTouch]);

  // Ensure any pending touch hold cancels if disabled becomes true (e.g. a modal opens)
  useEffect(() => {
    if (disabled) {
      clearActiveTouch();
      lastTapRef.current = null;
    }
  }, [disabled, clearActiveTouch]);

  const attachInterruptListeners = useCallback(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    clearInterruptListeners();

    const handleInterrupt = () => {
      clearActiveTouch();
      lastTapRef.current = null;
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') {
        handleInterrupt();
      }
    };

    window.addEventListener('blur', handleInterrupt);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    interruptCleanupRef.current = () => {
      window.removeEventListener('blur', handleInterrupt);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [clearActiveTouch, clearInterruptListeners]);

  const getItemGestureProps = useCallback(
    (id: string, index: number): ItemGestureHandlers => ({
      onDoubleClick: (e: MouseEvent<HTMLElement>) => {
        if (disabled) return;
        if (isInteractiveSelectionTarget(e.target, e.currentTarget)) return;

        // Ignore synthetic dblclick immediately following a handled touch double-tap or long-press
        if (Date.now() - lastTouchToggleAtRef.current < SYNTHETIC_CLICK_SUPPRESS_MS) {
          e.preventDefault();
          return;
        }

        // Clear accidental word selection caused by double-clicking plain row/card text
        if (typeof window !== 'undefined') {
          try {
            window.getSelection()?.removeAllRanges();
          } catch {
            // Ignore selection API errors
          }
        }

        onToggleRef.current(id, index, { shiftKey: e.shiftKey });
      },

      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        if (disabled || e.pointerType !== 'touch' || !e.isPrimary) return;

        if (isInteractiveSelectionTarget(e.target, e.currentTarget)) {
          lastTapRef.current = null;
          clearActiveTouch();
          return;
        }

        clearActiveTouch();

        const targetElement = e.currentTarget;
        try {
          targetElement.setAttribute('data-gesture-pressing', 'true');
        } catch {
          // Ignore attribute errors
        }

        const pointerId = e.pointerId;
        const startX = e.clientX;
        const startY = e.clientY;
        const startTime = Date.now();

        const timerId =
          typeof window !== 'undefined'
            ? window.setTimeout(() => {
                if (!isMountedRef.current) return;
                const current = activeTouchRef.current;
                if (!current || current.pointerId !== pointerId || current.id !== id) return;

                current.longPressFired = true;
                current.timerId = null;
                lastTapRef.current = null;
                const now = Date.now();
                lastTouchToggleAtRef.current = now;
                suppressNextClickRef.current = { id, until: now + SYNTHETIC_CLICK_SUPPRESS_MS };

                if (current.targetEl) {
                  try {
                    current.targetEl.removeAttribute('data-gesture-pressing');
                  } catch {}
                }

                clearInterruptListeners();
                triggerHaptic('selection');
                onToggleRef.current(id, index);
              }, TOUCH_LONG_PRESS_MS)
            : null;

        activeTouchRef.current = {
          id,
          index,
          pointerId,
          startX,
          startY,
          startTime,
          timerId,
          longPressFired: false,
          targetEl: targetElement
        };

        attachInterruptListeners();
      },

      onPointerMove: (e: PointerEvent<HTMLElement>) => {
        const active = activeTouchRef.current;
        if (!active || e.pointerType !== 'touch' || e.pointerId !== active.pointerId) return;

        if (!isWithinTouchMoveSlop(active.startX, active.startY, e.clientX, e.clientY)) {
          clearActiveTouch();
          lastTapRef.current = null;
        }
      },

      onPointerUp: (e: PointerEvent<HTMLElement>) => {
        const active = activeTouchRef.current;
        if (!active || e.pointerType !== 'touch' || e.pointerId !== active.pointerId || active.id !== id) {
          return;
        }

        const wasLongPressFired = active.longPressFired;
        const elapsed = Date.now() - active.startTime;
        const withinSlop = isWithinTouchMoveSlop(active.startX, active.startY, e.clientX, e.clientY);

        clearActiveTouch();

        if (wasLongPressFired) {
          return;
        }

        if (withinSlop && elapsed <= TOUCH_MAX_TAP_DURATION_MS && !disabled) {
          const currentTap: TapPointRecord = {
            id,
            time: Date.now(),
            x: e.clientX,
            y: e.clientY
          };

          if (isDoubleTapMatch(lastTapRef.current, currentTap)) {
            lastTapRef.current = null;
            lastTouchToggleAtRef.current = currentTap.time;
            suppressNextClickRef.current = {
              id,
              until: currentTap.time + SYNTHETIC_CLICK_SUPPRESS_MS
            };
            triggerHaptic('selection');
            onToggleRef.current(id, index);
          } else {
            lastTapRef.current = currentTap;
          }
        } else {
          lastTapRef.current = null;
        }
      },

      onPointerCancel: (e: PointerEvent<HTMLElement>) => {
        const active = activeTouchRef.current;
        if (active && e.pointerId === active.pointerId) {
          clearActiveTouch();
          lastTapRef.current = null;
        }
      },

      onClickCapture: (e: MouseEvent<HTMLElement>) => {
        const suppress = suppressNextClickRef.current;
        if (suppress && suppress.id === id && Date.now() <= suppress.until) {
          suppressNextClickRef.current = null;
          if (!isInteractiveSelectionTarget(e.target, e.currentTarget)) {
            e.preventDefault();
            e.stopPropagation();
          }
        }
      },

      onContextMenu: (e: MouseEvent<HTMLElement>) => {
        const isLongPressActiveOrRecent =
          Boolean(activeTouchRef.current?.longPressFired) ||
          Date.now() - lastTouchToggleAtRef.current < SYNTHETIC_CLICK_SUPPRESS_MS;

        if (isLongPressActiveOrRecent && !isInteractiveSelectionTarget(e.target, e.currentTarget)) {
          e.preventDefault();
        }
      }
    }),
    [disabled, clearActiveTouch, attachInterruptListeners, clearInterruptListeners]
  );

  return { getItemGestureProps };
}
