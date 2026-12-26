import { BookOpen, Info } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Modal } from './Modal';
import {
  buildCalculationTransparencyReport,
  ORIGIN_LABELS,
  SECTION_LABELS,
  type CalculationOrigin,
  type TransparencyLiveContext,
  type TransparencySectionKey,
} from '../domain/transparency';

interface TransparencyModalProps {
  open: boolean;
  onClose: () => void;
  context: TransparencyLiveContext;
}

const ORIGIN_BADGE_CLASS: Record<CalculationOrigin, string> = {
  method: 'badge-lilac',
  user_rule: 'badge-green',
  app_choice: 'badge-yellow',
};

const SECTION_ORDER: TransparencySectionKey[] = [
  'stocks',
  'ranking',
  'simulator',
  'emergency',
];

const ORIGIN_ORDER: CalculationOrigin[] = ['method', 'user_rule', 'app_choice'];

export function TransparencyModal({ open, onClose, context }: TransparencyModalProps) {
  const [sectionFilter, setSectionFilter] = useState<'all' | TransparencySectionKey>('all');
  const [originFilter, setOriginFilter] = useState<'all' | CalculationOrigin>('all');

  const entries = useMemo(() => buildCalculationTransparencyReport(context), [context]);

  const filtered = useMemo(
    () =>
      entries.filter(
        (e) =>
          (sectionFilter === 'all' || e.section === sectionFilter) &&
          (originFilter === 'all' || e.origin === originFilter),
      ),
    [entries, sectionFilter, originFilter],
  );

  return (
    <Modal open={open} title="Como calculamos" variant="compare" onClose={onClose}>
      <div className="form-stack" style={{ gap: 14 }}>
        <div className="alert alert-lilac" style={{ fontSize: 12 }}>
          <Info size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>
            Cada item abaixo reflete <strong>exatamente o que está implementado no código</strong> deste app, já com os seus pesos e parâmetros atuais. Uso educativo e apoio à decisão — <strong>não constitui recomendação de investimento</strong>.
          </span>
        </div>

        {/* Filtros por seção */}
        <div className="form-stack" style={{ gap: 8 }}>
          <div className="row-wrap" style={{ gap: 6 }}>
            <button
              type="button"
              aria-pressed={sectionFilter === 'all'}
              className={`btn btn-sm ${sectionFilter === 'all' ? 'btn-primary' : ''}`}
              onClick={() => setSectionFilter('all')}
            >
              Todos ({entries.length})
            </button>
            {SECTION_ORDER.map((key) => {
              const count = entries.filter((e) => e.section === key).length;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={sectionFilter === key}
                  className={`btn btn-sm ${sectionFilter === key ? 'btn-primary' : ''}`}
                  onClick={() => setSectionFilter(key)}
                >
                  {SECTION_LABELS[key]} ({count})
                </button>
              );
            })}
          </div>

          <div className="row-wrap" style={{ gap: 6 }}>
            <button
              type="button"
              aria-pressed={originFilter === 'all'}
              className={`btn btn-sm ${originFilter === 'all' ? 'btn-primary' : ''}`}
              onClick={() => setOriginFilter('all')}
            >
              Todas origens
            </button>
            {ORIGIN_ORDER.map((orig) => (
              <button
                key={orig}
                type="button"
                aria-pressed={originFilter === orig}
                className={`btn btn-sm ${originFilter === orig ? 'btn-primary' : ''}`}
                onClick={() => setOriginFilter(orig)}
              >
                {ORIGIN_LABELS[orig]}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="empty-state">
            Nenhum cálculo encontrado para os filtros selecionados.
          </div>
        ) : (
          <div className="list-stack" style={{ gap: 10 }}>
            {filtered.map((entry) => (
              <article
                key={entry.id}
                className="card card-compact form-stack"
                style={{ background: 'var(--surface-2)', boxShadow: 'none', gap: 8 }}
              >
                <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <BookOpen size={15} className="text-muted" />
                    <strong style={{ fontSize: 14 }}>{entry.title}</strong>
                    <span className="badge" style={{ fontSize: 10 }}>
                      {SECTION_LABELS[entry.section]}
                    </span>
                  </div>
                  <span className={`badge ${ORIGIN_BADGE_CLASS[entry.origin]}`}>
                    {ORIGIN_LABELS[entry.origin]}
                  </span>
                </div>

                <div className="text-xs text-muted">
                  <strong>Parâmetro:</strong> {entry.parameter}
                  {entry.weightOrValue && (
                    <>
                      {' '}
                      • <strong style={{ color: 'var(--text)' }}>{entry.weightOrValue}</strong>
                    </>
                  )}
                </div>

                <div
                  className="font-mono-num text-xs"
                  style={{
                    padding: '8px 10px',
                    borderRadius: 10,
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border)',
                    lineHeight: 1.5,
                  }}
                >
                  {entry.formula}
                </div>

                <div className="text-xs" style={{ color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                  <strong>Origem:</strong> {entry.originDetail}
                </div>

                <div className="row-between text-xs text-muted" style={{ flexWrap: 'wrap', gap: 6 }}>
                  <span>
                    <strong>Fonte:</strong> {entry.dataSource}
                  </span>
                  <span className="font-mono-num" style={{ opacity: 0.9 }}>
                    {entry.codeLocation}
                  </span>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}
