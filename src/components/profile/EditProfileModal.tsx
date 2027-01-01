import React, { useState, useMemo } from 'react';
import { useBackLayer } from '../../hooks/useBackNavigation';
import { useSwipeToClose } from '../../hooks/useSwipeToClose';
import {
  X,
  Camera,
  Image as ImageIcon,
  User,
  AtSign,
  Crown,
  Check,
  Lock,
  Trash2,
  AlertTriangle,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import type { UserProfile } from '../../services/profileService';
import { isDeveloperEmail, normalizeUsername } from '../../services/profileService';
import type { Anime } from '../../types';
import { getUserUnlockedTitles } from '../../services/titleService';
import { auth } from '../../lib/firebase';
import { ImageCropModal, type ImageCropMode } from './ImageCropModal';
import { AvatarFrameOverlay } from './AvatarFrameOverlay';
import { resolveAvatarFrame } from './avatarFrames';

interface EditProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  profile: UserProfile | null;
  userAnimes: Anime[];
  onSave: (updated: Partial<UserProfile>) => Promise<void>;
  onDeleteAccount?: () => Promise<void>;
}

export const EditProfileModal: React.FC<EditProfileModalProps> = ({
  isOpen,
  onClose,
  profile,
  userAnimes,
  onSave,
  onDeleteAccount,
}) => {
  const [displayName, setDisplayName] = useState(profile?.publicUsername || '');
  const [customAvatarUrl, setCustomAvatarUrl] = useState(profile?.customAvatarUrl || '');
  const [customBannerUrl, setCustomBannerUrl] = useState(profile?.customBannerUrl || '');
  const [bio, setBio] = useState(profile?.publicBio || '');
  const [selectedTitle, setSelectedTitle] = useState(profile?.honoraryTitle || '');
  const [isTitleAccordionOpen, setIsTitleAccordionOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [cropState, setCropState] = useState<{ mode: ImageCropMode; src: string } | null>(null);

  const equippedFrame = useMemo(
    () => resolveAvatarFrame(profile?.equippedFrameId),
    [profile?.equippedFrameId]
  );

  // Sincroniza campos quando o modal é aberto ou o perfil é carregado
  React.useEffect(() => {
    if (isOpen) {
      setDisplayName(profile?.publicUsername || '');
      setCustomAvatarUrl(profile?.customAvatarUrl || '');
      setCustomBannerUrl(profile?.customBannerUrl || '');
      setBio(profile?.publicBio || '');
      setSelectedTitle(profile?.honoraryTitle || '');
      setErrorMessage(null);
      setIsTitleAccordionOpen(false);
      setShowDeleteConfirm(false);
      setCropState(null);
    }
  }, [isOpen, profile]);

  // Verificação de Desenvolvedor / Administrador exclusivo do e-mail oficial autenticado
  const isDeveloper = useMemo(() => {
    return isDeveloperEmail(auth.currentUser?.email) && auth.currentUser?.emailVerified === true;
  }, [isOpen, profile?.userId]);

  // Estado do cooldown de 30 dias para troca de @nick (ignorado para admin verificado)
  const { isNickCooldownActive, nextNickChangeDate } = useMemo(() => {
    if (isDeveloper || !profile?.usernameLastChangedAt) {
      return { isNickCooldownActive: false, nextNickChangeDate: null };
    }
    const lastChanged = new Date(profile.usernameLastChangedAt).getTime();
    if (!Number.isFinite(lastChanged)) {
      return { isNickCooldownActive: false, nextNickChangeDate: null };
    }
    const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
    const nextDate = new Date(lastChanged + thirtyDaysMs);
    const active = Date.now() < nextDate.getTime();
    return { isNickCooldownActive: active, nextNickChangeDate: active ? nextDate : null };
  }, [isDeveloper, profile?.usernameLastChangedAt]);

  // Lista de títulos desbloqueados com base no progresso real de animes
  const { unlockedTitles, lockedTitles } = React.useMemo(() => {
    return getUserUnlockedTitles(userAnimes);
  }, [userAnimes]);

  useBackLayer(isOpen, onClose);
  useBackLayer(isOpen && showDeleteConfirm, () => setShowDeleteConfirm(false));

  const { sheetStyle, backdropStyle, dragHandleProps } = useSwipeToClose({
    isOpen,
    onClose,
  });

  if (!isOpen) return null;

  // Lê a imagem original e abre o enquadrador interativo antes de comprimir/aplicar
  const openImageCropper = (file: File, mode: ImageCropMode) => {
    if (!file.type.startsWith('image/')) {
      setErrorMessage('Por favor, selecione um arquivo de imagem válido (PNG, JPG ou WebP).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (result) {
        setErrorMessage(null);
        setCropState({ mode, src: result });
      }
    };
    reader.onerror = () => {
      setErrorMessage('Não foi possível abrir o arquivo selecionado.');
    };
    reader.readAsDataURL(file);
  };

  const handleAvatarFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) openImageCropper(file, 'avatar');
  };

  const handleBannerFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) openImageCropper(file, 'banner');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const cleanedNick = displayName.trim();
    const originalNick = (profile?.publicUsername || '').trim();
    const nickActuallyChanged =
      normalizeUsername(cleanedNick) !== normalizeUsername(originalNick);

    if (!isDeveloper && isNickCooldownActive && nickActuallyChanged) {
      const dateStr = nextNickChangeDate?.toLocaleDateString('pt-BR') || '';
      setErrorMessage(
        `O Nick só pode ser alterado uma vez a cada 30 dias. Próxima alteração liberada em: ${dateStr}.`
      );
      return;
    }

    setIsSaving(true);
    try {
      const payload: Partial<UserProfile> = {
        customAvatarUrl: customAvatarUrl.trim(),
        customBannerUrl: customBannerUrl.trim(),
        publicBio: bio.trim(),
        honoraryTitle: selectedTitle.trim() || undefined,
        isPublicList: true,
      };
      // Só envia publicUsername se o usuário realmente alterou o nick
      // (evita disparar cooldown ao salvar apenas foto, capa, título ou bio)
      if (nickActuallyChanged && !isNickCooldownActive) {
        payload.publicUsername = cleanedNick;
      }
      await onSave(payload);
      onClose();
    } catch (err: any) {
      const message = err?.message || 'Erro ao salvar perfil. Por favor, tente novamente.';
      setErrorMessage(message);
      const isValidationError = /30 dias|já está em uso|exclusivo|caracteres/i.test(message);
      if (isValidationError) {
        console.warn('Validação ao salvar perfil:', message);
      } else {
        console.error('Erro ao salvar perfil:', err);
      }
    } finally {
      setIsSaving(false);
    }
  };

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
            <h3 className="text-base font-bold text-white tracking-tight">Editar perfil</h3>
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

        {/* Formulário aberto, sem caixas aninhadas */}
        <form
          id="edit-profile-form"
          onSubmit={handleSubmit}
          className="overflow-y-auto flex-1"
        >
          {/* Banner de ponta a ponta + avatar sobreposto */}
          <div className="pb-5">
            <div className="relative w-full h-32 sm:h-40 bg-neutral-950 overflow-hidden">
              {customBannerUrl ? (
                <img
                  src={customBannerUrl}
                  alt="Prévia da capa"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="relative w-full h-full bg-gradient-to-br from-neutral-900 via-[#121216] to-black">
                  <div
                    className="absolute inset-0 opacity-[0.06] pointer-events-none"
                    style={{
                      backgroundImage:
                        'radial-gradient(circle at 1px 1px, rgba(255,255,255,0.85) 1px, transparent 0)',
                      backgroundSize: '18px 18px',
                    }}
                  />
                </div>
              )}

              <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[#09090b] to-transparent pointer-events-none" />

              {/* Ações da Capa no canto superior direito */}
              <div className="absolute top-3 right-3 flex items-center gap-1.5 z-10">
                {customBannerUrl && (
                  <button
                    type="button"
                    onClick={() => setCustomBannerUrl('')}
                    title="Remover capa"
                    className="px-2.5 py-1.5 rounded-full bg-black/65 hover:bg-rose-950/90 border border-white/15 hover:border-rose-500/40 text-neutral-200 hover:text-rose-200 text-[11px] font-semibold flex items-center gap-1 cursor-pointer backdrop-blur-md transition-colors active:scale-95"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Remover</span>
                  </button>
                )}
                <label className="px-3 py-1.5 rounded-full bg-black/65 hover:bg-black/90 border border-white/15 hover:border-amber-400/50 text-white text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer backdrop-blur-md transition-colors active:scale-95">
                  <ImageIcon className="w-3.5 h-3.5 text-amber-400" />
                  <span>Trocar Capa</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleBannerFileChange}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            {/* Avatar sobreposto na borda inferior esquerda com ícone de câmera sempre visível */}
            <div className="px-5 -mt-10 sm:-mt-12 relative z-10 flex items-end justify-between gap-3">
              <div className="flex items-end gap-3.5">
                <label
                  className="relative block shrink-0 cursor-pointer active:scale-95 transition-transform"
                  title="Trocar foto de perfil"
                >
                  <AvatarFrameOverlay frame={equippedFrame} disableGlow>
                    <div className="w-20 h-20 sm:w-22 sm:h-22 rounded-full overflow-hidden bg-neutral-950 ring-2 ring-[#09090b] flex items-center justify-center">
                      {customAvatarUrl ? (
                        <img
                          src={customAvatarUrl}
                          alt="Prévia do avatar"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <User className="w-8 h-8 text-neutral-500" />
                      )}
                    </div>
                  </AvatarFrameOverlay>
                  <span className="absolute -bottom-0.5 -right-0.5 z-20 w-7 h-7 rounded-full bg-amber-400 text-black flex items-center justify-center ring-2 ring-[#09090b] shadow-md">
                    <Camera className="w-3.5 h-3.5" strokeWidth={2.5} />
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleAvatarFileChange}
                    className="hidden"
                  />
                </label>

                <div className="pb-1.5 flex items-center gap-2.5">
                  <label className="text-xs font-semibold text-amber-400 hover:text-amber-300 cursor-pointer transition-colors">
                    Trocar foto
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleAvatarFileChange}
                      className="hidden"
                    />
                  </label>
                  {customAvatarUrl && (
                    <button
                      type="button"
                      onClick={() => setCustomAvatarUrl('')}
                      className="text-xs font-medium text-neutral-500 hover:text-rose-400 cursor-pointer transition-colors"
                    >
                      Padrão
                    </button>
                  )}
                </div>
              </div>

              {isDeveloper && (
                <div className="pb-1.5 flex items-center gap-1 text-purple-300 text-[10px] font-bold uppercase tracking-wide shrink-0">
                  <ShieldCheck className="w-3.5 h-3.5 text-purple-400" />
                  <span>DEV</span>
                </div>
              )}
            </div>
          </div>

          {/* Mensagem de erro inline */}
          {errorMessage && (
            <div className="mx-5 mb-4 px-3.5 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-300 text-xs font-medium flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Seções abertas separadas apenas por linhas finas (hairline) */}
          <div className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
            {/* @nick */}
            <div className="px-5 py-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="edit-profile-nick"
                  className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 block"
                >
                  Nome de usuário
                </label>
                {isNickCooldownActive && nextNickChangeDate && (
                  <span className="text-[10.5px] text-amber-400/90 font-medium flex items-center gap-1">
                    <Lock className="w-3 h-3 shrink-0" />
                    <span>Liberado em {nextNickChangeDate.toLocaleDateString('pt-BR')}</span>
                  </span>
                )}
              </div>
              <div
                className={`flex items-center gap-2 border-b pb-2 transition-colors ${
                  isNickCooldownActive
                    ? 'border-white/[0.06] opacity-65'
                    : 'border-white/10 focus-within:border-amber-400'
                }`}
              >
                <AtSign className="w-4 h-4 text-neutral-500 shrink-0" />
                <input
                  id="edit-profile-nick"
                  type="text"
                  required
                  disabled={isNickCooldownActive}
                  maxLength={30}
                  placeholder="Seu nome ou nick público"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className={`w-full bg-transparent text-white text-sm font-medium placeholder:text-neutral-600 focus:outline-none ${
                    isNickCooldownActive ? 'cursor-not-allowed text-neutral-400' : ''
                  }`}
                />
                {isNickCooldownActive && (
                  <Lock className="w-3.5 h-3.5 text-amber-400/80 shrink-0" />
                )}
              </div>
              {isNickCooldownActive && nextNickChangeDate && (
                <p className="text-[11px] text-neutral-500 leading-snug">
                  Seu nick só pode ser alterado uma vez a cada 30 dias (próxima troca em{' '}
                  {nextNickChangeDate.toLocaleDateString('pt-BR')}). Foto, capa, título e bio continuam liberados.
                </p>
              )}
            </div>

            {/* Título de Honra (Acordeão limpo) */}
            <div className="px-5 py-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                  Título de honra
                </span>
                <span className="text-[11px] text-amber-400 font-semibold tabular-nums">
                  {unlockedTitles.length} desbloqueados
                </span>
              </div>

              <button
                type="button"
                onClick={() => setIsTitleAccordionOpen((prev) => !prev)}
                className="w-full py-2 flex items-center justify-between gap-3 text-left cursor-pointer group"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Crown className="w-4 h-4 text-amber-400 fill-amber-400/20 shrink-0" />
                  <div className="min-w-0">
                    <span className="text-sm font-semibold text-white block truncate group-hover:text-amber-200 transition-colors">
                      {selectedTitle || 'Viajante dos Animes'}
                    </span>
                    <span className="text-xs text-neutral-500 block truncate">
                      {unlockedTitles.find((t) => t.title === selectedTitle)?.description ||
                        'Toque para escolher um título conquistado'}
                    </span>
                  </div>
                </div>
                {isTitleAccordionOpen ? (
                  <ChevronUp className="w-4 h-4 text-amber-400 shrink-0" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-neutral-500 group-hover:text-white shrink-0 transition-colors" />
                )}
              </button>

              {isTitleAccordionOpen && (
                <div className="pt-1 max-h-56 overflow-y-auto divide-y divide-white/[0.05] animate-in fade-in duration-150">
                  {unlockedTitles.map((t) => {
                    const isSelected = selectedTitle === t.title;
                    return (
                      <button
                        type="button"
                        key={t.id}
                        onClick={() => {
                          setSelectedTitle(t.title);
                          setIsTitleAccordionOpen(false);
                        }}
                        className={`w-full py-2.5 px-2 -mx-2 rounded-xl flex items-center justify-between gap-2.5 text-left transition-colors cursor-pointer ${
                          isSelected ? 'bg-amber-400/10 text-white' : 'hover:bg-white/[0.04] text-neutral-300'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="text-base shrink-0">{t.icon}</span>
                          <div className="min-w-0">
                            <span className="text-xs font-semibold block truncate">{t.title}</span>
                            <span className="text-[11px] text-neutral-500 block truncate">
                              {t.description}
                            </span>
                          </div>
                        </div>
                        {isSelected && <Check className="w-4 h-4 text-amber-400 shrink-0" />}
                      </button>
                    );
                  })}

                  {lockedTitles.slice(0, 4).map((t) => (
                    <div
                      key={t.id}
                      className="py-2.5 flex items-center gap-2.5 opacity-45 select-none"
                    >
                      <Lock className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                      <div className="min-w-0">
                        <span className="text-xs font-medium text-neutral-400 block truncate">
                          {t.title}
                        </span>
                        <span className="text-[10.5px] text-neutral-600 block truncate">
                          {t.description}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Biografia */}
            <div className="px-5 py-4 space-y-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="edit-profile-bio"
                  className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400"
                >
                  Biografia
                </label>
                <span className="text-[11px] text-neutral-500 tabular-nums">{bio.length}/160</span>
              </div>
              <textarea
                id="edit-profile-bio"
                rows={3}
                maxLength={160}
                placeholder="Animes, boas histórias e grandes emoções..."
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                className="w-full bg-transparent text-white text-sm leading-relaxed placeholder:text-neutral-600 focus:outline-none resize-none border-b border-white/10 focus:border-amber-400 pb-2 transition-colors"
              />
            </div>

            {/* Exclusão discreta de conta */}
            {onDeleteAccount && (
              <div className="px-5 py-4">
                {!showDeleteConfirm ? (
                  <button
                    type="button"
                    onClick={() => setShowDeleteConfirm(true)}
                    className="text-xs font-medium text-rose-400/90 hover:text-rose-300 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Excluir minha conta e dados</span>
                  </button>
                ) : (
                  <div className="space-y-2.5">
                    <div className="flex items-start gap-2 text-rose-300 text-xs font-medium">
                      <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                      <span>Tem certeza? Esta ação apagará permanentemente sua coleção e perfil.</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isDeleting}
                        onClick={async () => {
                          setIsDeleting(true);
                          try {
                            await onDeleteAccount();
                            onClose();
                          } catch (err) {
                            console.error(err);
                          } finally {
                            setIsDeleting(false);
                          }
                        }}
                        className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {isDeleting ? 'Excluindo...' : 'Sim, excluir conta'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowDeleteConfirm(false)}
                        className="px-3.5 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-neutral-200 font-semibold text-xs transition-colors cursor-pointer"
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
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
            form="edit-profile-form"
            disabled={isSaving}
            className="h-10 px-5 rounded-xl bg-amber-400 hover:bg-amber-300 text-black font-bold text-xs transition-all active:scale-95 cursor-pointer disabled:opacity-50"
          >
            {isSaving ? 'Salvando...' : 'Salvar Alterações'}
          </button>
        </div>
      </div>

      {/* Modal de Enquadramento Interativo (Foto de Perfil ou Capa) */}
      <ImageCropModal
        isOpen={Boolean(cropState)}
        imageSrc={cropState?.src || ''}
        mode={cropState?.mode || 'avatar'}
        equippedFrame={equippedFrame}
        onCancel={() => setCropState(null)}
        onConfirm={(croppedDataUrl) => {
          if (cropState?.mode === 'banner') {
            setCustomBannerUrl(croppedDataUrl);
          } else if (cropState?.mode === 'avatar') {
            setCustomAvatarUrl(croppedDataUrl);
          }
          setCropState(null);
        }}
      />
    </div>
  );
};
