/**
 * Logic panel (#90, `EDITOR_UX_ANALYSIS.md` §5a) — replaces the Governance
 * tab's six unlabeled icon buttons (`if`/`var`/`+case`/`for`/`opt`/`fx`,
 * `editorFeatures.ts`'s `logic` group) as the actual condition-*editing*
 * surface. Those buttons stay in the ribbon for *inserting* a new region —
 * that's inherently a selection-relative action a dock panel can't do —
 * this panel is for seeing and editing the conditions/variants a document
 * already has, which the ribbon never gave any way to do or even find
 * again once placed.
 *
 * Scope decided by checking what already exists first, per the issue's own
 * instruction: `apps/studio/src/RuleBuilder.tsx` is already a real,
 * working structured condition editor (field/operator/value rows, AND/OR
 * grouping, text fallback for anything more complex) built directly over
 * `@agmx/expression`'s own parser/printer — not a second representation to
 * keep in sync. Ported here near-verbatim (`RuleBuilder`,
 * `ComparisonRow`, `GroupEditor`, `ValueEditor`, `InValueEditor` below) —
 * `apps/studio` consumes `@agmx/editor`, not the reverse
 * (`AgmxEditor.tsx`'s own "no apps/studio import"), so this can't just
 * import that file. `collectConditionalRegions`/`collectVariantTables`
 * (`@agmx/ooxml-model`) are the same "already computed, just needs a
 * panel" story `computeOutline`/`doc.listLabels` already were for
 * Outline/Navigator — this panel's condition list is exactly
 * `apps/studio`'s own `conditionTags` derivation, ported the same way.
 *
 * Variant tables are read-only here (tag, field, every case with its
 * match value and fallback marker) — editing a case's *content* is a
 * document edit (place the caret in it, edit normally), not a rule to
 * type into a form the way a condition's boolean expression is; only
 * `repeat`/`optionalClause`/`computed` — the three ribbon Logic buttons
 * that are still `planned`, no model/serializer support anywhere — are
 * genuinely out of scope here, same as #89's honest-empty-state precedent
 * for a capability that doesn't exist yet rather than one just unwired.
 */

import { useMemo, useState } from 'react';
import type { JSX } from 'react';
import { Selection } from 'prosemirror-state';
import type { EditorView as PMEditorView } from 'prosemirror-view';
import {
  classifyRule,
  parseExpression,
  print,
  ruleToExpr,
  type Comparison,
  type ComparisonOp,
  type Expr,
  type Group,
  type Rule,
} from '@agmx/expression';
import {
  collectConditionalRegions,
  collectVariantTables,
  type FieldCatalog,
  type FieldDef,
} from '@agmx/ooxml-model';
import type { LoadedDocument } from '../engine.js';

const COMPARISON_OPS: readonly ComparisonOp[] = ['==', '!=', '<', '<=', '>', '>=', 'in'];

function scalarFields(catalog: FieldCatalog): readonly FieldDef[] {
  return catalog.fields.filter((f) => typeof f.type === 'string');
}

function fieldTypeOf(catalog: FieldCatalog, path: readonly string[]): FieldDef['type'] | undefined {
  return catalog.fields.find((f) => f.key === path.join('.'))?.type;
}

function defaultValueFor(type: FieldDef['type'] | undefined): Expr {
  if (type === 'boolean') return { kind: 'boolean', value: true };
  if (type === 'number' || type === 'currency') return { kind: 'number', value: 0 };
  return { kind: 'string', value: '' };
}

function firstFieldPath(catalog: FieldCatalog): readonly string[] {
  const first = scalarFields(catalog)[0];
  return first === undefined ? [''] : first.key.split('.');
}

function newComparison(catalog: FieldCatalog): Comparison {
  const field = firstFieldPath(catalog);
  return { kind: 'comparison', field, op: '==', value: defaultValueFor(fieldTypeOf(catalog, field)) };
}

