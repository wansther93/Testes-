import { useEffect, useRef } from 'react';

interface BackEntry {
  id: number;
  onCloseRef: { current: () => void };
}

type HistoryStateWithBack = {
  __wanimeBackDepth?: number;
  __wanimeBackId?: number;
  [key: string]: unknown;
};

let nextEntryId = 1;
const stack: BackEntry[] = [];
let initialized = false;
let syncScheduled = false;
let actualHistoryDepth = 0;
let pendingProgrammaticPopDepths: number[] = [];

const getCurrentHistoryDepth = (): number => {
  if (typeof window === 'undefined') return 0;
  const state = window.history.state as HistoryStateWithBack | null;
  if (state && typeof state.__wanimeBackDepth === 'number' && Number.isFinite(state.__wanimeBackDepth)) {
    return state.__wanimeBackDepth;
  }
  return 0;
};

const flushSync = () => {
  syncScheduled = false;
  if (typeof window === 'undefined') return;

  // Se houver um history.go(-k) programático em trânsito, aguarda o popstate correspondente
  // antes de aplicar novos pushState/replaceState para evitar corrida assíncrona.
  if (pendingProgrammaticPopDepths.length > 0) return;

  const targetDepth = stack.length;
  const topEntry = stack[stack.length - 1];
  const currentState = (window.history.state as HistoryStateWithBack | null) || {};

  if (targetDepth > actualHistoryDepth) {
    // Empilha somente o delta necessário (normalmente 1)
    for (let d = actualHistoryDepth + 1; d <= targetDepth; d++) {
      const entry = stack[d - 1];
      window.history.pushState(
        {
          ...currentState,
          __wanimeBackDepth: d,
          __wanimeBackId: entry?.id,
        },
        ''
      );
    }
    actualHistoryDepth = targetDepth;
  } else if (targetDepth < actualHistoryDepth) {
    const delta = targetDepth - actualHistoryDepth; // negativo
    pendingProgrammaticPopDepths.push(targetDepth);
    actualHistoryDepth = targetDepth;
    window.history.go(delta);
  } else if (targetDepth > 0 && currentState.__wanimeBackId !== topEntry?.id) {
    // Mesmo nível (ex.: fechou Configurações e abriu Backup no mesmo tick) — substitui sem criar fantasma
    window.history.replaceState(
      {
        ...currentState,
        __wanimeBackDepth: targetDepth,
        __wanimeBackId: topEntry?.id,
      },
      ''
    );
  }
};

const scheduleSync = () => {
  if (typeof window === 'undefined') return;
  if (syncScheduled) return;
  syncScheduled = true;
  queueMicrotask(flushSync);
};

const handlePopState = (event: PopStateEvent) => {
  if (typeof window === 'undefined') return;
  const state = event.state as HistoryStateWithBack | null;
  const eventDepth =
    state && typeof state.__wanimeBackDepth === 'number' && Number.isFinite(state.__wanimeBackDepth)
      ? state.__wanimeBackDepth
      : 0;

  // Ignora popstate gerado pelo nosso próprio window.history.go(delta) ao fechar via UI (botão X / backdrop)
  if (pendingProgrammaticPopDepths.length > 0) {
    const expectedDepth = pendingProgrammaticPopDepths[0];
    if (eventDepth === expectedDepth) {
      pendingProgrammaticPopDepths.shift();
      // Se algo abriu/mudou enquanto o pop programático estava em trânsito, sincroniza agora
      if (stack.length !== actualHistoryDepth) {
        scheduleSync();
      }
      return;
    }
    // Se o usuário navegou manualmente ao mesmo tempo, limpa fila pendente e processa o estado real
    pendingProgrammaticPopDepths = [];
  }

  actualHistoryDepth = eventDepth;

  if (stack.length > eventDepth) {
    const toClose: BackEntry[] = [];
    while (stack.length > eventDepth) {
      const popped = stack.pop();
      if (popped) {
        toClose.push(popped);
      }
    }
    // Fecha da camada mais alta para baixo
    for (const entry of toClose) {
      entry.onCloseRef.current();
    }
  }
};

const ensureInitialized = () => {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  actualHistoryDepth = getCurrentHistoryDepth();
  // Normaliza o estado inicial da entrada atual caso o usuário tenha recarregado com profundidade > 0
  if (actualHistoryDepth !== 0) {
    const currentState = (window.history.state as HistoryStateWithBack | null) || {};
    window.history.replaceState(
      {
        ...currentState,
        __wanimeBackDepth: 0,
        __wanimeBackId: undefined,
      },
      ''
    );
    actualHistoryDepth = 0;
  }
  window.addEventListener('popstate', handlePopState);
};

/**
 * Registra uma camada (modal, aba, sub-tela, menu ou diálogo) na pilha global de navegação "Voltar".
 * Funciona com o botão/gesto físico do Android, deslize do iOS e botão Voltar do navegador.
 */
export function useBackLayer(isActive: boolean, onBack: () => void): void {
  const onCloseRef = useRef<() => void>(onBack);
  onCloseRef.current = onBack;

  useEffect(() => {
    if (!isActive) return;
    ensureInitialized();

    const entry: BackEntry = {
      id: nextEntryId++,
      onCloseRef,
    };

    stack.push(entry);
    scheduleSync();

    return () => {
      const idx = stack.indexOf(entry);
      if (idx !== -1) {
        stack.splice(idx, 1);
        scheduleSync();
      }
    };
  }, [isActive]);
}
