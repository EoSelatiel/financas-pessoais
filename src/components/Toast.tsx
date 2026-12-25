import type { ReactNode } from 'react';

interface ToastProps {
  message: string | null;
}

export function Toast({ message }: ToastProps) {
  if (!message) return null;
  return (
    <div className="toast" role="status" aria-live="polite">
      {message}
    </div>
  );
}

interface SwitchRowProps {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  extra?: ReactNode;
}

export function SwitchRow({ label, description, checked, onChange, extra }: SwitchRowProps) {
  return (
    <div>
      <div className="switch-row">
        <div>
          <div style={{ fontSize: 14, fontWeight: 500 }}>{label}</div>
          {description && <div className="text-xs text-muted">{description}</div>}
        </div>
        <button
          type="button"
          className={`switch-btn ${checked ? 'on' : ''}`}
          role="switch"
          aria-checked={checked}
          onClick={() => onChange(!checked)}
        >
          <span className="switch-thumb" />
        </button>
      </div>
      {checked && extra}
    </div>
  );
}
