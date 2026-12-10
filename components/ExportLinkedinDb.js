"use client";
import { useEffect, useRef, useState } from "react";

const HEAD = ["First Name", "Last Name", "URL", "Email Address", "Company", "Position", "Connected On", "LinkedIn ID", "Campagne", "Statut", "Niveau", "Date visite", "Date invitation", "Date acceptation", "Date message", "Message", "Réponse le", "Notes"];
const STAT = { a_inviter: "À inviter", invite: "Invité", accepte: "Accepté", message_envoye: "Message envoyé", exclu: "Exclu", deja_contacte: "Déjà contacté", visite: "Profil visité", hors_campagne: "Hors campagne" };
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LOCAL = "outreach-export-state";

function parseCSV(text, sep) {
  text = text.replace(/^﻿/, "");
  const res = []; let row = [], f = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === sep) { row.push(f); f = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(f); res.push(row); row = []; f = ""; }
    else f += c;
  }
  if (f !== "" || row.length) { row.push(f); res.push(row); }
  const h = res.shift().map((s) => s.trim());
  return res.filter((r) => r.some((v) => v.trim() !== "")).map((r) => Object.fromEntries(h.map((k, i) => [k, (r[i] || "").trim()])));
}
const isCaps = (w) => w.length > 1 && w === w.toUpperCase() && w !== w.toLowerCase();
function splitName(n) {
  const w = n.trim().split(/\s+/);
  if (w.length < 2) return [n.trim(), ""];
  if (isCaps(w[0]) && !w.slice(1).every(isCaps)) return [w.slice(1).join(" "), w[0]];
  return [w[0], w.slice(1).join(" ")];
}
function company(s, t) {
  if (!s || /^[?\-–.\s]*$/.test(s)) return "";
  if (s === t) return s;
  const parts = t.split(/\s[|\-–\/·]\s|\s@\s/).map((p) => p.trim());
  if (parts.length > 1 && parts.slice(1).some((p) => p === s || p.startsWith(s) || (p.length > 8 && s.startsWith(p)))) return "";
  return s;
}
function encUrl(u) { try { return encodeURI(decodeURI(u)); } catch (e) { return u; } }
function liDate(d) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d); return m ? `${m[3]} ${MON[+m[2] - 1]} ${m[1]}` : ""; }
function convert(r) {
  const [fn, ln] = splitName(r.nom || "");
  const note = r.note || "";
  const ver = (note.match(/message [^|]*?\b(v\d+)\b/gi) || []).map((s) => s.match(/v\d+/i)[0]).pop() || "";
  const rep = (/a répondu le (\d{4}-\d{2}-\d{2})/.exec(note) || [])[1] || "";
  return [fn, ln, encUrl(r.profile_url || ""), "", company(r.structure || "", r.titre || ""), r.titre || "",
    liDate(r.date_acceptation || ""), r.user_id || "", r.campagne || "", STAT[r.statut] || r.statut || "", r.niveau || "",
    r.date_visite || "", r.date_invitation || "", r.date_acceptation || "", r.date_message || "", ver, rep, note];
}
function hash(a) { let h = 2166136261; const s = a.join("\u0001"); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
const keyOf = (r) => (r[7] || r[2] || `${r[0]} ${r[1]}`) + "|" + r[8];
const cell = (v) => (/[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v);
const toCSV = (list, label) => ["Notes:", `"Export Outreach (prospection LinkedIn) – ${label.replace(/"/g, "'")}. Colonnes 1 à 7 au format de l'export des relations LinkedIn, suivies des colonnes de suivi."`, "", HEAD.join(","), ...list.map((r) => r.map(cell).join(","))].join("\n") + "\n";
const fmt = (iso) => { const d = new Date(iso); return d.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", year: "numeric" }) + " à " + d.toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" }); };
const dim = (d) => (d ? { opacity: 0.45, cursor: "not-allowed", boxShadow: "none" } : undefined);
const pl = (n) => `${n} contact${n > 1 ? "s" : ""}`;
function today() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }

