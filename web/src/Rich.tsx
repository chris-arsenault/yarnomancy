import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Markdown } from "@tiptap/markdown";
import {
  Bold,
  Italic,
  List,
  Quote,
  Heading2,
  Undo2,
  Redo2,
} from "lucide-react";
import { useEffect, useRef } from "react";

export function Rich({
  value,
  label,
  change,
  enter,
}: {
  value: string;
  label: string;
  change: (s: string) => void;
  enter: () => void;
}) {
  const handlers = useRef({ change, enter });
  handlers.current = { change, enter };
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ link: { openOnClick: false } }),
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
      handleKeyDown: (_, e) => {
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
          handlers.current.enter();
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor }) => handlers.current.change(editor.getMarkdown()),
  });
  useEffect(() => {
    if (editor) editor.view.dom.setAttribute("aria-label", label);
  }, [editor, label]);
  if (!editor) return null;
  return (
    <div className="rich">
      <div
        className="richTools row"
        role="toolbar"
        aria-label="Text formatting"
        onMouseDown={(e) => e.preventDefault()}
      >
        {(
          [
            ["Bold", Bold, () => editor.chain().focus().toggleBold().run()],
            [
              "Italic",
              Italic,
              () => editor.chain().focus().toggleItalic().run(),
            ],
            [
              "Heading",
              Heading2,
              () => editor.chain().focus().toggleHeading({ level: 2 }).run(),
            ],
            [
              "List",
              List,
              () => editor.chain().focus().toggleBulletList().run(),
            ],
            [
              "Quote",
              Quote,
              () => editor.chain().focus().toggleBlockquote().run(),
            ],
            ["Undo", Undo2, () => editor.chain().focus().undo().run()],
            ["Redo", Redo2, () => editor.chain().focus().redo().run()],
          ] as const
        ).map(([name, I, action]) => (
          <button aria-label={name} title={name} key={name} onClick={action}>
            <I />
          </button>
        ))}
      </div>
      <EditorContent editor={editor} />
    </div>
  );
}
