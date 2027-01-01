import React from 'react';
import { type AvatarFrameConfig, resolveAvatarFrame } from './avatarFrames';

interface AvatarFrameOverlayProps {
  /** Moldura explícita (tem prioridade sobre frameId) */
  frame?: AvatarFrameConfig | null;
  /** ID da moldura equipada no perfil */
  frameId?: string | null;
  /** Classes extras para o container externo */
  className?: string;
  /** Desativa halo/sombra externa (útil em prévias menores) */
  disableGlow?: boolean;
  /**
   * Quando true, renderiza APENAS a camada visual da moldura (sem fundo opaco e
   * com pointer-events-none) para ser posicionada exatamente por cima do
   * enquadrador de fotos sem atrapalhar o arraste ou o zoom.
   */
  overlayOnly?: boolean;
  children?: React.ReactNode;
}

function getShapeClass(shape: AvatarFrameConfig['shape']): string {
  if (shape === 'square') return 'rounded-none';
  if (shape === 'rounded') return 'rounded-2xl';
  return 'rounded-full';
}

export const AvatarFrameOverlay: React.FC<AvatarFrameOverlayProps> = ({
  frame,
  frameId,
  className = '',
  disableGlow = false,
  overlayOnly = false,
  children,
}) => {
  const activeFrame = frame ?? resolveAvatarFrame(frameId);
  const shapeClass = getShapeClass(activeFrame.shape);
  const scale = activeFrame.overlayScale ?? 1.24;
  const offsetY = activeFrame.overlayOffsetY ?? 0;

  if (overlayOnly) {
    if (activeFrame.overlayImageUrl) {
      return (
        <div
          aria-hidden="true"
          className={`pointer-events-none select-none absolute inset-0 overflow-visible flex items-center justify-center ${className}`}
        >
          <img
            src={activeFrame.overlayImageUrl}
            alt=""
            draggable={false}
            style={{
              transform: `scale(${scale}) translateY(${offsetY}%)`,
            }}
            className="w-full h-full object-contain pointer-events-none select-none"
          />
        </div>
      );
    }

    return (
      <div
        aria-hidden="true"
        className={`pointer-events-none select-none absolute inset-0 ${shapeClass} p-[3px] ${
          activeFrame.ringClassName || 'bg-gradient-to-tr from-amber-400 via-yellow-500 to-amber-200'
        } ${!disableGlow && activeFrame.glowClassName ? activeFrame.glowClassName : ''} ${className}`}
        style={{
          WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
          WebkitMaskComposite: 'xor',
          maskComposite: 'exclude',
        }}
      />
    );
  }

  // Modo normal (envolve a imagem de perfil no app / modal)
  if (activeFrame.overlayImageUrl) {
    return (
      <div className={`relative overflow-visible flex items-center justify-center ${className}`}>
        <div className={`w-full h-full overflow-hidden ${shapeClass}`}>
          {children}
        </div>
        <img
          src={activeFrame.overlayImageUrl}
          alt=""
          aria-hidden="true"
          draggable={false}
          style={{
            transform: `scale(${scale}) translateY(${offsetY}%)`,
          }}
          className="absolute inset-0 w-full h-full object-contain pointer-events-none select-none z-10"
        />
      </div>
    );
  }

  return (
    <div
      className={`relative p-[3px] ${shapeClass} ${
        activeFrame.ringClassName || 'bg-gradient-to-tr from-amber-400 via-yellow-500 to-amber-200'
      } ${!disableGlow && activeFrame.glowClassName ? activeFrame.glowClassName : ''} ${className}`}
    >
      {children}
    </div>
  );
};
