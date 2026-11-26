import { useState, useCallback, useEffect, MouseEvent, ChangeEvent } from 'react';
import { pruneSelectionSet } from '../utils/selectionGestureUtils';

export interface UseMultiSelectOptions<T extends { id: string }> {
  masterItems?: T[];
}

export type MultiSelectToggleEvent =
  | MouseEvent
  | ChangeEvent
  | { shiftKey?: boolean };

export function useMultiSelect<T extends { id: string }>(
  items: T[],
  options?: UseMultiSelectOptions<T>
) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [lastSelectedIndex, setLastSelectedIndex] = useState<number | null>(null);
  const authoritativeItems = options?.masterItems ?? items;

  // Prune truly deleted or missing IDs so selectionCount can never get stuck on dead records,
  // while preserving selections hidden by active search/filter criteria when masterItems is passed.
  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const validIds = new Set(authoritativeItems.map((item) => item.id));
      return pruneSelectionSet(prev, validIds);
    });
  }, [authoritativeItems]);

  const toggleSelect = useCallback(
    (id: string, index: number, event?: MultiSelectToggleEvent) => {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        const isShift = Boolean(event && 'shiftKey' in event && event.shiftKey);

        if (isShift && lastSelectedIndex !== null && items.length > 0) {
          const clampedLast = Math.max(0, Math.min(items.length - 1, lastSelectedIndex));
          const clampedIndex = Math.max(0, Math.min(items.length - 1, index));
          const start = Math.min(clampedLast, clampedIndex);
          const end = Math.max(clampedLast, clampedIndex);
          for (let i = start; i <= end; i++) {
            if (items[i]) {
              next.add(items[i].id);
            }
          }
        } else {
          if (next.has(id)) {
            next.delete(id);
          } else {
            next.add(id);
          }
        }
        return next;
      });
      setLastSelectedIndex(index);
    },
    [items, lastSelectedIndex]
  );

  const toggleSelectAll = useCallback((visibleItems: T[]) => {
    setSelectedIds((prev) => {
      const visibleIds = visibleItems.map((i) => i.id);
      const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => prev.has(id));

      const next = new Set(prev);
      if (allVisibleSelected) {
        visibleIds.forEach((id) => next.delete(id));
      } else {
        visibleIds.forEach((id) => next.add(id));
      }
      return next;
    });
  }, []);

  const clearSelection = useCallback(() => {
    setSelectedIds(new Set());
    setLastSelectedIndex(null);
  }, []);

  const isSelected = useCallback((id: string) => selectedIds.has(id), [selectedIds]);

  const visibleIds = items.map((i) => i.id);
  const isAllSelected = items.length > 0 && visibleIds.every((id) => selectedIds.has(id));
  const isSomeSelected = visibleIds.some((id) => selectedIds.has(id)) && !isAllSelected;

  return {
    selectedIds,
    selectedCount: selectedIds.size,
    toggleSelect,
    toggleSelectAll,
    clearSelection,
    isSelected,
    isAllSelected,
    isSomeSelected
  };
}
