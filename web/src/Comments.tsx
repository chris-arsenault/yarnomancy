import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import {
  Ban,
  Check,
  Circle,
  CircleCheck,
  CircleDot,
  Diff,
  Ellipsis,
  MessageSquare,
  Reply,
  RotateCcw,
  SendHorizontal,
  TextSelect,
  X,
} from "lucide-react";
import { type Finding, type Page } from "./model";
import { store, useStudio } from "./store";
import { Glyph, Item, pop } from "./ui";
import { Formatted } from "./Text";
import { getUi, go, live, setUi, useUi } from "./studio";

export const round = () => localStorage.getItem("round") || "Editorial";
export async function setStatus(f: Finding, status: string, body = "") {
  const was = f.status;
  try {
    await store.discuss("reply_to_finding", {
      finding: f.id,
      last: f.replies.at(-1)!.id,
      status,
      body,
    });
  } catch {
    return;
  }
  if (status !== was)
    store.say(
      {
        resolved: "Comment resolved",
        rejected: "Marked as won’t do",
        open: "Reopened",
        ready: "Marked ready to check",
      }[status] || "",
    );
}
export const stateWord = (f: Finding) =>
  ({
    open: "",
    ready: "Ready to check",
    resolved: "Resolved",
    rejected: "Won’t do",
  })[f.status] || "";
