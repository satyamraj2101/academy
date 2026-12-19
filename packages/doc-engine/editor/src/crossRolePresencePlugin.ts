import { Plugin, PluginKey, type EditorState } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';
import type { Awareness } from 'y-protocols/awareness';
import type { ClientIdentity } from '@agmx/collab';
import type { ProvenanceMap } from '@agmx/resolution';

export interface PresenceNodeState {
  nodeId: string | undefined;
  sourceNodeId: string | undefined;
}

export const crossRolePresenceKey = new PluginKey('crossRolePresence');

function findNodePosById(state: EditorState, id: string): number | null {
  let found: number | null = null;
  state.doc.descendants((node, pos) => {
    if (found !== null) return false;
    const ooxml = node.attrs['ooxml'] as { id?: string } | undefined;
    if (ooxml?.id === id) {
      found = pos;
      return false;
    }
    return true;
  });
  return found;
}

function findNodeIdAtSelection(state: EditorState): string | undefined {
  const { $from } = state.selection;
  for (let d = $from.depth; d >= 0; d--) {
    const node = $from.node(d);
    const ooxml = node.attrs['ooxml'] as { id?: string } | undefined;
    if (ooxml?.id) return ooxml.id;
  }
  return undefined;
}

export function crossRolePresencePlugin(
  awareness: Awareness,
  role: 'author' | 'review' | 'readOnly',
  getProvenance: () => ProvenanceMap | undefined
) {
  // Throttle broadcast state
  let broadcastTimeout: ReturnType<typeof setTimeout> | null = null;

  return new Plugin({
    key: crossRolePresenceKey,
    state: {
      init() {
        return DecorationSet.empty;
      },
      apply(tr, set, _oldState, newState) {
        const meta = tr.getMeta(crossRolePresenceKey);
        if (meta === 'update') {
          return buildDecorations(newState, awareness, role, getProvenance());
        }
        if (tr.docChanged) {
          // If doc changes, decorations map automatically, but we might want to rebuild
          // to ensure accuracy.
          return set.map(tr.mapping, tr.doc);
        }
        return set;
      }
    },
    props: {
      decorations(state) {
        return this.getState(state);
      }
    },
    view(view) {
      const updateAwareness = () => {
        const tr = view.state.tr.setMeta(crossRolePresenceKey, 'update');
        view.dispatch(tr);
      };

      awareness.on('change', updateAwareness);

      return {
        update(view, prevState) {
          if (prevState.selection.eq(view.state.selection)) return;

          // Throttle broadcast to avoid network flooding
          if (broadcastTimeout) clearTimeout(broadcastTimeout);
          broadcastTimeout = setTimeout(() => {
            const nodeId = findNodeIdAtSelection(view.state);
            let sourceNodeId: string | undefined = undefined;

            if (role === 'review' && nodeId) {
              const currentProv = getProvenance();
              if (currentProv) {
                const entry = currentProv.get(nodeId);
                if (entry) {
                  sourceNodeId = entry.sourceNodeId;
                }
              }
            }

            const currentState = awareness.getLocalState()?.['presenceNode'] as PresenceNodeState | undefined;
            if (currentState?.nodeId !== nodeId || currentState?.sourceNodeId !== sourceNodeId) {
              awareness.setLocalStateField('presenceNode', { nodeId, sourceNodeId } satisfies PresenceNodeState);
            }
          }, 100);
        },
        destroy() {
          if (broadcastTimeout) clearTimeout(broadcastTimeout);
          awareness.off('change', updateAwareness);
          // Clean up our local state field on destroy
          awareness.setLocalStateField('presenceNode', null);
        }
      };
    }
  });
}

function buildDecorations(
  state: EditorState,
  awareness: Awareness,
  localRole: 'author' | 'review' | 'readOnly',
  provenance?: ProvenanceMap
): DecorationSet {
  const decos: Decoration[] = [];
  const states = awareness.getStates();

  states.forEach((clientState, clientId) => {
    if (clientId === awareness.clientID) return; // Skip ourself

    const identity = clientState['identity'] as ClientIdentity | undefined;
    const presenceNode = clientState['presenceNode'] as PresenceNodeState | undefined;

    if (!identity || !presenceNode) return;

    // In author mode, yCursorPlugin handles author<->author
    if (localRole === 'author' && identity.role === 'author') return;

    let targetNodeId: string | undefined = undefined;

    if (localRole === identity.role) {
      targetNodeId = presenceNode.nodeId;
    } else if (localRole === 'author' && identity.role === 'review') {
      // Review -> Author: Review client broadcasts its sourceNodeId
      targetNodeId = presenceNode.sourceNodeId;
    } else if (localRole === 'review' && identity.role === 'author') {
      // Author -> Review: Author broadcasts its nodeId. 
      // We must find a node in our provenance map whose sourceNodeId matches.
      // KNOWN LIMITATION: This reverse-lookup takes the first Map match.
      // If multiple resolved nodes share a sourceNodeId, we just highlight the first one.
      if (presenceNode.nodeId && provenance) {
        for (const [resNodeId, entry] of provenance.entries()) {
          if (entry.sourceNodeId === presenceNode.nodeId) {
            targetNodeId = resNodeId;
            break;
          }
        }
      }
    }

    if (!targetNodeId) return;

    const pos = findNodePosById(state, targetNodeId);
    if (pos === null) return;

    const node = state.doc.nodeAt(pos);
    if (!node) return;

    // Create a widget or inline decoration
    // Since we only have the node pos and not the exact text offset, 
    // we highlight the whole node (or put a widget at the start).
    // We'll add a widget at the start of the node.
    
    // Choose a color based on clientId to be consistent
    const color = `#${Math.abs(clientId).toString(16).padEnd(6, '0').slice(0, 6)}`;
    
    const cursor = document.createElement('span');
    cursor.className = 'ProseMirror-yjs-cursor';
    cursor.style.borderColor = color;
    cursor.style.backgroundColor = color;
    
    const userDiv = document.createElement('div');
    userDiv.textContent = identity.name;
    cursor.appendChild(userDiv);

    decos.push(Decoration.widget(pos + 1, cursor, { key: clientId.toString(), side: -1 }));
  });

  return DecorationSet.create(state.doc, decos);
}
