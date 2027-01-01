export type AvatarFrameShape = 'circle' | 'rounded' | 'square';

/**
 * Contrato estruturado para molduras de foto de perfil.
 * Permite suportar tanto aros em CSS (como o padrão dourado) quanto
 * artes PNG/WebP/APNG personalizadas que ultrapassam a borda da foto
 * (ex.: orelhas, chamas, coroas, asas ou bordas temáticas).
 */
export interface AvatarFrameConfig {
  id: string;
  name: string;
  /** Formato do recorte interno da foto sob a moldura */
  shape: AvatarFrameShape;
  /** URL opcional de arte transparente (PNG/WebP/GIF) sobreposta à foto */
  overlayImageUrl?: string;
  /** Escala da arte da moldura relativa ao tamanho da foto (ex.: 1.28 = 28% maior que o avatar) */
  overlayScale?: number;
  /** Deslocamento vertical fino em % para molduras com detalhes no topo/base */
  overlayOffsetY?: number;
  /** Anel CSS usado quando a moldura não usa imagem externa */
  ringClassName?: string;
  /** Sombra/halo externo opcional */
  glowClassName?: string;
}

export const DEFAULT_AVATAR_FRAME_ID = 'default_gold';

/**
 * Registro central de molduras do WAnimeList.
 * Para adicionar novas molduras no futuro, basta cadastrar aqui
 * (ou resolver via servidor) usando o mesmo contrato.
 */
export const AVATAR_FRAMES: Record<string, AvatarFrameConfig> = {
  [DEFAULT_AVATAR_FRAME_ID]: {
    id: DEFAULT_AVATAR_FRAME_ID,
    name: 'Aro Dourado Padrão',
    shape: 'circle',
    ringClassName: 'bg-gradient-to-tr from-amber-400 via-yellow-500 to-amber-200',
    glowClassName: 'shadow-[0_0_24px_rgba(245,158,11,0.2)]',
  },
};

export function resolveAvatarFrame(frameId?: string | null): AvatarFrameConfig {
  if (frameId && AVATAR_FRAMES[frameId]) {
    return AVATAR_FRAMES[frameId];
  }
  return AVATAR_FRAMES[DEFAULT_AVATAR_FRAME_ID];
}
