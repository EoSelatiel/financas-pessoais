import { ArrowLeft, HelpCircle, Lock, X } from 'lucide-react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import {
  computePopoverPosition,
  getHelpTopic,
  parseHelpInlineSegments,
  type HelpLiveData,
  type HelpOrigin,
  type HelpTopicId,
  type RectLike,
} from '../domain/helpContent';
import type { HelpTooltipSettings } from '../domain/types';

const DEFAULT_LOCK_MS = 1500;
const HOVER_OPEN_DELAY_MS = 300;
const MAX_LEVEL = 3;

function getAnchorRectForLevel(anchorEl: HTMLElement, level: number): RectLike {
  const termRect = anchorEl.getBoundingClientRect();
  if (level > 1) {
    const lowerPopovers = Array.from(
      document.querySelectorAll('.help-popover[data-help-level]'),
    ).filter((el) => {
      const lv = Number((el as HTMLElement).dataset.helpLevel);
      return Number.isFinite(lv) && lv < level;
    });
    if (lowerPopovers.length > 0) {
      let minLeft = Infinity;
      let maxRight = -Infinity;
      for (const el of lowerPopovers) {
        const r = el.getBoundingClientRect();
        if (r.left < minLeft) minLeft = r.left;
        if (r.right > maxRight) maxRight = r.right;
      }
      return {
        left: minLeft,
        right: maxRight,
        width: maxRight - minLeft,
        top: termRect.top,
        bottom: termRect.bottom,
        height: termRect.height,
      };
    }
  }
  return termRect;
}

const ORIGIN_BADGE_CLASS: Record<HelpOrigin, string> = {
  method: 'badge-lilac',
  user_rule: 'badge-green',
  app_choice: 'badge-yellow',
};

interface PopoverEntry {
  level: number; // 1, 2 ou 3
  topicId: HelpTopicId;
  anchorRect: RectLike;
  locked: boolean;
  instanceId: number;
}

interface HelpContextValue {
  enabled: boolean;
  lockDelayMs: number;
  isMobile: boolean;
  liveData: HelpLiveData;
  scheduleHoverOpen: (topicId: HelpTopicId, anchorEl: HTMLElement, level: number) => void;
  cancelHoverLeave: (level: number) => void;
  openAndLockDesktop: (topicId: HelpTopicId, anchorEl: HTMLElement, level: number) => void;
  closeFromLevel: (level: number) => void;
  closeAll: () => void;
  openMobileSheet: (topicId: HelpTopicId, pushHistory?: boolean) => void;
}

const HelpContext = createContext<HelpContextValue | null>(null);

export function useHelpContext(): HelpContextValue {
  const ctx = useContext(HelpContext);
  if (!ctx) {
    throw new Error('HelpTerm/HelpCardButton deve ser usado dentro de <HelpProvider>.');
  }
  return ctx;
}

function useIsMobileHelpMode(): boolean {
  const getMatch = () => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(max-width: 767px), (hover: none) and (pointer: coarse)').matches;
  };
  const [isMobile, setIsMobile] = useState(getMatch);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 767px), (hover: none) and (pointer: coarse)');
    const handler = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    setIsMobile(mq.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  return isMobile;
}

interface HelpProviderProps {
  settings?: HelpTooltipSettings;
  liveData: HelpLiveData;
  children: ReactNode;
}

