import { ArrowDown, ArrowUp, Info } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Modal } from './Modal';
import { formatBRL, formatPercent } from '../domain/money';
import {
  buildComparedStockRows,
  sortComparedStocks,
  type SortDirection,
  type StockCompareSortKey,
  type StockRankingResult,
} from '../domain/stocks';

interface StockCompareModalProps {
  open: boolean;
  onClose: () => void;
  ranking: StockRankingResult;
  defaultMinYieldPercent: number;
}

type CompareGroupFilter = 'all' | 'portfolio' | 'watching';

const COLUMNS: {
  key: StockCompareSortKey;
  label: string;
  align: 'left' | 'right';
  defaultDir: SortDirection;
}[] = [
  { key: 'ticker', label: 'Ação', align: 'left', defaultDir: 'asc' },
  { key: 'score', label: 'Pontos', align: 'right', defaultDir: 'desc' },
  { key: 'price', label: 'Preço', align: 'right', defaultDir: 'desc' },
  { key: 'ceiling', label: 'Teto', align: 'right', defaultDir: 'desc' },
  { key: 'margin', label: 'Margem', align: 'right', defaultDir: 'desc' },
  { key: 'yield', label: 'Yield', align: 'right', defaultDir: 'desc' },
  { key: 'level', label: 'Nível', align: 'right', defaultDir: 'desc' },
  { key: 'nextLevelCost', label: 'Próx. nível', align: 'right', defaultDir: 'asc' },
  { key: 'weight', label: 'Peso', align: 'right', defaultDir: 'desc' },
  { key: 'graham', label: 'Graham', align: 'right', defaultDir: 'desc' },
];

