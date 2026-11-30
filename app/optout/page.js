import { redis, redisConfigured } from "@/lib/redis";
import OptoutForm from "@/components/OptoutForm";

export const dynamic = "force-dynamic";

export default async function Optout() {
  const hist = redisConfigured ? await redis.lrange("optouts", 0, 29) : [];
  return (
    <>
      <div className="top">
        <div>
          <p className="eye">Opt-out</p>
          <h1>Ne plus contacter</h1>
          <p className="lead">Collez la signature ou le message de la personne : elle est retrouvée dans la base, mise en « stop » et retirée de toutes les campagnes.</p>
        </div>
      </div>
      <OptoutForm />
      <div className="card">
        <h2 style={{ marginBottom: 8 }}>Derniers opt-out</h2>
        {hist.length ? (
          <table className="tbl"><thead><tr><th>Date</th><th>Personne</th><th>Email</th><th>Retiré de</th></tr></thead>
            <tbody>{hist.map((h, i) => (
              <tr key={i}><td className="sm">{new Date(h.ts).toLocaleString("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</td><td><b>{h.nom || "—"}</b></td><td className="sm">{h.email || "—"}</td><td className="sm">{h.campagnes} campagne{h.campagnes > 1 ? "s" : ""}</td></tr>
            ))}</tbody></table>
        ) : <p className="note">Aucun opt-out enregistré pour l’instant.</p>}
      </div>
    </>
  );
}