export function HelpProvider({ settings, liveData, children }: HelpProviderProps) {
  const enabled = settings?.enabled !== false;
  const lockDelayMs = Math.max(
    300,
    Math.min(5000, Math.round(settings?.lockDelayMs ?? DEFAULT_LOCK_MS)),
  );
  const isMobile = useIsMobileHelpMode();

  const [popovers, setPopovers] = useState<PopoverEntry[]>([]);
  const [sheetHistory, setSheetHistory] = useState<HelpTopicId[]>([]);

  const instanceSeqRef = useRef(1);
  const openTimerRef = useRef<number | null>(null);
  const lockTimerRef = useRef<number | null>(null);
  const activeHoverLevelRef = useRef<number | null>(null);

  const clearTimers = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (lockTimerRef.current !== null) {
      window.clearTimeout(lockTimerRef.current);
      lockTimerRef.current = null;
    }
  }, []);

  const closeAll = useCallback(() => {
    clearTimers();
    activeHoverLevelRef.current = null;
    setPopovers([]);
    setSheetHistory([]);
  }, [clearTimers]);

  const closeFromLevel = useCallback(
    (level: number) => {
      clearTimers();
      activeHoverLevelRef.current = null;
      setPopovers((prev) => prev.filter((p) => p.level < level));
    },
    [clearTimers],
  );

  // Se desativar as caixas nas configurações, fecha qualquer caixa aberta
  useEffect(() => {
    if (!enabled) closeAll();
  }, [enabled, closeAll]);

  // Limpa timers ao desmontar
  useEffect(() => () => clearTimers(), [clearTimers]);

  // Fecha com Esc (remove nível mais alto) ou clique fora
  useEffect(() => {
    if (popovers.length === 0 && sheetHistory.length === 0) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (sheetHistory.length > 0) {
        setSheetHistory([]);
        return;
      }
      setPopovers((prev) => {
        if (prev.length === 0) return prev;
        return prev.slice(0, prev.length - 1);
      });
    };

    const onMouseDown = (e: MouseEvent) => {
      if (sheetHistory.length > 0) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('.help-popover') || target.closest('.help-term') || target.closest('.help-card-btn')) {
        return;
      }
      closeAll();
    };

    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, [popovers.length, sheetHistory.length, closeAll]);

  const scheduleHoverOpen = useCallback(
    (topicId: HelpTopicId, anchorEl: HTMLElement, level: number) => {
      if (!enabled || isMobile || level > MAX_LEVEL) return;
      clearTimers();
      activeHoverLevelRef.current = level;

      openTimerRef.current = window.setTimeout(() => {
        const rect = getAnchorRectForLevel(anchorEl, level);
        const instanceId = instanceSeqRef.current++;
        setPopovers((prev) => {
          const kept = prev.filter((p) => p.level < level);
          return [...kept, { level, topicId, anchorRect: rect, locked: false, instanceId }];
        });

        lockTimerRef.current = window.setTimeout(() => {
          setPopovers((prev) =>
            prev.map((p) => (p.instanceId === instanceId ? { ...p, locked: true } : p)),
          );
          activeHoverLevelRef.current = null;
        }, lockDelayMs);
      }, HOVER_OPEN_DELAY_MS);
    },
    [enabled, isMobile, lockDelayMs, clearTimers],
  );

  const cancelHoverLeave = useCallback(
    (level: number) => {
      if (activeHoverLevelRef.current !== level) return;
      clearTimers();
      activeHoverLevelRef.current = null;
      // Fecha apenas se ainda NÃO travou nesse nível
      setPopovers((prev) => {
        const target = prev.find((p) => p.level === level);
        if (!target || target.locked) return prev;
        return prev.filter((p) => p.level < level);
      });
    },
    [clearTimers],
  );

  const openAndLockDesktop = useCallback(
    (topicId: HelpTopicId, anchorEl: HTMLElement, level: number) => {
      if (!enabled || level > MAX_LEVEL) return;
      clearTimers();
      activeHoverLevelRef.current = null;
      const rect = getAnchorRectForLevel(anchorEl, level);
      const instanceId = instanceSeqRef.current++;
      setPopovers((prev) => {
        const kept = prev.filter((p) => p.level < level);
        return [...kept, { level, topicId, anchorRect: rect, locked: true, instanceId }];
      });
    },
    [enabled, clearTimers],
  );

  const openMobileSheet = useCallback(
    (topicId: HelpTopicId, pushHistory = false) => {
      if (!enabled) return;
      setSheetHistory((prev) => (pushHistory && prev.length > 0 ? [...prev, topicId] : [topicId]));
    },
    [enabled],
  );

  const value = useMemo<HelpContextValue>(
    () => ({
      enabled,
      lockDelayMs,
      isMobile,
      liveData,
      scheduleHoverOpen,
      cancelHoverLeave,
      openAndLockDesktop,
      closeFromLevel,
      closeAll,
      openMobileSheet,
    }),
    [
      enabled,
      lockDelayMs,
      isMobile,
      liveData,
      scheduleHoverOpen,
      cancelHoverLeave,
      openAndLockDesktop,
      closeFromLevel,
      closeAll,
      openMobileSheet,
    ],
  );

  const currentSheetTopicId = sheetHistory[sheetHistory.length - 1] ?? null;

  return (
    <HelpContext.Provider value={value}>
      {children}

      {/* Popovers no PC (até 3 níveis) */}
      {enabled &&
        !isMobile &&
        popovers.length > 0 &&
        createPortal(
          <>
            {popovers.map((entry) => (
              <DesktopHelpPopover
                key={entry.instanceId}
                entry={entry}
                lockDelayMs={lockDelayMs}
                liveData={liveData}
                onClose={() => closeFromLevel(entry.level)}
              />
            ))}
          </>,
          document.body,
        )}

      {/* Painel inferior no celular */}
      {enabled &&
        currentSheetTopicId &&
        createPortal(
          <div
            className="help-sheet-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Ajuda contextual"
            onClick={(e) => {
              if (e.target === e.currentTarget) setSheetHistory([]);
            }}
          >
            <div className="help-sheet-panel">
              <div className="help-sheet-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {sheetHistory.length > 1 && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setSheetHistory((prev) => prev.slice(0, prev.length - 1))}
                      style={{ minHeight: 38 }}
                    >
                      <ArrowLeft size={15} />
                      <span>Voltar</span>
                    </button>
                  )}
                  <strong style={{ fontSize: 15 }}>
                    {getHelpTopic(currentSheetTopicId, liveData).title}
                  </strong>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Fechar ajuda"
                  onClick={() => setSheetHistory([])}
                  style={{ width: 44, height: 44 }}
                >
                  <X size={18} />
                </button>
              </div>
              <div className="help-sheet-body">
                <HelpTopicBody
                  topicId={currentSheetTopicId}
                  liveData={liveData}
                  nextLevel={2}
                  isMobile
                />
              </div>
            </div>
          </div>,
          document.body,
        )}
    </HelpContext.Provider>
  );
}

