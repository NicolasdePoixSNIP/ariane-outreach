import Link from "next/link";

export const STATUS_FILTERS = [
  ["active", "Actives"], ["paused", "En pause"], ["to_validate", "À valider"], ["draft", "Brouillons"], ["done", "Terminées"],
];
export const DEFAULT_STATUSES = ["active", "paused", "to_validate", "draft"];

/** Lit le filtre de statut dans l'URL (?statut=active,done). */
export function readStatuses(sp) {
  if (!sp?.statut) return DEFAULT_STATUSES;
  if (sp.statut === "tous") return STATUS_FILTERS.map(([k]) => k);
  const v = String(sp.statut).split(",").filter((k) => STATUS_FILTERS.some(([x]) => x === k));
  return v.length ? v : DEFAULT_STATUSES;
}

/** Pastilles cliquables : chaque clic ajoute ou retire un statut ; les autres paramètres de l'URL sont conservés. */
export default function StatusFilter({ base = "/", sp = {}, selected, counts = {} }) {
  const href = (list) => {
    const q = new URLSearchParams(Object.fromEntries(Object.entries(sp).filter(([k, v]) => k !== "statut" && typeof v === "string")));
    if (list) q.set("statut", list);
    const s = q.toString();
    return s ? `${base}?${s}` : base;
  };
  const all = STATUS_FILTERS.map(([k]) => k);
  return (
    <div className="chips" style={{ marginBottom: 12, alignItems: "center" }}>
      {STATUS_FILTERS.map(([k, l]) => {
        const on = selected.includes(k);
        const next = on ? selected.filter((x) => x !== k) : [...selected, k];
        return (
          <Link key={k} href={href(next.length ? next.join(",") : k)} className={`pill ${on ? "p-val" : "p-draft"}`} style={{ textDecoration: "none", opacity: on ? 1 : 0.65 }}>
            {on ? "✓ " : ""}{l}{counts[k] ? ` (${counts[k]})` : ""}
          </Link>
        );
      })}
      <Link href={href(selected.length === all.length ? null : "tous")} className="note" style={{ marginLeft: 6 }}>{selected.length === all.length ? "Par défaut" : "Tout afficher"}</Link>
    </div>
  );
}
