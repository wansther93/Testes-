import React, { useState, useEffect, useMemo } from 'react';
import { useBackLayer } from '../../hooks/useBackNavigation';
import { useSwipeToClose } from '../../hooks/useSwipeToClose';
import { X, Star, Search, AlertTriangle, Send, CheckCircle2, Film } from 'lucide-react';
import { STATUS_CONFIG, type Anime } from '../../types';
import { submitAnimeReview, type CommunityReview } from '../../services/communityService';

interface WriteReviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  userAnimes: Anime[];
  userId: string;
  userDisplayName: string;
  userNick?: string;
  userAvatarUrl?: string;
  onReviewCreated: (review: CommunityReview) => void;
}

interface ReviewAnimeTarget {
  id: string;
  title: string;
  coverUrl?: string | null;
  status?: Anime['status'];
  rating?: number | null;
}

const normalizeText = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

export const WriteReviewModal: React.FC<WriteReviewModalProps> = ({
  isOpen,
  onClose,
  userAnimes,
  userId,
  userDisplayName,
  userNick,
  userAvatarUrl,
  onReviewCreated,
}) => {
  const [selectedAnime, setSelectedAnime] = useState<ReviewAnimeTarget | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [rating, setRating] = useState<number>(10);
  const [content, setContent] = useState('');
  const [hasSpoilers, setHasSpoilers] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successToast, setSuccessToast] = useState(false);

  // Limpa estados ao fechar ou reabrir
  useEffect(() => {
    if (isOpen) {
      setErrorMessage(null);
      setSuccessToast(false);
    } else {
      setSelectedAnime(null);
      setSearchQuery('');
      setContent('');
      setRating(10);
      setHasSpoilers(false);
      setErrorMessage(null);
      setSuccessToast(false);
    }
  }, [isOpen]);

  useBackLayer(isOpen, onClose);

  const { sheetStyle, backdropStyle, dragHandleProps } = useSwipeToClose({
    isOpen,
    onClose,
  });

  // Busca local estrita sobre a lista salva do usuário (sem acento e multi-campo)
  const filteredAnimes = useMemo(() => {
    const query = normalizeText(searchQuery);
    if (!query) return userAnimes;
    return userAnimes.filter((a) => {
      const fields = [a.title, a.originalTitle, a.japaneseTitle, a.franchiseTitle];
      return fields.some((field) => field && normalizeText(field).includes(query));
    });
  }, [userAnimes, searchQuery]);

  if (!isOpen) return null;

  const getStatusLabel = (status?: Anime['status']) => {
    if (!status) return 'Na sua lista';
    return STATUS_CONFIG[status]?.shortLabel || STATUS_CONFIG[status]?.label || 'Na sua lista';
  };

  const handleSelectAnime = (anime: Anime) => {
    setSelectedAnime({
      id: anime.id,
      title: anime.title,
      coverUrl: anime.coverUrl,
      status: anime.status,
      rating: anime.rating,
    });
    setSearchQuery('');
    setErrorMessage(null);
    if (typeof anime.rating === 'number' && anime.rating > 0) {
      setRating(anime.rating);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!selectedAnime) {
      setErrorMessage('Selecione um anime da sua lista para escrever a resenha.');
      return;
    }

    if (!content.trim() || content.trim().length < 5) {
      setErrorMessage('Por favor, escreva uma resenha com pelo menos 5 caracteres.');
      return;
    }

    setIsSubmitting(true);
    try {
      const created = await submitAnimeReview({
        userId: userId || 'wanime_user',
        userDisplayName: userDisplayName || 'Otaku',
        userNick: userNick || undefined,
        userAvatarUrl: userAvatarUrl || undefined,
        animeId: selectedAnime.id,
        animeTitle: selectedAnime.title.trim(),
        animeCoverUrl: selectedAnime.coverUrl || undefined,
        rating: Math.min(10, Math.max(1, Number(rating) || 10)),
        content: content.trim(),
        hasSpoilers,
      });

      setSuccessToast(true);
      onReviewCreated(created);

      setTimeout(() => {
        setIsSubmitting(false);
        onClose();
      }, 500);
    } catch (err: any) {
      console.error('Erro ao postar resenha:', err);
      setErrorMessage(err?.message || 'Não foi possível publicar no momento. Tente novamente em instantes.');
      setIsSubmitting(false);
    }
  };

  const canSubmit = Boolean(selectedAnime) && content.trim().length >= 5 && !isSubmitting;

  return (
    <div
      style={backdropStyle}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/85 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        style={sheetStyle}
        className="w-full sm:max-w-lg bg-[#09090b] border-t sm:border border-white/10 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabeçalho + Alça arrastável para baixo no mobile */}
        <div
          {...dragHandleProps}
          className="shrink-0 touch-none select-none cursor-grab active:cursor-grabbing bg-[#09090b]"
        >
          <div className="flex justify-center pt-2.5 sm:hidden">
            <div className="w-10 h-1 rounded-full bg-white/20" />
          </div>

          <div className="px-5 py-3.5 border-b border-white/[0.06] flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-white tracking-tight">Escrever resenha</h3>
              <p className="text-xs text-neutral-400">Avalie um anime da sua lista</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="p-1.5 rounded-full hover:bg-white/10 text-neutral-400 hover:text-white transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Mensagem de erro inline */}
        {errorMessage && (
          <div className="mx-5 mt-4 px-3.5 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/25 flex items-center gap-2 text-rose-300 text-xs font-medium shrink-0">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Sucesso imediato */}
        {successToast && (
          <div className="mx-5 mt-4 px-3.5 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center gap-2 text-emerald-300 text-xs font-semibold shrink-0">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
            <span>Resenha publicada com sucesso!</span>
          </div>
        )}

        {/* Formulário aberto em linhas finas */}
        <form
          id="write-review-form"
          onSubmit={handleSubmit}
          className="overflow-y-auto flex-1 divide-y divide-white/[0.06]"
        >
          {/* 1. Seleção estrita da lista do usuário */}
          <div className="px-5 py-4 space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                Anime da sua lista
              </label>
              {!selectedAnime && userAnimes.length > 0 && (
                <span className="text-[11px] text-neutral-500 tabular-nums">
                  {filteredAnimes.length} {filteredAnimes.length === 1 ? 'título' : 'títulos'}
                </span>
              )}
            </div>

            {selectedAnime ? (
              <div className="flex items-center justify-between gap-3 py-1">
                <div className="flex items-center gap-3 min-w-0">
                  {selectedAnime.coverUrl ? (
                    <img
                      src={selectedAnime.coverUrl}
                      alt={selectedAnime.title}
                      referrerPolicy="no-referrer"
                      className="w-10 h-14 object-cover rounded-lg shrink-0 bg-neutral-900"
                    />
                  ) : (
                    <div className="w-10 h-14 rounded-lg bg-neutral-900 shrink-0 flex items-center justify-center text-neutral-600">
                      <Film className="w-4 h-4" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <span className="text-sm font-bold text-white block truncate">
                      {selectedAnime.title}
                    </span>
                    <span className="text-xs text-neutral-400 block">
                      {getStatusLabel(selectedAnime.status)}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedAnime(null)}
                  className="text-xs font-semibold text-amber-400 hover:text-amber-300 px-2 py-1 cursor-pointer shrink-0 transition-colors"
                >
                  Trocar
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="relative flex items-center gap-2 border-b border-white/10 focus-within:border-amber-400 pb-2 transition-colors">
                  <Search className="w-4 h-4 text-neutral-500 shrink-0" />
                  <input
                    type="text"
                    placeholder="Buscar na sua lista..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    disabled={userAnimes.length === 0}
                    className="w-full bg-transparent text-white text-sm placeholder:text-neutral-600 focus:outline-none disabled:opacity-50"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Limpar busca"
                      className="text-neutral-500 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {userAnimes.length === 0 ? (
                  <p className="py-5 text-center text-xs text-neutral-500">
                    Sua lista ainda está vazia. Adicione um anime na sua lista para escrever uma resenha.
                  </p>
                ) : filteredAnimes.length === 0 ? (
                  <p className="py-5 text-center text-xs text-neutral-500">
                    Nenhum anime encontrado na sua lista para &ldquo;{searchQuery.trim()}&rdquo;.
                  </p>
                ) : (
                  <div className="max-h-56 overflow-y-auto divide-y divide-white/[0.04] pr-0.5">
                    {filteredAnimes.map((a) => (
                      <button
                        type="button"
                        key={a.id}
                        onClick={() => handleSelectAnime(a)}
                        className="w-full py-2 px-1.5 -mx-1.5 rounded-xl hover:bg-white/[0.05] active:bg-white/[0.08] flex items-center gap-3 text-left transition-colors cursor-pointer"
                      >
                        {a.coverUrl ? (
                          <img
                            src={a.coverUrl}
                            alt={a.title}
                            referrerPolicy="no-referrer"
                            className="w-9 h-12 object-cover rounded-lg shrink-0 bg-neutral-900"
                          />
                        ) : (
                          <div className="w-9 h-12 rounded-lg bg-neutral-900 shrink-0 flex items-center justify-center text-neutral-600">
                            <Film className="w-3.5 h-3.5" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <span className="text-xs sm:text-sm font-semibold text-white block truncate">
                            {a.title}
                          </span>
                          <span className="text-[11px] text-neutral-500 block truncate">
                            {getStatusLabel(a.status)}
                          </span>
                        </div>
                        <span className="text-xs font-semibold shrink-0 tabular-nums flex items-center gap-1 text-amber-400">
                          {typeof a.rating === 'number' && a.rating > 0 ? (
                            <>
                              <Star className="w-3 h-3 fill-amber-400" />
                              {a.rating.toFixed(1)}
                            </>
                          ) : (
                            <span className="text-neutral-600 font-medium text-[11px]">Sem nota</span>
                          )}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 2. Nota */}
          <div className="px-5 py-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                Sua nota (1 a 10)
              </label>
              <span className="text-sm font-black text-amber-400 tabular-nums inline-flex items-center gap-1">
                <Star className="w-3.5 h-3.5 fill-amber-400" />
                {rating.toFixed(1)}
              </span>
            </div>
            <input
              type="range"
              min="1"
              max="10"
              step="0.5"
              value={rating}
              onChange={(e) => setRating(Number(e.target.value))}
              className="w-full accent-amber-400 cursor-pointer"
            />
          </div>

          {/* 3. Texto da Resenha */}
          <div className="px-5 py-4 space-y-2">
            <div className="flex items-center justify-between">
              <label
                htmlFor="write-review-content"
                className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400"
              >
                Sua análise
              </label>
              <span className="text-[11px] text-neutral-500 tabular-nums">
                {content.trim().length < 5 ? 'mín. 5 caracteres' : `${content.length} caract.`}
              </span>
            </div>
            <textarea
              id="write-review-content"
              required
              rows={4}
              placeholder="O que achou da história, animação, trilha sonora e final? Deixe sua análise sincera..."
              value={content}
              onChange={(e) => {
                setContent(e.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
              className="w-full bg-transparent text-white text-sm placeholder:text-neutral-600 focus:outline-none resize-none leading-relaxed"
            />
          </div>

          {/* 4. Alerta de Spoiler */}
          <label className="px-5 py-4 flex items-center justify-between gap-3 cursor-pointer hover:bg-white/[0.02] transition-colors">
            <div className="flex items-start gap-2.5 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <span className="text-xs font-semibold text-white block">Contém spoilers?</span>
                <span className="text-[11px] text-neutral-500 block">
                  Oculta o texto com aviso antes da leitura
                </span>
              </div>
            </div>
            <input
              type="checkbox"
              checked={hasSpoilers}
              onChange={(e) => setHasSpoilers(e.target.checked)}
              className="w-4 h-4 accent-amber-400 cursor-pointer shrink-0"
            />
          </label>
        </form>

        {/* Rodapé fixo */}
        <div className="px-5 py-3.5 border-t border-white/[0.08] bg-[#09090b] flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="h-10 px-4 rounded-xl text-xs font-semibold text-neutral-400 hover:text-white transition-colors cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="submit"
            form="write-review-form"
            disabled={!canSubmit}
            className="h-10 px-5 rounded-xl bg-amber-400 hover:bg-amber-300 text-black font-bold text-xs inline-flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{isSubmitting ? 'Publicando...' : 'Publicar Resenha'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