function ValueEditor({
  type,
  allowedValues,
  value,
  onChange,
}: {
  type: FieldDef['type'] | undefined;
  allowedValues: readonly string[] | undefined;
  value: Expr;
  onChange: (v: Expr) => void;
}): JSX.Element {
  if (type === 'boolean') {
    return (
      <select
        value={value.kind === 'boolean' ? String(value.value) : 'true'}
        onChange={(e) => onChange({ kind: 'boolean', value: e.target.value === 'true' })}
      >
        <option value="true">true</option>
        <option value="false">false</option>
      </select>
    );
  }
  if (type === 'enum' && allowedValues !== undefined) {
    return (
      <select
        value={value.kind === 'string' ? value.value : ''}
        onChange={(e) => onChange({ kind: 'string', value: e.target.value })}
      >
        {allowedValues.map((v) => (
          <option key={v} value={v}>
            {v}
          </option>
        ))}
      </select>
    );
  }
  if (type === 'number' || type === 'currency') {
    return (
      <input
        type="number"
        value={value.kind === 'number' ? value.value : 0}
        onChange={(e) => onChange({ kind: 'number', value: Number(e.target.value) })}
      />
    );
  }
  return (
    <input
      type="text"
      value={value.kind === 'string' ? value.value : ''}
      onChange={(e) => onChange({ kind: 'string', value: e.target.value })}
    />
  );
}

/** `in`'s value is an array — a plain comma-separated text field is a simpler, honest editor for it than a dynamic list of rows. */
function InValueEditor({ value, onChange }: { value: Expr; onChange: (v: Expr) => void }): JSX.Element {
  const text =
    value.kind === 'array'
      ? value.items
          .map((i) => (i.kind === 'string' ? i.value : i.kind === 'number' ? String(i.value) : ''))
          .join(', ')
      : '';
  return (
    <input
      type="text"
      placeholder="comma-separated values"
      value={text}
      onChange={(e) => {
        const items: Expr[] = e.target.value
          .split(',')
          .map((s) => s.trim())
          .filter((s) => s !== '')
          .map((s) => ({ kind: 'string', value: s }));
        onChange({ kind: 'array', items });
      }}
    />
  );
}

function ComparisonRow({
  comparison,
  fieldCatalog,
  onChange,
  onRemove,
}: {
  comparison: Comparison;
  fieldCatalog: FieldCatalog;
  onChange: (next: Comparison) => void;
  onRemove: () => void;
}): JSX.Element {
  const fields = scalarFields(fieldCatalog);
  const currentType = fieldTypeOf(fieldCatalog, comparison.field);
  const currentDef = fields.find((f) => f.key === comparison.field.join('.'));

  return (
    <div className="rule-row">
      <select
        value={comparison.field.join('.')}
        onChange={(e) => {
          const path = e.target.value.split('.');
          onChange({ ...comparison, field: path, value: defaultValueFor(fieldTypeOf(fieldCatalog, path)) });
        }}
      >
        <option value="">Choose a field…</option>
        {fields.map((f) => (
          <option key={f.key} value={f.key}>
            {f.label}
          </option>
        ))}
      </select>
      <select
        value={comparison.op}
        onChange={(e) => onChange({ ...comparison, op: e.target.value as ComparisonOp })}
      >
        {COMPARISON_OPS.map((op) => (
          <option key={op} value={op}>
            {op}
          </option>
        ))}
      </select>
      {comparison.op === 'in' ? (
        <InValueEditor value={comparison.value} onChange={(v) => onChange({ ...comparison, value: v })} />
      ) : (
        <ValueEditor
          type={currentType}
          allowedValues={currentDef?.allowedValues}
          value={comparison.value}
          onChange={(v) => onChange({ ...comparison, value: v })}
        />
      )}
      <button type="button" className="rule-remove" onClick={onRemove} aria-label="Remove condition" title="Remove condition">
        ✕
      </button>
    </div>
  );
}

