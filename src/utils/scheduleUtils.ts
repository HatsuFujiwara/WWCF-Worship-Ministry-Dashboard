import { Schedule, ServiceType, Song, SongFamily, RehearsalChecklist } from '../types';
import { getManilaTodayString, getManilaDateParts, addDaysToDateString, getManilaNowISO } from './dateUtils';
import { isSpecialEvent, isFirstWeekOfMonth, getLastWeekOfPreviousMonthRange } from './recommendationUtils';
import { SongService } from '../services/songService';
import { resolveSlotSong } from './songResolveUtils';

export const NO_SERVICE_REASON_MAX_LENGTH = 300;

export interface RepeatedOccurrence {
  scheduleId: string;
  serviceDate: string;
  serviceType: string;
}

export interface RepeatedSongDetail {
  songTitle: string;
  usageCount: number;
  otherOccurrences: RepeatedOccurrence[];
}

export type ScheduleStatus = 'no_service' | 'empty' | 'populated';

/**
 * Returns the canonical default Rehearsal Readiness Checklist with strict false values.
 */
export function createDefaultRehearsalChecklist(): RehearsalChecklist {
  return {
    songSelectionFinalized: false,
    performedKeysChecked: false,
    lyricsReviewed: false,
    referencesChecked: false,
    teamAssignmentsFinalized: false,
    transitionsPrepared: false
  };
}

/**
 * Normalizes an optional No Service reason to trimmed text bounded to 300 characters,
 * returning undefined when blank.
 */
export function normalizeNoServiceReason(reason?: string | null): string | undefined {
  if (typeof reason !== 'string') return undefined;
  const trimmed = reason.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, NO_SERVICE_REASON_MAX_LENGTH);
}

/**
 * Identifies automatically generated monthly placeholder schedule rows (`placeholder_...`).
 */
export function isGeneratedPlaceholderSchedule(schedule?: Partial<Schedule> | null): boolean {
  return Boolean(typeof schedule?.id === 'string' && schedule.id.startsWith('placeholder_'));
}

/**
 * Explicit check for No Service records. Never infers No Service from an empty schedule.
 */
export function isNoServiceSchedule(schedule?: Partial<Schedule> | null): boolean {
  return Boolean(schedule?.noService === true);
}

/**
 * Checks whether a schedule is an empty scheduled/placeholder lineup (0 songs and NOT No Service).
 */
export function isScheduleEmpty(schedule?: Partial<Schedule> | null): boolean {
  if (!schedule) return true;
  if (isNoServiceSchedule(schedule)) return false;
  const praiseCount = (schedule.praiseSongs || []).filter((s) => Boolean(s.trim())).length;
  const worshipCount = (schedule.worshipSongs || []).filter((s) => Boolean(s.trim())).length;
  return praiseCount + worshipCount === 0;
}

/**
 * Checks whether a schedule is a conducted/planned service with at least 1 song and NOT No Service.
 */
export function isPopulatedSchedule(schedule?: Partial<Schedule> | null): boolean {
  return !isNoServiceSchedule(schedule) && !isScheduleEmpty(schedule);
}

/**
 * Returns the explicit 3-state classification for any schedule record.
 */
export function getScheduleStatus(schedule?: Partial<Schedule> | null): ScheduleStatus {
  if (isNoServiceSchedule(schedule)) return 'no_service';
  if (isScheduleEmpty(schedule)) return 'empty';
  return 'populated';
}

export interface NoServiceSelectionPartition {
  eligible: Schedule[];
  alreadyNoService: Schedule[];
  placeholders: Schedule[];
  missingCount: number;
}

/**
 * Partitions selected schedule IDs against the authoritative schedule list so only
 * eligible saved (non-placeholder, non-No-Service) records are converted.
 */
export function partitionNoServiceConversionSelection(
  selectedIds: Iterable<string>,
  schedules: Schedule[]
): NoServiceSelectionPartition {
  const byId = new Map<string, Schedule>();
  for (const sch of schedules) {
    byId.set(sch.id, sch);
  }

  const seenIds = new Set<string>();
  const eligible: Schedule[] = [];
  const alreadyNoService: Schedule[] = [];
  const placeholders: Schedule[] = [];
  let missingCount = 0;

  for (const rawId of selectedIds) {
    if (typeof rawId !== 'string' || !rawId || seenIds.has(rawId)) continue;
    seenIds.add(rawId);

    const sch = byId.get(rawId);
    if (!sch) {
      missingCount += 1;
      continue;
    }
    if (isGeneratedPlaceholderSchedule(sch)) {
      placeholders.push(sch);
      continue;
    }
    if (isNoServiceSchedule(sch)) {
      alreadyNoService.push(sch);
      continue;
    }
    eligible.push(sch);
  }

  return { eligible, alreadyNoService, placeholders, missingCount };
}

