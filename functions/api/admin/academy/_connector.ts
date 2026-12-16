/**
 * Who is writing: an outside AI. A service key (the runner or a connector) or a call through the connector gateway (X-Acting-As) is "the connector".
 * Nothing an AI writes reaches a plan, or a learner's screen, by itself: those writes become suggestions or proposals that a person approves (T8, B4).
 * (The plan-change code has the same one-line rule; both say the same thing.)
 */
export const isConnector = (request: Request, admin: { role?: string }) => admin.role === 'service' || !!request.headers.get('X-Acting-As')?.trim();
