import { useState, useEffect, useRef, type ReactNode } from "react";
import {
  X,
  ImagePlus,
  LoaderCircle,
  BookOpen,
  Clapperboard,
  MessagesSquare,
  PanelsTopLeft,
  ListChecks,
  FolderOpen,
  Signpost,
  BookMarked,
  PictureInPicture,
  Type,
  UserRound,
  GraduationCap,
  Network,
} from "lucide-react";
import { headers, upload } from "./model";
export function Logo() {
  return (
    <div className="logo">
      <svg
        viewBox="0 0 42 42"
        width="36"
        height="36"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.3"
        strokeLinecap="round"
      >
        <circle cx="20" cy="20" r="16" />
        <path d="M5 24Q16 10 31 9M8 30Q17 17 35 14M13 34Q15 27 23 23M8 10Q14 11 17 15M13 6L22 12M35 20Q21 20 21 36M35 26Q28 25 27 34Q27 41 39 37" />
      </svg>
      Yarnomancy
    </div>
  );
}
export function Icon({ kind, size = 16 }: { kind: string; size?: number }) {
  const I =
    (
      {
        Scene: Clapperboard,
        Dialogue: MessagesSquare,
        Sequence: FolderOpen,
        Comic: PanelsTopLeft,
        Mission: ListChecks,
        Choice: Signpost,
        Prose: BookOpen,
        Dossier: UserRound,
        Illustration: PictureInPicture,
        Tutorial: GraduationCap,
        Lore: BookMarked,
        Outline: Network,
      } as Record<string, typeof BookOpen>
    )[kind] || Type;
  return <I size={size} strokeWidth={1.75} />;
}
export function Modal({
  title,
  children,
  close,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      aria-label={title}
      className={wide ? "wide" : ""}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button aria-label="Close" onClick={close}>
          <X />
        </button>
      </header>
      {children}
    </dialog>
  );
}
export function Art({
  asset,
  alt = "",
  crop = [],
  region = [],
}: {
  asset: string;
  alt?: string;
  crop?: number[];
  region?: number[];
}) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let stop = false,
      url = "";
    setSrc("");
    if (asset)
      fetch("/assets/" + asset, { headers: headers() })
        .then((r) => {
          if (!r.ok) throw Error();
          return r.blob();
        })
        .then((b) => {
          if (!stop) {
            url = URL.createObjectURL(b);
            setSrc(url);
          }
        })
        .catch(() => {
          if (!stop) setSrc("error");
        });
    return () => {
      stop = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [asset]);
  const [x, y, w, h] = crop;
  const [a, b, c, d] = region;
  const [ratio, setRatio] = useState(1.6);
  return src === "error" ? (
    <em>Image unavailable</em>
  ) : (
    <div
      className="art"
      style={w ? { aspectRatio: String((ratio * w) / h) } : {}}
    >
      {src && (
        <img
          src={src}
          alt={alt}
          onLoad={(e) =>
            setRatio(
              e.currentTarget.naturalWidth / e.currentTarget.naturalHeight,
            )
          }
          style={
            w
              ? {
                  position: "absolute",
                  width: 10000 / w + "%",
                  top: (-100 * y) / h + "%",
                  left: (-100 * x) / w + "%",
                  height: "auto",
                }
              : {}
          }
        />
      )}
      {c && (
        <span
          className="region"
          style={{
            left: a + "%",
            top: b + "%",
            width: c + "%",
            height: d + "%",
          }}
        />
      )}
    </div>
  );
}
export function Picture({
  asset,
  change,
  label = "Add artwork",
}: {
  asset: string;
  change: (id: string) => void;
  label?: string;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <div className="picture">
      {asset && <Art asset={asset} />}
      <label className="button">
        {busy ? <LoaderCircle /> : <ImagePlus />}
        {asset ? "Replace" : label}
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          disabled={busy}
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            e.target.value = "";
            setBusy(true);
            setError("");
            try {
              change(await upload(f));
            } catch (x) {
              setError(String(x));
            } finally {
              setBusy(false);
            }
          }}
        />
      </label>
      {asset && <button onClick={() => change("")}>Remove</button>}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
export function Rect({
  value,
  onChange,
}: {
  value: number[];
  onChange: (v: number[]) => void;
}) {
  return (
    <div className="row rect">
      {["Left", "Top", "Width", "Height"].map((label, i) => (
        <label key={label}>
          {label} %
          <input
            type="number"
            min={0}
            max={100}
            value={value[i] ?? ""}
            onChange={(e) => {
              const r = value.length ? [...value] : [0, 0, 100, 100];
              r[i] = Number(e.target.value);
              onChange(r);
            }}
          />
        </label>
      ))}
      <button onClick={() => onChange([])}>Clear</button>
    </div>
  );
}