export function StateIcon({ status }: { status: string }) {
  const I =
    { open: Circle, ready: CircleDot, rejected: Ban }[status] || CircleCheck;
  return <I className={"st " + status} aria-hidden />;
}
const first = (author: string) => author.split(" · ")[0];
export function Thread({ f, on }: { f: Finding; on: boolean }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const said = f.replies.filter((r) => r.body);
  const shown = on ? said : said.slice(0, 1);
  const send = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    await setStatus(f, f.status === "ready" ? "open" : f.status, text.trim());
    setText("");
    setBusy(false);
  };
  return (
    <div
      className={"c" + (on ? " on" : "")}
      data-comment={f.id}
      tabIndex={0}
      role="group"
      aria-label={"Comment by " + first(f.replies[0].author)}
      onClick={() => !on && setUi({ comment: f.id, draft: undefined })}
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.target === e.currentTarget)
          setUi({ comment: on ? "" : f.id });
        if (e.key === "Escape" && on) setUi({ comment: "" });
      }}
    >
      <StateIcon status={f.status} />
      <div>
        {on && f.quote && <q>{f.quote}</q>}
        {shown.map((r, i) => (
          <div key={r.id}>
            <Formatted text={r.body} />
            <span className="by">
              {[
                first(r.author),
                i === 0 && on && f.round !== "Editorial" && f.round,
              ]
                .filter(Boolean)
                .join(", ")}
              {!on &&
                said.length > 1 &&
                (said.length === 2
                  ? ", 1 reply"
                  : `, ${said.length - 1} replies`)}
            </span>
          </div>
        ))}
        {f.status !== "open" && (
          <b className={"state " + f.status}>{stateWord(f)}</b>
        )}
        {on && (
          <textarea
            ref={field}
            rows={1}
            className="say"
            aria-label="Reply"
            placeholder="Reply"
            value={text}
            disabled={busy}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
          />
        )}
      </div>
      <span className="do">
        {live(f) ? (
          <Glyph
            icon={Check}
            tip="Resolve"
            run={() => void setStatus(f, "resolved")}
          />
        ) : (
          <Glyph
            icon={RotateCcw}
            tip="Reopen"
            run={() => void setStatus(f, "open")}
          />
        )}
        <Glyph
          icon={Reply}
          tip="Reply"
          run={() => {
            setUi({ comment: f.id });
            requestAnimationFrame(() => field.current?.focus());
          }}
        />
        <Glyph
          icon={Ellipsis}
          tip="More"
          run={(el) =>
            pop(
              el,
              "Comment actions",
              <>
                {!f.reference_version && (
                  <Item
                    icon={Diff}
                    run={() =>
                      go("Compare", { since: f.revision, comment: f.id })
                    }
                  >
                    See what changed since
                  </Item>
                )}
                {f.status === "ready" && (
                  <Item icon={RotateCcw} run={() => void setStatus(f, "open")}>
                    Not fixed yet
                  </Item>
                )}
                {live(f) && (
                  <Item icon={Ban} run={() => void setStatus(f, "rejected")}>
                    Won’t do
                  </Item>
                )}
              </>,
            )
          }
        />
      </span>
    </div>
  );
}
// Written beside its subject, not in a dialog.
export function Compose({ p }: { p: Page }) {
  const { draft } = useUi();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const el = useRef<HTMLTextAreaElement>(null);
  const key = JSON.stringify([draft?.page, draft?.place, draft?.part]);
  useEffect(() => el.current?.focus({ preventScroll: true }), [key]);
  if (!draft) return null;
  const parts = p.parts;
  const i = parts.findIndex((b) => b.id === (draft.through || draft.part));
  const post = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    const b = parts.find((x) => x.id === draft.part);
    const lib = store.book.library.some((x) => x.id === p.id);
    try {
      await store.flush();
      const out = await store.discuss("comment_on_story", {
        placement: draft.place,
        page_id: p.id,
        part_id: draft.part,
        through: draft.through,
        region: draft.region || [],
        quote: draft.quote || b?.caption || b?.body || "",
        reference_version: lib ? store.page(p.id)!.version : undefined,
        round: round(),
        body: text.trim(),
      });
      setUi({ draft: undefined, comment: out.finding });
    } catch {
      setBusy(false);
    }
  };
  return (
    <div className="c on compose" data-comment="draft">
      <MessageSquare className="st" aria-hidden />
      <div>
        {draft.quote && <q>{draft.quote}</q>}
        {draft.region && <span className="by">On part of the picture</span>}
        <textarea
          ref={el}
          rows={2}
          className="say"
          aria-label="Comment"
          placeholder={
            draft.part
              ? "Comment on this line"
              : "Comment on " + (p.title || "this")
          }
          value={text}
          disabled={busy}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void post();
            }
            if (e.key === "Escape") setUi({ draft: undefined });
          }}
        />
      </div>
      <span className="do">
        <Glyph
          icon={SendHorizontal}
          tip="Post  Enter"
          disabled={!text.trim() || busy}
          run={() => void post()}
        />
        {draft.part && i >= 0 && i < parts.length - 1 && (
          <Glyph
            icon={TextSelect}
            tip="Include the next line"
            run={() =>
              setUi({
                draft: { ...draft, quote: "", through: parts[i + 1].id },
              })
            }
          />
        )}
        <Glyph
          icon={X}
          tip="Cancel  Esc"
          run={() => setUi({ draft: undefined })}
        />
      </span>
    </div>
  );
}
// Comments sit level with what they discuss and push each other down.
export function Margin({
  findings,
  sheet,
}: {
  findings: Finding[];
  sheet: RefObject<HTMLElement | null>;
}) {
  const { comment, draft } = useUi();
  const box = useRef<HTMLDivElement>(null);
  const layout = useCallback(() => {
    const m = box.current,
      page = sheet.current;
    if (!m || !page) return;
    const phone = matchMedia("(max-width: 760px)").matches;
    const y0 = m.getBoundingClientRect().top;
    const { comment, draft } = getUi();
    const rows = [...m.children].flatMap((el) => {
      if (!(el instanceof HTMLElement)) return [];
      const id = el.dataset.comment;
      const f = useStudio.getState().state?.findings.find((x) => x.id === id);
      const t =
        id === "draft"
          ? draft
          : f && { place: f.placement, part: f.part, page: f.page };
      if (!t) return [];
      const scene =
        (t.place && document.getElementById("scene-" + t.place)) ||
        page.querySelector(`[data-page="${t.page}"]`);
      const at =
        (t.part && scene?.querySelector(`[data-part="${t.part}"]`)) || scene;
      return [{ el, want: at ? at.getBoundingClientRect().top - y0 - 8 : 0 }];
    });
    rows.sort((a, b) => a.want - b.want);
    if (phone) return rows.forEach((r) => (r.el.style.top = ""));
    const focus = rows.findIndex(
      (r) => r.el.dataset.comment === (draft ? "draft" : comment),
    );
    const tops = rows.map((r) => r.want);
    const h = rows.map((r) => r.el.offsetHeight + 4);
    // The open comment stays level with its line. Its neighbours give way.
    const pin = Math.max(focus, 0);
    for (let i = pin + 1; i < rows.length; i++)
      tops[i] = Math.max(tops[i], tops[i - 1] + h[i - 1]);
    for (let i = pin - 1; i >= 0; i--)
      tops[i] = Math.min(tops[i], tops[i + 1] - h[i]);
    rows.forEach((r, i) => (r.el.style.top = tops[i] + "px"));
  }, [sheet]);
  useLayoutEffect(layout);
  useEffect(() => {
    const watch = new ResizeObserver(layout);
    if (sheet.current) watch.observe(sheet.current);
    if (box.current) for (const el of box.current.children) watch.observe(el);
    return () => watch.disconnect();
  }, [layout, sheet, findings.length, comment, draft]);
  const target = draft && store.page(draft.page);
  return (
    <div className="margin" ref={box}>
      {findings.map((f) => (
        <Thread key={f.id} f={f} on={comment === f.id} />
      ))}
      {target && <Compose p={target} />}
    </div>
  );
}