export default function ExportLinkedinDb() {
  const input = useRef(null);
  const [file, setFile] = useState("");
  const [out, setOut] = useState([]);
  const [state, setState] = useState(null);
  const [where, setWhere] = useState("server");
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [msg, setMsg] = useState(null);

  useEffect(() => {
    (async () => {
      try {
        const r = await fetch("/api/export-linkedin-db", { cache: "no-store" });
        const j = await r.json();
        if (!r.ok || !j.configured) throw new Error(j.error || "base non configurée");
        setState(j.state || {});
      } catch (e) {
        setWhere("local");
        try { setState(JSON.parse(localStorage.getItem(LOCAL) || "{}")); } catch (e2) { setState({}); }
      }
    })();
  }, []);

  function load(f) {
    if (!f) return;
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const txt = String(rd.result);
        const rows = parseCSV(txt, txt.split(/\r?\n/)[0].includes(";") ? ";" : ",");
        if (!rows.length || !("nom" in rows[0]) || !("profile_url" in rows[0])) throw new Error("colonnes « nom » ou « profile_url » absentes");
        setOut(rows.map(convert)); setFile(f.name); setMsg(null);
      } catch (e) { setOut([]); setFile(""); setMsg({ err: `Ce fichier ne ressemble pas au fichier de suivi : ${e.message}.` }); }
    };
    rd.readAsText(f, "utf-8");
  }

  const hasSnap = !!(state && state.snap);
  const changed = hasSnap ? out.filter((r) => state.snap[keyOf(r)] !== hash(r)) : out;

  async function doExport(mode) {
    setBusy(true); setMsg(null);
    const list = mode === "all" ? out : changed;
    const now = new Date().toISOString();
    const label = mode === "all" ? `toute la base au ${fmt(now)}` : `nouveautés depuis le ${fmt(state.last)}, au ${fmt(now)}`;
    const name = `Outreach_LinkedIn_DB_${mode === "all" ? "complet" : "nouveautes"}_${today()}.csv`;
    try {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([toCSV(list, label)], { type: "text/csv;charset=utf-8" }));
      a.download = name; document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      const snap = mode === "all" ? {} : { ...(state.snap || {}) };
      (mode === "all" ? out : list).forEach((r) => { snap[keyOf(r)] = hash(r); });
      const st = { last: now, mode, count: list.length, snap };
      let saved = true;
      if (where === "server") {
        const r = await fetch("/api/export-linkedin-db", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(st) });
        if (!r.ok) saved = false;
      } else { try { localStorage.setItem(LOCAL, JSON.stringify(st)); } catch (e) { saved = false; } }
      setState(st);
      setMsg(saved ? { ok: `${pl(list.length)} ${list.length > 1 ? "exportés" : "exporté"} dans ${name}.` } : { err: `Fichier ${name} téléchargé, mais la date de l'export n'a pas pu être enregistrée.` });
    } catch (e) { setMsg({ err: e.message }); } finally { setBusy(false); }
  }

  const counts = {}; out.forEach((r) => { counts[r[8]] = (counts[r[8]] || 0) + 1; });

  return (
    <>
      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div
          onClick={() => input.current?.click()}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.current?.click(); } }}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); load(e.dataTransfer.files[0]); }}
          role="button" tabIndex={0} aria-label="Choisir le fichier de suivi"
          style={{ border: `1.5px ${drag ? "solid" : "dashed"} #3445B6`, background: "#EEF1FD", borderRadius: 16, padding: "18px 22px", display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap", cursor: "pointer" }}>
          <span className="btn">Choisir le fichier</span>
          <div>
            <b>{file || "Aucun fichier chargé"}</b>
            <div className="note">{file ? `${pl(out.length)} lus` : "ou glissez-le ici · Documents › Prospection › Prospection_LinkedIn.csv"}</div>
          </div>
          <input ref={input} type="file" accept=".csv,text/csv" hidden onChange={(e) => { load(e.target.files[0]); e.target.value = ""; }} />
        </div>
        <p className="note" style={{ margin: 0 }}>
          {state === null ? "Dernier export : lecture…"
            : state.last ? <>Dernier export : <b>{fmt(state.last)}</b> ({state.mode === "all" ? "toute la base" : "nouveautés"}, {pl(state.count)}).</>
            : "Aucun export enregistré pour l'instant : le premier doit être un export de toute la base."}
          {where === "local" ? " Date gardée dans ce navigateur (base de l'application indisponible)." : ""}
        </p>
        {out.length ? <div className="chips" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>{Object.entries(counts).map(([k, v]) => <span key={k} className="chip">{k} · {v}</span>)}</div> : null}
        {msg?.err ? <div className="err">{msg.err}</div> : null}
        {msg?.ok ? <div className="ok">{msg.ok}</div> : null}
      </div>

      <div className="grid2">
        <div className="card">
          <div className="kl">Toute la base</div>
          <div className="kv">{out.length ? out.length : "—"}</div>
          <div className="ks" style={{ marginBottom: 16 }}>Tous les contacts de la prospection, toutes campagnes.</div>
          <button className="btn pri" type="button" style={dim(!out.length || busy)} disabled={!out.length || busy} onClick={() => doExport("all")}>Exporter toute la base</button>
        </div>
        <div className="card">
          <div className="kl">Depuis le dernier export</div>
          <div className="kv">{out.length && hasSnap ? changed.length : "—"}</div>
          <div className="ks" style={{ marginBottom: 16 }}>
            {!hasSnap ? "Disponible après un premier export de toute la base."
              : !out.length ? `Contacts nouveaux ou modifiés depuis le ${fmt(state.last)}.`
              : changed.length ? `Nouveaux ou modifiés depuis le ${fmt(state.last)}.` : `Rien de nouveau depuis le ${fmt(state.last)}.`}
          </div>
          <button className="btn pri" type="button" style={dim(!out.length || !hasSnap || !changed.length || busy)} disabled={!out.length || !hasSnap || !changed.length || busy} onClick={() => doExport("new")}>Exporter les nouveautés</button>
        </div>
      </div>

      {out.length ? (
        <div className="card">
          <h2 style={{ marginBottom: 8 }}>Aperçu des 8 premières lignes</h2>
          <div className="scroll">
            <table className="tbl"><thead><tr>{HEAD.map((h) => <th key={h}>{h}</th>)}</tr></thead>
              <tbody>{out.slice(0, 8).map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} className="sm">{v.length > 50 ? v.slice(0, 50) + "…" : v}</td>)}</tr>)}</tbody>
            </table>
          </div>
        </div>
      ) : null}

      <div className="card">
        <h2 style={{ marginBottom: 8 }}>Correspondance des colonnes</h2>
        <table className="tbl"><tbody>
          <tr><td><b>First Name / Last Name</b></td><td className="sm">« nom », découpé au premier mot (un premier mot en majuscules est pris comme nom de famille)</td></tr>
          <tr><td><b>URL</b></td><td className="sm">« profile_url », accents encodés comme dans l'export LinkedIn</td></tr>
          <tr><td><b>Email Address</b></td><td className="sm">vide (pas d'email dans le suivi)</td></tr>
          <tr><td><b>Company</b></td><td className="sm">« structure », laissée vide quand c'est un morceau du titre</td></tr>
          <tr><td><b>Position</b></td><td className="sm">« titre »</td></tr>
          <tr><td><b>Connected On</b></td><td className="sm">« date_acceptation » au format LinkedIn (20 Nov 2026), vide sinon</td></tr>
          <tr><td><b>LinkedIn ID</b></td><td className="sm">« user_id » (identifiant ACo…, stable)</td></tr>
          <tr><td><b>Campagne, Statut, Niveau</b></td><td className="sm">« campagne », « statut » en clair, « niveau » (1 = déjà en relation au départ)</td></tr>
          <tr><td><b>Dates</b></td><td className="sm">visite, invitation, acceptation, message (AAAA-MM-JJ)</td></tr>
          <tr><td><b>Message, Réponse le, Notes</b></td><td className="sm">version du message (v1, v2), date de « a répondu le … », note complète</td></tr>
        </tbody></table>
      </div>
    </>
  );
}
