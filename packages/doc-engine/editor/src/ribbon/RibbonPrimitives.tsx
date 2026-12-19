/**
 * Ribbon presentation primitives (#29/U1).
 *
 * Ported, not imported, from `apps/web/components/editor/EditorUI.tsx` — that
 * file is pure Tailwind (`apps/web`'s own dark theme), and this package has no
 * Tailwind dependency and no dependency on `apps/web` at all (the reverse is
 * true: `apps/web` depends on `@agmx/editor`, so an import the other way is a
 * cycle). What's ported is the *information architecture* — icon-over-label
 * ribbon buttons, a divided group with a bottom label, a collapsible section
 * with a badge slot — restyled against this package's own CSS variables
 * (`styles.css`) so it matches the light, document-first chrome the rest of
 * the toolbar already uses, not the CLM's dark dashboard theme.
 */

import { useState, type ReactNode } from 'react';
import type { JSX } from 'react';

export function RibbonDivider(): JSX.Element {
  return <div className="ribbon-divider" />;
}

export interface RibbonGroupProps {
  readonly label: string;
  readonly children?: ReactNode;
}

export function RibbonGroup({ label, children }: RibbonGroupProps): JSX.Element {
  return (
    <div className="ribbon-group" aria-label={label}>
      <div className="ribbon-group-items">{children}</div>
      <div className="ribbon-group-label">{label}</div>
    </div>
  );
}

export function RibbonActionGroup({ children }: { readonly children?: ReactNode }): JSX.Element {
  return <div className="ribbon-action-group">{children}</div>;
}

export interface RibbonButtonProps {
  /** A drawn icon from `icons.tsx`'s `iconFor`, when one exists for this control. */
  readonly icon?: ReactNode;
  readonly label: string;
  readonly title?: string;
  readonly active?: boolean;
  readonly disabled?: boolean;
  readonly onClick?: () => void;
  readonly feature?: string;
}

export function RibbonButton({
  icon,
  label,
  title,
  active = false,
  disabled = false,
  onClick,
  feature,
}: RibbonButtonProps): JSX.Element {
  return (
    <button
      type="button"
      className={`ribbon-btn${active ? ' on' : ''}${icon === undefined ? ' text-only' : ''}`}
      onClick={onClick}
      disabled={disabled}
      title={title ?? label}
      {...(feature === undefined ? {} : { 'data-feature': feature })}
    >
      {icon !== undefined && (
        <span className="ribbon-btn-icon" aria-hidden="true">
          {icon}
        </span>
      )}
      <span className="ribbon-btn-label">{label}</span>
    </button>
  );
}

export interface RibbonIconButtonProps {
  readonly icon: ReactNode;
  readonly title: string;
  readonly active?: boolean;
  readonly disabled?: boolean;
  readonly onClick?: () => void;
}

export function RibbonIconButton({
  icon,
  title,
  active = false,
  disabled = false,
  onClick,
}: RibbonIconButtonProps): JSX.Element {
  return (
    <button
      type="button"
      className={`ribbon-icon-btn${active ? ' on' : ''}`}
      onClick={onClick}
      disabled={disabled}
      title={title}
    >
      {icon}
    </button>
  );
}

export interface RibbonSelectOption {
  readonly value: string;
  readonly label: string;
  readonly disabled?: boolean;
}

export interface RibbonSelectProps {
  readonly value: string;
  readonly options: readonly RibbonSelectOption[];
  readonly onChange: (value: string) => void;
  readonly title?: string;
}

export function RibbonSelect({ value, options, onChange, title }: RibbonSelectProps): JSX.Element {
  return (
    <select
      className="ribbon-select"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      {...(title === undefined ? {} : { title })}
    >
      {options.map((opt) => (
        <option key={opt.value} value={opt.value} disabled={opt.disabled}>
          {opt.label}
        </option>
      ))}
    </select>
  );
}

export interface CollapsibleSectionProps {
  readonly title: string;
  readonly children?: ReactNode;
  readonly defaultOpen?: boolean;
  /** Live-count badge, e.g. open comments or pending redlines — kept from the CLM's own version. */
  readonly rightElement?: ReactNode;
}

export function CollapsibleSection({
  title,
  children,
  defaultOpen = true,
  rightElement,
}: CollapsibleSectionProps): JSX.Element {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="collapsible-section">
      <button
        type="button"
        className="collapsible-section-header"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
      >
        <span className="collapsible-section-title">{title}</span>
        <span className="collapsible-section-right">
          {rightElement}
          <span className={`collapsible-section-chevron${open ? ' open' : ''}`} aria-hidden="true">
            ▾
          </span>
        </span>
      </button>
      {open && <div className="collapsible-section-body">{children}</div>}
    </div>
  );
}
