import { formatBRL } from '../domain/money';
import type { WidgetCashflowRow, WidgetDataPoint } from '../domain/chartWidgets';

interface DonutProps {
  points: WidgetDataPoint[];
  totalCents: number;
  palette: string[];
  centerLabel?: string;
  expanded?: boolean;
}

export function SimpleDonutChart({
  points,
  totalCents,
  palette,
  centerLabel = 'Total',
  expanded = false,
}: DonutProps) {
  const size = expanded ? 216 : 148;
  const stroke = expanded ? 26 : 20;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const sumValues = Math.max(1, points.reduce((s, p) => s + Math.max(0, p.valueCents), 0));

  let offset = 0;

  return (
    <div className={`donut-wrap ${expanded ? 'is-expanded' : ''}`}>
      <div className={`donut-svg-box ${expanded ? 'is-expanded' : ''}`}>
        <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} aria-hidden="true">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="rgba(255,255,255,0.06)"
            strokeWidth={stroke}
          />
          {points.map((p, idx) => {
            const frac = Math.max(0, p.valueCents) / sumValues;
            const dash = frac * circ;
            const curOffset = offset;
            offset += dash;
            const color = palette[idx % palette.length];
            return (
              <circle
                key={p.key}
                cx={size / 2}
                cy={size / 2}
                r={r}
                fill="none"
                stroke={color}
                strokeWidth={stroke}
                strokeDasharray={`${dash} ${circ - dash}`}
                strokeDashoffset={-curOffset}
                transform={`rotate(-90 ${size / 2} ${size / 2})`}
              />
            );
          })}
        </svg>
        <div className="donut-center">
          <span className="text-xs text-muted">{centerLabel}</span>
          <strong className="font-mono-num" style={{ fontSize: expanded ? 16 : 13 }}>
            {formatBRL(totalCents)}
          </strong>
        </div>
      </div>

      <div className={`donut-legend ${expanded ? 'is-expanded' : ''}`}>
        {points.map((p, idx) => (
          <div key={`leg-${p.key}`} className="donut-legend-row">
            <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
              <span
                className="legend-dot"
                style={{ backgroundColor: palette[idx % palette.length] }}
              />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {p.label}
              </span>
            </span>
            <span className="font-mono-num text-muted" style={{ fontSize: expanded ? 13 : 12 }}>
              {formatBRL(p.valueCents)} ({p.percent}%)
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

interface LineAreaProps {
  points: WidgetDataPoint[];
  color: string;
  area?: boolean;
  expanded?: boolean;
  cashflowRows?: WidgetCashflowRow[];
  incomeColor?: string;
  expenseColor?: string;
}

export function SimpleLineAreaChart({
  points,
  color,
  area = false,
  expanded = false,
  cashflowRows,
  incomeColor = '#86EFAC',
  expenseColor = '#F4D6E8',
}: LineAreaProps) {
  const w = expanded ? 640 : 380;
  const h = expanded ? 230 : 148;
  const padX = expanded ? 32 : 24;
  const padTop = expanded ? 18 : 14;
  const padBottom = expanded ? 30 : 26;
  const dotRadius = expanded ? 5 : 3.5;
  const labelFontSize = expanded ? '12' : '10';
  const plotW = w - padX * 2;
  const plotH = h - padTop - padBottom;

  if (cashflowRows && cashflowRows.length > 0) {
    const maxVal = Math.max(
      1,
      ...cashflowRows.flatMap((r) => [r.incomeCents, r.expenseCents]),
    );
    const stepX = cashflowRows.length > 1 ? plotW / (cashflowRows.length - 1) : 0;
    const toCoord = (idx: number, val: number) => ({
      x: cashflowRows.length > 1 ? padX + idx * stepX : w / 2,
      y: padTop + plotH - (val / maxVal) * plotH,
    });

    const incPts = cashflowRows.map((r, i) => toCoord(i, r.incomeCents));
    const expPts = cashflowRows.map((r, i) => toCoord(i, r.expenseCents));
    const incLine = incPts.map((p) => `${p.x},${p.y}`).join(' ');
    const expLine = expPts.map((p) => `${p.x},${p.y}`).join(' ');
    const baseY = padTop + plotH;

    return (
      <div>
        <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
          <line x1={padX} y1={baseY} x2={w - padX} y2={baseY} stroke="rgba(255,255,255,0.1)" />
          {area && incPts.length > 1 && (
            <polygon
              points={`${incPts[0].x},${baseY} ${incLine} ${incPts[incPts.length - 1].x},${baseY}`}
              fill={incomeColor}
              fillOpacity={0.18}
            />
          )}
          {area && expPts.length > 1 && (
            <polygon
              points={`${expPts[0].x},${baseY} ${expLine} ${expPts[expPts.length - 1].x},${baseY}`}
              fill={expenseColor}
              fillOpacity={0.18}
            />
          )}
          {incPts.length > 1 && (
            <polyline fill="none" stroke={incomeColor} strokeWidth={2.5} points={incLine} />
          )}
          {expPts.length > 1 && (
            <polyline fill="none" stroke={expenseColor} strokeWidth={2.5} points={expLine} />
          )}
          {incPts.map((p, i) => (
            <circle key={`ic-${i}`} cx={p.x} cy={p.y} r={dotRadius} fill={incomeColor} />
          ))}
          {expPts.map((p, i) => (
            <circle key={`ec-${i}`} cx={p.x} cy={p.y} r={dotRadius} fill={expenseColor} />
          ))}
          {cashflowRows.map((r, i) => (
            <text
              key={`lb-${r.month}`}
              x={cashflowRows.length > 1 ? padX + i * stepX : w / 2}
              y={h - 6}
              textAnchor="middle"
              fill="var(--text-muted)"
              fontSize={labelFontSize}
            >
              {r.label}
            </text>
          ))}
        </svg>
        <div className="row-wrap text-xs mt-1">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span className="legend-dot" style={{ backgroundColor: incomeColor }} />
            Ganhos
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span className="legend-dot" style={{ backgroundColor: expenseColor }} />
            Gastos
          </span>
        </div>
      </div>
    );
  }

  const maxVal = Math.max(1, ...points.map((p) => Math.max(0, p.valueCents)));
  const stepX = points.length > 1 ? plotW / (points.length - 1) : 0;
  const coords = points.map((p, i) => ({
    x: points.length > 1 ? padX + i * stepX : w / 2,
    y: padTop + plotH - (Math.max(0, p.valueCents) / maxVal) * plotH,
    label: p.label,
    val: p.valueCents,
  }));
  const lineStr = coords.map((p) => `${p.x},${p.y}`).join(' ');
  const baseY = padTop + plotH;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
      <line x1={padX} y1={baseY} x2={w - padX} y2={baseY} stroke="rgba(255,255,255,0.1)" />
      {area && coords.length > 1 && (
        <polygon
          points={`${coords[0].x},${baseY} ${lineStr} ${coords[coords.length - 1].x},${baseY}`}
          fill={color}
          fillOpacity={0.2}
        />
      )}
      {coords.length > 1 && (
        <polyline fill="none" stroke={color} strokeWidth={2.5} points={lineStr} />
      )}
      {coords.map((p, i) => (
        <g key={`pt-${i}`}>
          <circle cx={p.x} cy={p.y} r={dotRadius} fill={color}>
            <title>{`${p.label}: ${formatBRL(p.val)}`}</title>
          </circle>
          <text
            x={p.x}
            y={h - 6}
            textAnchor="middle"
            fill="var(--text-muted)"
            fontSize={labelFontSize}
          >
            {p.label}
          </text>
        </g>
      ))}
    </svg>
  );
}
