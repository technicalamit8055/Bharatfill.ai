/**
 * Small pieces of panel furniture shared by the popup and the side panel: the language switch,
 * the overflow menu that keeps rarely used actions out of the operator's way, and the three-step
 * guide that tells a busy counter where they are in the job.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CheckIcon, DotsIcon } from './Brand';
import type { Locale } from './i18n';

export function LanguageToggle({
  locale,
  label,
  onChange,
}: {
  locale: Locale;
  label: string;
  onChange: (locale: Locale) => void;
}) {
  return (
    <div className="lang-toggle" role="radiogroup" aria-label={label}>
      {(
        [
          ['en', 'EN'],
          ['hi', 'हिं'],
        ] as const
      ).map(([value, text]) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={locale === value}
          className={locale === value ? 'is-on' : undefined}
          onClick={() => onChange(value)}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

export type MenuItem = {
  label: string;
  icon: ReactNode;
  onSelect: () => void;
  tone?: 'danger';
};

/** A "⋮" button with a short list of actions. Closes on outside click and on Escape. */
export function OverflowMenu({ label, items }: { label: string; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="menu" ref={ref}>
      <button
        type="button"
        className="icon-btn"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <DotsIcon size={16} />
      </button>
      {open ? (
        <div className="menu-pop" role="menu">
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              className={`menu-item${item.tone === 'danger' ? ' menu-item-danger' : ''}`}
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Customer → Read form → Check & fill. `current` is the index of the step being worked on;
 * pass `steps.length` once everything is done.
 */
export function Stepper({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="stepper">
      {steps.map((step, index) => {
        const state = index < current ? 'done' : index === current ? 'current' : 'todo';
        return (
          <li
            key={step}
            className={`step step-${state}`}
            aria-current={state === 'current' ? 'step' : undefined}
          >
            <span className="step-dot">{state === 'done' ? <CheckIcon size={12} /> : index + 1}</span>
            <span className="step-label">{step}</span>
          </li>
        );
      })}
    </ol>
  );
}