/**
 * Converts a single saved schedule into a canonical No Service record while preserving
 * id, serviceType, serviceDate, and notes, and clearing songs, keys, assignments, transitions, and checklist.
 */
export function convertScheduleToNoService(
  schedule: Schedule,
  reason?: string,
  updatedAt: string = getManilaNowISO()
): Schedule {
  const normalizedReason = normalizeNoServiceReason(reason);
  return {
    id: schedule.id,
    serviceType: schedule.serviceType,
    serviceDate: schedule.serviceDate,
    praiseSongs: [],
    worshipSongs: [],
    praiseSongKeys: [],
    worshipSongKeys: [],
    praiseSongIds: [],
    worshipSongIds: [],
    ministryAssignments: [],
    notes: typeof schedule.notes === 'string' ? schedule.notes.trim() : '',
    transitionNotes: {},
    rehearsalChecklist: createDefaultRehearsalChecklist(),
    noService: true,
    ...(normalizedReason ? { noServiceReason: normalizedReason } : {}),
    updatedAt
  };
}

export interface BulkNoServiceConversionResult {
  nextSchedules: Schedule[];
  convertedSchedules: Schedule[];
  convertedCount: number;
  skippedNoServiceCount: number;
  skippedPlaceholderCount: number;
  missingCount: number;
}

/**
 * Applies canonical No Service conversion to eligible selected saved schedules without
 * mutating the input array or converting already-No-Service or placeholder records.
 */
export function applyBulkNoServiceConversion(
  selectedIds: Iterable<string>,
  schedules: Schedule[],
  reason?: string,
  updatedAt: string = getManilaNowISO()
): BulkNoServiceConversionResult {
  const partition = partitionNoServiceConversionSelection(selectedIds, schedules);
  if (partition.eligible.length === 0) {
    return {
      nextSchedules: schedules,
      convertedSchedules: [],
      convertedCount: 0,
      skippedNoServiceCount: partition.alreadyNoService.length,
      skippedPlaceholderCount: partition.placeholders.length,
      missingCount: partition.missingCount
    };
  }

  const eligibleIdSet = new Set(partition.eligible.map((s) => s.id));
  const convertedSchedules: Schedule[] = [];
  const nextSchedules = schedules.map((sch) => {
    if (!eligibleIdSet.has(sch.id)) return sch;
    const converted = convertScheduleToNoService(sch, reason, updatedAt);
    convertedSchedules.push(converted);
    return converted;
  });

  return {
    nextSchedules,
    convertedSchedules,
    convertedCount: convertedSchedules.length,
    skippedNoServiceCount: partition.alreadyNoService.length,
    skippedPlaceholderCount: partition.placeholders.length,
    missingCount: partition.missingCount
  };
}

export interface NoServiceEligibilitySummary {
  canMark: boolean;
  eligibleCount: number;
  skippedNoServiceCount: number;
  skippedPlaceholderCount: number;
  missingCount: number;
  statusMessage: string | null;
}

/**
 * Produces a concise, user-facing explanation of No Service eligibility for the current
 * selection so disabled/mixed states never rely solely on hover tooltips.
 */
