import { flushSync } from "react-dom";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Markdown } from "@tiptap/markdown";
import { Bold, Heading2, Italic, List, Quote } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ClipboardEvent,
  type ReactNode,
} from "react";
import Md from "react-markdown";
import { Glyph } from "./ui";

// The words last selected in the writing, so a comment can quote them.
export const selection = { owner: "", text: "" };

// Writing without formatting. The mirror behind the field gives it its height
// and carries highlights, so nothing moves when editing starts.
export function Plain({
  value,
  change,
  label,
  owner,
  placeholder,
  className = "",
  marks,
  single,
  readOnly,
  onKeyDown,
  onPaste,
  onBlur,
  onward,
}: {
  value: string;
  change: (v: string) => void;
  label: string;
  owner?: string;
  placeholder?: string;
  className?: string;
  marks?: string[];
  single?: boolean;
  readOnly?: boolean;
  onKeyDown?: (e: KeyboardEvent<HTMLTextAreaElement>) => void;
  onPaste?: (e: ClipboardEvent<HTMLTextAreaElement>) => void;
  onBlur?: () => void;
  // Enter carries on in the next field instead of finishing.
  onward?: boolean;
}) {
  const [on, setOn] = useState(false);
  const styled = !on && /[*_]/.test(value);
  return (
    <span className={"ta " + className + (styled ? " styled" : "")}>
      <span className="mirror" aria-hidden>
        {marks
          ? highlight(value, marks, styled)
          : styled
            ? emphasis(value)
            : value || placeholder}
        {"\u200b"}
      </span>
      <textarea
        rows={1}
        aria-label={label}
        data-owner={owner}
        placeholder={placeholder}
        value={value}
        readOnly={readOnly}
        spellCheck
        onChange={(e) =>
          change(
            single ? e.target.value.replace(/\s*\n\s*/g, " ") : e.target.value,
          )
        }
        onSelect={(e) => {
          const t = e.currentTarget;
          selection.owner = owner || "";
          selection.text = t.value.slice(t.selectionStart, t.selectionEnd);
        }}
        onKeyDown={(e) => {
          onKeyDown?.(e);
          if (single && e.key === "Enter" && !e.defaultPrevented) {
            e.preventDefault();
            if (!onward || !focusAfter(e.currentTarget)) e.currentTarget.blur();
          }
        }}
        onPaste={onPaste}
        onFocus={() => setOn(true)}
        onBlur={() => {
          setOn(false);
          onBlur?.();
        }}
      />
    </span>
  );
}
// Agents and pasted scripts mark emphasis as *this*. Show it as type until the
// caret is in the line.
export function emphasis(text: string): ReactNode {
  return text
    .split(/(\*\*\S(?:.*?\S)?\*\*|\*\S(?:.*?\S)?\*|\b_\S(?:.*?\S)?_\b)/)
    .map((x, i) =>
      i % 2 === 0 ? (
        x
      ) : x.startsWith("**") ? (
        <strong key={i}>{x.slice(2, -2)}</strong>
      ) : (
        <em key={i}>{x.slice(1, -1)}</em>
      ),
    );
}
function highlight(text: string, marks: string[], styled: boolean): ReactNode {
  const show = styled ? emphasis : (x: string) => x;
  const part = marks.find((m) => m && m !== text && text.includes(m));
  if (!part) return <mark>{show(text)}</mark>;
  const i = text.indexOf(part);
  return (
    <>
      {show(text.slice(0, i))}
      <mark>{show(part)}</mark>
      {show(text.slice(i + part.length))}
    </>
  );
}
export function Formatted({ text }: { text: string }) {
  return (
    <Md skipHtml components={{ img: ({ alt }) => <em>{alt}</em> }}>
      {text}
    </Md>
  );
}
// Formatted writing. It reads as type until the caret enters it.
export function Rich(props: {
  value: string;
  change: (v: string) => void;
  label: string;
  owner?: string;
  placeholder?: string;
  marked?: boolean;
  readOnly?: boolean;
  enterNext?: boolean;
  next?: () => void;
  erase?: () => void;
}) {
  const [at, enter] = useState<{ x: number; y: number } | true>();
  const className = "rich" + (props.marked ? " marked" : "");
  if (at && !props.readOnly)
    return <Editing {...props} at={at} leave={() => enter(undefined)} />;
  return (
    <div
      className={className}
      data-owner={props.owner}
      role={props.readOnly ? undefined : "textbox"}
      aria-multiline={props.readOnly ? undefined : true}
      aria-label={props.label}
      tabIndex={props.readOnly ? undefined : 0}
      onMouseUp={(e) => {
        selection.owner = props.owner || "";
        selection.text = String(getSelection() || "");
        if (!selection.text) enter({ x: e.clientX, y: e.clientY });
      }}
      onFocus={(e) => {
        if (e.currentTarget.matches(":focus-visible")) enter(true);
      }}
    >
      {props.value ? (
        <Formatted text={props.value} />
      ) : (
        <p className="ghost">{props.placeholder}</p>
      )}
    </div>
  );
}
function Editing({
  value,
  change,
  label,
  owner,
  placeholder,
  marked,
  enterNext,
  next,
  erase,
  at,
  leave,
}: Parameters<typeof Rich>[0] & {
  at: { x: number; y: number } | true;
  leave: () => void;
}) {
  const hooks = useRef({ change, enterNext, next, erase, leave });
  useEffect(() => {
    hooks.current = { change, enterNext, next, erase, leave };
  });
  const sent = useRef(value);
  const [tools, setTools] = useState<{ left: number; top: number }>();
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ link: { openOnClick: false }, undoRedo: false }),
      Markdown,
    ],
    content: value,
    contentType: "markdown",
    editorProps: {
      attributes: {
        "aria-label": label,
        role: "textbox",
        "aria-multiline": "true",
      },
      handleKeyDown: (view, e) => {
        if (
          e.key === "Enter" &&
          (e.ctrlKey || e.metaKey) &&
          hooks.current.next
        ) {
          hooks.current.next();
          return true;
        }
        if (
          e.key === "Enter" &&
          !e.shiftKey &&
          !e.ctrlKey &&
          !e.metaKey &&
          hooks.current.enterNext &&
          hooks.current.next
        ) {
          const { from, to } = view.state.selection;
          if (from === to && to >= view.state.doc.content.size - 1) {
            e.preventDefault();
            hooks.current.next();
            return true;
          }
        }
        if (
          e.key === "Backspace" &&
          !view.state.doc.textContent &&
          hooks.current.erase
        ) {
          hooks.current.erase();
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor }) => {
      sent.current = editor.getMarkdown();
      hooks.current.change(sent.current);
    },
    onSelectionUpdate: ({ editor }) => {
      const { from, to } = editor.state.selection;
      selection.owner = owner || "";
      selection.text = editor.state.doc.textBetween(from, to, " ");
      if (from === to) return setTools(undefined);
      const a = editor.view.coordsAtPos(from);
      setTools({
        left: Math.max(8, Math.min(a.left, innerWidth - 160)),
        top: a.top > 90 ? a.top - 40 : a.bottom + 6,
      });
    },
    onBlur: () => setTimeout(() => hooks.current.leave(), 0),
  });
  useLayoutEffect(() => {
    if (!editor) return;
    const pos =
      at === true
        ? undefined
        : editor.view.posAtCoords({ left: at.x, top: at.y });
    // The focus command waits a frame, which would lose a fast typist's letter.
    editor.commands.setTextSelection(
      pos ? pos.pos : editor.state.doc.content.size,
    );
    editor.view.focus();
  }, [editor, at]);
  useEffect(() => {
    // Undo and agent edits arrive from outside the editor.
    if (editor && value !== sent.current) {
      sent.current = value;
      editor.commands.setContent(value, {
        contentType: "markdown",
        emitUpdate: false,
      });
    }
  }, [editor, value]);
  if (!editor) return null;
  const c = () => editor.chain().focus();
  return (
    <div
      className={"rich editing" + (marked ? " marked" : "")}
      data-owner={owner}
      data-empty={value ? undefined : placeholder}
    >
      {tools && (
        <div
          className="format"
          role="toolbar"
          aria-label="Formatting"
          style={tools}
        >
          <Glyph
            soft
            icon={Bold}
            tip="Bold  Ctrl B"
            pressed={editor.isActive("bold")}
            run={() => c().toggleBold().run()}
          />
          <Glyph
            soft
            icon={Italic}
            tip="Italic  Ctrl I"
            pressed={editor.isActive("italic")}
            run={() => c().toggleItalic().run()}
          />
          <Glyph
            soft
            icon={Heading2}
            tip="Heading"
            pressed={editor.isActive("heading")}
            run={() => c().toggleHeading({ level: 2 }).run()}
          />
          <Glyph
            soft
            icon={List}
            tip="List"
            pressed={editor.isActive("bulletList")}
            run={() => c().toggleBulletList().run()}
          />
          <Glyph
            soft
            icon={Quote}
            tip="Quote"
            pressed={editor.isActive("blockquote")}
            run={() => c().toggleBlockquote().run()}
          />
        </div>
      )}
      <EditorContent editor={editor} />
    </div>
  );
}
function enter(el: HTMLElement, caret: number | "end" | "all") {
  if (el instanceof HTMLTextAreaElement) {
    el.focus({ preventScroll: true });
    const n = typeof caret === "number" ? caret : el.value.length;
    el.setSelectionRange(caret === "all" ? 0 : n, n);
  } else {
    const b = el.getBoundingClientRect();
    el.dispatchEvent(
      new MouseEvent("mouseup", {
        bubbles: true,
        clientX: b.right - 4,
        clientY: b.bottom - 4,
      }),
    );
  }
  el.scrollIntoView({ block: "nearest" });
}
// Move to the field after this one, so typing on is never lost.
export function focusAfter(
  from: HTMLElement,
  within = ".pop, main",
  caret: number | "end" = "end",
) {
  const all = [
    ...from
      .closest(within)!
      .querySelectorAll<HTMLElement>(
        "textarea:not([readonly]), .rich[data-owner]",
      ),
  ];
  const next = all[all.indexOf(from) + 1];
  if (next) enter(next, caret);
  return !!next;
}
export function focusOn(owner: string, caret: number | "end" | "all" = "end") {
  const put = (again: boolean) => {
    const el = document.querySelector<HTMLElement>(
      `textarea[data-owner="${owner}"], .rich[data-owner="${owner}"]`,
    );
    if (!el) {
      if (again) requestAnimationFrame(() => put(false));
      return;
    }
    enter(el, caret);
  };
  // Before the next key arrives, or its letter goes to the old line.
  queueMicrotask(() => {
    flushSync(() => {});
    put(true);
  });
}