interface HelpTopicBodyProps {
  topicId: HelpTopicId;
  liveData: HelpLiveData;
  nextLevel: number;
  isMobile: boolean;
}

function HelpInlineText({
  text,
  nextLevel,
}: {
  text: string;
  nextLevel: number;
}) {
  const segments = useMemo(() => parseHelpInlineSegments(text), [text]);
  return (
    <>
      {segments.map((seg, idx) =>
        seg.kind === 'text' ? (
          <span key={idx}>{seg.text}</span>
        ) : nextLevel <= MAX_LEVEL ? (
          <HelpTerm key={`${seg.topicId}-${idx}`} topicId={seg.topicId} level={nextLevel}>
            {seg.label}
          </HelpTerm>
        ) : (
          <span key={idx}>{seg.label}</span>
        ),
      )}
    </>
  );
}

function HelpTopicBody({ topicId, liveData, nextLevel }: HelpTopicBodyProps) {
  const topic = useMemo(() => getHelpTopic(topicId, liveData), [topicId, liveData]);
  return (
    <div className="help-topic-sections">
      <div className="help-section">
        <span className="help-section-label">O que é</span>
        <p className="help-section-text">
          <HelpInlineText text={topic.whatIs} nextLevel={nextLevel} />
        </p>
      </div>

      <div className="help-section">
        <span className="help-section-label">Para que serve</span>
        <p className="help-section-text">
          <HelpInlineText text={topic.whatFor} nextLevel={nextLevel} />
        </p>
      </div>

      <div className="help-section">
        <span className="help-section-label">Como calculamos</span>
        <div className="help-formula font-mono-num">{topic.formula}</div>
        <p className="help-section-text" style={{ marginTop: 4 }}>
          <HelpInlineText text={topic.example} nextLevel={nextLevel} />
        </p>
      </div>

      <div className="help-section">
        <div className="row-between" style={{ gap: 6, flexWrap: 'wrap' }}>
          <span className="help-section-label">Fonte</span>
          <span className={`badge ${ORIGIN_BADGE_CLASS[topic.origin]}`} style={{ fontSize: 10 }}>
            {topic.originLabel}
          </span>
        </div>
        <p className="help-section-text">
          <HelpInlineText text={topic.sourceDetail} nextLevel={nextLevel} />
        </p>
        <div className="help-code-ref font-mono-num">{topic.codeLocation}</div>
      </div>
    </div>
  );
}

