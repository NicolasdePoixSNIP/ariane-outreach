"use client";
import { useEffect, useState } from "react";

// Bloc repliable : clic sur le titre ou sur la flèche ; l'état est mémorisé dans le navigateur.
export default function Fold({ id, title, children, defaultOpen = true, style }) {
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => {
    try { const v = localStorage.getItem(`fold:${id}`); if (v !== null) setOpen(v === "1"); } catch {}
  }, [id]);
  const toggle = () => setOpen((o) => { try { localStorage.setItem(`fold:${id}`, o ? "0" : "1"); } catch {} return !o; });
  return (
    <div className="card" style={style}>
      <button type="button" onClick={toggle} aria-expanded={open} style={{ all: "unset", cursor: "pointer", display: "flex", alignItems: "center", gap: 10, width: "100%" }}>
        <span style={{ display: "inline-block", transition: "transform .15s", transform: open ? "rotate(90deg)" : "none", color: "#3445B6", fontWeight: 700, fontSize: 18 }}>›</span>
        <h2 style={{ margin: 0 }}>{title}</h2>
      </button>
      {open ? <div style={{ marginTop: 12 }}>{children}</div> : null}
    </div>
  );
}
