// The longest one click-priority /trade2/* call may take inside the daemon: S2's wait bound (R17) and its pass
// resolution bound (R24), then S3's request timeout (R17, R18) and its archive append. A caller's own deadline under it
// cuts calls the daemon still answers (in-game 01.11 D4). packages/trade's call-bound test holds it equal to their sum.
export const TRADE2_CLICK_CALL_BOUND_MS: number = 30_000 + 500 + 30_000 + 5000;