function GroupEditor({
  group,
  fieldCatalog,
  onChange,
}: {
  group: Group;
  fieldCatalog: FieldCatalog;
  onChange: (next: Group) => void;
}): JSX.Element {
  const setChild = (i: number, next: Rule): void => {
    const children = group.children.slice();
    children[i] = next;
    onChange({ ...group, children });
  };
  const removeChild = (i: number): void => {
    onChange({ ...group, children: group.children.filter((_, idx) => idx !== i) });
  };

  return (
    <div className="rule-group">
      {group.children.map((child, i) => (
        <div key={i} className="rule-group-child">
          {i > 0 && <div className="rule-op">{group.op}</div>}
          {child.kind === 'comparison' ? (
            <ComparisonRow
              comparison={child}
              fieldCatalog={fieldCatalog}
              onChange={(next) => setChild(i, next)}
              onRemove={() => removeChild(i)}
            />
          ) : (
            <div className="rule-nested-group">
              <GroupEditor group={child} fieldCatalog={fieldCatalog} onChange={(next) => setChild(i, next)} />
              <button type="button" className="rule-remove" onClick={() => removeChild(i)}>
                Remove group
              </button>
            </div>
          )}
        </div>
      ))}
      <div className="rule-group-actions">
        {scalarFields(fieldCatalog).length > 0 && (
          <button
            type="button"
            onClick={() => onChange({ ...group, children: [...group.children, newComparison(fieldCatalog)] })}
          >
            + condition
          </button>
        )}
        <button
          type="button"
          onClick={() =>
            onChange({
              ...group,
              children: [...group.children, { kind: 'group', op: group.op === '&&' ? '||' : '&&', children: [] }],
            })
          }
        >
          + group
        </button>
      </div>
    </div>
  );
}

