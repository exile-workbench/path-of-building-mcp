// The longest one click-priority /trade2/* call may take inside the daemon: the wait bound and its pass
// resolution bound, then the request timeout and its archive append. A caller's own deadline under it
// cuts calls the daemon still answers. packages/trade's call-bound test holds it equal to their sum.
export const TRADE2_CLICK_CALL_BOUND_MS: number = 30_000 + 500 + 30_000 + 5000;