function DesktopHelpPopover({
  entry,
  lockDelayMs,
  liveData,
  onClose,
}: {
  entry: PopoverEntry;
  lockDelayMs: number;
  liveData: HelpLiveData;
  onClose: () => void;
}) {
  const popRef = useRef<HTMLDivElement | null>(null);
  const topic = useMemo(() => getHelpTopic(entry.topicId, liveData), [entry.topicId, liveData]);
  const [pos, setPos] = useState(() =>
    computePopoverPosition(
      entry.anchorRect,
      { width: 320, height: 340 },
      {
        width: typeof window !== 'undefined' ? window.innerWidth : 1280,
        height: typeof window !== 'undefined' ? window.innerHeight : 800,
      },
    ),
  );

  useLayoutEffect(() => {
    const el = popRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setPos(
      computePopoverPosition(
        entry.anchorRect,
        { width: Math.min(320, rect.width || 320), height: rect.height || 340 },
        { width: window.innerWidth, height: window.innerHeight },
      ),
    );
  }, [entry.anchorRect, entry.topicId, entry.locked]);

  return (
    <div
      ref={popRef}
      role="dialog"
      aria-label={`Ajuda: ${topic.title}`}
      data-help-level={entry.level}
      data-help-locked={entry.locked ? 'true' : 'false'}
      className={`help-popover ${entry.locked ? 'is-locked' : ''}`}
      style={{
        left: `${pos.left}px`,
        top: `${pos.top}px`,
        maxHeight: `${pos.maxHeight}px`,
        zIndex: 1100 + entry.level * 10,
      }}
    >
      <div className="help-popover-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 13 }}>{topic.title}</strong>
          {entry.locked && (
            <span className="help-locked-tag">
              <Lock size={10} /> Travada
            </span>
          )}
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label={`Fechar ajuda ${topic.title}`}
          onClick={onClose}
          style={{ width: 24, height: 24, flexShrink: 0 }}
        >
          <X size={13} />
        </button>
      </div>

      {!entry.locked && (
        <div className="help-lock-track" aria-hidden="true">
          <div
            className="help-lock-fill"
            style={{ animationDuration: `${lockDelayMs}ms` }}
          />
        </div>
      )}

      <div className="help-popover-body">
        <HelpTopicBody
          topicId={entry.topicId}
          liveData={liveData}
          nextLevel={entry.level + 1}
          isMobile={false}
        />
      </div>
    </div>
  );
}

interface HelpTermProps {
  topicId: HelpTopicId;
  level?: number;
  className?: string;
  children: ReactNode;
}

export function HelpTerm({ topicId, level = 1, className, children }: HelpTermProps) {
  const { enabled, isMobile, scheduleHoverOpen, cancelHoverLeave, openAndLockDesktop, openMobileSheet } =
    useHelpContext();
  const ref = useRef<HTMLSpanElement | null>(null);

  if (!enabled) {
    return <span className={className}>{children}</span>;
  }

  return (
    <span
      ref={ref}
      role="button"
      tabIndex={0}
      data-help-topic={topicId}
      className={`help-term ${className ?? ''}`}
      onMouseEnter={() => {
        if (!isMobile && ref.current) scheduleHoverOpen(topicId, ref.current, level);
      }}
      onMouseLeave={() => {
        if (!isMobile) cancelHoverLeave(level);
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (isMobile) {
          openMobileSheet(topicId, level > 1);
        } else if (ref.current) {
          openAndLockDesktop(topicId, ref.current, level);
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          if (isMobile) {
            openMobileSheet(topicId, level > 1);
          } else if (ref.current) {
            openAndLockDesktop(topicId, ref.current, level);
          }
        }
      }}
    >
      {children}
    </span>
  );
}

interface HelpCardButtonProps {
  topicId: HelpTopicId;
  label?: string;
}

export function HelpCardButton({ topicId, label = 'Ajuda sobre este card' }: HelpCardButtonProps) {
  const { enabled, isMobile, openAndLockDesktop, openMobileSheet } = useHelpContext();
  const ref = useRef<HTMLButtonElement | null>(null);

  if (!enabled) return null;

  return (
    <button
      ref={ref}
      type="button"
      className="help-card-btn"
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.stopPropagation();
        if (isMobile) {
          openMobileSheet(topicId, false);
        } else if (ref.current) {
          openAndLockDesktop(topicId, ref.current, 1);
        }
      }}
    >
      <HelpCircle size={18} />
    </button>
  );
}
