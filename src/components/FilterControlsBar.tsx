import React, { useState, useRef, useEffect } from 'react';
import { 
  Search, 
  X, 
  LayoutList, 
  LayoutGrid, 
  SlidersHorizontal,
  Camera
} from 'lucide-react';
import { useBackLayer } from '../hooks/useBackNavigation';
import type { FilterStatus } from './StatusTabs';

interface FilterControlsBarProps {
  // Search
  searchQuery: string;
  onSearchChange: (query: string) => void;

  // View Mode
  viewMode: 'detailed' | 'grid';
  onViewModeChange: (mode: 'detailed' | 'grid') => void;

  // Status
  currentFilter: FilterStatus;
  onSelectFilter: (filter: FilterStatus) => void;
  statusCounts: Record<FilterStatus, number>;

  // Open Full Filters Modal
  onOpenFiltersModal: () => void;
  activeFilterCount: number;

  // Open Image Search Modal
  onOpenImageSearch?: () => void;

  // Active Individual Filters for Micro-Chips
  selectedGenre?: string | null;
  onClearGenre?: () => void;
  selectedStudio?: string | null;
  onClearStudio?: () => void;
  selectedFormat?: string | null;
  onClearFormat?: () => void;
  selectedYear?: number | null;
  onClearYear?: () => void;
  minRating?: number | null;
  onClearRating?: () => void;
  onResetAllFilters?: () => void;
  totalFilteredCount: number;
}

