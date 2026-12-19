/**
 * The mode-driven ribbon chrome (#29/U1, `EDITOR_UX_ANALYSIS.md` §4/§8.2).
 *
 * Six tabs — Home · Insert · Layout · Review · View · Governance — shown only
 * for an `author`-capability session; `review`/`readOnly` keep today's lean
 * `Toolbar` row unchanged (`EditorView.tsx` picks between the two). Home
 * renders the existing 42px `Toolbar` verbatim, passed in by the caller as
 * `homeContent` rather than reconstructed here, so Home's own prop plumbing
 * (the dozen optional callbacks `Toolbar` takes) stays exactly where it is.
 * The other five tabs are pure addition: they filter `FEATURES` directly by
 * `group` id via `ribbonTabFor`, not by calling `featuresFor(mode)` — an
 * `author` capability only ever reaches local modes `edit`/`tag`
 * (`allowedModes`), so a tab built from the mode-gated helper would render
 * empty for every `review`-grouped feature in an author session, the exact
 * "type-checks, shows nothing" failure this file's sibling,
 * `buildFeatureContext`, was extracted to close off in the toolbar itself.
 *
 * One registry, two presentations: every button here calls into the same
 * `FEATURES`/`isLive`/`satisfies`/`explain` the 42px toolbar and command
 * palette already use, through the same shared `ctx` `EditorSurface` builds
 * once — this file only decides layout, never re-derives whether a control
 * is usable.
 */

import { useState, type ReactNode } from 'react';
import type { JSX } from 'react';
import type { Command, EditorState } from 'prosemirror-state';
import type { EditorView as PMEditorView } from 'prosemirror-view';
import {
  FEATURES,
  GROUPS,
  isLive,
  ribbonTabFor,
  type Feature,
  type FeatureContext,
  type RibbonTabId,
} from '../editorFeatures.js';
import { satisfies as satisfiesShared, explain as explainShared } from '../featureLogic.js';
import { iconFor } from '../icons.js';
import type { LoadedDocument } from '../engine.js';
import { RibbonGroup, RibbonButton, RibbonSelect } from './RibbonPrimitives.js';

const TABS: ReadonlyArray<{ readonly id: 'home' | RibbonTabId; readonly label: string }> = [
  { id: 'home', label: 'Home' },
  { id: 'insert', label: 'Insert' },
  { id: 'layout', label: 'Layout' },
  { id: 'review', label: 'Review' },
  { id: 'view', label: 'View' },
  { id: 'governance', label: 'Governance' },
];

export interface RibbonShellProps {
  readonly view: PMEditorView | null;
  readonly doc: LoadedDocument;
  /** Re-render trigger, same convention as `Toolbar` — state is read from `view` below. */
  readonly tick: number;
  readonly ctx: FeatureContext;
  /** The existing `<Toolbar>`, constructed by the caller with its own full prop list. */
  readonly homeContent: ReactNode;
}

export function RibbonShell({ view, doc, tick, ctx, homeContent }: RibbonShellProps): JSX.Element {
  void tick;
  const [activeTab, setActiveTab] = useState<(typeof TABS)[number]['id']>('home');
  const state: EditorState | undefined = view?.state;

  const run = (command: Command): void => {
    if (view === null) return;
    command(view.state, view.dispatch);
    view.focus();
  };

  const satisfies = (requires: Feature['requires']): boolean | string => satisfiesShared(requires, state, doc);
  const explain = (feature: Feature): string => explainShared(feature, state, doc);

  const groupsForTab = (tab: RibbonTabId): readonly (typeof GROUPS)[number][] =>
    GROUPS.filter((g) => ribbonTabFor(g.id) === tab);

  const renderControl = (feature: Feature): JSX.Element => {
    const usable = isLive(feature) && satisfies(feature.requires) === true;
    const enabled = usable && view !== null;
    const title = enabled ? (typeof feature.title === 'string' ? feature.title : feature.title()) : explain(feature);

    if (feature.kind === 'select') {
      const value = state === undefined || feature.value === undefined ? '' : feature.value(state, ctx);
      const options = typeof feature.options === 'function'
        ? (state === undefined ? [] : feature.options(state, ctx))
        : feature.options;
      return (
        <RibbonSelect
          key={feature.id}
          value={value}
          options={options}
          title={title}
          onChange={(next) => {
            if (view === null || feature.command === undefined) return;
            run(feature.command(ctx, next));
          }}
        />
      );
    }

    const on = enabled && state !== undefined && feature.active?.(state, doc) === true;
    return (
      <RibbonButton
        key={feature.id}
        feature={feature.id}
        icon={iconFor(feature.id) ?? undefined}
        label={feature.label}
        title={title}
        active={on}
        disabled={!enabled}
        onClick={() => {
          if (view === null || feature.command === undefined) return;
          run(feature.command(ctx));
        }}
      />
    );
  };

  return (
    <div className="ribbon-shell">
      <div className="ribbon-tabbar" role="tablist" aria-label="Ribbon">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            className={`ribbon-tab${activeTab === tab.id ? ' on' : ''}`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div className="ribbon-panel" role="tabpanel">
        {activeTab === 'home' ? (
          homeContent
        ) : (
          groupsForTab(activeTab).map((group) => {
            const members = FEATURES.filter((f) => f.group === group.id);
            if (members.length === 0) return null;
            return (
              <RibbonGroup key={group.id} label={group.label}>
                {members.map((f) => renderControl(f))}
              </RibbonGroup>
            );
          })
        )}
        {activeTab !== 'home' && groupsForTab(activeTab).every((g) => FEATURES.filter((f) => f.group === g.id).length === 0) && (
          <p className="ribbon-empty-note">Nothing here yet.</p>
        )}
      </div>
    </div>
  );
}
