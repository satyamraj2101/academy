// `cloudflare:workers` only exists inside the Workers runtime. The connector's tests run in Node, where the OAuth library needs only its shape.
export class WorkerEntrypoint { constructor(public ctx?: unknown, public env?: unknown) {} }
export class DurableObject { constructor(public ctx?: unknown, public env?: unknown) {} }
export const env = {};
