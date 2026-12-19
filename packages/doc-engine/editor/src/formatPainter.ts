import { Plugin } from 'prosemirror-state';
import type { EditorState, Transaction } from 'prosemirror-state';
import type { RunProps } from '@agmx/ooxml-model';
import { applyRunProps, type TrackedBy } from './commands.js';
import { formatPainterKey } from './formatPainterKey.js';

export const dropFormatPainter = (state: EditorState, dispatch?: (tr: Transaction) => void): boolean => {
  if (formatPainterKey.getState(state)) {
    if (dispatch) dispatch(state.tr.setMeta(formatPainterKey, null));
    return true;
  }
  return false;
};

export const formatPainterPlugin = (getTracked: () => TrackedBy | undefined) =>
  new Plugin<RunProps | null>({
    key: formatPainterKey,
    state: {
      init: () => null,
      apply(tr, value) {
        const next = tr.getMeta(formatPainterKey);
        return next === undefined ? value : (next as RunProps | null);
      },
    },
    props: {
      attributes: (state) => {
        const armed = formatPainterKey.getState(state);
        return armed ? { class: 'format-painter-armed' } : {};
      },
      handleDOMEvents: {
        mouseup: (view) => {
          const armed = formatPainterKey.getState(view.state);
          if (!armed) return false;
          applyRunProps(armed as RunProps, getTracked())(view.state, view.dispatch);
          view.dispatch(view.state.tr.setMeta(formatPainterKey, null));
          return false;
        },
      },
    },
  });
