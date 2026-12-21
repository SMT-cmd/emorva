import { useState } from "react";

export default function MemberInvites() {
  const [summary, set] = useState<{ code: string; joined: number; estimate: number }>();
  const [closed, setClosed] = useState(false);
  const [message, tell] = useState(""),
    [busy, wait] = useState(false);
  async function load() {
    wait(true);
    tell("");
    try {
      const response = await fetch("/api/member-invitations", {
        method: "POST",
        signal: AbortSignal.timeout(10000),
      });
      const data = (await response.json()) as {
        error?: string;
        code: string;
        joined: number;
        estimate: number;
      };
      if (response.status === 404) { setClosed(true); return; }
      if (!response.ok || !/^[a-f0-9]{32}$/.test(data.code))
        throw new Error(data.error || "Unable to load invitations.");
      set(data);
    } catch (e) {
      tell(
        e instanceof Error && e.name === "Error" ? e.message : "Check your connection and try again.",
      );
    } finally {
      wait(false);
    }
  }
  const url = summary ? location.origin + "/sign-in/email?mode=signup&invite=" + summary.code : "";
  return (
    <details
      className="member-invites"
      onToggle={(e) => {
        if (e.currentTarget.open && !summary && !busy) void load();
      }}
    >
      <summary>Invite a friend</summary>
      {busy && <p role="status">Checking invitations…</p>}
      {summary && (
        <>
          <p>
            {summary.joined} joined · ₦{summary.estimate.toLocaleString("en-NG")} estimated
          </p>
          <p>
            Preview only. Each new member’s first eligible paid connection counts once at ₦500.
            Agent-managed connections and reversals are excluded. No payouts are active.
          </p>
          <label>
            Your invitation link
            <input readOnly value={url} onFocus={(e) => e.target.select()} />
          </label>
          <button
            type="button"
            className="member-secondary"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(url);
                tell("Link copied.");
              } catch {
                tell("Select and copy the link above.");
              }
            }}
          >
            Copy invitation
          </button>
        </>
      )}
      {message && <p role="status">{message}</p>}
      {closed && <p>Invitations aren’t open yet.</p>}
      {!busy && !closed && (
        <button type="button" className="member-secondary" onClick={load}>
          {summary ? "Refresh" : "Try again"}
        </button>
      )}
    </details>
  );
}
