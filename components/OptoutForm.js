"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function OptoutForm() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [res, setRes] = useState(null);
  const [sel, setSel] = useState({});
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState(null);

  async function analyse() {
    setBusy("search"); setMsg(null); setRes(null);
    try {
      const r = await fetch("/api/optout/search", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      setRes(j);
      setSel(Object.fromEntries(j.candidates.map((c) => [c.id, c.motif !== "même nom" || j.candidates.length === 1])));
    } catch (e) { setMsg({ err: e.message }); } finally { setBusy(""); }
  }
  async function apply() {
    setBusy("apply"); setMsg(null);
    try {
      const ids = Object.keys(sel).filter((k) => sel[k]);
      const p = res.parsed;
      const r = await fetch("/api/optout/apply", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids, email: p.emails[0] || "", prenom: p.prenom, nom: p.nom, note: text.slice(0, 300) }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      setMsg({ ok: `${j.nom || j.email} : en « stop », retiré de ${j.campagnes} campagne${j.campagnes > 1 ? "s" : ""}. Il ne sera plus jamais ciblé.` });
      setRes(null); setText("");
      router.refresh();
    } catch (e) { setMsg({ err: e.message }); } finally { setBusy(""); }
  }

  const nSel = Object.values(sel).filter(Boolean).length;
  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <textarea className="field" style={{ minHeight: 170, fontFamily: "inherit", fontSize: 14 }} value={text} onChange={(e) => setText(e.target.value)}
        placeholder={"Vincent Vilchien\nAvocat Associé | Partner\nMERIDIAN | AVOCATS\nvvilchien@meridian-avocats.com\n…"} aria-label="Signature ou message à analyser" />
      <div><button className="btn pri" type="button" disabled={!text.trim() || !!busy} onClick={analyse}>{busy === "search" ? "Recherche…" : "Analyser"}</button></div>
      {msg?.err ? <div className="err">{msg.err}</div> : null}
      {msg?.ok ? <div className="ok">{msg.ok}</div> : null}
      {res ? (
        <>
          <p className="note" style={{ margin: 0 }}>Repéré dans le texte : <b>{res.parsed.name || "aucun nom"}</b>{res.parsed.emails.length ? ` · ${res.parsed.emails.join(", ")}` : " · aucun email"}{res.parsed.linkedins.length ? ` · LinkedIn ${res.parsed.linkedins.join(", ")}` : ""}</p>
          {res.candidates.length ? (
            <table className="tbl"><thead><tr><th /><th>Personne</th><th>Trouvée par</th><th>Campagnes</th></tr></thead>
              <tbody>{res.candidates.map((c) => (
                <tr key={c.id}>
                  <td><input type="checkbox" checked={!!sel[c.id]} onChange={(e) => setSel({ ...sel, [c.id]: e.target.checked })} aria-label={`Exclure ${c.nom}`} /></td>
                  <td><b>{c.nom || "—"}</b><div className="note">{[c.email, c.cabinet || c.titre].filter(Boolean).join(" · ")}{c.dejaStop ? " · déjà en stop" : ""}</div></td>
                  <td className="sm">{c.motif === "même nom" ? <span className="pill p-pause">même nom : à vérifier</span> : c.motif}</td>
                  <td className="sm">{c.campagnes.length ? c.campagnes.map((x) => `${x.name} (${x.state})`).join(" · ") : "aucune"}</td>
                </tr>
              ))}</tbody></table>
          ) : (
            <p className="note" style={{ margin: 0 }}>Personne de la base ne correspond. {res.parsed.emails[0] ? "Son adresse sera ajoutée à la liste « stop » pour qu’elle ne soit jamais importée dans une campagne." : "Sans email ni nom reconnu, rien ne peut être exclu : ajoutez au moins l’adresse email."}</p>
          )}
          <div><button className="btn pri" type="button" disabled={!!busy || (!nSel && !res.parsed.emails[0])} onClick={apply}>
            {busy === "apply" ? "Exclusion…" : nSel ? `Exclure ${nSel > 1 ? `ces ${nSel} fiches` : "cette personne"} de toutes les campagnes` : "Ajouter l’adresse à la liste stop"}
          </button></div>
        </>
      ) : null}
      <p className="note" style={{ margin: 0 }}>Les campagnes LinkedIn encore menées par une tâche programmée lisent leur propre fichier de suivi : pour celles-là, l’exclusion ne s’applique qu’une fois la campagne basculée dans l’application.</p>
    </div>
  );
}
