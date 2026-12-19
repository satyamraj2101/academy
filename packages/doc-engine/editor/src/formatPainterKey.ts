import { PluginKey } from 'prosemirror-state';
import type { RunProps } from '@agmx/ooxml-model';

export const formatPainterKey = new PluginKey<RunProps | null>('formatPainter');
