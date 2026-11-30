import Link from "next/link";
import Fold from "@/components/Fold";
import StatusFilter, { readStatuses } from "@/components/StatusFilter";
import Icon from "@/components/Icon";
import { StatusPill, SetupNeeded, fmt, pct, n } from "@/components/ui";
import { redis, redisConfigured } from "@/lib/redis";
import { contactCounts, listCampaigns, recentEvents, PROFESSIONS, professionLabel } from "@/lib/store";
import { planning, frDate } from "@/lib/planning";
import { PERIODS, periodRange, statsFor, seriesFor, sumStats, hook } from "@/lib/metrics";
import { syncTaskCampaignsSafe } from "@/lib/linkedinSync";

export const dynamic = "force-dynamic";

const frDay = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
const frMonth = (ym) => new Date(`${ym}-15T12:00:00Z`).toLocaleDateString("fr-FR", { month: "long", year: "numeric" });

export default async function Dashboard(props) {
  const sp = (await props.searchParams) || {};
  const periode = PERIODS.some((p) => p.id === sp.periode) ? sp.periode : "tout";
  const vue = sp.vue === "mois" ? "mois" : "semaine";
  // campagnes LinkedIn des tâches programmées : relevé LinkedIn à l'ouverture (au plus toutes les 10 min)
  if (redisConfigured) await syncTaskCampaignsSafe();
  const lastSync = redisConfigured ? await redis.get("cfg:lastReplySync") : null;
  const [counts, campaigns, replies] = await Promise.all([contactCounts(), listCampaigns(), recentEvents("reply", 6)]);
  const ids = campaigns.map((c) => c.id);
  const [byCamp, series] = await Promise.all([statsFor(ids, periodRange(periode)), seriesFor(ids, vue, vue === "mois" ? 6 : 8)]);
  const S = sumStats(byCamp);
  const plan = await planning(campaigns);
  const statuses = readStatuses(sp);
  const shown = campaigns.filter((c) => statuses.includes(c.status || "draft"));
  const statusCounts = campaigns.reduce((a, c) => ({ ...a, [c.status || "draft"]: (a[c.status || "draft"] || 0) + 1 }), {});
  const P = Object.fromEntries(plan.plans.map(({ c, p }) => [c.id, p]));
  const gantt = plan.live.filter(({ p }) => p.since && p.endEstimate);
  const g0 = gantt.length ? gantt.map(({ p }) => p.since).sort()[0] : null;
  const g1 = gantt.length ? gantt.map(({ p }) => p.endEstimate).sort().at(-1) : null;
  const span = g0 && g1 ? Math.max(1, (new Date(g1) - new Date(g0)) / 864e5) : 1;
  const xPct = (d) => (g0 ? Math.min(100, Math.max(0, ((new Date(d) - new Date(g0)) / 864e5 / span) * 100)) : 0);
  const H = hook(S);
  const q = (o) => `/?${new URLSearchParams({ periode, vue, ...(sp.statut ? { statut: sp.statut } : {}), ...o })}`;
  const today = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" }).format(new Date());
  const active = campaigns.filter((c) => c.status === "active");
  const paused = campaigns.filter((c) => c.status === "paused");
  const toValidate = campaigns.filter((c) => c.status === "to_validate");
  const contacted = S.contacted, rep = S.replies, pos = S.positives, rdv = S.meetings;
  const funnel = [["Contactés", contacted], ["Accrochés (invitations acceptées, mails ouverts)", H.num], ["Réponses", rep], ["Réponses positives", pos], ["RDV obtenus", rdv]];
  const periodLabel = PERIODS.find((p) => p.id === periode)?.label;
  const toHandle = replies.filter((r) => !r.handled);
  const points = [];
  if (toHandle.length) points.push(`${toHandle.length} réponse${toHandle.length > 1 ? "s" : ""} à traiter.`);
  paused.forEach((c) => points.push(`La campagne « ${c.name} » est en pause${c.pauseReason ? ` : ${c.pauseReason}` : ""}.`));
  toValidate.forEach((c) => points.push(`La campagne « ${c.name} » attend votre validation.`));

  return (
    <>
      <div className="top">
        <div>
          <p className="eye">Tour de contrôle</p>
          <h1>Bonjour Nicolas</h1>
          <p className="lead" style={{ textTransform: "none" }}>
            {today.charAt(0).toUpperCase() + today.slice(1)} · {active.length} campagne{active.length > 1 ? "s" : ""} active{active.length > 1 ? "s" : ""}
          </p>
        </div>
        <div className="btns">
          <form action="/api/replies/sync" method="post" title={lastSync?.at ? `Dernier relevé : ${new Date(lastSync.at).toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" })}` : ""}><button className="btn" type="submit">Relever les réponses</button></form>
          <Link className="btn" href="/contacts/import"><Icon name="upload" />Importer des contacts</Link>
          <Link className="btn pri" href="/nouvelle"><Icon name="plus" />Nouvelle campagne</Link>
        </div>
      </div>

      {!redisConfigured ? <SetupNeeded /> : null}

      {points.length ? (
        <div className="alert">
          <span className="ai"><Icon name="alert" /></span>
          <div><b>{points.length} point{points.length > 1 ? "s" : ""} à traiter.</b> {points.join(" ")}</div>
        </div>
      ) : null}

      <div className="btns" style={{ marginBottom: 16, flexWrap: "wrap" }}>
        {PERIODS.map((p) => (
          <Link key={p.id} href={q({ periode: p.id })} className={`btn ${periode === p.id ? "pri" : ""}`}>{p.label}</Link>
        ))}
      </div>

      <div className="grid4">
        <div className="card"><div className="kl">Contactés · {periodLabel}</div><div className="kv">{fmt(contacted)}</div><div className="ks">{fmt(counts?.total)} contacts en base · {fmt(counts?.stop)} « stop »</div></div>
        <div className="card"><div className="kl">Taux d’accroche</div><div className="kv">{H.rate == null ? "—" : pct(H.num, H.den)}</div><div className="ks">LinkedIn : {fmt(S.accepted)} invitations acceptées sur {fmt(S.invites)} · Mail : {fmt(S.opens)} ouverts sur {fmt(S.mailed)}</div></div>
        <div className="card"><div className="kl">Taux de réponse</div><div className="kv">{pct(rep, contacted)}</div><div className="ks">{fmt(rep)} réponses sur {fmt(contacted)} contactés</div></div>
        <div className="card"><div className="kl">RDV obtenus</div><div className="kv">{fmt(rdv)}</div><div className="ks">{fmt(pos)} réponses positives</div></div>
      </div>

      <Fold id="planning" title="Planning">
        
        <p className="note" style={{ margin: "0 0 14px" }}>
          LinkedIn : {plan.liUsed.toLocaleString("fr-FR")} invitations par jour engagées sur {plan.liMax} possibles{plan.liMax - plan.liUsed > 0 ? ` · ${Math.floor(plan.liMax - plan.liUsed)} libres pour une autre campagne` : " · compte saturé"}.
          {" "}Mail : {plan.mailUsed.toLocaleString("fr-FR")} nouveaux contacts par jour.
          {plan.nextEnd ? <> {" "}<b>Prochaine campagne à préparer :</b> « {plan.nextEnd.c.name} » n’aura plus de nouveaux contacts après le <b>{frDate(plan.nextEnd.p.lastNewContact, { day: "numeric", month: "long" })}</b>.</> : " Aucune campagne active avec des contacts à démarrer : c’est le moment d’en préparer une."}
        </p>
        {gantt.length ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between" }} className="note"><span>{frDate(g0, { day: "numeric", month: "long" })}</span><span>{frDate(g1, { day: "numeric", month: "long" })}</span></div>
            {gantt.map(({ c, p }) => (
              <div key={c.id} style={{ display: "grid", gridTemplateColumns: "220px 1fr", gap: 12, alignItems: "center" }}>
                <Link href={`/campagnes/${c.id}`} className="sm" style={{ fontWeight: 700, color: "#1E293B", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.name}</Link>
                <div style={{ position: "relative", height: 26, background: "#F1F5F9", borderRadius: 8 }}>
                  <div title={`Nouveaux contacts jusqu’au ${frDate(p.lastNewContact)}`} style={{ position: "absolute", left: `${xPct(p.since)}%`, width: `${Math.max(1, xPct(p.lastNewContact) - xPct(p.since))}%`, top: 0, bottom: 0, background: "#3445B6", borderRadius: 8 }} />
                  <div title={`Fin de séquence vers le ${frDate(p.endEstimate)}`} style={{ position: "absolute", left: `${xPct(p.lastNewContact)}%`, width: `${Math.max(0.5, xPct(p.endEstimate) - xPct(p.lastNewContact))}%`, top: 6, bottom: 6, background: "#AAB4EC", borderRadius: 6 }} />
                  <div style={{ position: "absolute", left: `${xPct(plan.today)}%`, top: -4, bottom: -4, width: 2, background: "#CF4A1F" }} />
                </div>
              </div>
            ))}
            <p className="note" style={{ margin: 0 }}>Bleu foncé : nouveaux contacts · bleu clair : fin des séquences en cours · trait orange : aujourd’hui.</p>
          </div>
        ) : null}
      </Fold>

      <Fold id="campagnes" title="Campagnes">
        <StatusFilter base="/" sp={sp} selected={statuses} counts={statusCounts} />
        {shown.length ? (
          <div className="scroll">
            <table className="tbl">
              <thead><tr><th>Campagne</th><th>Canal</th><th>Depuis</th><th>Avancement</th><th>Accroche</th><th>Réponses</th><th>RDV</th><th>Fin estimée</th><th>Statut</th></tr></thead>
              <tbody>
                {shown.map((c) => {
                  const total = n(c.size), done = n(c.stats?.contacted);
                  return (
                    <tr key={c.id}>
                      <td><Link href={`/campagnes/${c.id}`} style={{ fontWeight: 700, color: "#1E293B" }}>{c.name}</Link></td>
                      <td className="sm">{(c.channels || []).join(" + ") || "—"}</td>
                      <td className="sm">{P[c.id]?.since ? <>{frDate(P[c.id].since)}<div className="note">{P[c.id].sinceDays} j.</div></> : "—"}</td>
                      <td><div className="bar"><span style={{ width: `${total ? Math.round((done * 100) / total) : 0}%` }} /></div><div className="note" style={{ marginTop: 6 }}>{fmt(done)} / {fmt(total)}</div></td>
                      <td><b>{(() => { const h = hook(byCamp[c.id] || {}); return h.rate == null ? "—" : pct(h.num, h.den); })()}</b></td>
                      <td><b>{fmt(byCamp[c.id]?.replies)}</b></td>
                      <td><b>{fmt(byCamp[c.id]?.meetings)}</b></td>
                      <td className="sm">{P[c.id]?.endEstimate ? <><b>{frDate(P[c.id].endEstimate)}</b><div className="note">nouveaux contacts jusqu’au {frDate(P[c.id].lastNewContact)}</div></> : "—"}</td>
                      <td><StatusPill status={c.status} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty"><b>Aucune campagne avec ces statuts</b><Link href="/nouvelle">Créer une campagne</Link></div>
        )}
      </Fold>

      <div className="grid2">
        <Fold id="entonnoir" title="Entonnoir global">
          
          <p className="note" style={{ margin: "0 0 18px" }}>Toutes campagnes et tous canaux · {periodLabel}.</p>
          <div className="fun">
            {funnel.map(([label, v]) => (
              <div className="fr" key={label}>
                <span>{label}</span>
                <div className="fb" style={{ width: `${contacted ? Math.max(2, Math.round((v * 100) / contacted)) : 2}%` }} />
                <b style={{ textAlign: "right" }}>{fmt(v)}</b>
              </div>
            ))}
          </div>
        </Fold>
        <Fold id="base" title="Base par métier et réponses à traiter">
          
          <table className="tbl">
            <tbody>
              {PROFESSIONS.map((p) => (
                <tr key={p.id}>
                  <td><Link href={`/contacts?profession=${p.id}`} style={{ color: "#1E293B", fontWeight: 600 }}>{p.label}</Link></td>
                  <td style={{ textAlign: "right" }}><b>{fmt(counts?.byProf?.[p.id])}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
          {toHandle.length ? (
            <>
              <h2 style={{ margin: "20px 0 4px" }}>Réponses à traiter</h2>
              {toHandle.map((r, i) => (
                <div className="li" key={i}>
                  <div className="av">{(r.contactName || "?").slice(0, 2).toUpperCase()}</div>
                  <div><b>{r.contactName}</b><div className="note">{r.campaignName} · {r.channel}</div><div style={{ marginTop: 4 }}>« {r.text} »</div></div>
                </div>
              ))}
            </>
          ) : null}
        </Fold>
      </div>

      <Fold id="evolution" title={`Évolution ${vue === "mois" ? "par mois" : "par semaine"}`}>
        <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 8 }}>
          <div className="btns">
            <Link href={q({ vue: "semaine" })} className={`btn ${vue === "semaine" ? "pri" : ""}`}>Semaines</Link>
            <Link href={q({ vue: "mois" })} className={`btn ${vue === "mois" ? "pri" : ""}`}>Mois</Link>
          </div>
        </div>
        <div className="scroll">
          <table className="tbl">
            <thead><tr><th>{vue === "mois" ? "Mois" : "Semaine du"}</th><th>Contactés</th><th>Invitations</th><th>Acceptations</th><th>1ers mails</th><th>Ouvertures</th><th>Taux d’accroche</th><th>Réponses</th><th>RDV</th></tr></thead>
            <tbody>
              {series.slice().reverse().map((b) => {
                const h = hook(b.s);
                return (
                  <tr key={b.key}>
                    <td><b>{vue === "mois" ? frMonth(b.key) : frDay(b.key)}</b></td>
                    <td>{fmt(b.s.contacted)}</td><td>{fmt(b.s.invites)}</td><td>{fmt(b.s.accepted)}</td>
                    <td>{fmt(b.s.mailed)}</td><td>{fmt(b.s.opens)}</td>
                    <td><b>{h.rate == null ? "—" : pct(h.num, h.den)}</b></td>
                    <td>{fmt(b.s.replies)}</td><td>{fmt(b.s.meetings)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="note" style={{ marginTop: 8 }}>Les acceptations sont comptées le jour où elles sont constatées. Les ouvertures excluent les robots antispam ; une ouverture par contact au plus.</p>
      </Fold>
    </>
  );
}
