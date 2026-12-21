import { useState } from "react";

// Build the flyer on the member's own device, using only the reviewed public portrait.
export default function CrownShare({
  src,
  url,
  name,
}: {
  src: string;
  url: string;
  name: string;
}) {
  const [working, set] = useState(false),
    [error, fail] = useState(false);
  async function save() {
    set(true);
    fail(false);
    try {
      const photo = new Image();
      photo.src = src;
      await photo.decode();
      const canvas = document.createElement("canvas");
      canvas.width = 1080;
      canvas.height = 1350;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#301526";
      ctx.fillRect(0, 0, 1080, 1350);
      const scale = Math.max(1080 / photo.width, 870 / photo.height);
      ctx.drawImage(
        photo,
        (1080 - photo.width * scale) / 2,
        (870 - photo.height * scale) * 0.26,
        photo.width * scale,
        photo.height * scale,
      );
      ctx.fillStyle = "#301526";
      ctx.fillRect(0, 870, 1080, 480);
      ctx.fillStyle = "#ffd4b3";
      ctx.font = "bold 33px sans-serif";
      ctx.fillText("EMORVA CROWN    /    CONTEST PREVIEW", 64, 948);
      ctx.fillStyle = "#fff9f2";
      ctx.font = "italic 88px Georgia,serif";
      ctx.fillText(name, 60, 1055, 954);
      ctx.font = "48px Georgia,serif";
      ctx.fillText(
        url.includes("/vote/practice/")
          ? "Vote for me in practice"
          : "Help me win ₦100,000",
        64,
        1140,
      );
      ctx.font = "32px sans-serif";
      ctx.fillText(
        url.includes("/vote/practice/")
          ? "Free test votes · No cash prize"
          : "₦50 per vote when voting opens",
        64,
        1204,
      );
      ctx.fillStyle = "#ffd4b3";
      ctx.fillText(url.split("://").pop()!, 64, 1293, 950);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.93),
      );
      if (!blob) throw Error();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = "Emorva-Crown.jpg";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch {
      fail(true);
    } finally {
      set(false);
    }
  }
  return (
    <div>
      <button
        type="button"
        className="cr-text"
        disabled={working}
        onClick={save}
      >
        {working ? "Preparing flyer…" : "Download campaign flyer"}
      </button>
      {error && (
        <p role="alert">
          The flyer couldn’t be saved. Share the link above or retry.
        </p>
      )}
    </div>
  );
}