export const FilterControlsBar: React.FC<FilterControlsBarProps> = ({
  searchQuery,
  onSearchChange,
  viewMode,
  onViewModeChange,
  currentFilter,
  onSelectFilter,
  statusCounts,
  onOpenFiltersModal,
  activeFilterCount,
  onOpenImageSearch,
  selectedGenre,
  onClearGenre,
  selectedStudio,
  onClearStudio,
  selectedFormat,
  onClearFormat,
  selectedYear,
  onClearYear,
  minRating,
  onClearRating,
  onResetAllFilters,
  totalFilteredCount,
}) => {
  const [isSearchExpanded, setIsSearchExpanded] = useState(false);
  const expandedInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isSearchExpanded && expandedInputRef.current) {
      const el = expandedInputRef.current;
      el.focus();
      const len = el.value.length;
      try {
        el.setSelectionRange(len, len);
      } catch {
        // ignore selection errors
      }
    }
  }, [isSearchExpanded]);

  useBackLayer(isSearchExpanded, () => {
    setIsSearchExpanded(false);
    expandedInputRef.current?.blur();
  });

  const isStatusFiltered = currentFilter !== 'all';
  const hasExtraFilters = Boolean(
    isStatusFiltered ||
    selectedGenre ||
    selectedStudio ||
    selectedFormat ||
    selectedYear !== null ||
    minRating !== null
  );

  return (
    <div className="w-full space-y-2 select-none">
      {/* Linha única de Busca, Ache por Imagem, Filtros e Modo de Exibição (altura fixa, sem quebrar layout) */}
      <div className="flex items-center gap-1.5 sm:gap-2">
        {/* Sub-grupo com overlay temporário de busca sem empurrar controles */}
        <div className="relative flex-1 min-w-0 flex items-center gap-1.5 sm:gap-2">
          {/* 1. Busca por Nome / Estúdio (sempre visível e clicável) */}
          <div
            className="relative flex-1 min-w-[74px] h-9 sm:h-10 cursor-text"
            onClick={() => setIsSearchExpanded(true)}
          >
            <Search className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-400 absolute left-2.5 sm:left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onFocus={() => setIsSearchExpanded(true)}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Buscar..."
              aria-label="Buscar animes"
              className={`w-full h-full bg-[#0a0a0f] hover:bg-[#101017] border border-white/15 rounded-xl pl-8 sm:pl-9 ${
                searchQuery ? 'pr-6' : 'pr-2'
              } text-xs sm:text-sm text-white placeholder-slate-500 focus:outline-none transition-colors shadow-md`}
            />
            {searchQuery && !isSearchExpanded && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSearchChange('');
                }}
                aria-label="Limpar busca"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white p-0.5 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* 2. Botão explícito "Ache por imagem" (mesmo visual e altura da barra) */}
          {onOpenImageSearch && (
            <button
              type="button"
              id="btn-list-image-search"
              onClick={onOpenImageSearch}
              title="Descobrir anime a partir de uma imagem ou cena"
              className="h-9 sm:h-10 flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 rounded-xl bg-[#0a0a0f] hover:bg-white/10 border border-white/15 hover:border-amber-400/40 text-slate-200 hover:text-white text-[10.5px] sm:text-xs font-bold transition-all cursor-pointer shrink-0 shadow-md whitespace-nowrap active:scale-95"
            >
              <Camera className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>Ache por imagem</span>
            </button>
          )}

          {/* 3. Botão "Filtros" compacto */}
          <button
            type="button"
            onClick={onOpenFiltersModal}
            title="Abrir filtros de status, gêneros, ordenação e estúdios"
            className={`h-9 sm:h-10 flex items-center gap-1 px-2 sm:px-2.5 rounded-xl border text-[10.5px] sm:text-xs font-bold transition-all cursor-pointer shrink-0 shadow-md whitespace-nowrap active:scale-95 ${
              activeFilterCount > 0
                ? 'bg-indigo-600/30 border-indigo-500/70 text-indigo-200 shadow-indigo-500/20'
                : 'bg-[#0a0a0f] hover:bg-white/10 border-white/15 hover:border-white/25 text-slate-200'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
            <span>Filtros</span>
            {activeFilterCount > 0 && (
              <span className="text-[9.5px] font-black px-1.5 py-0.5 rounded-full bg-indigo-500 text-white leading-none tabular-nums">
                {activeFilterCount}
              </span>
            )}
          </button>

          {/* Overlay temporário de busca expandida (sobrepõe sem empurrar nenhum botão) */}
          {isSearchExpanded && (
            <div className="absolute inset-0 z-20 flex items-center">
              <div className="relative w-full h-9 sm:h-10">
                <Search className="w-4 h-4 text-amber-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={expandedInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  onBlur={() => setIsSearchExpanded(false)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape' || e.key === 'Enter') {
                      e.currentTarget.blur();
                      setIsSearchExpanded(false);
                    }
                  }}
                  placeholder="Buscar por título, nome japonês ou estúdio..."
                  aria-label="Buscar animes expandido"
                  className="w-full h-full bg-[#101018] border border-amber-400/60 rounded-xl pl-9 pr-14 text-xs sm:text-sm text-white placeholder-slate-400 focus:outline-none shadow-2xl shadow-black/90"
                />
                <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
                  {searchQuery && (
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => onSearchChange('')}
                      aria-label="Limpar busca"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      expandedInputRef.current?.blur();
                      setIsSearchExpanded(false);
                    }}
                    className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] font-bold text-slate-200 transition-colors cursor-pointer"
                  >
                    OK
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* 4. Alternador de Modo de Exibição (Grade vs Lista) */}
        <div className="h-9 sm:h-10 flex items-center p-0.5 rounded-xl bg-[#0a0a0f] border border-white/15 shrink-0 shadow-md">
          <button
            type="button"
            onClick={() => onViewModeChange('grid')}
            title="Grade de Animes"
            className={`h-full px-1.5 sm:px-2 rounded-lg transition-all cursor-pointer flex items-center justify-center ${
              viewMode === 'grid'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </button>
          <button
            type="button"
            onClick={() => onViewModeChange('detailed')}
            title="Lista de Animes"
            className={`h-full px-1.5 sm:px-2 rounded-lg transition-all cursor-pointer flex items-center justify-center ${
              viewMode === 'detailed'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <LayoutList className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </button>
        </div>
      </div>

      {/* Micro-Chips de Filtros Ativos */}
      {hasExtraFilters && (
        <div className="flex items-center gap-1.5 flex-wrap px-1">
          <span className="text-[10px] text-slate-400 font-medium">Filtros:</span>

          {isStatusFiltered && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10px] font-semibold">
              <span>Status: {STATUS_ITEMS_MAP[currentFilter] || currentFilter}</span>
              <button type="button" onClick={() => onSelectFilter('all')} className="hover:text-white cursor-pointer">
                <X className="w-2.5 h-2.5" />
              </button>
            </span>
          )}

          {selectedGenre && onClearGenre && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 text-[10px] font-semibold">
              <span>{selectedGenre}</span>
              <button type="button" onClick={onClearGenre} className="hover:text-white cursor-pointer">
                <X className="w-2.5 h-2.5" />
              </button>
            </span>
          )}

          {selectedStudio && onClearStudio && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-purple-500/15 border border-purple-500/30 text-purple-300 text-[10px] font-semibold">
              <span>{selectedStudio}</span>
              <button type="button" onClick={onClearStudio} className="hover:text-white cursor-pointer">
                <X className="w-2.5 h-2.5" />
              </button>
            </span>
          )}

          {selectedFormat && onClearFormat && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 text-[10px] font-semibold">
              <span>{selectedFormat}</span>
              <button type="button" onClick={onClearFormat} className="hover:text-white cursor-pointer">
                <X className="w-2.5 h-2.5" />
              </button>
            </span>
          )}

          {selectedYear !== null && selectedYear !== undefined && onClearYear && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[10px] font-semibold">
              <span>Ano: {selectedYear}</span>
              <button type="button" onClick={onClearYear} className="hover:text-white cursor-pointer">
                <X className="w-2.5 h-2.5" />
              </button>
            </span>
          )}

          {minRating !== null && minRating !== undefined && onClearRating && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-yellow-500/15 border border-yellow-500/30 text-yellow-300 text-[10px] font-semibold">
              <span>★ {minRating}+</span>
              <button type="button" onClick={onClearRating} className="hover:text-white cursor-pointer">
                <X className="w-2.5 h-2.5" />
              </button>
            </span>
          )}

          {onResetAllFilters && (
            <button
              type="button"
              onClick={onResetAllFilters}
              className="text-[10px] text-slate-400 hover:text-rose-400 underline cursor-pointer ml-1"
            >
              Limpar tudo
            </button>
          )}
        </div>
      )}
    </div>
  );
};

const STATUS_ITEMS_MAP: Record<FilterStatus, string> = {
  all: 'Todos',
  watching: 'Assistindo',
  waiting_new_episodes: 'Esperando eps',
  plan_to_watch: 'Quero assistir',
  completed: 'Terminado',
  paused: 'Pausado',
  dropped: 'Abandonado',
  cancelled: 'Cancelado',
};
