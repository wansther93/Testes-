import { useState, useRef, useEffect, useCallback, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';

interface UseSwipeToCloseOptions {
  isOpen: boolean;
  onClose: () => void;
  /** Distância mínima em px para fechar ao soltar (padrão: 95px) */
  thresholdPx?: number;
  /** Velocidade mínima em px/ms para fechar com arraste rápido (padrão: 0.45) */
  velocityThreshold?: number;
}

interface UseSwipeToCloseReturn {
  sheetStyle: CSSProperties;
  backdropStyle: CSSProperties;
  dragHandleProps: {
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void;
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => void;
    onPointerUp: (e: ReactPointerEvent<HTMLElement>) => void;
    onPointerCancel: (e: ReactPointerEvent<HTMLElement>) => void;
  };
  isDragging: boolean;
}

const INTERACTIVE_SELECTOR = 'button, a, input, textarea, select, label';

export function useSwipeToClose({
  isOpen,
  onClose,
  thresholdPx = 95,
  velocityThreshold = 0.45,
}: UseSwipeToCloseOptions): UseSwipeToCloseReturn {
  const [offsetY, setOffsetY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isClosing, setIsClosing] = useState(false);

  const pointerIdRef = useRef<number | null>(null);
  const startYRef = useRef(0);
  const startTimeRef = useRef(0);
  const currentOffsetRef = useRef(0);
  const capturedRef = useRef(false);
  const closeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearCloseTimeout = useCallback(() => {
    if (closeTimeoutRef.current !== null) {
      clearTimeout(closeTimeoutRef.current);
      closeTimeoutRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      clearCloseTimeout();
      setOffsetY(0);
      setIsDragging(false);
      setIsClosing(false);
      currentOffsetRef.current = 0;
      pointerIdRef.current = null;
      capturedRef.current = false;
    }
    return () => {
      clearCloseTimeout();
    };
  }, [isOpen, clearCloseTimeout]);

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (isClosing) return;
      // Permite cliques normais em botões, links, inputs e labels dentro do cabeçalho/folha
      if (e.target instanceof HTMLElement && e.target.closest(INTERACTIVE_SELECTOR)) {
        return;
      }
      // Ignora botão direito do mouse
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      pointerIdRef.current = e.pointerId;
      startYRef.current = e.clientY;
      startTimeRef.current = performance.now();
      currentOffsetRef.current = 0;
      capturedRef.current = false;
    },
    [isClosing]
  );

  const onPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (pointerIdRef.current !== e.pointerId || isClosing) return;

      const deltaY = e.clientY - startYRef.current;

      // Só captura o ponteiro quando houver arraste real para baixo (> 6px)
      if (!capturedRef.current) {
        if (deltaY > 6) {
          capturedRef.current = true;
          setIsDragging(true);
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // Ignora se navegador recusar captura
          }
        } else {
          return;
        }
      }

      const clamped = Math.max(0, deltaY);
      currentOffsetRef.current = clamped;
      setOffsetY(clamped);
    },
    [isClosing]
  );

  const finishDrag = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (pointerIdRef.current !== e.pointerId) return;

      const wasCaptured = capturedRef.current;
      const finalOffset = currentOffsetRef.current;
      const elapsed = Math.max(1, performance.now() - startTimeRef.current);
      const velocity = finalOffset / elapsed;

      if (wasCaptured) {
        try {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        } catch {
          // Ignora erro de liberação
        }
      }

      pointerIdRef.current = null;
      capturedRef.current = false;
      setIsDragging(false);

      if (!wasCaptured) {
        currentOffsetRef.current = 0;
        setOffsetY(0);
        return;
      }

      if (finalOffset >= thresholdPx || (finalOffset >= 40 && velocity >= velocityThreshold)) {
        setIsClosing(true);
        clearCloseTimeout();
        closeTimeoutRef.current = setTimeout(() => {
          onClose();
        }, 190);
      } else {
        currentOffsetRef.current = 0;
        setOffsetY(0);
      }
    },
    [thresholdPx, velocityThreshold, onClose, clearCloseTimeout]
  );

  const sheetStyle: CSSProperties = isClosing
    ? {
        transform: 'translate3d(0, 105%, 0)',
        transition: 'transform 190ms cubic-bezier(0.32, 0.72, 0, 1)',
        willChange: 'transform',
      }
    : isDragging
      ? {
          transform: `translate3d(0, ${offsetY}px, 0)`,
          transition: 'none',
          willChange: 'transform',
        }
      : {
          transform: 'translate3d(0, 0, 0)',
          transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
        };

  const backdropOpacity = isClosing ? 0 : Math.max(0.2, 1 - offsetY / 380);
  const backdropStyle: CSSProperties = isDragging
    ? {
        opacity: backdropOpacity,
        transition: 'none',
      }
    : {
        opacity: backdropOpacity,
        transition: 'opacity 190ms ease',
      };

  return {
    sheetStyle,
    backdropStyle,
    dragHandleProps: {
      onPointerDown,
      onPointerMove,
      onPointerUp: finishDrag,
      onPointerCancel: finishDrag,
    },
    isDragging,
  };
}
