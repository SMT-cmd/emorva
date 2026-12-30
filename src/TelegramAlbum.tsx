import {decodePhoto} from "./AgeAssurance";
import { useEffect, useRef, useState } from "react";
import { useOnline } from "./ExperienceState";
import "./telegram-album.css";
type Album = {
  linked: boolean;
  photos: number;
  videos: number;
  saved: number;
  shared: number;
  result?: string;
  uploadConsent?: boolean;
};
type Choice = "agree" | "share" | "private";
async function portrait(file: File) {
  if (
    file.size > 12 * 1024 * 1024
  )
    throw Error("Choose a JPG, PNG or WebP up to 12 MB.");
  const image = await decodePhoto(file);
  const canvas = document.createElement("canvas"),
    scale = Math.min(1, 1280 / Math.max(image.width, image.height));
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  try {
    if (
      !canvas.width ||
      !canvas.height ||
      Math.max(image.width / image.height, image.height / image.width) > 20
    )
      throw Error("Choose a portrait or landscape photo.");
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  } finally {
    if("close" in image)image.close();
  }
  const blob = await new Promise<Blob | null>((done) =>
    canvas.toBlob(done, "image/jpeg", 0.84),
  );
  if (!blob || blob.size > 1500000) throw Error("Choose a smaller photo.");
  return blob;
}
export default function TelegramAlbum({
  init,
  eligible,
  introExchange,
  onLink,
  onAge,
}: {
  init: string;
  eligible: boolean;
  introExchange?: boolean;
  onLink: () => void;
  onAge: () => void;
}) {
  const [album, set] = useState<Album>(),
    [busy, wait] = useState(false),
    [note, tell] = useState(""),
    [error, fail] = useState(""),
    [image, choose] = useState<Blob>(),
    [preview, show] = useState(""),
    [confirm, ask] = useState<Choice>();
  const online = useOnline(),
    working = useRef(false);
  useEffect(() => {
    if (!image) {
      show("");
      return;
    }
    show("");
    const reader = new FileReader();
    reader.onload = () => show(String(reader.result));
    reader.onerror = () => { choose(undefined); fail("Select the photo again to preview it."); };
    reader.readAsDataURL(image);
    return () => reader.abort();
  }, [image]);
  async function request(input?: Blob | Choice) {
    if (working.current) return;
    working.current = true;
    wait(true);
    fail("");
    tell("");
    try {
      const upload = input instanceof Blob;
      const r = await fetch("/api/telegram/album", {
        method: input ? "POST" : "GET",
        cache: "no-store",
        referrerPolicy: "same-origin",
        signal: AbortSignal.timeout(25000),
        headers: {
          ...(input ? {"x-emorva-album":"v1"} : {}),
          ...(init ? { authorization: "tma " + init } : {}),
          ...(input
            ? { "content-type": upload ? "image/jpeg" : "application/json" }
            : {}),
        },
        body: upload
          ? input
          : input
            ? JSON.stringify({ action: input, confirmed: true })
            : undefined,
      });
      const data = (await r.json()) as Album & { error?: string };
      if (!r.ok || typeof data.linked !== "boolean")
        throw Error(data.error || "Couldn’t read your album.");
      set(data);
      ask(undefined);
      if (upload) {
        choose(undefined);
        tell(
          data.result === "duplicate"
            ? "That photo is already in your album."
            : "Added privately. This photo isn’t shared.",
        );
      } else if (input)
        tell(
          input === "agree" ? "You can add photos now." : input === "share"
            ? "Sharing updated for future connections."
            : "Future sharing is off.",
        );
    } catch (e) {
      fail(
        e instanceof Error && e.name === "Error"
          ? e.message
          : "Check your connection and refresh the album before trying again.",
      );
    } finally {
      wait(false);
      working.current = false;
    }
  }
  useEffect(() => {
    if (online) void request();
  }, [init, eligible, online]);
  const disabled = !online || busy;
  return (
    <div className="tg-album">
      <div className="tg-album-heading"><span className="tg-album-badge">PRIVATE ALBUM</span><h3>Telegram album</h3><p>Add up to 5 photos and 5 videos.</p></div>
      {!eligible ? (
        <>
          <p>Add photos privately now. Verify your age before sharing.</p>
          <button type="button" className="member-secondary" onClick={onAge}>
            Check age status
          </button>
        </>
      ) : null}
      {(
        <>
          {!online && <p role="status">Reconnect to manage your album.</p>}
          {album && !album.linked && (
            <>
              <p>Link Telegram to use one album across Emorva.</p>
              <button type="button" className="member-primary" onClick={onLink}>
                Link Telegram
              </button>
            </>
          )}
          {album?.linked && (
            <>
              <div className="tg-counts">
                {[
                  [album.photos, "Photos"],
                  [album.videos, "Videos"],
                  [album.shared, "Selected"],
                ].map(([v, k]) => (
                  <div key={k}>
                    <strong>
                      {v}
                      {k !== "Selected" && <small> / 5</small>}
                    </strong>
                    {k}
                  </div>
                ))}
              </div>
              {!album.saved && album.uploadConsent!==false && <p className="tg-album-empty">Start with a clear photo of yourself.</p>}
              {album.photos >= 5 && <p className="tg-album-empty">You have reached the five-photo limit.</p>}
              {album.uploadConsent===false&&<>
                <p>Telegram stores your photos and videos. Emorva saves a private reference for each file. You decide what to share with a match.</p>
                <button type="button" className="member-primary" disabled={disabled} onClick={()=>request("agree")}>Agree to private storage</button>
              </>}
              {album.uploadConsent!==false && album.photos < 5 && (
                <>
                  <label className="tg-picker">
                    <strong>{image ? "Choose another photo" : "Choose a photo"}</strong>
                    <small id="tg-photo-formats">JPG, PNG or WebP · Up to 12 MB</small>
                    <input
                      type="file"
                      aria-label={image ? "Choose another photo" : "Choose a photo"}
                      aria-describedby="tg-photo-formats"
                      accept="image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif"
                      disabled={disabled}
                      onChange={async (e) => {
                        const file = e.currentTarget.files?.[0];
                        e.currentTarget.value = "";
                        if (!file) return;
                        choose(undefined);
                        fail("");
                        tell("");
                        ask(undefined);
                        wait(true);
                        try {
                          choose(await portrait(file));
                        } catch (e) {
                          fail(
                            e instanceof Error && e.name === "Error"
                              ? e.message
                              : "Couldn’t open that photo. Try a JPG.",
                          );
                        } finally {
                          wait(false);
                        }
                      }}
                    />
                  </label>
                  {image && (
                    <>
                      {preview && <figure className="tg-photo-preview"><img src={preview} alt="Selected photo" /><figcaption>Preview · Not uploaded yet</figcaption></figure>}
                      <p>
                        This sends a copy to your private chat with @EmorvaBot.
                        It stays private until you choose to share it.
                      </p>
                      <button
                        type="button"
                        className="member-primary"
                        disabled={disabled || !preview}
                        onClick={() => request(image)}
                      >
                        Save privately
                      </button>
                      <button
                        type="button"
                        className="member-secondary"
                        disabled={busy}
                        onClick={() => choose(undefined)}
                      >
                        Cancel
                      </button>
                    </>
                  )}
                </>
              )}
              {album.saved>0&&<p>
                {album.shared
                  ? album.shared + " selected for future connections."
                  : "Sharing is off."}{" "}
                {introExchange?"You choose whether to include selected files with an introduction. Your contact details stay private.":"Photos and videos are delivered only after mutual agreement and confirmed payment, to a match who opted into Telegram updates."}
              </p>}
              {init &&
                album.saved > 0 &&
                !image &&
                (confirm ? (
                  <div>
                    <p>
                      {confirm === "share"
                        ? "Select all " +
                          album.saved +
                          " current files for future requests? New uploads will stay private."
                        : "Stop future sends? Telegram cannot recall copies already delivered."}{" "}
                      The bot will send you a private notice.
                    </p>
                    <button
                      className="member-primary"
                      type="button"
                      disabled={disabled}
                      onClick={() => request(confirm)}
                    >
                      {confirm === "share"
                        ? "Confirm selection"
                        : "Confirm private mode"}
                    </button>
                    <button
                      className="member-secondary"
                      type="button"
                      disabled={busy}
                      onClick={() => ask(undefined)}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <>
                    {eligible && album.shared < album.saved && (
                      <button
                        className="member-secondary"
                        type="button"
                        disabled={disabled}
                        onClick={() => ask("share")}
                      >
                        Select all for future matches
                      </button>
                    )}
                    {!!album.shared && (
                      <button
                        className="member-secondary"
                        type="button"
                        disabled={disabled}
                        onClick={() => ask("private")}
                      >
                        Stop sharing
                      </button>
                    )}
                  </>
                ))}
              <details>
                <summary>How to use the bot</summary>
                <p>Send{" "}
                {init
                  ? "videos up to 30 seconds"
                  : "photos or videos up to 30 seconds"}{" "}
                to the bot. Use /album to check your files, /sharealbum to
                select them or /privatealbum to stop sharing.</p>
              </details>
            </>
          )}
          {busy && <p className="tg-album-status" role="status">{album ? "Updating album…" : "Opening your album…"}</p>}
          {note && <p role="status">{note}</p>}
          {error && <p role="alert">{error}</p>}
          {(error || album?.linked) && (
            <button
              type="button"
              className="member-secondary"
              disabled={disabled}
              onClick={() => request()}
            >
              Refresh album
            </button>
          )}
          <a className="member-secondary" href="https://t.me/EmorvaBot?start=album">
            Add videos in Telegram
          </a>
        </>
      )}
    </div>
  );
}
