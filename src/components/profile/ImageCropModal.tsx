import React, { useState, useRef, useEffect, useCallback, useLayoutEffect } from 'react';
import { X, ZoomIn, ZoomOut, RotateCcw, Check, Move, AlertTriangle } from 'lucide-react';
import { useBackLayer } from '../../hooks/useBackNavigation';
import { compressBase64Image } from '../../lib/imageUtils';
import { type AvatarFrameConfig, resolveAvatarFrame } from './avatarFrames';
import { AvatarFrameOverlay } from './AvatarFrameOverlay';

export type ImageCropMode = 'avatar' | 'banner';

interface ImageCropModalProps {
  isOpen: boolean;
  imageSrc: string;
  mode: ImageCropMode;
  equippedFrame?: AvatarFrameConfig | null;
  equippedFrameId?: string | null;
  onCancel: () => void;
  onConfirm: (croppedDataUrl: string) => void;
}

const BANNER_ASPECT = 16 / 7; // Proporção fiel da capa do perfil mobile
const MIN_ZOOM = 1;
const MAX_ZOOM = 3.5;
const ZOOM_STEP = 0.15;

export const ImageCropModal: React.FC<ImageCropModalProps> = ({
  isOpen,
  imageSrc,
  mode,
  equippedFrame,
  equippedFrameId,
  onCancel,
  onConfirm,
}) => {
  const frame = equippedFrame ?? resolveAvatarFrame(equippedFrameId);
  const stageRef = useRef<HTMLDivElement>(null);
  const cropBoxRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);

  const [imgSize, setImgSize] = useState<{ w: number; h: number } | null>(null);
  const [boxSize, setBoxSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isApplying, setIsApplying] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Estado de gestos (arraste com 1 dedo/mouse e pinça com 2 dedos)
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const dragStartRef = useRef<{
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);
  const pinchStartRef = useRef<{
    dist: number;
    startZoom: number;
    originX: number;
    originY: number;
  } | null>(null);

  useBackLayer(isOpen, onCancel);

  // Carrega a imagem original para leitura real de dimensões
  useEffect(() => {
    if (!isOpen || !imageSrc) return;
    setImgSize(null);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setLoadError(null);
    imageRef.current = null;

    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (cancelled) return;
      if (!img.naturalWidth || !img.naturalHeight) {
        setLoadError('Não foi possível ler as dimensões dessa imagem.');
        return;
      }
      imageRef.current = img;
      setImgSize({ w: img.naturalWidth, h: img.naturalHeight });
    };
    img.onerror = () => {
      if (cancelled) return;
      setLoadError('Não foi possível abrir essa imagem. Tente outro arquivo.');
    };
    img.src = imageSrc;

    return () => {
      cancelled = true;
    };
  }, [isOpen, imageSrc]);

  // Mede o tamanho exato da área de recorte visível na tela
  useLayoutEffect(() => {
    if (!isOpen) return;
    const el = cropBoxRef.current;
    if (!el) return;

    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setBoxSize({ w: rect.width, h: rect.height });
      }
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [isOpen, mode, imgSize]);

  // Escala base ("cover") para a imagem sempre preencher 100% da moldura sem sobrar borda preta
  const getCoverScale = useCallback(() => {
    if (!imgSize || boxSize.w <= 0 || boxSize.h <= 0) return 1;
    return Math.max(boxSize.w / imgSize.w, boxSize.h / imgSize.h);
  }, [imgSize, boxSize]);

  // Limita o deslocamento para que nunca apareça espaço vazio dentro da moldura
  const clampOffset = useCallback(
    (x: number, y: number, targetZoom: number) => {
      if (!imgSize || boxSize.w <= 0 || boxSize.h <= 0) return { x: 0, y: 0 };
      const scale = getCoverScale() * targetZoom;
      const renderedW = imgSize.w * scale;
      const renderedH = imgSize.h * scale;
      const maxX = Math.max(0, (renderedW - boxSize.w) / 2);
      const maxY = Math.max(0, (renderedH - boxSize.h) / 2);
      return {
        x: Math.max(-maxX, Math.min(maxX, x)),
        y: Math.max(-maxY, Math.min(maxY, y)),
      };
    },
    [imgSize, boxSize, getCoverScale]
  );

  // Reajusta limites quando zoom ou tamanho da tela mudam
  useEffect(() => {
    setOffset((prev) => clampOffset(prev.x, prev.y, zoom));
  }, [zoom, boxSize.w, boxSize.h, imgSize, clampOffset]);

  const applyZoom = useCallback(
    (nextZoom: number) => {
      const clampedZ = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextZoom));
      setZoom((prevZoom) => {
        if (prevZoom <= 0) return clampedZ;
        const ratio = clampedZ / prevZoom;
        setOffset((prevOff) => clampOffset(prevOff.x * ratio, prevOff.y * ratio, clampedZ));
        return clampedZ;
      });
    },
    [clampOffset]
  );

  const handleReset = () => {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  };

  // Gestos: Mouse + Touch Drag + Pinch Zoom
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!imgSize || isApplying) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 1) {
      dragStartRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        originX: offset.x,
        originY: offset.y,
      };
      pinchStartRef.current = null;
    } else if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values()) as Array<{ x: number; y: number }>;
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      pinchStartRef.current = {
        dist: Math.max(1, dist),
        startZoom: zoom,
        originX: offset.x,
        originY: offset.y,
      };
      dragStartRef.current = null;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2 && pinchStartRef.current) {
      const pts = Array.from(pointersRef.current.values()) as Array<{ x: number; y: number }>;
      const currentDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const scaleDelta = currentDist / pinchStartRef.current.dist;
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, pinchStartRef.current.startZoom * scaleDelta));
      const ratio = nextZoom / pinchStartRef.current.startZoom;
      setZoom(nextZoom);
      setOffset(
        clampOffset(
          pinchStartRef.current.originX * ratio,
          pinchStartRef.current.originY * ratio,
          nextZoom
        )
      );
      return;
    }

    if (pointersRef.current.size === 1 && dragStartRef.current) {
      const dx = e.clientX - dragStartRef.current.startX;
      const dy = e.clientY - dragStartRef.current.startY;
      setOffset(clampOffset(dragStartRef.current.originX + dx, dragStartRef.current.originY + dy, zoom));
    }
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size === 0) {
      dragStartRef.current = null;
      pinchStartRef.current = null;
    } else if (pointersRef.current.size === 1) {
      const remaining = Array.from(pointersRef.current.values())[0] as { x: number; y: number };
      dragStartRef.current = {
        startX: remaining.x,
        startY: remaining.y,
        originX: offset.x,
        originY: offset.y,
      };
      pinchStartRef.current = null;
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!imgSize) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP;
    applyZoom(zoom + delta);
  };

  // Recorta a imagem limpa (sem moldura) exatamente no enquadramento escolhido
  const handleApplyCrop = async () => {
    const img = imageRef.current;
    if (!img || !imgSize || boxSize.w <= 0 || boxSize.h <= 0 || isApplying) return;

    setIsApplying(true);
    try {
      const outW = mode === 'avatar' ? 256 : 900;
      const outH = mode === 'avatar' ? 256 : Math.round(900 / BANNER_ASPECT);

      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Contexto gráfico indisponível');

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      // Converte as coordenadas visuais (boxSize) para o recorte real na imagem original
      const renderedScale = getCoverScale() * zoom;
      const renderedW = imgSize.w * renderedScale;
      const renderedH = imgSize.h * renderedScale;

      const imgLeftInBox = (boxSize.w - renderedW) / 2 + offset.x;
      const imgTopInBox = (boxSize.h - renderedH) / 2 + offset.y;

      const sx = Math.max(0, -imgLeftInBox / renderedScale);
      const sy = Math.max(0, -imgTopInBox / renderedScale);
      const sWidth = Math.min(imgSize.w - sx, boxSize.w / renderedScale);
      const sHeight = Math.min(imgSize.h - sy, boxSize.h / renderedScale);

      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, outW, outH);
      ctx.drawImage(img, sx, sy, sWidth, sHeight, 0, 0, outW, outH);

      const rawCropped = canvas.toDataURL('image/jpeg', 0.88);
      const compressed = await compressBase64Image(
        rawCropped,
        outW,
        outH,
        0.8,
        mode === 'avatar' ? 95_000 : 210_000
      );
      onConfirm(compressed || rawCropped);
    } catch (err) {
      console.error('Erro ao enquadrar imagem:', err);
      setLoadError('Não foi possível aplicar o recorte dessa imagem.');
    } finally {
      setIsApplying(false);
    }
  };

  if (!isOpen) return null;

  const isAvatar = mode === 'avatar';
  const coverScale = getCoverScale();
  const renderedW = imgSize ? imgSize.w * coverScale * zoom : 0;
  const renderedH = imgSize ? imgSize.h * coverScale * zoom : 0;
  const shapeClass =
    isAvatar
      ? frame.shape === 'square'
        ? 'rounded-none'
        : frame.shape === 'rounded'
        ? 'rounded-2xl'
        : 'rounded-full'
      : 'rounded-2xl';

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/95 backdrop-blur-md p-3 sm:p-4 animate-in fade-in duration-150"
      onClick={(e) => {
        e.stopPropagation();
        onCancel();
      }}
    >
      <div
        className="w-full max-w-md bg-[#09090b] border border-white/10 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92dvh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabeçalho */}
        <div className="px-5 py-3.5 border-b border-white/[0.06] flex items-center justify-between shrink-0">
          <div>
            <h3 className="text-base font-bold text-white tracking-tight">
              {isAvatar ? 'Enquadrar foto de perfil' : 'Enquadrar capa'}
            </h3>
            <p className="text-[11px] text-neutral-400 flex items-center gap-1 mt-0.5">
              <Move className="w-3 h-3 text-amber-400 shrink-0" />
              <span>Arraste para posicionar e use o zoom</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancelar"
            className="p-1.5 rounded-full hover:bg-white/10 text-neutral-400 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Palco interativo */}
        <div
          ref={stageRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          onWheel={handleWheel}
          className="relative flex-1 min-h-[290px] sm:min-h-[340px] bg-black overflow-hidden flex items-center justify-center px-6 py-8 select-none touch-none cursor-grab active:cursor-grabbing"
        >
          {loadError ? (
            <div className="flex flex-col items-center text-center gap-2 px-4 text-rose-300">
              <AlertTriangle className="w-6 h-6 text-rose-400" />
              <p className="text-xs font-medium">{loadError}</p>
            </div>
          ) : !imgSize ? (
            <div className="text-xs text-neutral-500 animate-pulse">Carregando imagem...</div>
          ) : (
            <>
              {/* Camada da imagem móvel por baixo (ocupa e transborda além da janela de recorte) */}
              <img
                src={imageSrc}
                alt="Prévia para enquadramento"
                draggable={false}
                style={{
                  width: `${renderedW}px`,
                  height: `${renderedH}px`,
                  transform: `translate(${offset.x}px, ${offset.y}px)`,
                }}
                className="pointer-events-none select-none max-w-none max-h-none shrink-0"
              />

              {/* Janela de recorte exata + máscara escura ao redor */}
              <div
                ref={cropBoxRef}
                style={{
                  aspectRatio: isAvatar ? '1 / 1' : `${BANNER_ASPECT}`,
                  boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.72)',
                }}
                className={`pointer-events-none absolute ${shapeClass} ${
                  isAvatar ? 'w-[228px] sm:w-[252px]' : 'w-[calc(100%-2rem)] max-w-[392px]'
                }`}
              >
                {/* Grade discreta para capa */}
                {!isAvatar && (
                  <div className="absolute inset-0 rounded-2xl border border-white/60 overflow-hidden">
                    <div className="w-full h-full grid grid-cols-3 grid-rows-3 opacity-25">
                      <div className="border-r border-b border-white/60" />
                      <div className="border-r border-b border-white/60" />
                      <div className="border-b border-white/60" />
                      <div className="border-r border-b border-white/60" />
                      <div className="border-r border-b border-white/60" />
                      <div className="border-b border-white/60" />
                      <div className="border-r border-white/60" />
                      <div className="border-r border-white/60" />
                      <div />
                    </div>
                  </div>
                )}

                {/* Prévia da moldura equipada por cima da foto (sem bloquear toque/zoom) */}
                {isAvatar && (
                  <AvatarFrameOverlay frame={frame} overlayOnly />
                )}
              </div>
            </>
          )}
        </div>

        {/* Nota discreta da moldura no modo avatar */}
        {isAvatar && (
          <div className="px-5 pt-2.5 text-center bg-[#09090b]">
            <p className="text-[11px] text-neutral-500">
              Prévia com sua moldura equipada ({frame.name}). A foto é salva sem a moldura.
            </p>
          </div>
        )}

        {/* Controles de zoom e centralizar */}
        <div className="px-5 py-3.5 bg-[#09090b] flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => applyZoom(zoom - ZOOM_STEP)}
            disabled={zoom <= MIN_ZOOM || !imgSize}
            aria-label="Diminuir zoom"
            className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-neutral-300 flex items-center justify-center cursor-pointer disabled:opacity-35 transition-colors shrink-0"
          >
            <ZoomOut className="w-4 h-4" />
          </button>

          <input
            type="range"
            min={MIN_ZOOM}
            max={MAX_ZOOM}
            step={0.01}
            value={zoom}
            disabled={!imgSize}
            onChange={(e) => applyZoom(parseFloat(e.target.value))}
            aria-label="Ajustar zoom"
            className="flex-1 accent-amber-400 cursor-pointer h-1.5 bg-white/15 rounded-full"
          />

          <button
            type="button"
            onClick={() => applyZoom(zoom + ZOOM_STEP)}
            disabled={zoom >= MAX_ZOOM || !imgSize}
            aria-label="Aumentar zoom"
            className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-neutral-300 flex items-center justify-center cursor-pointer disabled:opacity-35 transition-colors shrink-0"
          >
            <ZoomIn className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={handleReset}
            disabled={!imgSize || (zoom === 1 && offset.x === 0 && offset.y === 0)}
            title="Centralizar"
            aria-label="Centralizar imagem"
            className="h-8 px-2.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-neutral-300 hover:text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-35 transition-colors shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Rodapé */}
        <div className="px-5 py-3.5 border-t border-white/[0.08] bg-[#09090b] flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onCancel}
            className="h-10 px-4 rounded-xl text-xs font-semibold text-neutral-400 hover:text-white transition-colors cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleApplyCrop}
            disabled={!imgSize || isApplying || Boolean(loadError)}
            className="h-10 px-5 rounded-xl bg-amber-400 hover:bg-amber-300 text-black font-bold text-xs inline-flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer disabled:opacity-50"
          >
            <Check className="w-4 h-4 stroke-[2.5]" />
            <span>{isApplying ? 'Aplicando...' : 'Aplicar'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
