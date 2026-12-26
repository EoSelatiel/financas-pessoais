import { useCallback, useEffect, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

export interface PwaUpdateState {
  needRefresh: boolean;
  checking: boolean;
  applyUpdate: () => Promise<void>;
  dismissUpdate: () => void;
  checkForUpdates: () => Promise<boolean>;
}

/**
 * Gerencia o aviso de atualização do PWA (registerType: 'prompt').
 * Avisa o usuário quando uma nova versão está pronta sem recarregar a página de surpresa.
 */
export function usePwaUpdate(): PwaUpdateState {
  const [needRefresh, setNeedRefresh] = useState(false);
  const [checking, setChecking] = useState(false);
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const updateFnRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);

  useEffect(() => {
    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        setNeedRefresh(true);
      },
      onRegisteredSW(_swUrl, registration) {
        registrationRef.current = registration ?? null;
      },
    });
    updateFnRef.current = updateSW;

    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && registrationRef.current) {
        void registrationRef.current.update().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  const applyUpdate = useCallback(async () => {
    if (updateFnRef.current) {
      await updateFnRef.current(true);
    } else {
      window.location.reload();
    }
  }, []);

  const dismissUpdate = useCallback(() => {
    setNeedRefresh(false);
  }, []);

  const checkForUpdates = useCallback(async (): Promise<boolean> => {
    const reg = registrationRef.current;
    if (!reg) return false;
    setChecking(true);
    try {
      await reg.update();
      return Boolean(reg.waiting);
    } catch {
      return false;
    } finally {
      setChecking(false);
    }
  }, []);

  return {
    needRefresh,
    checking,
    applyUpdate,
    dismissUpdate,
    checkForUpdates,
  };
}
