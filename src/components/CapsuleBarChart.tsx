export interface CapsuleBarItem {
  label: string;
  valueLabel: string;
  percent: number; // 0 a 100
  color: string;
  detail?: string;
}

export const PASTEL_PALETTE = ['#F4D6E8', '#D5EBC8', '#F3F0B5', '#D9CEF5', '#CFE3F6'];

interface CapsuleBarChartProps {
  items: CapsuleBarItem[];
  emptyText?: string;
  showLegend?: boolean;
}

export function CapsuleBarChart({
  items,
  emptyText = 'Sem dados suficientes para exibir o gráfico ainda.',
  showLegend = true,
}: CapsuleBarChartProps) {
  if (!items.length) {
    return <div className="empty-state">{emptyText}</div>;
  }

  return (
    <div>
      <div className="capsule-chart-grid">
        {items.map((item, idx) => {
          const heightPct = Math.max(6, Math.min(100, item.percent));
          const color = item.color || PASTEL_PALETTE[idx % PASTEL_PALETTE.length];
          return (
            <div key={`${item.label}-${idx}`} className="capsule-col" title={`${item.label}: ${item.detail ?? item.valueLabel}`}>
              <span className="capsule-pct">{item.valueLabel}</span>
              <div className="capsule-track">
                <div
                  className="capsule-fill"
                  style={{ height: `${heightPct}%`, backgroundColor: color }}
                />
              </div>
              {!showLegend && (
                <span className="text-xs text-muted" style={{ fontSize: 11 }}>
                  {item.label}
                </span>
              )}
            </div>
          );
        })}
      </div>

      {showLegend && (
        <div className="capsule-legend">
          {items.map((item, idx) => (
            <div key={`leg-${item.label}-${idx}`} className="capsule-legend-item">
              <span
                className="legend-dot"
                style={{ backgroundColor: item.color || PASTEL_PALETTE[idx % PASTEL_PALETTE.length] }}
              />
              <span>
                {item.label}
                {item.detail ? ` (${item.detail})` : ''}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
