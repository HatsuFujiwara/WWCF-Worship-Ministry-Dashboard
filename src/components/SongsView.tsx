import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Song, Schedule, SongCategory, SongFamily, SongRelationshipType, Member } from '../types';
import { SongService } from '../services/songService';
import { SongFamilyService } from '../services/songFamilyService';
import { LineupHistoryService } from '../services/lineupHistoryService';
import { StorageService } from '../services/storage';
import { detectPotentialSongFamilies, PotentialFamilySuggestion, getNormalizedBaseTitle } from '../utils/songFamilyUtils';
import { sanitizeSongLanguage } from '../utils/languageUtils';
import { resolveSongVersionType } from '../utils/versionDetectionUtils';
import { getSongTagClass, getLanguageTagCategory } from '../utils/songTagStyles';
import { getManilaTodayString } from '../utils/dateUtils';
import {
  parseLyricsSlides,
  hasUsableLyrics,
  DEFAULT_MAX_LINES_PER_SLIDE,
  MIN_LINES_PER_SLIDE,
  MAX_LINES_PER_SLIDE
} from '../utils/lyricsParser';
import { CHART_INSTRUMENT_LABELS } from '../utils/chordChartUtils';
import { buildYouTubeTimestampUrl, formatMarkerTimestamp } from '../utils/videoMarkerUtils';
import { useMultiSelect } from '../hooks/useMultiSelect';
import { useSelectionGestures } from '../hooks/useSelectionGestures';
import { SongFormModal } from './SongFormModal';
import { SmartSongImportModal } from './SmartSongImportModal';
import { SongFamilyModal } from './SongFamilyModal';
import { SongFamilySuggestionsModal } from './SongFamilySuggestionsModal';
import { SongFamiliesModal } from './SongFamiliesModal';
import { SongFamiliarityModal } from './SongFamiliarityModal';
import { SameNameSongsModal } from './SameNameSongsModal';
import { GetMetadataModal } from './GetMetadataModal';
import { BulkMetadataReviewModal } from './BulkMetadataReviewModal';
import { ChordChartViewer } from './ChordChartViewer';
import { Modal } from './Modal';
import {
  Music,
  Plus,
  Search,
  HeartHandshake,
  Filter,
  Youtube,
  Trash2,
  Edit2,
  Calendar,
  Sparkles,
  Flame,
  CalendarCheck,
  ExternalLink,
  Layers,
  Clock,
  Mic2,
  ChevronDown,
  ChevronUp,
  Tag,
  X,
  Network,
  Languages,
  ArrowUpDown,
  Folder,
  FolderOpen,
  LayoutGrid,
  FolderTree,
  Unlink,
  Check,
  GitCompare,
  RotateCcw,
  BookOpen,
  FileText,
  Guitar
} from 'lucide-react';

export type SongSortOption =
  | 'name-asc'
  | 'name-desc'
  | 'most-played'
  | 'least-played'
  | 'played-recently'
  | 'played-longest-ago';

interface SongsViewProps {
  songs: Song[];
  schedules: Schedule[];
  members?: Member[];
  onRefreshSongs: () => void;
  onUpdateSchedules: (updatedSchedules: Schedule[]) => void;
  showToast: (msg: string, type?: 'success' | 'danger' | 'info') => void;
}