export function getNoServiceEligibilitySummary(
  partition: NoServiceSelectionPartition
): NoServiceEligibilitySummary {
  const eligibleCount = partition.eligible.length;
  const skippedNoServiceCount = partition.alreadyNoService.length;
  const skippedPlaceholderCount = partition.placeholders.length;
  const missingCount = partition.missingCount;
  const totalSelected = eligibleCount + skippedNoServiceCount + skippedPlaceholderCount + missingCount;

  if (totalSelected === 0) {
    return {
      canMark: false,
      eligibleCount: 0,
      skippedNoServiceCount: 0,
      skippedPlaceholderCount: 0,
      missingCount: 0,
      statusMessage: null
    };
  }

  if (eligibleCount === 0) {
    const reasons: string[] = [];
    if (skippedNoServiceCount > 0) {
      reasons.push(
        skippedNoServiceCount === 1 && totalSelected === 1
          ? 'already marked No Service'
          : `${skippedNoServiceCount} already marked No Service`
      );
    }
    if (skippedPlaceholderCount > 0) {
      reasons.push(
        skippedPlaceholderCount === 1 && totalSelected === 1
          ? 'generated monthly placeholder — open & save it first'
          : `${skippedPlaceholderCount} generated monthly placeholder${skippedPlaceholderCount === 1 ? '' : 's'} (save first)`
      );
    }
    if (missingCount > 0) {
      reasons.push(
        missingCount === 1 && totalSelected === 1
          ? 'selected record no longer exists'
          : `${missingCount} selected record${missingCount === 1 ? '' : 's'} no longer exist`
      );
    }

    return {
      canMark: false,
      eligibleCount: 0,
      skippedNoServiceCount,
      skippedPlaceholderCount,
      missingCount,
      statusMessage:
        reasons.length > 0
          ? `No Service unavailable: ${reasons.join('; ')}.`
          : 'No Service unavailable for the current selection.'
    };
  }

  const skippedParts: string[] = [];
  if (skippedNoServiceCount > 0) {
    skippedParts.push(`${skippedNoServiceCount} already No Service`);
  }
  if (skippedPlaceholderCount > 0) {
    skippedParts.push(`${skippedPlaceholderCount} monthly placeholder${skippedPlaceholderCount === 1 ? '' : 's'}`);
  }
  if (missingCount > 0) {
    skippedParts.push(`${missingCount} missing`);
  }

  return {
    canMark: true,
    eligibleCount,
    skippedNoServiceCount,
    skippedPlaceholderCount,
    missingCount,
    statusMessage:
      skippedParts.length > 0
        ? `Will convert ${eligibleCount} saved line-up${eligibleCount === 1 ? '' : 's'}; skips ${skippedParts.join(', ')}.`
        : null
  };
}

