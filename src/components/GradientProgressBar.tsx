interface GradientProgressBarProps {
  percent: number;
  metaLeftLabel?: string;
  metaLeftValue?: string;
  metaCenterLabel?: string;
  metaCenterValue?: string;
  metaRightLabel?: string;
  metaRightValue?: string;
}

export function GradientProgressBar({
  percent,
  metaLeftLabel,
  metaLeftValue,
  metaCenterLabel,
  metaCenterValue,
  metaRightLabel,
  metaRightValue,
}: GradientProgressBarProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const hasMeta = metaLeftLabel || metaCenterLabel || metaRightLabel;

  return (
    <div className="gprogress-wrap">
      <div className="gprogress-ticks">
        <span>0%</span>
        <strong style={{ color: 'var(--text)' }}>{clamped}%</strong>
        <span>100%</span>
      </div>
      <div className="gprogress-track" role="progressbar" aria-valuenow={clamped} aria-valuemin={0} aria-valuemax={100}>
        <div className="gprogress-fill" style={{ width: `${clamped}%` }}>
          {clamped > 0 && clamped < 100 && <span className="gprogress-marker" />}
        </div>
      </div>
      {hasMeta && (
        <div className="gprogress-meta">
          <div>
            <span>{metaLeftLabel}</span>
            <strong>{metaLeftValue}</strong>
          </div>
          <div>
            <span>{metaCenterLabel}</span>
            <strong>{metaCenterValue}</strong>
          </div>
          <div>
            <span>{metaRightLabel}</span>
            <strong>{metaRightValue}</strong>
          </div>
        </div>
      )}
    </div>
  );
}
