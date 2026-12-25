import { useState } from "react";
import { ChevronDown, Pencil, Plus, Trash2 } from "lucide-react";
import { api, type Page, type Tier } from "./model";
import { catalogNow, store, useCatalog } from "./store";
import { Item, pop, shut } from "./ui";
import { tierOf } from "./studio";

export function Importance({ p, readOnly }: { p: Page; readOnly: boolean }) {
  useCatalog();
  const tier = tierOf(p);
  if (readOnly && !tier) return null;
  return (
    <button
      className="quiet"
      aria-label={"Importance: " + (tier?.name || "Not set")}
      data-tip={tier?.description || undefined}
      disabled={readOnly}
      onClick={(e) => choose(e.currentTarget, p)}
    >
      {tier?.name || "Set importance"}
      {!readOnly && <ChevronDown aria-hidden />}
    </button>
  );
}
function choose(at: Element, p: Page) {
  const now = tierOf(p);
  const set = (importance: string) =>
    store.patch(
      p.id,
      (x) => ({ ...x, profile: { ...x.profile, importance } }),
      "Changed importance",
    );
  pop(
    at,
    "Importance",
    <>
      <div className="list">
        {catalogNow().importance.map((t) => (
          <Item
            key={t.id}
            on={t.id === now?.id}
            tip={t.description || undefined}
            run={() => set(t.id)}
          >
            {t.name}
          </Item>
        ))}
        <Item on={!now} run={() => set("")}>
          Not set
        </Item>
      </div>
      <hr />
      <Item icon={Pencil} run={() => edit(at)}>
        Edit tiers…
      </Item>
    </>,
  );
}
function edit(at: Element) {
  const form = (t?: Tier) =>
    pop(at, t ? "Edit " + t.name : "New tier", <TierForm t={t} />);
  pop(
    at,
    "Importance tiers",
    <>
      <h4>Shared by the whole studio</h4>
      <div className="list">
        {catalogNow().importance.map((t) => (
          <Item key={t.id} icon={Pencil} run={() => form(t)}>
            {t.name}
            <small>{t.rank}</small>
          </Item>
        ))}
      </div>
      <hr />
      <Item icon={Plus} run={() => form()}>
        Add a tier…
      </Item>
    </>,
  );
}
function TierForm({ t }: { t?: Tier }) {
  const [error, fail] = useState("");
  const [pending, saving] = useState(false);
  const last = catalogNow().importance.at(-1)?.rank ?? 0;
  const send = async (change: Partial<Tier> & { removed?: boolean }) => {
    saving(true);
    try {
      // The server checks who still uses a tier, so it needs the latest choice.
      await store.flush();
      await api("define_importance", { id: t?.id, ...change });
      await store.catalog();
      shut();
    } catch (x) {
      fail(x instanceof Error ? x.message : String(x));
      saving(false);
    }
  };
  return (
    <form
      className="kind-form"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        void send({
          name: String(data.get("name")),
          rank: Number(data.get("rank")),
          description: String(data.get("description")),
        });
      }}
    >
      <strong>{t ? "Edit " + t.name : "New tier"}</strong>
      <label>
        Name
        <input name="name" required defaultValue={t?.name} />
      </label>
      <label>
        Rank
        <input
          name="rank"
          type="number"
          step="1"
          required
          defaultValue={t?.rank ?? last + 10}
        />
      </label>
      <label>
        What it means
        <input name="description" defaultValue={t?.description} />
      </label>
      <small>Lower ranks come first in the cast.</small>
      {error && <span role="alert">{error}</span>}
      <button disabled={pending}>{t ? "Save" : "Add tier"}</button>
      {t && (
        <button
          type="button"
          className="quiet"
          disabled={pending}
          onClick={() => void send({ removed: true })}
        >
          <Trash2 aria-hidden />
          Delete tier
        </button>
      )}
    </form>
  );
}