export function getPreviousMonthString(ym: string): string {
  const [yearStr, monthStr] = ym.split('-');
  let year = parseInt(yearStr, 10);
  let month = parseInt(monthStr, 10);
  if (month === 1) {
    month = 12;
    year -= 1;
  } else {
    month -= 1;
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function getLastRegularSchedulesOfPreviousMonth(
  currentMonthStr: string,
  allSchedules: Schedule[]
): Schedule[] {
  const prevMonthStr = getPreviousMonthString(currentMonthStr);

  const prevSchedules = allSchedules.filter(
    (s) => !isNoServiceSchedule(s) && s.serviceDate && s.serviceDate.slice(0, 7) === prevMonthStr
  );

  const prevSundays = prevSchedules
    .filter((s) => s.serviceType === 'Sunday Service')
    .sort((a, b) => b.serviceDate.localeCompare(a.serviceDate));

  const prevMidweeks = prevSchedules
    .filter((s) => s.serviceType === 'Midweek Prayer Service')
    .sort((a, b) => b.serviceDate.localeCompare(a.serviceDate));

  const result: Schedule[] = [];
  if (prevSundays.length > 0) result.push(prevSundays[0]);
  if (prevMidweeks.length > 0) result.push(prevMidweeks[0]);
  return result;
}

export function isFirstRegularServiceOfMonth(
  targetServiceType: string,
  targetServiceDate: string,
  allSchedules: Schedule[]
): boolean {
  if (
    targetServiceType !== 'Sunday Service' &&
    targetServiceType !== 'Midweek Prayer Service'
  ) {
    return false;
  }

  const targetMonth = targetServiceDate.slice(0, 7);

  const sameTypeSchedules = allSchedules.filter(
    (s) =>
      !isNoServiceSchedule(s) &&
      s.serviceDate &&
      s.serviceDate.slice(0, 7) === targetMonth &&
      s.serviceType === targetServiceType
  );

  if (!sameTypeSchedules.some((s) => s.serviceDate === targetServiceDate)) {
    sameTypeSchedules.push({
      id: 'candidate',
      serviceType: targetServiceType as any,
      serviceDate: targetServiceDate,
      praiseSongs: [],
      worshipSongs: [],
      ministryAssignments: [],
      updatedAt: ''
    });
  }

  sameTypeSchedules.sort((a, b) => a.serviceDate.localeCompare(b.serviceDate));

  return sameTypeSchedules[0].serviceDate === targetServiceDate;
}

function getScheduleSlotIdentityKey(
  rawTitle: string,
  slotId: string | undefined,
  songs: Song[],
  families: SongFamily[]
): {
  key: string;
  displayTitle: string;
  familyId?: string;
  familySongIds: Set<string>;
  familyNameLower?: string;
  matchedSongId?: string;
  staleId?: string;
  isAmbiguous: boolean;
  cleanLower: string;
} {
  const cleanTitle = (rawTitle || '').trim();
  const cleanLower = cleanTitle.toLowerCase();
  const cleanId = (slotId || '').trim();
  const resolved = resolveSlotSong(cleanTitle, cleanId, songs);

  if (resolved.isStaleId) {
    return {
      key: `stale:${cleanId}`,
      displayTitle: cleanTitle || 'Song unavailable',
      familySongIds: new Set<string>(),
      staleId: cleanId,
      isAmbiguous: false,
      cleanLower
    };
  }

  if (resolved.song) {
    const matched = resolved.song;
    const fam =
      (matched.songFamilyId
        ? families.find((f) => f.id === matched.songFamilyId)
        : undefined) ||
      families.find(
        (f) =>
          (f.versionIds && f.versionIds.includes(matched.id)) ||
          (f.versions && f.versions.some((v) => v.songId === matched.id))
      );

    if (fam) {
      const memberIds = new Set<string>(fam.versionIds || []);
      if (fam.versions) {
        fam.versions.forEach((v) => {
          if (v.songId) memberIds.add(v.songId);
        });
      }
      songs.forEach((s) => {
        if (s.songFamilyId === fam.id) memberIds.add(s.id);
      });
      return {
        key: `fam:${fam.id}`,
        displayTitle: cleanTitle || matched.title,
        familyId: fam.id,
        familySongIds: memberIds,
        familyNameLower: fam.name?.trim().toLowerCase(),
        matchedSongId: matched.id,
        isAmbiguous: false,
        cleanLower
      };
    }

    return {
      key: `song:${matched.id}`,
      displayTitle: cleanTitle || matched.title,
      familySongIds: new Set<string>([matched.id]),
      matchedSongId: matched.id,
      isAmbiguous: false,
      cleanLower
    };
  }

  if (resolved.isAmbiguous) {
    return {
      key: `ambiguous:${cleanLower}`,
      displayTitle: cleanTitle,
      familySongIds: new Set<string>(),
      isAmbiguous: true,
      cleanLower
    };
  }

  // Legacy unlinked title (no ID, not in catalog): check unique Song Family name
  if (cleanLower) {
    const famsByName = families.filter((f) => f.name.trim().toLowerCase() === cleanLower);
    if (famsByName.length === 1) {
      const fam = famsByName[0];
      const memberIds = new Set<string>(fam.versionIds || []);
      if (fam.versions) {
        fam.versions.forEach((v) => {
          if (v.songId) memberIds.add(v.songId);
        });
      }
      songs.forEach((s) => {
        if (s.songFamilyId === fam.id) memberIds.add(s.id);
      });
      return {
        key: `fam:${fam.id}`,
        displayTitle: cleanTitle,
        familyId: fam.id,
        familySongIds: memberIds,
        familyNameLower: fam.name.trim().toLowerCase(),
        isAmbiguous: false,
        cleanLower
      };
    }
  }

  return {
    key: `unlinked:${cleanLower}`,
    displayTitle: cleanTitle,
    familySongIds: new Set<string>(),
    isAmbiguous: false,
    cleanLower
  };
}

/**
 * First-Come, First-Serve Repeated Song Detection with Cross-Month Carry-Over.
 * Fully Song Family and ID-authoritative: treats all members of the same Song Family as the same song composition,
 * while never falling back to title matching on stale IDs or merging distinct same-title songs.
 */
export function getScheduleRepeatedSongs(
  targetSchedule: Schedule,
  allSchedules: Schedule[],
  allSongs?: Song[],
  allFamilies?: SongFamily[]
): RepeatedSongDetail[] {
  if (!targetSchedule.serviceDate || isNoServiceSchedule(targetSchedule)) return [];
  const targetMonth = targetSchedule.serviceDate.slice(0, 7); // "YYYY-MM"

  const songs: Song[] = allSongs ?? (typeof localStorage !== 'undefined' ? SongService.getSongsSync() : []);
  let families: SongFamily[] = allFamilies ?? [];
  if (!allFamilies && typeof localStorage !== 'undefined') {
    try {
      const famData = localStorage.getItem('wwcf_song_families_v1');
      families = famData ? JSON.parse(famData) : [];
    } catch {
      families = [];
    }
  }

  // Collect all song slots in target schedule preserving slot IDs
  const targetSlots: { title: string; songId?: string }[] = [];
  (targetSchedule.praiseSongs || []).forEach((rawTitle, idx) => {
    const title = (rawTitle || '').trim();
    const songId = targetSchedule.praiseSongIds?.[idx];
    if (title || (songId && songId.trim())) {
      targetSlots.push({ title, songId });
    }
  });
  (targetSchedule.worshipSongs || []).forEach((rawTitle, idx) => {
    const title = (rawTitle || '').trim();
    const songId = targetSchedule.worshipSongIds?.[idx];
    if (title || (songId && songId.trim())) {
      targetSlots.push({ title, songId });
    }
  });

  if (targetSlots.length === 0) return [];

  // Deduplicate target slots by canonical ID/family identity key
  const targetScopeMap = new Map<string, ReturnType<typeof getScheduleSlotIdentityKey>>();
  for (const slot of targetSlots) {
    const scope = getScheduleSlotIdentityKey(slot.title, slot.songId, songs, families);
    if (!targetScopeMap.has(scope.key)) {
      targetScopeMap.set(scope.key, scope);
    }
  }

  // Get all saved schedules in the same month that have a serviceDate (excluding No Service)
  const monthSchedules = allSchedules.filter(
    (s) => !isNoServiceSchedule(s) && s.serviceDate && s.serviceDate.slice(0, 7) === targetMonth
  );

  // Check if targetSchedule is in the first week of the month (day 1..7)
  let extraPrevWeekSchedules: Schedule[] = [];
  if (isFirstWeekOfMonth(targetSchedule.serviceDate)) {
    const range = getLastWeekOfPreviousMonthRange(targetSchedule.serviceDate);
    extraPrevWeekSchedules = allSchedules.filter(
      (s) => !isNoServiceSchedule(s) && s.serviceDate && s.serviceDate >= range.startDate && s.serviceDate <= range.endDate
    );
  } else if (
    isFirstRegularServiceOfMonth(
      targetSchedule.serviceType,
      targetSchedule.serviceDate,
      allSchedules
    )
  ) {
    extraPrevWeekSchedules = getLastRegularSchedulesOfPreviousMonth(
      targetMonth,
      allSchedules
    );
  }

  // Combine monthSchedules with extraPrevWeekSchedules and targetSchedule
  const rawCandidateList = monthSchedules.some((s) => s.id === targetSchedule.id)
    ? [...monthSchedules]
    : [...monthSchedules, targetSchedule];

  for (const extraSch of extraPrevWeekSchedules) {
    if (!rawCandidateList.some((s) => s.id === extraSch.id)) {
      rawCandidateList.push(extraSch);
    }
  }

  // Special Event Exception: If target service is a regular service (Sunday/Midweek),
  // filter out any special events (e.g. Youth Fellowship, Special Worship Event).
  const isTargetRegular = !isSpecialEvent(targetSchedule.serviceType);
  const fullListToEvaluate = rawCandidateList.filter((s) => {
    if (s.id === targetSchedule.id) return true; // Always keep the target schedule
    if (isTargetRegular && isSpecialEvent(s.serviceType)) {
      return false; // Special events do NOT trigger repeated song warnings for Sunday/Midweek Service
    }
    return true;
  });

  const repeatedDetails: RepeatedSongDetail[] = [];

  for (const targetScope of targetScopeMap.values()) {
    const slotMatchesTarget = (candTitle: string, candId?: string): boolean => {
      const cleanCandTitle = (candTitle || '').trim();
      const cleanCandId = (candId || '').trim();
      if (!cleanCandTitle && !cleanCandId) return false;
      const candScope = getScheduleSlotIdentityKey(cleanCandTitle, cleanCandId, songs, families);

      // Exact canonical key match (handles stale:X === stale:X, fam:F === fam:F, song:S === song:S, ambiguous:T === ambiguous:T, unlinked:T === unlinked:T)
      if (candScope.key === targetScope.key) return true;

      // Cross-check if target is a family and candidate resolved to a song ID inside the family
      if (targetScope.familyId && candScope.matchedSongId && targetScope.familySongIds.has(candScope.matchedSongId)) {
        return true;
      }

      return false;
    };

    const containingSchedules = fullListToEvaluate.filter((s) => {
      const praiseMatch = (s.praiseSongs || []).some((t, idx) => slotMatchesTarget(t, s.praiseSongIds?.[idx]));
      if (praiseMatch) return true;
      return (s.worshipSongs || []).some((t, idx) => slotMatchesTarget(t, s.worshipSongIds?.[idx]));
    });

    if (containingSchedules.length <= 1) {
      continue;
    }

    // Sort containing schedules chronologically (First-Come, First-Serve):
    // 1) Scheduled service date
    // 2) Creation / update timestamp or ID (only if two line-ups share the same scheduled date)
    containingSchedules.sort((a, b) => {
      if (a.serviceDate !== b.serviceDate) {
        return a.serviceDate.localeCompare(b.serviceDate);
      }
      const timeA = a.updatedAt || a.id || '';
      const timeB = b.updatedAt || b.id || '';
      return timeA.localeCompare(timeB);
    });

    // If targetSchedule is the FIRST occurrence, it's the original usage -> NO warning
    const firstSchedule = containingSchedules[0];
    if (firstSchedule.id === targetSchedule.id) {
      continue;
    }

    // Target schedule is a later occurrence -> mark as repeated
    const otherOccurrences: RepeatedOccurrence[] = containingSchedules
      .filter((s) => s.id !== targetSchedule.id)
      .map((s) => ({
        scheduleId: s.id,
        serviceDate: s.serviceDate,
        serviceType: s.serviceType,
      }));

    repeatedDetails.push({
      songTitle: targetScope.displayTitle,
      usageCount: otherOccurrences.length,
      otherOccurrences,
    });
  }

  return repeatedDetails;
}

/**
 * Finds the earliest Empty Line-up for a specific service type.
 * Prioritizes upcoming dates (>= today), sorted ascending by date.
 */
export function getEarliestEmptySchedule(
  serviceType: ServiceType,
  schedules: Schedule[],
  referenceDateStr?: string
): Schedule | null {
  const todayStr = referenceDateStr || getManilaTodayString();

  const emptySchedules = schedules.filter(
    (s) => s.serviceType === serviceType && isScheduleEmpty(s)
  );

  if (emptySchedules.length === 0) return null;

  // Filter for upcoming or today
  const upcomingEmpty = emptySchedules.filter((s) => s.serviceDate >= todayStr);

  if (upcomingEmpty.length > 0) {
    upcomingEmpty.sort((a, b) => a.serviceDate.localeCompare(b.serviceDate));
    return upcomingEmpty[0];
  }

  // Fallback to any empty schedule sorted ascending
  emptySchedules.sort((a, b) => a.serviceDate.localeCompare(b.serviceDate));
  return emptySchedules[0];
}

/**
 * Calculates the next available date for a specific service type,
 * reusing the earliest Empty Line-up if available,
 * or skipping dates that already have a saved schedule.
 */
export function getNextAvailableServiceDate(
  serviceType: ServiceType,
  schedules: Schedule[],
  referenceDateStr?: string
): string {
  const earliestEmpty = getEarliestEmptySchedule(serviceType, schedules, referenceDateStr);
  if (earliestEmpty) {
    return earliestEmpty.serviceDate;
  }

  const todayStr = referenceDateStr || getManilaTodayString();
  const { dayOfWeek } = getManilaDateParts(todayStr);

  let targetDay = 0; // Default to Sunday (0)
  if (serviceType === 'Midweek Prayer Service') {
    targetDay = 3; // Wednesday (3)
  } else if (serviceType === 'Sunday Service') {
    targetDay = 0; // Sunday (0)
  } else {
    targetDay = dayOfWeek;
  }

  // Calculate days to next target day of week
  let diff = (targetDay - dayOfWeek + 7) % 7;
  let candidateStr = addDaysToDateString(todayStr, diff);

  // Skip dates that already have a non-empty schedule
  while (
    schedules.some(
      (s) => s.serviceType === serviceType && s.serviceDate === candidateStr && !isScheduleEmpty(s)
    )
  ) {
    candidateStr = addDaysToDateString(candidateStr, 7);
  }

  return candidateStr;
}

/**
 * Automatically chooses the next service type and date that still needs a schedule,
 * prioritizing existing Empty Line-ups.
 */
export function getSmartInitialServiceDetails(
  schedules: Schedule[],
  referenceDateStr?: string
): { serviceType: ServiceType; serviceDate: string; existingSchedule?: Schedule } {
  const todayStr = referenceDateStr || getManilaTodayString();

  const emptySunday = getEarliestEmptySchedule('Sunday Service', schedules, todayStr);
  const emptyMidweek = getEarliestEmptySchedule('Midweek Prayer Service', schedules, todayStr);

  if (emptySunday && emptyMidweek) {
    if (emptyMidweek.serviceDate < emptySunday.serviceDate) {
      return {
        serviceType: 'Midweek Prayer Service',
        serviceDate: emptyMidweek.serviceDate,
        existingSchedule: emptyMidweek
      };
    }
    return {
      serviceType: 'Sunday Service',
      serviceDate: emptySunday.serviceDate,
      existingSchedule: emptySunday
    };
  }

  if (emptyMidweek) {
    return {
      serviceType: 'Midweek Prayer Service',
      serviceDate: emptyMidweek.serviceDate,
      existingSchedule: emptyMidweek
    };
  }

  if (emptySunday) {
    return {
      serviceType: 'Sunday Service',
      serviceDate: emptySunday.serviceDate,
      existingSchedule: emptySunday
    };
  }

  const nextSunday = getNextAvailableServiceDate('Sunday Service', schedules, todayStr);
  const nextMidweek = getNextAvailableServiceDate('Midweek Prayer Service', schedules, todayStr);

  if (nextMidweek < nextSunday) {
    return {
      serviceType: 'Midweek Prayer Service',
      serviceDate: nextMidweek
    };
  }

  return {
    serviceType: 'Sunday Service',
    serviceDate: nextSunday
  };
}

/**
 * Ensures empty placeholder line-ups exist for all Sundays and Wednesdays
 * in the given month (YYYY-MM).
 * Uses Asia/Manila (UTC+8) for all date calculations.
 */
export function ensureMonthlyPlaceholders(
  yearMonthStr: string,
  existingSchedules: Schedule[]
): Schedule[] {
  if (!yearMonthStr || !/^\d{4}-\d{2}$/.test(yearMonthStr)) {
    return existingSchedules;
  }

  const [yearStr, monthStr] = yearMonthStr.split('-');
  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10);

  if (isNaN(year) || isNaN(month) || month < 1 || month > 12) {
    return existingSchedules;
  }

  // Days in target month using Date.UTC
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

  const newPlaceholders: Schedule[] = [];

  for (let day = 1; day <= daysInMonth; day++) {
    const dayStr = String(day).padStart(2, '0');
    const dateStr = `${year}-${String(month).padStart(2, '0')}-${dayStr}`;

    // Day of week: 0 = Sunday, 3 = Wednesday
    const dayOfWeek = new Date(Date.UTC(year, month - 1, day)).getUTCDay();

    let serviceTypeToCreate: ServiceType | null = null;
    if (dayOfWeek === 0) {
      serviceTypeToCreate = 'Sunday Service';
    } else if (dayOfWeek === 3) {
      serviceTypeToCreate = 'Midweek Prayer Service';
    }

    if (serviceTypeToCreate) {
      // Check if a schedule for this serviceType and date ALREADY exists
      const exists = existingSchedules.some(
        (s) => s.serviceType === serviceTypeToCreate && s.serviceDate === dateStr
      );

      if (!exists) {
        newPlaceholders.push({
          id: `placeholder_${serviceTypeToCreate === 'Sunday Service' ? 'sun' : 'wed'}_${dateStr}`,
          serviceType: serviceTypeToCreate,
          serviceDate: dateStr,
          praiseSongs: [],
          worshipSongs: [],
          praiseSongKeys: [],
          worshipSongKeys: [],
          ministryAssignments: [],
          notes: '',
          updatedAt: getManilaNowISO()
        });
      }
    }
  }

  if (newPlaceholders.length === 0) {
    return existingSchedules;
  }

  // Append new placeholders and sort chronologically descending by date
  const combined = [...existingSchedules, ...newPlaceholders];
  combined.sort((a, b) => (b.serviceDate || '').localeCompare(a.serviceDate || ''));
  return combined;
}
