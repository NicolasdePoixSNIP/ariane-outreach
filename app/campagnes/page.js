import Link from "next/link";
import Icon from "@/components/Icon";
import { StatusPill, fmt } from "@/components/ui";
import { listCampaigns, professionLabel } from "@/lib/store";
import { planning, frDate } from "@/lib/planning";
import { inferType } from "@/lib/campaigns";
import StatusFilter, { readStatuses } from "@/components/StatusFilter";

export const dynamic = "force-dynamic";
const TYPE = { linkedin: "LinkedIn", email: "Mail", hybride: "Hybride" };

export default async function Campagnes(props) {
  const sp = (await props.searchParams) || {};
  const campaigns = await listCampaigns();
  const { plans: allPlans } = await planning(campaigns);
  const statuses = readStatuses(sp);
  const counts = campaigns.reduce((a, c) => ({ ...a, [c.status || "draft"]: (a[c.status || "draft"] || 0) + 1 }), {});
  const plans = allPlans.filter(({ c }) => statuses.includes(c.status || "draft"));
  const order = { active: 0, paused: 1, to_validate: 2, draft: 3, done: 4 };
  plans.sort((a, b) => (order[a.c.status] ?? 9) - (order[b.c.status] ?? 9) || String(a.p.lastNewContact || "9").localeCompare(String(b.p.lastNewContact || "9")));
  return (
    <>
      <div className="top">
        <div><p className="eye">Campagnes</p><h1>{campaigns.length} campagne{campaigns.length > 1 ? "s" : ""}</h1></div>
        <div className="btns"><Link className="btn pri" href="/nouvelle"><Icon name="plus" />Nouvelle campagne</Link></div>
      </div>
      <div className="card">
        <StatusFilter base="/campagnes" sp={sp} selected={statuses} counts={counts} />
        {plans.length ? (
          <div className="scroll"><table className="tbl">
            <thead><tr><th>Campagne</th><th>Type</th><th>Statut</th><th>Depuis</th><th>Avancement</th><th>Rythme</th><th>Derniers nouveaux contacts</th><th>Fin estimée</th></tr></thead>
            <tbody>{plans.map(({ c, p }) => (
              <tr key={c.id}>
                <td><Link href={`/campagnes/${c.id}`} style={{ fontWeight: 700, color: "#1E293B" }}>{c.name}</Link><div className="note">{professionLabel(c.profession)}{c.executor === "taches" ? " · tâche programmée" : c.dryRun ? " · simulation" : ""}</div></td>
                <td className="sm">{TYPE[c.type || inferType(c.steps || [])]}</td>
                <td><StatusPill status={c.status} /></td>
                <td className="sm">{p.since ? <>{frDate(p.since)}<div className="note">{p.sinceDays} j.</div></> : "—"}</td>
                <td className="sm"><b>{fmt(p.inProgress + p.finished)}</b> / {fmt(p.total || c.size)}<div className="note">{fmt(p.queued)} restent</div></td>
                <td className="sm">{c.status === "active" ? `${p.rate.toLocaleString("fr-FR")} / j` : "—"}</td>
                <td className="sm"><b>{p.lastNewContact ? frDate(p.lastNewContact) : "—"}</b></td>
                <td className="sm">{p.endEstimate ? frDate(p.endEstimate) : "—"}</td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : <div className="empty"><b>Aucune campagne avec ces statuts</b>Cochez d’autres statuts ou créez une campagne.</div>}
      </div>
      <p className="note">Estimations en jours ouvrés, au rythme réglé (ou constaté pour les campagnes menées par une tâche programmée).</p>
    </>
  );
}