export const SongsView: React.FC<SongsViewProps> = ({
  songs,
  schedules,
  members = [],
  onRefreshSongs,
  onUpdateSchedules,
  showToast
}) => {
  const [isFamiliarityModalOpen, setIsFamiliarityModalOpen] = useState(false);
  // Filter Memory: Load last-used search, category, language, status, and sort settings
  const savedFilters = useMemo(() => StorageService.getSongsFilterSettings(), []);

  const [searchQuery, setSearchQuery] = useState(savedFilters.searchQuery || '');
  const [categoryFilter, setCategoryFilter] = useState<string>(savedFilters.categoryFilter || 'all');
  const [languageFilter, setLanguageFilter] = useState<string>(savedFilters.languageFilter || 'all');
  const [versionTypeFilter, setVersionTypeFilter] = useState<'all' | 'original' | 'cover'>(
    (savedFilters.versionTypeFilter as 'all' | 'original' | 'cover') || 'all'
  );
  const [sortBy, setSortBy] = useState<SongSortOption>(
    (savedFilters.sortBy as SongSortOption) || 'name-asc'
  );
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);

  // Filter Memory: Persist settings whenever they change
  useEffect(() => {
    StorageService.saveSongsFilterSettings({
      searchQuery,
      categoryFilter,
      languageFilter,
      versionTypeFilter,
      sortBy
    });
  }, [searchQuery, categoryFilter, languageFilter, versionTypeFilter, sortBy]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    categoryFilter !== 'all' ||
    languageFilter !== 'all' ||
    versionTypeFilter !== 'all' ||
    sortBy !== 'name-asc';

  const handleResetFilters = () => {
    setSearchQuery('');
    setCategoryFilter('all');
    setLanguageFilter('all');
    setVersionTypeFilter('all');
    setSortBy('name-asc');
  };

  // Form Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSmartImportOpen, setIsSmartImportOpen] = useState(false);
  const [editingSong, setEditingSong] = useState<Song | null>(null);

  // Song Family state
  const [songFamilies, setSongFamilies] = useState<SongFamily[]>([]);
  const [isFamilyModalOpen, setIsFamilyModalOpen] = useState(false);
  const [familyToEdit, setFamilyToEdit] = useState<SongFamily | null>(null);
  const [isSuggestionsModalOpen, setIsSuggestionsModalOpen] = useState(false);
  const [familySuggestions, setFamilySuggestions] = useState<PotentialFamilySuggestion[]>([]);
  const [isSongFamiliesModalOpen, setIsSongFamiliesModalOpen] = useState(false);
  const [targetExpandedFamilyId, setTargetExpandedFamilyId] = useState<string | null>(null);
  const songFamiliesBtnRef = useRef<HTMLButtonElement>(null);

  // Get Metadata state
  const [metadataSong, setMetadataSong] = useState<Song | null>(null);
  const [isMetadataModalOpen, setIsMetadataModalOpen] = useState(false);
  const [isBulkMetadataModalOpen, setIsBulkMetadataModalOpen] = useState(false);
  const [bulkMetadataInitialIds, setBulkMetadataInitialIds] = useState<string[]>([]);

  // Same-Name Songs Modal state
  const [isSameNameModalOpen, setIsSameNameModalOpen] = useState(false);

  // Lyrics & Chart Preview Modal state
  const [lyricsPreviewSong, setLyricsPreviewSong] = useState<Song | null>(null);
  const [lyricsPreviewLinesPerSlide, setLyricsPreviewLinesPerSlide] = useState<number>(DEFAULT_MAX_LINES_PER_SLIDE);
  const [chartPreviewSong, setChartPreviewSong] = useState<Song | null>(null);

  const parsedLyricsPreviewDoc = useMemo(
    () => parseLyricsSlides(lyricsPreviewSong?.lyrics, { maxLinesPerSlide: lyricsPreviewLinesPerSlide }),
    [lyricsPreviewSong?.lyrics, lyricsPreviewLinesPerSlide]
  );

  const handleOpenSameNameFinder = () => {
    // Fast O(N) scan to verify if any same-name groups exist
    const map = new Map<string, number>();
    for (const s of songs) {
      const k = getNormalizedBaseTitle(s.title).trim().toLowerCase();
      if (k) map.set(k, (map.get(k) || 0) + 1);
    }
    let hasSameName = false;
    for (const count of map.values()) {
      if (count >= 2) {
        hasSameName = true;
        break;
      }
    }

    if (!hasSameName) {
      showToast('No same-name songs found. All song titles in your repertoire are unique.', 'info');
      return;
    }

    setIsSameNameModalOpen(true);
  };

  const loadFamilies = async () => {
    try {
      const families = await SongFamilyService.getSongFamilies();
      setSongFamilies(families);
      const suggestions = detectPotentialSongFamilies(songs, families);
      setFamilySuggestions(suggestions);
    } catch (err) {
      console.error('Failed to load song families:', err);
    }
  };

  useEffect(() => {
    loadFamilies();
  }, [songs]);

  React.useEffect(() => {
    const handleCloseImportModal = () => {
      setIsSmartImportOpen(false);
    };
    window.addEventListener('close-import-playlist-modal', handleCloseImportModal);
    return () => {
      window.removeEventListener('close-import-playlist-modal', handleCloseImportModal);
    };
  }, []);

  // Bulk Delete Modal state
  const [bulkDeleteConfig, setBulkDeleteConfig] = useState<{
    isOpen: boolean;
    targets: Song[];
    affectedSchedulesCount: number;
    songsInUseCount: number;
  }>({
    isOpen: false,
    targets: [],
    affectedSchedulesCount: 0,
    songsInUseCount: 0
  });

  // Bulk Category Change Modal state
  const [bulkCategoryConfig, setBulkCategoryConfig] = useState<{
    isOpen: boolean;
    targets: Song[];
    targetCategory: SongCategory | null;
  }>({
    isOpen: false,
    targets: [],
    targetCategory: null
  });

  // Filter songs
  const filteredSongs = songs.filter((s) => {
    // Category
    if (categoryFilter !== 'all') {
      if (categoryFilter === 'praise' && s.category !== 'praise' && s.category !== 'both') return false;
      if (categoryFilter === 'worship' && s.category !== 'worship' && s.category !== 'both') return false;
    }

    // Language
    if (languageFilter !== 'all' && s.language !== languageFilter) {
      return false;
    }

    // Version Type (Original vs Cover)
    if (versionTypeFilter !== 'all') {
      const ver = resolveSongVersionType(s);
      if (ver !== versionTypeFilter) return false;
    }

    // Search query with robust multi-term matching
    if (searchQuery.trim()) {
      const cleanQ = searchQuery.trim().toLowerCase().replace(/\s+/g, ' ');
      const terms = cleanQ.split(' ');
      const titleLower = s.title.toLowerCase();
      const artistLower = s.artist.toLowerCase();
      const keyLower = (s.key || '').toLowerCase();
      const ccliLower = (s.ccliNumber || '').toLowerCase();
      const notesLower = (s.notes || '').toLowerCase();
      const themesLower = (s.themes || []).map((t) => t.toLowerCase());
      const labelsLower = (s.labels || []).map((l) => l.toLowerCase());

      return terms.every(
        (term) =>
          titleLower.includes(term) ||
          artistLower.includes(term) ||
          keyLower.includes(term) ||
          ccliLower.includes(term) ||
          notesLower.includes(term) ||
          themesLower.some((t) => t.includes(term)) ||
          labelsLower.some((l) => l.includes(term))
      );
    }

    return true;
  });

  // Memoized effective usage statistics map per song (computed once in O(N) rather than O(N^2 log N) inside sort comparator)
  const effectiveStatsMap = useMemo(() => {
    const map = new Map<string, { timesUsed: number; lastUsedDate: string | null }>();

    // Fast family lookup by member version ID
    const familyBySongId = new Map<string, typeof songFamilies[0]>();
    songFamilies.forEach((f) => {
      f.versionIds.forEach((vid) => familyBySongId.set(vid, f));
    });

    // Group songs by family ID
    const songsByFamilyId = new Map<string, Song[]>();
    songs.forEach((s) => {
      const family = s.songFamilyId
        ? songFamilies.find((f) => f.id === s.songFamilyId)
        : familyBySongId.get(s.id);

      if (family) {
        let group = songsByFamilyId.get(family.id);
        if (!group) {
          group = [];
          songsByFamilyId.set(family.id, group);
        }
        group.push(s);
      }
    });

    // Precompute aggregate stats for each family
    const familyStats = new Map<string, { timesUsed: number; lastUsedDate: string | null }>();
    songsByFamilyId.forEach((memberSongs, famId) => {
      const timesUsed = memberSongs.reduce((sum, m) => sum + (m.timesUsed || 0), 0);
      const dates = memberSongs
        .map((m) => m.lastUsedDate)
        .filter((d): d is string => Boolean(d && d.trim()));
      dates.sort().reverse();
      const lastUsedDate = dates.length > 0 ? dates[0] : null;
      familyStats.set(famId, { timesUsed, lastUsedDate });
    });

    // Assign stats to each song with O(1) map insertion
    songs.forEach((s) => {
      const family = s.songFamilyId
        ? songFamilies.find((f) => f.id === s.songFamilyId)
        : familyBySongId.get(s.id);

      if (family && familyStats.has(family.id)) {
        map.set(s.id, familyStats.get(family.id)!);
      } else {
        map.set(s.id, {
          timesUsed: s.timesUsed || 0,
          lastUsedDate: s.lastUsedDate && s.lastUsedDate.trim() ? s.lastUsedDate : null
        });
      }
    });

    return map;
  }, [songs, songFamilies]);

  // Helper to compute effective usage count and last-used date with Song Family aggregation
  const getSongEffectiveStats = (s: Song) => {
    return effectiveStatsMap.get(s.id) || {
      timesUsed: s.timesUsed || 0,
      lastUsedDate: s.lastUsedDate && s.lastUsedDate.trim() ? s.lastUsedDate : null
    };
  };

  // Sort filtered songs based on active sort option
  const sortedSongs = [...filteredSongs].sort((a, b) => {
    const titleA = a.title.toLowerCase();
    const titleB = b.title.toLowerCase();

    if (sortBy === 'name-asc') {
      return titleA.localeCompare(titleB);
    }

    if (sortBy === 'name-desc') {
      return titleB.localeCompare(titleA);
    }

    const statsA = getSongEffectiveStats(a);
    const statsB = getSongEffectiveStats(b);

    if (sortBy === 'most-played') {
      if (statsA.timesUsed !== statsB.timesUsed) {
        return statsB.timesUsed - statsA.timesUsed; // Highest count first
      }
      return titleA.localeCompare(titleB);
    }

    if (sortBy === 'least-played') {
      if (statsA.timesUsed !== statsB.timesUsed) {
        return statsA.timesUsed - statsB.timesUsed; // Lowest count first (0s first)
      }
      return titleA.localeCompare(titleB);
    }

    if (sortBy === 'played-recently') {
      const hasDateA = Boolean(statsA.lastUsedDate && statsA.timesUsed > 0);
      const hasDateB = Boolean(statsB.lastUsedDate && statsB.timesUsed > 0);

      // Never-played songs appear at the bottom
      if (hasDateA && !hasDateB) return -1;
      if (!hasDateA && hasDateB) return 1;
      if (!hasDateA && !hasDateB) return titleA.localeCompare(titleB);

      // Both have dates - most recent first (descending)
      const dateA = statsA.lastUsedDate!;
      const dateB = statsB.lastUsedDate!;
      if (dateA !== dateB) {
        return dateB.localeCompare(dateA);
      }
      return titleA.localeCompare(titleB);
    }

    if (sortBy === 'played-longest-ago') {
      const hasDateA = Boolean(statsA.lastUsedDate && statsA.timesUsed > 0);
      const hasDateB = Boolean(statsB.lastUsedDate && statsB.timesUsed > 0);

      // Never-played songs appear FIRST because they have no previous usage
      if (!hasDateA && hasDateB) return -1;
      if (hasDateA && !hasDateB) return 1;
      if (!hasDateA && !hasDateB) return titleA.localeCompare(titleB);

      // Both have dates - longest ago first (ascending)
      const dateA = statsA.lastUsedDate!;
      const dateB = statsB.lastUsedDate!;
      if (dateA !== dateB) {
        return dateA.localeCompare(dateB);
      }
      return titleA.localeCompare(titleB);
    }

    return titleA.localeCompare(titleB);
  });

  // Multi-select hook (reconciles deleted IDs against authoritative songs list)
  const {
    selectedIds,
    selectedCount,
    toggleSelect,
    toggleSelectAll,
    clearSelection,
    isSelected,
    isAllSelected,
    isSomeSelected
  } = useMultiSelect(sortedSongs, { masterItems: songs });

  const isSelectionMode = selectedCount > 0;

  const isAnySongModalOpen =
    isModalOpen ||
    isSmartImportOpen ||
    isFamilyModalOpen ||
    isSuggestionsModalOpen ||
    isSongFamiliesModalOpen ||
    isFamiliarityModalOpen ||
    isMetadataModalOpen ||
    isBulkMetadataModalOpen ||
    isSameNameModalOpen ||
    bulkDeleteConfig.isOpen ||
    bulkCategoryConfig.isOpen ||
    Boolean(lyricsPreviewSong) ||
    Boolean(chartPreviewSong);

  const { getItemGestureProps } = useSelectionGestures({
    onToggle: toggleSelect,
    disabled: isAnySongModalOpen
  });

  const handleRequestDelete = (targets: Song[]) => {
    if (targets.length === 0) return;

    const targetIds = new Set(targets.map((s) => s.id));
    const targetTitles = new Set(targets.map((s) => s.title.trim().toLowerCase()));

    const scheduleUsesTarget = (sch: Schedule, targetId?: string, targetTitleLower?: string) => {
      const praiseIds = sch.praiseSongIds || [];
      const worshipIds = sch.worshipSongIds || [];
      const praiseTitles = sch.praiseSongs || [];
      const worshipTitles = sch.worshipSongs || [];

      const checkList = (titles: string[], ids: (string | undefined)[]) => {
        const len = Math.max(titles.length, ids.length);
        for (let i = 0; i < len; i++) {
          const slotId = (ids[i] || '').trim();
          const slotTitle = (titles[i] || '').trim().toLowerCase();
          if (slotId) {
            if (targetId ? slotId === targetId : targetIds.has(slotId)) return true;
          } else if (slotTitle) {
            if (targetTitleLower ? slotTitle === targetTitleLower : targetTitles.has(slotTitle)) return true;
          }
        }
        return false;
      };

      return checkList(praiseTitles, praiseIds) || checkList(worshipTitles, worshipIds);
    };

    const affectedSchedules = schedules.filter((sch) => scheduleUsesTarget(sch));
    const songsInUse = targets.filter((s) => {
      const titleLower = s.title.trim().toLowerCase();
      return schedules.some((sch) => scheduleUsesTarget(sch, s.id, titleLower));
    });

    setBulkDeleteConfig({
      isOpen: true,
      targets,
      affectedSchedulesCount: affectedSchedules.length,
      songsInUseCount: songsInUse.length
    });
  };

  const executeDelete = async () => {
    const { targets } = bulkDeleteConfig;
    if (targets.length === 0) return;

    try {
      const targetIds = targets.map((s) => s.id);
      const clonedTargets = [...targets];
      await SongService.deleteSongsBulk(targetIds);

      LineupHistoryService.pushAppAction({
        description:
          clonedTargets.length === 1
            ? `Deleted song "${clonedTargets[0].title}"`
            : `Deleted ${clonedTargets.length} songs`,
        undo: async () => {
          const current = await SongService.getSongs();
          const restored = [...current, ...clonedTargets];
          await SongService.saveSongsList(restored);
          onRefreshSongs();
        },
        redo: async () => {
          await SongService.deleteSongsBulk(targetIds);
          onRefreshSongs();
        }
      });

      showToast(
        targets.length === 1
          ? `Deleted "${targets[0].title}" from Song Database. Saved line-ups remain unchanged.`
          : `Deleted ${targets.length} selected songs from Song Database. Saved line-ups remain unchanged.`,
        'success'
      );

      clearSelection();
      setBulkDeleteConfig({ isOpen: false, targets: [], affectedSchedulesCount: 0, songsInUseCount: 0 });
      onRefreshSongs();
    } catch (err) {
      console.error('Failed to delete songs:', err);
      showToast('Failed to delete selected songs', 'danger');
    }
  };

  const handleRequestBulkCategoryChange = (targetCategory: SongCategory) => {
    const selectedSongs = songs.filter((s) => selectedIds.has(s.id));
    if (selectedSongs.length === 0) return;

    setBulkCategoryConfig({
      isOpen: true,
      targets: selectedSongs,
      targetCategory
    });
  };

  const executeBulkCategoryChange = async () => {
    const { targets, targetCategory } = bulkCategoryConfig;
    if (targets.length === 0 || !targetCategory) return;

    try {
      const targetIds = targets.map((s) => s.id);
      const prevCategories = new Map(targets.map((s) => [s.id, s.category]));
      await SongService.bulkUpdateCategory(targetIds, targetCategory);

      LineupHistoryService.pushAppAction({
        description: `Updated category to "${targetCategory}" for ${targets.length} song${targets.length > 1 ? 's' : ''}`,
        undo: async () => {
          const current = await SongService.getSongs();
          for (const s of current) {
            if (prevCategories.has(s.id)) {
              s.category = prevCategories.get(s.id)!;
            }
          }
          await SongService.saveSongsList(current);
          onRefreshSongs();
        },
        redo: async () => {
          await SongService.bulkUpdateCategory(targetIds, targetCategory);
          onRefreshSongs();
        }
      });

      showToast(
        `${targets.length} song${targets.length > 1 ? 's' : ''} were updated successfully.`,
        'success'
      );

      clearSelection();
      setBulkCategoryConfig({ isOpen: false, targets: [], targetCategory: null });
      onRefreshSongs();
    } catch (err) {
      console.error('Failed to update song categories:', err);
      showToast('Failed to update song categories', 'danger');
    }
  };

  const handleBulkLanguageChange = async (targetLanguage: 'English' | 'Tagalog' | 'Multi-lingual') => {
    const selectedSongs = songs.filter((s) => selectedIds.has(s.id));
    if (selectedSongs.length === 0) return;

    try {
      const targetIds = selectedSongs.map((s) => s.id);
      const prevLanguages = new Map(selectedSongs.map((s) => [s.id, s.language]));
      await SongService.bulkUpdateLanguage(targetIds, targetLanguage);

      LineupHistoryService.pushAppAction({
        description: `Updated language to "${targetLanguage}" for ${selectedSongs.length} song${selectedSongs.length > 1 ? 's' : ''}`,
        undo: async () => {
          const current = await SongService.getSongs();
          for (const s of current) {
            if (prevLanguages.has(s.id)) {
              s.language = prevLanguages.get(s.id)!;
            }
          }
          await SongService.saveSongsList(current);
          onRefreshSongs();
        },
        redo: async () => {
          await SongService.bulkUpdateLanguage(targetIds, targetLanguage);
          onRefreshSongs();
        }
      });

      showToast(
        selectedSongs.length === 1
          ? `Set "${selectedSongs[0].title}" language to ${targetLanguage}.`
          : `Set ${selectedSongs.length} selected songs to ${targetLanguage}.`,
        'success'
      );

      clearSelection();
      onRefreshSongs();
    } catch (err) {
      console.error('Failed to update song languages:', err);
      showToast('Failed to update song languages', 'danger');
    }
  };

  const handleBulkVersionTypeChange = async (targetVersionType: 'original' | 'cover') => {
    const selectedSongs = songs.filter((s) => selectedIds.has(s.id));
    if (selectedSongs.length === 0) return;

    try {
      const targetIds = selectedSongs.map((s) => s.id);
      const prevVersions = new Map(selectedSongs.map((s) => [s.id, s.versionType]));
      await SongService.bulkUpdateVersionType(targetIds, targetVersionType);

      LineupHistoryService.pushAppAction({
        description: `Updated status to "${targetVersionType.toUpperCase()}" for ${selectedSongs.length} song${selectedSongs.length > 1 ? 's' : ''}`,
        undo: async () => {
          const current = await SongService.getSongs();
          for (const s of current) {
            if (prevVersions.has(s.id)) {
              s.versionType = prevVersions.get(s.id)!;
            }
          }
          await SongService.saveSongsList(current);
          onRefreshSongs();
        },
        redo: async () => {
          await SongService.bulkUpdateVersionType(targetIds, targetVersionType);
          onRefreshSongs();
        }
      });

      showToast(
        selectedSongs.length === 1
          ? `Set "${selectedSongs[0].title}" to ${targetVersionType.toUpperCase()}.`
          : `Set ${selectedSongs.length} selected songs to ${targetVersionType.toUpperCase()}.`,
        'success'
      );

      clearSelection();
      onRefreshSongs();
    } catch (err) {
      console.error('Failed to update song version types:', err);
      showToast('Failed to update song status', 'danger');
    }
  };

  const currentYM = getManilaTodayString().substring(0, 7);

  // Stats
  const praiseCount = songs.filter((s) => s.category === 'praise' || s.category === 'both').length;
  const worshipCount = songs.filter((s) => s.category === 'worship' || s.category === 'both').length;

  return (
    <div data-tour="songs-view" className="space-y-6">
      
      {/* View Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 sm:p-6 rounded-2xl wwcf-surface-hero shadow-xs">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-2.5">
            <Music className="w-5 h-5 text-[#1b75bc] dark:text-[#54b0e2]" />
            <span>Song Database &amp; Worship Library</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Manage church repertoire, keys, CCLI numbers, YouTube recordings, and historical set usage
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            ref={songFamiliesBtnRef}
            data-tour="song-families-btn"
            onClick={() => {
              setTargetExpandedFamilyId(null);
              setIsSongFamiliesModalOpen(true);
            }}
            className="btn-tactile inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white/85 dark:bg-white/5 hover:bg-slate-100 dark:hover:bg-white/10 border border-slate-200/80 dark:border-white/10 rounded-xl transition-all cursor-pointer"
            title="Manage multi-version song relationships & families"
          >
            <Layers className="w-4 h-4 text-[#1b75bc] dark:text-[#54b0e2]" />
            <span>Song Families ({songFamilies.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setIsFamiliarityModalOpen(true)}
            className="btn-tactile inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white/85 dark:bg-white/5 hover:bg-slate-100 dark:hover:bg-white/10 border border-slate-200/80 dark:border-white/10 rounded-xl transition-all cursor-pointer"
            title="Manage and inspect team song familiarity and mastery"
          >
            <HeartHandshake className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>Team Familiarity</span>
          </button>

          <button
            type="button"
            data-tour="find-same-name-btn"
            data-tts-label="Find Same-Name Songs in database"
            onClick={handleOpenSameNameFinder}
            className="btn-tactile inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white/85 dark:bg-white/5 hover:bg-slate-100 dark:hover:bg-white/10 border border-slate-200/80 dark:border-white/10 rounded-xl transition-all cursor-pointer"
            title="Scan and review songs that share identical or normalized titles"
          >
            <GitCompare className="w-4 h-4 text-[#1b75bc] dark:text-[#54b0e2]" />
            <span>Find Same-Name Songs</span>
          </button>

          <button
            type="button"
            data-tts-label="Review Song Metadata"
            onClick={() => {
              setBulkMetadataInitialIds([]);
              setIsBulkMetadataModalOpen(true);
            }}
            className="btn-tactile inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white/85 dark:bg-white/5 hover:bg-slate-100 dark:hover:bg-white/10 border border-slate-200/80 dark:border-white/10 rounded-xl transition-all cursor-pointer shadow-xs"
            title="Scan and correct songs with missing artist, combined title/artist, or video clutter using MusicBrainz & Deezer"
          >
            <Sparkles className="w-4 h-4 text-[#1b75bc] dark:text-[#54b0e2]" />
            <span>Review Song Metadata</span>
          </button>

          <button
            onClick={() => setIsSmartImportOpen(true)}
            data-tour="import-playlist-btn"
            className="btn-tactile inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-white/90 dark:bg-white/5 hover:bg-slate-100 dark:hover:bg-white/10 border border-slate-200/90 dark:border-white/15 rounded-xl transition-all shadow-xs cursor-pointer"
          >
            <Youtube className="w-4 h-4 text-rose-600 dark:text-rose-400" />
            <span>Import Song / Playlist</span>
          </button>

          <button
            onClick={() => {
              setEditingSong(null);
              setIsModalOpen(true);
            }}
            data-tour="add-song-btn"
            className="btn-tactile inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-white bg-[#1b75bc] hover:bg-[#165d97] rounded-xl shadow-xs transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add New Song</span>
          </button>
        </div>
      </div>
      {/* Stats Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-4 rounded-xl wwcf-glass-card shadow-xs">
          <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
            Total Songs
          </p>
          <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1">
            {songs.length}
          </p>
        </div>

        <div className="p-4 rounded-xl wwcf-glass-card shadow-xs">
          <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
            Praise Songs
          </p>
          <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums mt-1">
            {praiseCount}
          </p>
        </div>

        <div className="p-4 rounded-xl wwcf-glass-card shadow-xs">
          <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
            Worship Songs
          </p>
          <p className="text-2xl font-bold text-[#1b75bc] dark:text-[#54b0e2] tabular-nums mt-1">
            {worshipCount}
          </p>
        </div>

        <div className="p-4 rounded-xl wwcf-glass-card shadow-xs">
          <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
            Used This Month
          </p>
          <p className="text-2xl font-bold text-amber-600 dark:text-amber-400 tabular-nums mt-1">
            {songs.filter((s) => SongService.getMonthlyUsageCount(s.title, schedules, undefined, songs, undefined, s.id) > 0).length}
          </p>
        </div>
      </div>

      {/* Search & Filter Toolbar - Structured 2-Tier Layout */}
      <div className="space-y-2.5 p-4 rounded-2xl wwcf-glass-card shadow-xs">
        {/* Tier 1: Search Bar & Match Count */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-3 w-4 h-4 text-slate-400" />
            <input
              type="text"
              data-tour="song-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by song title, artist, key, CCLI, theme..."
              className="w-full pl-10 pr-9 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#11161e] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:ring-2 focus:ring-[#1b75bc]/25 focus:border-[#1b75bc] outline-none transition-all"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-3 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5 rounded-full cursor-pointer"
                title="Clear search"
                aria-label="Clear search query"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400 shrink-0 px-1">
            <span className="tabular-nums">
              Showing <strong className="text-slate-800 dark:text-slate-200">{sortedSongs.length}</strong> of {songs.length} songs
            </span>
          </div>
        </div>

        {/* Tier 2: Filter Controls, Dropdowns & Reset */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-white/5">
          {/* Category Segmented Control */}
          <div className="inline-flex rounded-xl p-1 bg-slate-100 dark:bg-black/60 border border-slate-200/60 dark:border-white/10 text-xs font-bold shrink-0">
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer min-h-[34px] flex items-center gap-1.5 ${
                categoryFilter === 'all'
                  ? 'bg-[#1b75bc] text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <span>All</span>
              <span className="text-[11px] opacity-75 font-mono">({songs.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setCategoryFilter('praise')}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer min-h-[34px] flex items-center gap-1.5 ${
                categoryFilter === 'praise'
                  ? 'bg-amber-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <span>Praise</span>
              <span className="text-[11px] opacity-75 font-mono">({praiseCount})</span>
            </button>
            <button
              type="button"
              onClick={() => setCategoryFilter('worship')}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer min-h-[34px] flex items-center gap-1.5 ${
                categoryFilter === 'worship'
                  ? 'bg-[#1b75bc] text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <span>Worship</span>
              <span className="text-[11px] opacity-75 font-mono">({worshipCount})</span>
            </button>
          </div>

          {/* Language Filter */}
          <select
            value={languageFilter}
            onChange={(e) => setLanguageFilter(e.target.value)}
            aria-label="Filter songs by language"
            className="px-3 py-1.5 text-xs font-semibold rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#11161e] text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-[#1b75bc]/25 focus:border-[#1b75bc] outline-none min-h-[40px] cursor-pointer"
          >
            <option value="all">All Languages</option>
            <option value="English">English</option>
            <option value="Tagalog">Tagalog</option>
            <option value="Multi-lingual">Multi-lingual</option>
          </select>

          {/* Status Filter (Original / Cover) */}
          <select
            value={versionTypeFilter}
            onChange={(e) => setVersionTypeFilter(e.target.value as 'all' | 'original' | 'cover')}
            aria-label="Filter songs by version status"
            className="px-3 py-1.5 text-xs font-semibold rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#11161e] text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-[#1b75bc]/25 focus:border-[#1b75bc] outline-none min-h-[40px] cursor-pointer"
          >
            <option value="all">All Statuses</option>
            <option value="original">Originals Only</option>
            <option value="cover">Covers Only</option>
          </select>

          {/* Sort By Dropdown */}
          <div className="relative">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SongSortOption)}
              aria-label="Sort songs"
              className="pl-8 pr-8 py-1.5 text-xs font-semibold rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#11161e] text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-[#1b75bc]/25 focus:border-[#1b75bc] outline-none min-h-[40px] cursor-pointer appearance-none hover:border-slate-300 dark:hover:border-white/20 transition-colors"
            >
              <option value="name-asc">Name (A → Z)</option>
              <option value="name-desc">Name (Z → A)</option>
              <option value="most-played">Most Played</option>
              <option value="least-played">Least Played</option>
              <option value="played-recently">Played Recently</option>
              <option value="played-longest-ago">Played Longest Ago</option>
            </select>
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute left-2.5 top-3" />
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute right-2.5 top-3" />
          </div>

          {/* Clear Filters Reset Button */}
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              title="Reset all search, category, language, and status filters"
              aria-label="Clear all song filters"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/80 hover:bg-rose-100 dark:hover:bg-rose-900/60 border border-rose-200 dark:border-rose-900/60 rounded-xl transition-all cursor-pointer min-h-[40px] shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Clear Filters</span>
            </button>
          )}
        </div>
      </div>

      {/* Live region announcing selection changes cleanly */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {isSelectionMode
          ? `${selectedCount} song${selectedCount === 1 ? '' : 's'} selected.`
          : ''}
      </div>

      {/* Contextual Bulk Actions & Selection Bar — completely hidden when 0 songs are selected */}
      {isSelectionMode && (
        <div
          data-tour="song-bulk-actions"
          className="sticky top-[73px] sm:top-[77px] z-20 flex flex-wrap items-center justify-between gap-3 p-3 rounded-2xl wwcf-toolbar-sticky wwcf-selection-toolbar shadow-sm"
        >
          <div className="flex items-center gap-3">
            <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isAllSelected}
                ref={(el) => {
                  if (el) el.indeterminate = isSomeSelected;
                }}
                onChange={() => toggleSelectAll(sortedSongs)}
                className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-[#1b75bc] focus:ring-[#1b75bc] cursor-pointer"
              />
              <span>Select All ({sortedSongs.length})</span>
            </label>

            <span className="px-2.5 py-1 rounded-full text-xs font-bold tabular-nums bg-[#f0f7fc] dark:bg-[#0f2b44] text-[#1b75bc] dark:text-[#54b0e2] border border-[#1b75bc]/25">
              {selectedCount} selected
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selectedCount === 1 && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const singleSong = songs.find((s) => selectedIds.has(s.id));
                    if (singleSong) {
                      setEditingSong(singleSong);
                      setIsModalOpen(true);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 bg-white dark:bg-white/5 hover:bg-slate-100 dark:hover:bg-white/10 border border-slate-200 dark:border-white/15 rounded-lg transition-colors cursor-pointer shadow-xs"
                  title="Edit Song"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                  <span>Edit</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const singleSong = songs.find((s) => selectedIds.has(s.id));
                    if (singleSong) {
                      setMetadataSong(singleSong);
                      setIsMetadataModalOpen(true);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#1b75bc] dark:text-[#54b0e2] bg-[#f0f7fc] dark:bg-[#0f2b44] hover:bg-[#1b75bc]/15 border border-[#1b75bc]/25 rounded-lg transition-colors cursor-pointer shadow-xs"
                  title="Get Metadata from YouTube, Spotify, Apple Music, LRCLIB"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#1b75bc] dark:text-[#54b0e2]" />
                  <span>Get Metadata</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => {
                setBulkMetadataInitialIds(Array.from(selectedIds));
                setIsBulkMetadataModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#1b75bc] dark:text-[#54b0e2] bg-[#1b75bc]/10 hover:bg-[#1b75bc]/20 border border-[#1b75bc]/30 rounded-lg transition-colors cursor-pointer shadow-xs"
              title="Detect & review metadata for selected songs using MusicBrainz & Deezer"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#1b75bc] dark:text-[#54b0e2]" />
              <span>Review Metadata ({selectedCount})</span>
            </button>

            <button
              type="button"
              onClick={() => handleRequestBulkCategoryChange('praise')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/80 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800 rounded-lg transition-colors cursor-pointer shadow-xs"
            >
              <Flame className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Set Selected to Praise</span>
            </button>

            <button
              type="button"
              onClick={() => handleRequestBulkCategoryChange('worship')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#1b75bc] dark:text-[#54b0e2] bg-[#f0f7fc] dark:bg-[#0f2b44] hover:bg-[#1b75bc]/15 border border-[#1b75bc]/25 rounded-lg transition-colors cursor-pointer shadow-xs"
            >
              <Tag className="w-3.5 h-3.5 text-[#1b75bc] dark:text-[#54b0e2]" />
              <span>Set Selected to Worship</span>
            </button>

            <button
              type="button"
              onClick={() => handleBulkLanguageChange('English')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/80 hover:bg-sky-100 dark:hover:bg-sky-900/60 border border-sky-200 dark:border-sky-800 rounded-lg transition-colors cursor-pointer shadow-xs"
              title="Set selected song(s) language to English"
            >
              <Languages className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              <span>Set Selected to English</span>
            </button>

            <button
              type="button"
              onClick={() => handleBulkLanguageChange('Tagalog')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/80 hover:bg-amber-100 dark:hover:bg-amber-900/60 border border-amber-200 dark:border-amber-800 rounded-lg transition-colors cursor-pointer shadow-xs"
              title="Set selected song(s) language to Tagalog"
            >
              <Languages className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              <span>Set Selected to Tagalog</span>
            </button>

            <button
              type="button"
              onClick={() => handleBulkLanguageChange('Multi-lingual')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/80 hover:bg-purple-100 dark:hover:bg-purple-900/60 border border-purple-200 dark:border-purple-800 rounded-lg transition-colors cursor-pointer shadow-xs"
              title="Set selected song(s) language to Multi-lingual"
            >
              <Languages className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
              <span>Set Selected to Multi-lingual</span>
            </button>

            <button
              type="button"
              onClick={() => handleBulkVersionTypeChange('original')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/80 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800 rounded-lg transition-colors cursor-pointer shadow-xs"
              title="Set selected song(s) status to ORIGINAL"
            >
              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Set Selected to Original</span>
            </button>

            <button
              type="button"
              onClick={() => handleBulkVersionTypeChange('cover')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/80 hover:bg-purple-100 dark:hover:bg-purple-900/60 border border-purple-200 dark:border-purple-800 rounded-lg transition-colors cursor-pointer shadow-xs"
              title="Set selected song(s) status to COVER"
            >
              <Music className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
              <span>Set Selected to Cover</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setFamilyToEdit(null);
                setIsFamilyModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#1b75bc] dark:text-[#54b0e2] bg-[#f0f7fc] dark:bg-[#0f2b44] hover:bg-[#1b75bc]/15 border border-[#1b75bc]/25 rounded-lg transition-colors cursor-pointer shadow-xs"
              title="Create Song Family from selected songs"
            >
              <Layers className="w-3.5 h-3.5 text-[#1b75bc] dark:text-[#54b0e2]" />
              <span>Create Song Family</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const selectedSongs = songs.filter((s) => selectedIds.has(s.id));
                handleRequestDelete(selectedSongs);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/80 hover:bg-rose-100 dark:hover:bg-rose-900/60 border border-rose-200 dark:border-rose-800 rounded-lg transition-colors cursor-pointer shadow-xs"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete Selected ({selectedCount})</span>
            </button>

            <button
              type="button"
              onClick={clearSelection}
              className="text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 underline cursor-pointer ml-1 px-1.5 py-1"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Song Cards List */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {songs.length === 0 ? (
          <div className="col-span-full p-12 text-center wwcf-glass-card rounded-2xl space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-[#f0f7fc] dark:bg-[#0f2b44] text-[#1b75bc] dark:text-[#54b0e2] border border-[#1b75bc]/20 flex items-center justify-center mx-auto">
              <Music className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-bold text-slate-800 dark:text-slate-100">
                No songs found
              </h3>
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Your Song Database is currently empty.
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Click &ldquo;Add Song&rdquo; or import a YouTube/YouTube Music playlist to get started.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                onClick={() => {
                  setEditingSong(null);
                  setIsModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#1b75bc] hover:bg-[#165d97] rounded-xl cursor-pointer shadow-xs transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>Add Song</span>
              </button>
              <button
                onClick={() => setIsSmartImportOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-white/5 hover:bg-slate-100 dark:hover:bg-white/10 border border-slate-200 dark:border-white/15 rounded-xl cursor-pointer shadow-xs transition-colors"
              >
                <Youtube className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                <span>Import Song / Playlist</span>
              </button>
            </div>
          </div>
        ) : sortedSongs.length === 0 ? (
          <div className="col-span-full p-12 text-center wwcf-glass-card rounded-2xl space-y-3">
            <Music className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
            <p className="text-sm font-semibold text-slate-600 dark:text-slate-400">
              No songs found matching your search.
            </p>
          </div>
        ) : (
          sortedSongs.map((song, idx) => {
            const timesUsedThisMonth = SongService.getMonthlyUsageCount(song.title, schedules, undefined, songs, undefined, song.id);
            const effectiveStats = SongFamilyService.getEffectiveUsageStats(song, songs);
            const isExpanded = expandedHistoryId === song.id;
            const selected = isSelected(song.id);

            return (
              <div
                key={song.id}
                {...getItemGestureProps(song.id, idx)}
                className={`p-4 rounded-2xl wwcf-glass-card transition-all flex flex-col justify-between space-y-3 card-hover-polish ${
                  selected
                    ? 'border-[#1b75bc] dark:border-[#54b0e2] ring-1 ring-[#1b75bc]/35 dark:ring-[#54b0e2]/40 bg-[#f0f7fc]/70 dark:bg-[#0f2b44]/60 shadow-xs'
                    : 'shadow-xs hover:border-slate-300 dark:hover:border-white/20'
                }`}
              >
                {/* Top Row: Conditional Selection Checkbox + Thumbnail + Details */}
                <div className="flex items-start">
                  {/* Accessible checkbox: visually hidden & zero-gap at 0 selected, reveals on focus or selection mode */}
                  <div
                    className={
                      isSelectionMode
                        ? 'shrink-0 mt-1 mr-3 flex items-center'
                        : 'sr-only focus-within:not-sr-only focus-within:shrink-0 focus-within:mt-1 focus-within:mr-3 focus-within:flex focus-within:items-center'
                    }
                  >
                    <input
                      type="checkbox"
                      checked={selected}
                      aria-label={`Select song ${song.title}`}
                      onChange={(e) => toggleSelect(song.id, idx, e)}
                      className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-[#1b75bc] focus:ring-2 focus:ring-[#1b75bc] cursor-pointer"
                    />
                  </div>

                  <div className="flex items-start gap-3 flex-1 min-w-0">
                    {song.thumbnailUrl ? (
                      <div className="relative group shrink-0">
                        <img
                          src={song.thumbnailUrl}
                          alt={song.title}
                          className="w-20 h-14 object-cover rounded-xl border border-slate-200 dark:border-white/10"
                        />
                        {song.youtubeUrl && (
                          <a
                            href={song.youtubeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="absolute inset-0 bg-slate-900/40 rounded-xl flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                          >
                            <Youtube className="w-6 h-6 text-white" />
                          </a>
                        )}
                      </div>
                    ) : (
                      <div className="w-20 h-14 rounded-xl bg-[#f0f7fc] dark:bg-[#0f2b44] text-[#1b75bc] dark:text-[#54b0e2] flex items-center justify-center font-bold text-xs shrink-0 border border-[#1b75bc]/20">
                        {song.key || 'SONG'}
                      </div>
                    )}

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100 truncate">
                              {song.title}
                            </h3>
                            {selected && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide bg-[#1b75bc]/15 dark:bg-[#54b0e2]/20 text-[#1b75bc] dark:text-[#54b0e2] border border-[#1b75bc]/30 shrink-0">
                                <Check className="w-2.5 h-2.5" aria-hidden="true" />
                                <span>Selected</span>
                              </span>
                            )}
                          </div>
                          <p className="text-xs sm:text-sm font-semibold text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {song.artist || 'Unknown Artist'}
                          </p>
                        </div>
                        
                        {/* Dedicated Compact YouTube Access Button */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (song.youtubeUrl && song.youtubeUrl.trim()) {
                              window.open(song.youtubeUrl.trim(), '_blank', 'noopener,noreferrer');
                            } else {
                              showToast('No YouTube link available for this song.', 'info');
                            }
                          }}
                          className={`p-1.5 rounded-lg border transition-all cursor-pointer flex items-center justify-center shrink-0 min-h-[36px] min-w-[36px] ${
                            song.youtubeUrl && song.youtubeUrl.trim()
                              ? 'bg-red-50 dark:bg-red-950/40 border-red-200/80 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900/60 shadow-2xs hover:scale-105'
                              : 'bg-slate-100/80 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700'
                          }`}
                          title={
                            song.youtubeUrl && song.youtubeUrl.trim()
                              ? 'Open on YouTube / YouTube Music'
                              : 'No YouTube link available for this song'
                          }
                        >
                          <Youtube className="w-4 h-4" />
                        </button>
                      </div>

                      {/* Metadata Pill Tags with Distinct Color Families */}
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        {/* 1. Version Tag: Original (Green) vs Cover (Purple) */}
                        {resolveSongVersionType(song) === 'cover' ? (
                          <span className={getSongTagClass('cover')}>
                            <span className="w-1.5 h-1.5 rounded-full bg-purple-500" />
                            <span>COVER</span>
                          </span>
                        ) : (
                          <span className={getSongTagClass('original')}>
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                            <span>ORIGINAL</span>
                          </span>
                        )}

                        {/* 2. Category Tag: Praise (Warm Yellow/Orange) vs Worship (Blue) */}
                        {song.category === 'praise' ? (
                          <span className={getSongTagClass('praise')}>
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                            <span>PRAISE</span>
                          </span>
                        ) : song.category === 'worship' ? (
                          <span className={getSongTagClass('worship')}>
                            <span className="w-1.5 h-1.5 rounded-full bg-sky-500" />
                            <span>WORSHIP</span>
                          </span>
                        ) : (
                          <span className="flex items-center gap-1">
                            <span className={getSongTagClass('praise')}>PRAISE</span>
                            <span className={getSongTagClass('worship')}>WORSHIP</span>
                          </span>
                        )}

                        {/* 3. Original Key */}
                        <span className={getSongTagClass('key')}>
                          Key: {song.originalKey || song.key || '—'}
                        </span>

                        {/* 4. BPM Tag */}
                        {song.bpm && (
                          <span className={getSongTagClass('bpm')}>
                            {song.bpm} BPM
                          </span>
                        )}

                        {/* 5. Language Tag: English (Cyan), Tagalog (Rose/Pink), Multi-lingual (Violet) */}
                        <span className={getSongTagClass(getLanguageTagCategory(song.language))}>
                          {song.language || 'English'}
                        </span>
                      </div>

                      {/* Theme Tags */}
                      {((song.themes && song.themes.length > 0) || (song.labels && song.labels.length > 0)) && (
                        <div className="flex flex-wrap gap-1 pt-1">
                          {(song.themes || song.labels || []).map((themeTag) => (
                            <span
                              key={themeTag}
                              className={getSongTagClass('theme')}
                            >
                              <Tag className="w-3 h-3 opacity-75 shrink-0" aria-hidden="true" />
                              <span>{themeTag}</span>
                            </span>
                          ))}
                        </div>
                      )}

                      {/* Song Family Indicator (Teal Family) */}
                      {song.songFamilyId && (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const fam = songFamilies.find((f) => f.id === song.songFamilyId);
                              if (fam) {
                                setTargetExpandedFamilyId(fam.id);
                                setIsSongFamiliesModalOpen(true);
                              }
                            }}
                            className={`${getSongTagClass('family')} hover:opacity-90 transition-opacity cursor-pointer`}
                            title="Click to view & manage Song Family in floating panel"
                          >
                            <Layers className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                            <span>Family: {songFamilies.find((f) => f.id === song.songFamilyId)?.name || 'Linked Family'}</span>
                            {song.relationshipType && (
                              <span className="text-xs px-1.5 py-0.5 rounded bg-teal-200/60 dark:bg-teal-900/60 font-semibold uppercase">
                                {song.relationshipType.replace('_', ' ')}
                              </span>
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Bottom Row: Stats, Lyrics Status & Service History Drawer */}
                <div className="pt-2 border-t border-slate-100 dark:border-white/5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <div className="flex flex-wrap items-center gap-2">
                    {timesUsedThisMonth > 0 ? (
                      <span className={getSongTagClass('used_this_month', 'rounded-full')}>
                        <CalendarCheck className="w-3 h-3 text-yellow-600 dark:text-yellow-400" />
                        <span>Used {timesUsedThisMonth}x this month</span>
                      </span>
                    ) : effectiveStats.timesUsed === 0 ? (
                      <span className={getSongTagClass('newly_added', 'rounded-full')}>
                        <Sparkles className="w-3 h-3 text-lime-600 dark:text-lime-400" />
                        <span>New (Unused)</span>
                      </span>
                    ) : (
                      <span className={getSongTagClass('recently_played', 'rounded-full')}>
                        <span>Last used: {effectiveStats.lastUsedDate || song.lastUsedDate}</span>
                      </span>
                    )}

                    {hasUsableLyrics(song.lyrics) ? (
                      <button
                        type="button"
                        onClick={() => setLyricsPreviewSong(song)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg font-semibold text-[#1b75bc] dark:text-[#54b0e2] bg-[#1b75bc]/10 hover:bg-[#1b75bc]/20 border border-[#1b75bc]/20 transition-colors cursor-pointer"
                        title="Preview structured lyrics slides"
                      >
                        <BookOpen className="w-3.5 h-3.5 shrink-0" />
                        <span>View Lyrics</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingSong(song);
                          setIsModalOpen(true);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
                        title="Add lyrics for presentation and rehearsal"
                      >
                        <FileText className="w-3.5 h-3.5 shrink-0" />
                        <span>No Lyrics · Add</span>
                      </button>
                    )}

                    {song.instrumentCharts && song.instrumentCharts.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setChartPreviewSong(song)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:border-[#1b75bc] hover:text-[#1b75bc] dark:hover:text-[#54b0e2] border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
                        title={`Open chord & cue charts (${song.instrumentCharts.map((c) => CHART_INSTRUMENT_LABELS[c.instrument]).join(', ')})`}
                      >
                        <Guitar className="w-3.5 h-3.5 shrink-0 text-[#1b75bc] dark:text-[#54b0e2]" />
                        <span>Charts ({song.instrumentCharts.length})</span>
                      </button>
                    )}
                  </div>

                  <button
                    onClick={() => setExpandedHistoryId(isExpanded ? null : song.id)}
                    className="inline-flex items-center gap-1 font-bold text-[#1b75bc] dark:text-[#54b0e2] hover:underline cursor-pointer min-h-[32px]"
                  >
                    <span>Used {effectiveStats.timesUsed}x{effectiveStats.isFamilyMember ? ' (Family)' : ''}</span>
                    {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </button>
                </div>

                {/* Service History Expandable Drawer */}
                {isExpanded && (
                  <div className="mt-2 p-3 rounded-xl bg-slate-50 dark:bg-black/60 border border-slate-200/80 dark:border-white/10 text-xs space-y-1.5 animate-in fade-in duration-150">
                    <p className="font-bold text-slate-800 dark:text-slate-200">
                      Service Usage History
                    </p>
                    {song.serviceHistory && song.serviceHistory.length > 0 ? (
                      <ul className="space-y-1 text-slate-600 dark:text-slate-400 max-h-32 overflow-y-auto pr-1">
                        {song.serviceHistory.map((h, idx) => (
                          <li key={idx} className="flex items-center justify-between text-xs py-1 border-b border-slate-200/50 dark:border-white/5 last:border-0">
                            <span>{h.serviceType}</span>
                            <span className="font-medium text-slate-500 tabular-nums">{h.date}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-slate-400 italic">No previous schedule history recorded.</p>
                    )}
                  </div>
                )}

              </div>
            );
          })
        )}
      </div>

      {/* Song Form Modal */}
      <SongFormModal
        isOpen={isModalOpen}
        songToEdit={editingSong}
        onClose={() => {
          setIsModalOpen(false);
          setEditingSong(null);
        }}
        onSave={() => {
          onRefreshSongs();
        }}
        onDeleteSong={(song) => {
          handleRequestDelete([song]);
        }}
        onViewExistingSong={(song) => {
          setEditingSong(song);
          setIsModalOpen(true);
        }}
        showToast={showToast}
      />

      {/* Bulk & Single Delete Confirmation Modal */}
      <Modal
        id="songs-bulk-delete-modal"
        isOpen={bulkDeleteConfig.isOpen}
        title={
          bulkDeleteConfig.targets.length === 1
            ? 'Delete this song from the Song Database?'
            : `Delete ${bulkDeleteConfig.targets.length} Selected Songs?`
        }
        message={
          bulkDeleteConfig.affectedSchedulesCount > 0
            ? `${
                bulkDeleteConfig.targets.length === 1
                  ? 'This song appears'
                  : `${bulkDeleteConfig.songsInUseCount} of these songs appear`
              } in ${bulkDeleteConfig.affectedSchedulesCount} saved line-up${
                bulkDeleteConfig.affectedSchedulesCount > 1 ? 's' : ''
              }. Historical saved line-ups using ${
                bulkDeleteConfig.targets.length === 1 ? 'this song' : 'these songs'
              } will remain unchanged.`
            : 'Historical saved line-ups will remain unchanged.'
        }
        confirmLabel="Delete"
        cancelLabel="Cancel"
        isDanger={true}
        onConfirm={executeDelete}
        onClose={() =>
          setBulkDeleteConfig({ isOpen: false, targets: [], affectedSchedulesCount: 0, songsInUseCount: 0 })
        }
      />

      {/* Bulk Category Change Confirmation Modal */}
      {bulkCategoryConfig.isOpen && bulkCategoryConfig.targetCategory && (
        <Modal
          id="songs-bulk-category-modal"
          isOpen={bulkCategoryConfig.isOpen}
          title={
            bulkCategoryConfig.targets.length === 1
              ? `Change category of 1 song to ${bulkCategoryConfig.targetCategory === 'praise' ? 'Praise' : 'Worship'}?`
              : `Change category of ${bulkCategoryConfig.targets.length} selected songs to ${
                  bulkCategoryConfig.targetCategory === 'praise' ? 'Praise' : 'Worship'
                }?`
          }
          message={`Change the category of ${bulkCategoryConfig.targets.length} selected song${
            bulkCategoryConfig.targets.length > 1 ? 's' : ''
          } to ${bulkCategoryConfig.targetCategory === 'praise' ? 'Praise' : 'Worship'}?`}
          confirmLabel="Confirm"
          cancelLabel="Cancel"
          onConfirm={executeBulkCategoryChange}
          onClose={() => setBulkCategoryConfig({ isOpen: false, targets: [], targetCategory: null })}
        />
      )}

      {/* Unified Smart Song / Playlist Import Modal */}
      <SmartSongImportModal
        isOpen={isSmartImportOpen}
        onClose={() => setIsSmartImportOpen(false)}
        initialCategory="praise"
        onSongImportComplete={() => {
          onRefreshSongs();
          loadFamilies();
        }}
        onPlaylistImportComplete={() => {
          onRefreshSongs();
          loadFamilies();
        }}
        showToast={showToast}
      />

      {/* Song Family Manager Modal */}
      <SongFamilyModal
        isOpen={isFamilyModalOpen}
        familyToEdit={familyToEdit}
        initialSongs={familyToEdit ? undefined : songs.filter((s) => selectedIds.has(s.id))}
        allSongs={songs}
        allFamilies={songFamilies}
        onClose={() => {
          setIsFamilyModalOpen(false);
          setFamilyToEdit(null);
        }}
        onSaved={() => {
          loadFamilies();
          onRefreshSongs();
        }}
        showToast={showToast}
      />

      {/* Song Family Discovery Suggestions Modal */}
      <SongFamilySuggestionsModal
        isOpen={isSuggestionsModalOpen}
        suggestions={familySuggestions}
        onClose={() => setIsSuggestionsModalOpen(false)}
        onApplied={() => {
          loadFamilies();
          onRefreshSongs();
        }}
        showToast={showToast}
      />

      {/* Get Metadata Modal */}
      <GetMetadataModal
        isOpen={isMetadataModalOpen}
        song={metadataSong}
        onClose={() => {
          setIsMetadataModalOpen(false);
          setMetadataSong(null);
        }}
        onMetadataApplied={() => {
          onRefreshSongs();
          loadFamilies();
        }}
        showToast={showToast}
      />

      {/* Bulk Song Metadata Review & Correction Modal */}
      <BulkMetadataReviewModal
        isOpen={isBulkMetadataModalOpen}
        onClose={() => {
          setIsBulkMetadataModalOpen(false);
          setBulkMetadataInitialIds([]);
        }}
        songs={songs}
        onSongsUpdated={() => {
          onRefreshSongs();
          loadFamilies();
        }}
        showToast={showToast}
        initialSelectedSongIds={bulkMetadataInitialIds}
      />

      {/* Song Families Floating Modal Panel */}
      <SongFamiliesModal
        isOpen={isSongFamiliesModalOpen}
        onClose={() => {
          setIsSongFamiliesModalOpen(false);
          setTargetExpandedFamilyId(null);
        }}
        families={songFamilies}
        allSongs={songs}
        schedules={schedules}
        onCreateFamily={() => {
          setFamilyToEdit(null);
          setIsFamilyModalOpen(true);
        }}
        onEditFamily={(family) => {
          setFamilyToEdit(family);
          setIsFamilyModalOpen(true);
        }}
        onRefreshFamilies={loadFamilies}
        onRefreshSongs={onRefreshSongs}
        onEditSong={(song) => {
          setEditingSong(song);
          setIsModalOpen(true);
        }}
        onDetectFamilies={() => setIsSuggestionsModalOpen(true)}
        suggestionsCount={familySuggestions.length}
        showToast={showToast}
        initialExpandedFamilyId={targetExpandedFamilyId}
        triggerButtonRef={songFamiliesBtnRef}
      />

      {/* Same-Name Songs Floating Review Modal */}
      <SameNameSongsModal
        isOpen={isSameNameModalOpen}
        onClose={() => setIsSameNameModalOpen(false)}
        songs={songs}
        songFamilies={songFamilies}
        onSongsUpdated={() => {
          onRefreshSongs();
          loadFamilies();
        }}
        showToast={showToast}
      />

      {/* Song Familiarity Matrix Modal */}
      <SongFamiliarityModal
        isOpen={isFamiliarityModalOpen}
        onClose={() => setIsFamiliarityModalOpen(false)}
        songs={songs}
        members={members}
        showToast={showToast}
      />

      {/* Lyrics Preview Modal */}
      <Modal
        id="songs-lyrics-preview-modal"
        isOpen={Boolean(lyricsPreviewSong)}
        title={lyricsPreviewSong ? `Lyrics: ${lyricsPreviewSong.title}` : 'Lyrics Preview'}
        maxWidth="max-w-2xl"
        onClose={() => setLyricsPreviewSong(null)}
      >
        {lyricsPreviewSong && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="text-xs text-slate-600 dark:text-slate-300">
                <span className="font-semibold text-slate-900 dark:text-slate-100">{lyricsPreviewSong.artist || 'Unknown Artist'}</span>
                {(lyricsPreviewSong.originalKey || lyricsPreviewSong.key) && (
                  <span> · Original Key: {lyricsPreviewSong.originalKey || lyricsPreviewSong.key}</span>
                )}
                <span className="tabular-nums">
                  {' '}· {parsedLyricsPreviewDoc.slideCount} {parsedLyricsPreviewDoc.slideCount === 1 ? 'slide' : 'slides'}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <label htmlFor="songs-preview-lines-per-slide" className="text-xs text-slate-500 dark:text-slate-400">
                  Lines / slide
                </label>
                <select
                  id="songs-preview-lines-per-slide"
                  value={lyricsPreviewLinesPerSlide}
                  onChange={(e) => setLyricsPreviewLinesPerSlide(Number(e.target.value))}
                  className="px-2.5 py-1 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 outline-none"
                >
                  {Array.from(
                    { length: MAX_LINES_PER_SLIDE - MIN_LINES_PER_SLIDE + 1 },
                    (_, i) => MIN_LINES_PER_SLIDE + i
                  ).map((n) => (
                    <option key={n} value={n}>
                      {n} lines
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {!parsedLyricsPreviewDoc.hasLyrics ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No displayable lyrics lines found for this song.
              </div>
            ) : (
              <div className="space-y-4 max-h-[55vh] overflow-y-auto pr-1">
                {parsedLyricsPreviewDoc.groups.map((group) => (
                  <div key={group.id} className="space-y-2">
                    <div className="text-xs font-bold text-[#1b75bc] dark:text-[#54b0e2]">
                      {group.group}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {group.slides.map((slide) => (
                        <div
                          key={slide.id}
                          className="p-3 rounded-xl bg-black text-white border border-slate-800 space-y-1.5"
                        >
                          <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                            Slide {slide.globalIndex + 1} · {group.group}
                          </div>
                          <div className="text-sm whitespace-pre-line leading-relaxed font-medium">
                            {slide.text}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              {lyricsPreviewSong.instrumentCharts && lyricsPreviewSong.instrumentCharts.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const target = lyricsPreviewSong;
                    setLyricsPreviewSong(null);
                    setChartPreviewSong(target);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-[#1b75bc] dark:text-[#54b0e2] bg-[#1b75bc]/10 hover:bg-[#1b75bc]/20 border border-[#1b75bc]/25 rounded-xl transition-colors cursor-pointer mr-auto"
                >
                  <Guitar className="w-3.5 h-3.5" />
                  <span>Open Charts ({lyricsPreviewSong.instrumentCharts.length})</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setLyricsPreviewSong(null)}
                className="px-4 py-2 min-h-[40px] text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition-colors cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = lyricsPreviewSong;
                  setLyricsPreviewSong(null);
                  setEditingSong(target);
                  setIsModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-bold text-white bg-[#1b75bc] hover:bg-[#165d97] rounded-xl transition-colors cursor-pointer"
              >
                <Edit2 className="w-3.5 h-3.5" />
                <span>Edit Lyrics</span>
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Interactive Chord & Cue Chart Viewer Modal (HX-01 / HX-02) */}
      <Modal
        id="songs-chart-preview-modal"
        isOpen={Boolean(chartPreviewSong)}
        title={chartPreviewSong ? `Chord & Cue Charts: ${chartPreviewSong.title}` : 'Chord Charts'}
        maxWidth="max-w-3xl"
        onClose={() => setChartPreviewSong(null)}
      >
        {chartPreviewSong && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
              <div>
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {chartPreviewSong.artist || 'Unknown Artist'}
                </span>
                {(chartPreviewSong.originalKey || chartPreviewSong.key) && (
                  <span> · Original Key: {chartPreviewSong.originalKey || chartPreviewSong.key}</span>
                )}
                {chartPreviewSong.bpm && <span> · {chartPreviewSong.bpm} BPM</span>}
                {chartPreviewSong.timeSignature && <span> · {chartPreviewSong.timeSignature}</span>}
              </div>
            </div>

            <ChordChartViewer
              songTitle={chartPreviewSong.title}
              charts={chartPreviewSong.instrumentCharts || []}
              baseKey={chartPreviewSong.originalKey || chartPreviewSong.key}
              initialCapo={chartPreviewSong.capo}
              maxHeightClass="max-h-[52vh]"
            />

            {chartPreviewSong.videoMarkers && chartPreviewSong.videoMarkers.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs pt-1">
                <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 font-semibold mr-1">
                  <Youtube className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
                  <span>Video Cues:</span>
                </span>
                {chartPreviewSong.videoMarkers.map((marker) => {
                  const jumpUrl = buildYouTubeTimestampUrl(
                    chartPreviewSong.youtubeUrl,
                    chartPreviewSong.youtubeId,
                    marker.timeSeconds
                  );
                  return jumpUrl ? (
                    <a
                      key={marker.id}
                      href={jumpUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 hover:border-[#1b75bc] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 transition-colors"
                    >
                      <span className="font-mono font-bold text-[#1b75bc] dark:text-[#54b0e2] tabular-nums">
                        {formatMarkerTimestamp(marker.timeSeconds)}
                      </span>
                      <span>{marker.label}</span>
                    </a>
                  ) : (
                    <span
                      key={marker.id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                    >
                      <span className="font-mono font-bold text-[#1b75bc] dark:text-[#54b0e2] tabular-nums">
                        {formatMarkerTimestamp(marker.timeSeconds)}
                      </span>
                      <span>{marker.label}</span>
                    </span>
                  );
                })}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              {hasUsableLyrics(chartPreviewSong.lyrics) && (
                <button
                  type="button"
                  onClick={() => {
                    const target = chartPreviewSong;
                    setChartPreviewSong(null);
                    setLyricsPreviewSong(target);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-[#1b75bc] dark:text-[#54b0e2] bg-[#1b75bc]/10 hover:bg-[#1b75bc]/20 border border-[#1b75bc]/25 rounded-xl transition-colors cursor-pointer mr-auto"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>View Lyrics</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setChartPreviewSong(null)}
                className="px-4 py-2 min-h-[40px] text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition-colors cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = chartPreviewSong;
                  setChartPreviewSong(null);
                  setEditingSong(target);
                  setIsModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-bold text-white bg-[#1b75bc] hover:bg-[#165d97] rounded-xl transition-colors cursor-pointer"
              >
                <Edit2 className="w-3.5 h-3.5" />
                <span>Edit Charts</span>
              </button>
            </div>
          </div>
        )}
      </Modal>

    </div>
  );
};