function ConditionEditor({
  tag,
  label,
  locked,
  value,
  onChange,
  onJump,
  fieldCatalog,
}: {
  tag: string;
  label: string;
  locked: boolean;
  value: string;
  onChange: (text: string) => void;
  onJump: () => void;
  fieldCatalog: FieldCatalog;
}): JSX.Element {
  const [forceText, setForceText] = useState(false);
  const [textDraft, setTextDraft] = useState(value);

  const isEmpty = value.trim() === '';
  const parsed = isEmpty ? undefined : parseExpression(value);
  const rule = parsed?.ok === true ? classifyRule(parsed.expr) : undefined;
  const canBeStructured = isEmpty || rule !== undefined;
  const showStructured = canBeStructured && !forceText;
  // `newComparison` needs a real field to point at — with none declared,
  // it falls back to an empty field path, which `print` renders as a
  // malformed `== value` with no left operand, and `parseExpression` then
  // correctly rejects on the next render. Found live: a template with no
  // field catalog attached hit this immediately on "+ Add a condition".
  // Guarding it here is the honest fix, matching this session's own
  // precedent (#94/#95) — an empty state until there's something real to
  // build with, not a control that produces broken output.
  const hasFields = scalarFields(fieldCatalog).length > 0;

  const commit = (next: Rule): void => onChange(print(ruleToExpr(next)));

  return (
    <div className="logic-condition">
      <button type="button" className="logic-condition-header" onClick={onJump} title="Jump to this region in the document">
        <span className="logic-condition-label">{label}</span>
        <code className="logic-condition-tag">{tag}</code>
        {locked && <span className="logic-condition-lock" title="Locked above this configurator — not editable here">🔒</span>}
      </button>
      <div className="logic-condition-actions">
        {!locked && canBeStructured && (
          <button type="button" className="rule-toggle" onClick={() => { setTextDraft(value); setForceText(!forceText); }}>
            {forceText ? 'Back to builder' : 'Edit as text'}
          </button>
        )}
      </div>

      {locked ? (
        <p className="panel-empty-note">{isEmpty ? 'No rule set.' : value}</p>
      ) : (
        <>
          {showStructured && isEmpty && hasFields && (
            <>
              <p className="panel-empty-note">No rule set — excludes its content until one is supplied.</p>
              <button type="button" onClick={() => commit(newComparison(fieldCatalog))}>+ Add a condition</button>
            </>
          )}
          {showStructured && isEmpty && !hasFields && (
            <p className="panel-empty-note">No fields available to build a condition against — attach a field catalog first.</p>
          )}
          {showStructured && rule !== undefined && rule.kind === 'group' && (
            <GroupEditor group={rule} fieldCatalog={fieldCatalog} onChange={commit} />
          )}
          {showStructured && rule !== undefined && rule.kind === 'comparison' && (
            <ComparisonRow comparison={rule} fieldCatalog={fieldCatalog} onChange={commit} onRemove={() => onChange('')} />
          )}
          {!showStructured && (
            <div className="rule-text-fallback">
              {!isEmpty && rule === undefined && parsed?.ok === true && (
                <p className="panel-empty-note">More complex than the structured builder handles — edit as text.</p>
              )}
              {parsed?.ok === false && (
                <p className="logic-condition-error">{parsed.error.message} (at character {parsed.error.pos})</p>
              )}
              <textarea value={textDraft} onChange={(e) => setTextDraft(e.target.value)} rows={2} spellCheck={false} />
              <button type="button" onClick={() => onChange(textDraft)}>Apply</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export interface LogicPanelProps {
  readonly doc: LoadedDocument;
  readonly view: PMEditorView | null;
  readonly fieldCatalog: FieldCatalog | undefined;
  readonly conditions: Readonly<Record<string, string>> | undefined;
  readonly onConditionsChange: ((next: Record<string, string>) => void) | undefined;
}

export function LogicPanel({ doc, view, fieldCatalog, conditions, onConditionsChange }: LogicPanelProps): JSX.Element {
  const conditionTags = useMemo(() => {
    const seen = new Map<string, { label: string; locked: boolean; regionId: string }>();
    for (const entry of collectConditionalRegions(doc.body.children)) {
      if (!seen.has(entry.info.tag)) {
        seen.set(entry.info.tag, { label: entry.info.label, locked: entry.info.locked, regionId: entry.region.id });
      }
    }
    return [...seen.entries()].map(([tag, v]) => ({ tag, ...v }));
  }, [doc]);

  const variantTables = useMemo(() => collectVariantTables(doc.body.children), [doc]);

  const goTo = (regionId: string): void => {
    if (view === null) return;
    let target: number | undefined;
    view.state.doc.descendants((node, pos) => {
      if (target !== undefined) return false;
      const ooxml = node.attrs['ooxml'] as { id?: string } | null | undefined;
      if (ooxml?.id === regionId) {
        target = pos;
        return false;
      }
      return true;
    });
    if (target === undefined) return;
    const $pos = view.state.doc.resolve(target);
    view.dispatch(view.state.tr.setSelection(Selection.near($pos)));
    const dom = view.nodeDOM(target);
    const el = dom instanceof HTMLElement ? dom : (dom?.parentElement ?? null);
    el?.scrollIntoView({ block: 'center' });
    view.dom.focus({ preventScroll: true });
  };

  if (conditionTags.length === 0 && variantTables.length === 0) {
    return <p className="panel-empty-note">No conditions or variant tables in this document.</p>;
  }

  return (
    <div className="logic-panel">
      {conditionTags.length > 0 && (
        <div className="logic-section">
          <h4 className="logic-section-title">Conditions</h4>
          {conditionTags.map(({ tag, label, locked, regionId }) => (
            <div key={tag} className="logic-condition-wrap">
              <ConditionEditor
                tag={tag}
                label={label}
                locked={locked}
                value={conditions?.[tag] ?? ''}
                onChange={(text) => onConditionsChange?.({ ...(conditions ?? {}), [tag]: text })}
                onJump={() => goTo(regionId)}
                fieldCatalog={fieldCatalog ?? { fields: [] }}
              />
            </div>
          ))}
        </div>
      )}
      {variantTables.length > 0 && (
        <div className="logic-section">
          <h4 className="logic-section-title">Variant tables</h4>
          {variantTables.map(({ table, region }) => (
            <div key={table.tag} className="logic-variant-table">
              <button type="button" className="logic-variant-header" onClick={() => goTo(region.id)}>
                <span className="logic-condition-label">{table.label}</span>
                <code className="logic-condition-tag">{table.tag}</code>
                {!table.hasFallback && <span className="logic-condition-error" title="No case.default — DESIGN.md's invariant does not hold">⚠ no fallback</span>}
              </button>
              <ul className="logic-variant-cases">
                {table.cases.map((c) => (
                  <li key={c.tag} className="logic-variant-case">
                    <span className={c.isFallback ? 'logic-variant-case-fallback' : ''}>{c.label}</span>
                    {c.isFallback && <span className="logic-condition-lock" title="Fallback — always present">default</span>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
