/**
 * The shared left-rail panel dock (#30/U2, `EDITOR_UX_ANALYSIS.md` §5a).
 *
 * Density follows the capability mode the ribbon already reads (§4):
 * permanent for `author` (a configuration workstation, where the outline and
 * metadata are reference material worth keeping in view), a collapsible
 * drawer for `review` (two people sharing a screen cannot spare a permanent
 * rail — `DESIGN.md` §9), and absent entirely for `readOnly`. U4's clauses
 * panel and U5's review-status panel dock into this same shell rather than
 * each inventing their own overlay/collapse mechanism.
 */

import { useState, type ReactNode } from 'react';
import type { JSX } from 'react';
import type { EditorCapabilities } from '@agmx/embed';

export interface PanelDockProps {
  readonly capabilities: EditorCapabilities | undefined;
  readonly children?: ReactNode;
}

export function PanelDock({ capabilities, children }: PanelDockProps): JSX.Element | null {
  const [drawerOpen, setDrawerOpen] = useState(false);

  if (capabilities?.mode === 'readOnly') return null;

  if (capabilities?.mode !== 'author') {
    // review, and the undefined/unrestricted default — a drawer, not a
    // permanent rail, per §4/§9.
    return (
      <div className={`panel-dock drawer${drawerOpen ? ' open' : ''}`}>
        <button
          type="button"
          className="panel-dock-toggle"
          onClick={() => setDrawerOpen((o) => !o)}
          aria-expanded={drawerOpen}
          title={drawerOpen ? 'Hide document panels' : 'Show document panels'}
        >
          {drawerOpen ? '‹' : '›'}
        </button>
        {drawerOpen && <div className="panel-dock-body">{children}</div>}
      </div>
    );
  }

  return (
    <div className="panel-dock permanent">
      <div className="panel-dock-body">{children}</div>
    </div>
  );
}
