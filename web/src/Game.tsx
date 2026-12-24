import { useState } from "react";
import { api, type Block } from "./model";
import { store } from "./store";
import { shut } from "./ui";
export function GameLink({ page, b }: { page: string; b: Block }) {
  const screen = b.kind === "screen";
  const g = b.game;
  return (
    <form
      className="kind-form"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const val = (k: string) => String(f.get(k) ?? "").trim();
        const terms = (k: string) => val(k).split(/\s+/).filter(Boolean);
        store.part(
          page,
          b.id,
          {
            game: {
              key: val("key"),
              stage: val("stage"),
              level: val("level"),
              trigger: val("trigger"),
              inputs: terms("inputs"),
              consumes: terms("consumes"),
            },
          },
          "Edited game binding",
        );
        shut();
      }}
    >
      <label>
        Stable key
        <input name="key" defaultValue={g?.key} />
      </label>
      {screen ? (
        <>
          <label>
            Level key
            <input name="level" defaultValue={g?.level} />
          </label>
          <label>
            Campaign stage
            <select name="stage" defaultValue={g?.stage}>
              <option value="">Unassigned</option>
              {[
                "opening",
                "introduction",
                "briefing",
                "gameplay",
                "debrief",
                "interlude",
                "ending",
              ].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
        </>
      ) : (
        <label>
          Gameplay trigger
          <input name="trigger" defaultValue={g?.trigger} />
        </label>
      )}
      <label>
        Facts supplied by the game
        <input name="inputs" defaultValue={g?.inputs?.join(" ")} />
      </label>
      <label>
        Outcomes used by the game
        <input name="consumes" defaultValue={g?.consumes?.join(" ")} />
      </label>
      <small>Separate key=value terms with spaces.</small>
      <button>Apply game binding</button>
    </form>
  );
}

type Cursor = { record: number; offset: number };
type Chunk = { chunk: string; next?: Cursor };
export function ExportButton({
  edition,
  experience,
}: {
  edition: string;
  experience: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function download() {
    setBusy(true);
    setError("");
    try {
      const chunks: string[] = [];
      let next: Cursor | undefined;
      do {
        const part: Chunk = await api("export_campaign", {
          edition,
          experience,
          ...next,
        });
        chunks.push(part.chunk);
        next = part.next;
      } while (next);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(
        new Blob(chunks, { type: "application/octet-stream" }),
      );
      a.download = "campaign.yarn";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button disabled={busy} onClick={download}>
        {busy ? "Packaging…" : "Export .yarn"}
      </button>
      {error && <span role="alert">{error}</span>}
    </>
  );
}