export function StockCompareModal({
  open,
  onClose,
  ranking,
  defaultMinYieldPercent,
}: StockCompareModalProps) {
  const [sortKey, setSortKey] = useState<StockCompareSortKey>('score');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');
  const [groupFilter, setGroupFilter] = useState<CompareGroupFilter>('all');

  const allRowsRaw = useMemo(() => buildComparedStockRows(ranking), [ranking]);
  const portfolioCount = useMemo(
    () => allRowsRaw.filter((r) => r.evaluated.inPortfolio).length,
    [allRowsRaw],
  );
  const watchingCount = allRowsRaw.length - portfolioCount;

  const allRows = useMemo(() => {
    if (groupFilter === 'portfolio') return allRowsRaw.filter((r) => r.evaluated.inPortfolio);
    if (groupFilter === 'watching') return allRowsRaw.filter((r) => !r.evaluated.inPortfolio);
    return allRowsRaw;
  }, [allRowsRaw, groupFilter]);

  const sortedRows = useMemo(
    () => sortComparedStocks(allRows, sortKey, sortDir),
    [allRows, sortKey, sortDir],
  );

  const maxPriceOrCeiling = useMemo(
    () =>
      Math.max(
        1,
        ...allRows.map((r) =>
          Math.max(r.evaluated.item.currentPriceCents, r.evaluated.effectiveCeilingCents ?? 0),
        ),
      ),
    [allRows],
  );

  const maxYield = useMemo(
    () =>
      Math.max(
        defaultMinYieldPercent * 1.2,
        10,
        ...allRows.map((r) => r.evaluated.dividendYieldPercent),
      ),
    [allRows, defaultMinYieldPercent],
  );

  const yieldRefLeft = Math.min(100, (defaultMinYieldPercent / maxYield) * 100);

  function handleSortClick(key: StockCompareSortKey, defaultDir: SortDirection) {
    if (sortKey === key) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(key);
      setSortDir(defaultDir);
    }
  }

  return (
    <Modal open={open} title="Comparar ações" variant="compare" onClose={onClose}>
      <div className="form-stack" style={{ gap: 14 }}>
        <div className="alert alert-lilac" style={{ fontSize: 12 }}>
          <Info size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>
            Comparativo educativo para apoio à decisão — <strong>não constitui recomendação de investimento</strong>.
          </span>
        </div>

        {allRowsRaw.length > 0 && (
          <div className="subtabs" role="tablist" aria-label="Filtrar ações comparadas">
            <button
              type="button"
              role="tab"
              aria-selected={groupFilter === 'all'}
              className={`subtab-btn ${groupFilter === 'all' ? 'active' : ''}`}
              onClick={() => setGroupFilter('all')}
            >
              Todos ({allRowsRaw.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={groupFilter === 'portfolio'}
              className={`subtab-btn ${groupFilter === 'portfolio' ? 'active' : ''}`}
              onClick={() => setGroupFilter('portfolio')}
            >
              Carteira ({portfolioCount})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={groupFilter === 'watching'}
              className={`subtab-btn ${groupFilter === 'watching' ? 'active' : ''}`}
              onClick={() => setGroupFilter('watching')}
            >
              Observando ({watchingCount})
            </button>
          </div>
        )}

        {allRows.length === 0 ? (
          <div className="empty-state">
            {allRowsRaw.length === 0
              ? 'Cadastre pelo menos uma ação para comparar.'
              : 'Nenhuma ação neste filtro.'}
          </div>
        ) : (
          <>
            {/* 3 gráficos comparativos */}
            <div className="compare-charts-grid">
              {/* 1) Preço × Preço-teto */}
              <div className="compare-chart-card">
                <h3 className="compare-chart-title">Preço × Preço-teto</h3>
                <div className="text-xs text-muted">
                  Verde: abaixo do teto • Vermelho: acima do teto • Lilás: teto
                </div>
                <div className="form-stack" style={{ gap: 10 }}>
                  {allRows.map((row) => {
                    const ev = row.evaluated;
                    const priceW = Math.min(100, (ev.item.currentPriceCents / maxPriceOrCeiling) * 100);
                    const ceilingW =
                      ev.effectiveCeilingCents && ev.effectiveCeilingCents > 0
                        ? Math.min(100, (ev.effectiveCeilingCents / maxPriceOrCeiling) * 100)
                        : 0;
                    return (
                      <div key={ev.item.id} className="compare-dual-row">
                        <div className="row-between text-xs">
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            <strong>{ev.item.ticker}</strong>
                            <span className={`badge ${ev.inPortfolio ? 'badge-green' : 'badge-lilac'}`}>
                              {ev.inPortfolio ? 'Carteira' : 'Observando'}
                            </span>
                          </span>
                          <span className={ev.isAboveCeiling ? 'text-danger' : 'text-positive'}>
                            {ev.marginToCeilingPercent !== null
                              ? `${formatPercent(ev.marginToCeilingPercent)}`
                              : 'Sem teto'}
                          </span>
                        </div>
                        <div className="compare-mini-track" title={`Preço: ${formatBRL(ev.item.currentPriceCents)}`}>
                          <div
                            className="compare-mini-fill"
                            style={{
                              width: `${priceW}%`,
                              backgroundColor: ev.isAboveCeiling ? 'var(--danger)' : 'var(--positive)',
                            }}
                          />
                        </div>
                        <div
                          className="compare-mini-track"
                          title={`Teto (${ev.ceilingSource === 'manual' ? 'Manual' : 'Bazin'}): ${
                            ev.effectiveCeilingCents ? formatBRL(ev.effectiveCeilingCents) : '—'
                          }`}
                        >
                          <div
                            className="compare-mini-fill"
                            style={{
                              width: `${ceilingW}%`,
                              backgroundColor: 'var(--accent-lilac)',
                              opacity: 0.78,
                            }}
                          />
                        </div>
                        <div className="row-between text-xs text-muted font-mono-num">
                          <span>P: {ev.item.currentPriceCents > 0 ? formatBRL(ev.item.currentPriceCents) : '—'}</span>
                          <span>
                            T: {ev.effectiveCeilingCents ? formatBRL(ev.effectiveCeilingCents) : '—'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 2) Dividend Yield (12m) */}
              <div className="compare-chart-card">
                <h3 className="compare-chart-title">Dividend Yield (12m)</h3>
                <div className="text-xs text-muted">
                  Linha branca: yield mínimo Bazin ({formatPercent(defaultMinYieldPercent)})
                </div>
                <div className="form-stack" style={{ gap: 10 }}>
                  {allRows.map((row) => {
                    const ev = row.evaluated;
                    const yW = Math.min(100, (ev.dividendYieldPercent / maxYield) * 100);
                    const aboveMin = ev.dividendYieldPercent >= defaultMinYieldPercent;
                    return (
                      <div key={ev.item.id} className="compare-dual-row">
                        <div className="row-between text-xs">
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            <strong>{ev.item.ticker}</strong>
                            <span className={`badge ${ev.inPortfolio ? 'badge-green' : 'badge-lilac'}`}>
                              {ev.inPortfolio ? 'Carteira' : 'Observando'}
                            </span>
                          </span>
                          <span className={`font-mono-num ${aboveMin ? 'text-positive' : 'text-warning'}`}>
                            {formatPercent(ev.dividendYieldPercent)}
                          </span>
                        </div>
                        <div className="compare-mini-track">
                          <div
                            className="compare-mini-fill"
                            style={{
                              width: `${yW}%`,
                              backgroundColor: aboveMin ? 'var(--positive)' : 'var(--warning)',
                            }}
                          />
                          <div
                            className="compare-ref-line"
                            style={{ left: `${yieldRefLeft}%` }}
                            title={`Mínimo Bazin: ${formatPercent(defaultMinYieldPercent)}`}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 3) Níveis */}
              <div className="compare-chart-card">
                <h3 className="compare-chart-title">Níveis (atual → alvo)</h3>
                <div className="text-xs text-muted">
                  Progresso até o próximo nível de dividendos
                </div>
                <div className="form-stack" style={{ gap: 10 }}>
                  {allRows.map((row) => {
                    const ev = row.evaluated;
                    const progressPct =
                      ev.isLevelCalculable && ev.sharesForTargetLevel && ev.sharesForTargetLevel > 0
                        ? Math.min(100, Math.round((ev.item.quantity / ev.sharesForTargetLevel) * 100))
                        : 0;
                    return (
                      <div key={ev.item.id} className="compare-dual-row">
                        <div className="row-between text-xs">
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            <strong>{ev.item.ticker}</strong>
                            <span className={`badge ${ev.inPortfolio ? 'badge-green' : 'badge-lilac'}`}>
                              {ev.inPortfolio ? 'Carteira' : 'Observando'}
                            </span>
                          </span>
                          <span className="font-mono-num text-muted">
                            {ev.isLevelCalculable
                              ? `Nv. ${ev.currentLevel} → ${ev.targetLevel} (${progressPct}%)`
                              : 'não calculável'}
                          </span>
                        </div>
                        <div className="compare-mini-track">
                          <div
                            className="compare-mini-fill"
                            style={{
                              width: `${progressPct}%`,
                              background: 'var(--gradient-progress)',
                            }}
                          />
                        </div>
                        <div className="row-between text-xs text-muted font-mono-num">
                          <span>
                            {ev.isLevelCalculable
                              ? `Faltam ${ev.sharesMissingForTargetLevel} ações`
                              : 'Sem dividendo'}
                          </span>
                          <span>
                            {ev.nextLevelCostCents !== null ? formatBRL(ev.nextLevelCostCents) : '—'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Tabela ordenável */}
            <div className="form-stack" style={{ gap: 6 }}>
              <span className="card-label">
                Tabela comparativa (clique no cabeçalho para ordenar)
              </span>
              <div className="sim-table-wrap">
                <table className="sim-table" style={{ minWidth: 880 }}>
                  <thead>
                    <tr>
                      {COLUMNS.map((col) => {
                        const isActive = sortKey === col.key;
                        return (
                          <th
                            key={col.key}
                            style={{ textAlign: col.align }}
                            aria-sort={
                              isActive ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'
                            }
                          >
                            <button
                              type="button"
                              className={`compare-sort-btn ${isActive ? 'is-active' : ''}`}
                              onClick={() => handleSortClick(col.key, col.defaultDir)}
                            >
                              <span>{col.label}</span>
                              {isActive &&
                                (sortDir === 'asc' ? (
                                  <ArrowUp size={12} />
                                ) : (
                                  <ArrowDown size={12} />
                                ))}
                            </button>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {sortedRows.map((row) => {
                      const ev = row.evaluated;
                      return (
                        <tr key={ev.item.id}>
                          <td>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              {row.rank !== null ? (
                                <span className="badge badge-lilac">#{row.rank}</span>
                              ) : (
                                <span className="badge badge-yellow">Fora</span>
                              )}
                              <strong>{ev.item.ticker}</strong>
                              <span className={`badge ${ev.inPortfolio ? 'badge-green' : 'badge-lilac'}`}>
                                {ev.inPortfolio ? 'Carteira' : 'Observando'}
                              </span>
                            </div>
                          </td>
                          <td>
                            {row.totalScore !== null ? (
                              <strong className="text-positive">
                                {row.totalScore.toFixed(1).replace('.', ',')}
                              </strong>
                            ) : (
                              <span className="text-muted">—</span>
                            )}
                          </td>
                          <td>
                            {ev.item.currentPriceCents > 0
                              ? formatBRL(ev.item.currentPriceCents)
                              : '—'}
                          </td>
                          <td>
                            {ev.effectiveCeilingCents ? formatBRL(ev.effectiveCeilingCents) : '—'}
                          </td>
                          <td
                            className={
                              ev.isAboveCeiling
                                ? 'text-danger'
                                : ev.marginToCeilingPercent !== null
                                  ? 'text-positive'
                                  : 'text-muted'
                            }
                          >
                            {ev.marginToCeilingPercent !== null
                              ? formatPercent(ev.marginToCeilingPercent)
                              : '—'}
                          </td>
                          <td>{formatPercent(ev.dividendYieldPercent)}</td>
                          <td>
                            {ev.isLevelCalculable
                              ? `Nv. ${ev.currentLevel} → ${ev.targetLevel}`
                              : 'não calculável'}
                          </td>
                          <td>
                            {ev.nextLevelCostCents !== null
                              ? formatBRL(ev.nextLevelCostCents)
                              : 'não calculável'}
                          </td>
                          <td>{formatPercent(ev.portfolioWeightPercent)}</td>
                          <td>
                            {ev.grahamPriceCents !== null
                              ? formatBRL(ev.grahamPriceCents)
                              : 'N/A'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
