/**
 * @agmx/collab (types only, in the Academy copy)
 *
 * The editor imports `CollabTransport` and `ClientIdentity` as types for its
 * optional live-session prop. The Academy copy keeps just those types; the
 * WebSocket transport and the dev relay stay in the source repo until live
 * group exercises (ISS-196) need a hosted relay, which will be a Cloudflare
 * Durable Object rather than the in-memory dev server.
 */

export type {
  ClientIdentity,
  CollabTransport,
  CollabTransportConfig,
  CollabTransportFactory,
  ConnectionStatus,
} from './types.js';
