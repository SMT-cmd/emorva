/** A public organiser-controlled Telegram invitation, not the account-linking bot. */
export function crownCommunityUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 160) return null;
  try {
    const u = new URL(value);
    if (u.origin !== "https://t.me" || u.username || u.password || u.search || u.hash) return null;
    const valid = /^\/(?:\+[A-Za-z0-9_-]{8,100}|joinchat\/[A-Za-z0-9_-]{8,100}|[A-Za-z][A-Za-z0-9_]{4,31})$/.test(u.pathname);
    if (!valid || /\/(?:share|proxy|login|socks|confirmphone|addstickers|addemoji|setlanguage|invoice)$/i.test(u.pathname)) return null;
    return u.href;
  } catch { return null; }
}
export function crownCommunityEligible(input: {round?: string; mine?: string; phase?: string; signedIn?: boolean; practice?: boolean; sandbox?: boolean; liveCheckout?: boolean; community?: unknown}): boolean {
  return Boolean(input.round && input.signedIn && input.phase === "open" && !input.practice && !input.sandbox &&
    (input.mine === "pending" || input.mine === "approved") && crownCommunityUrl(input.community));
}
