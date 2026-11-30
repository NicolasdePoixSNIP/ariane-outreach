import Link from "next/link";
import { notFound } from "next/navigation";
import StatusButtons from "@/components/StatusButtons";
import { StatusPill, fmt, pct, n } from "@/components/ui";
import { getCampaign, campaignMembers, STEP_TYPES } from "@/lib/campaigns";
import { professionLabel } from "@/lib/store";
import { redis } from "@/lib/redis";
import { hook } from "@/lib/metrics";
import { campaignPlan, frDate, toDate, hookLabel } from "@/lib/planning";
import { inferType } from "@/lib/campaigns";

export const dynamic = "force-dynamic";

const ST = { queued: ["En attente", "p-draft"], running: ["En séquence", "p-val"], replied: ["A répondu", "p-on"], stopped: ["Stop", "p-risk"], bounced: ["Adresse en échec", "p-risk"], done: ["Terminé", "p-draft"] };

export default async function Campagne({ params }) {
  const { id } = await params;
  const c = await getCampaign(id);
  if (!c) notFound();
  const s = c.stats;
  const [members, events, plan] = await Promise.all([campaignMembers(id, { limit: 80 }), redis.lrange(`ev:camp:${id}`, 0, 14), campaignPlan(c)]);
  const type = c.type || inferType(c.steps || []);
  const hasLi = type !== "email", hasMail = type !== "linkedin";
  const contacted = n(s.contacted);
  return (
    <>
      <div className="top">
        <div>
          <p className="eye">Campagne · {professionLabel(c.profession)}</p>
          <h1>{c.name}</h1>
          <p className="lead">{c.validatedAt ? `Validée le ${new Date(c.validatedAt).toLocaleDateString("fr-FR")}` : "Pas encore validée"} · début le {new Date(`${c.startDate}T12:00:00`).toLocaleDateString("fr-FR")}{c.pauseReason ? ` · en pause : ${c.pauseReason}` : ""}{c.executor === "taches" ? " · envois réalisés par les tâches programmées (suivi repris du fichier Prospection_LinkedIn.csv)" : ""}</p>
        </div>
        <div className="btns" style={{ alignItems: "center" }}>
          <StatusPill status={c.status} />
          <StatusButtons id={id} status={c.status} />
          <Link className="btn" href={`/nouvelle?id=${id}`}>{c.status === "to_validate" || c.status === "draft" ? "Modifier et valider" : "Modifier"}</Link>
        </div>
      </div>
      {c.executor === "taches" || c.dryRun ? (
        <div className="alert">
          <span className="ai">i</span>
          <div style={{ flex: 1 }}>
            {c.executor === "taches" ? (
              <><b>Envois réalisés par la tâche programmée.</b> L’application ne fait que suivre. Pour la basculer, lancez d’abord une simulation : le moteur indiquera chaque jour ce qu’il aurait fait, sans rien envoyer, pendant que la tâche continue.</>
            ) : (
              <><b>Simulation en cours.</b> Le moteur calcule ce qu’il ferait (journal dans Paramètres) sans rien envoyer. Pour passer en réel : désactivez la tâche, réimportez le fichier de suivi, puis cliquez sur « Passer en envoi réel ».{c.qualify ? <> Qualification : 2e niveau uniquement, Île-de-France, postes exclus (collaborateur, counsel, juriste…), cabinet de {c.qualify.maxHeadcount} personnes au plus ; {c.limits.invitesPerDay || "—"} invitations par jour.</> : null}</>
            )}
          </div>
          <form action={`/api/campaigns/${id}/bascule`} method="post" style={{ display: "flex", gap: 8 }}>
            {c.executor === "taches" ? <button className="btn pri" name="action" value="simuler">Simuler la bascule</button> : (
              <><button className="btn pri" name="action" value="reel">Passer en envoi réel</button><button className="btn" name="action" value="taches">Rendre à la tâche</button></>
            )}
          </form>
        </div>
      ) : null}
      <div className="grid4" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))" }}>
        <div className="card"><div className="kl">Avancement</div><div className="kv">{fmt(contacted)} / {fmt(c.size)}</div><div className="bar" style={{ marginTop: 8 }}><span style={{ width: `${n(c.size) ? Math.round((contacted * 100) / n(c.size)) : 0}%` }} /></div></div>
        {hasLi ? <div className="card"><div className="kl">Invitations acceptées</div><div className="kv">{pct(s.accepted, s.invites)}</div><div className="ks">{fmt(s.accepted)} sur {fmt(s.invites)} invitations · {fmt(s.withdrawn)} retirées</div></div> : null}
        {hasLi ? <div className="card"><div className="kl">Messages LinkedIn</div><div className="kv">{fmt(s.messages)}</div><div className="ks">envoyés après acceptation · {fmt(s.replies)} réponses ({pct(s.replies, s.messages)})</div></div> : null}
        {hasMail ? <div className="card"><div className="kl">Mails ouverts</div><div className="kv">{pct(s.opens, s.mailed)}</div><div className="ks">{fmt(s.opens)} sur {fmt(s.mailed)} contacts · {fmt(s.bounces)} adresses en échec · {fmt(s.botOpens)} ouvertures de robots écartées</div></div> : null}
        <div className="card"><div className="kl">Réponses</div><div className="kv">{fmt(s.replies)}</div><div className="ks">{pct(s.replies, contacted)} des contactés · {fmt(s.stops)} « stop »</div></div>
        <div className="card"><div className="kl">Taux d’accroche</div><div className="kv">{(() => { const h = hook({ accepted: n(s.accepted), opens: n(s.opens), invites: n(s.invites), mailed: n(s.mailed) }); return pct(h.num, h.den); })()}</div><div className="ks">{hookLabel(type)}</div></div>
      </div>

      <div className="card">
        <h2 style={{ marginBottom: 12 }}>Calendrier</h2>
        <div className="bilan">
          <div><b>{plan.since ? frDate(plan.since, { day: "numeric", month: "long" }) : "—"}</b><span>premier contact{plan.since ? ` · il y a ${plan.sinceDays} jours` : ""}</span></div>
          <div><b>{frDate(plan.lastActivity, { day: "numeric", month: "long" })}</b><span>dernière action</span></div>
          <div><b>{plan.rate.toLocaleString("fr-FR")} / jour</b><span>nouveaux contacts ({plan.rateSource === "observé" ? "rythme constaté sur 10 jours ouvrés" : "rythme réglé"})</span></div>
          <div><b>{fmt(plan.queued)}</b><span>restent à contacter</span></div>
          <div><b>{fmt(plan.inProgress)}</b><span>en cours de séquence</span></div>
          <div><b>{fmt(plan.finished)}</b><span>sortis (réponse, fin, exclus)</span></div>
          <div><b>{plan.lastNewContact ? frDate(plan.lastNewContact, { day: "numeric", month: "long" }) : "—"}</b><span>derniers nouveaux contacts (estimation)</span></div>
          <div><b>{plan.endEstimate ? frDate(plan.endEstimate, { day: "numeric", month: "long" }) : "—"}</b><span>fin de la séquence (estimation)</span></div>
        </div>
        <p className="note" style={{ margin: "10px 0 0" }}>Estimation en jours ouvrés, hors pause du 24 décembre au 1er janvier. La séquence dure {plan.tail} jours ouvrés après le premier contact{hasLi ? ", dont environ 5 d’attente d’acceptation" : ""}. Préparez la campagne suivante avant la date des derniers nouveaux contacts.</p>
      </div>
      <div className="cols">
        <div className="card" style={{ flex: "2 1 560px" }}>
          <h2 style={{ marginBottom: 8 }}>Séquence</h2>
          <table className="tbl"><thead><tr><th>Étape</th><th>Délai</th><th>Type</th><th>Objet ou début du texte</th></tr></thead>
            <tbody>{c.steps.map((st, i) => (
              <tr key={st.id}><td className="day">{i + 1}</td><td className="sm">{i === 0 ? "départ" : `+${st.delay} j. ouvrés`}</td><td className="sm">{STEP_TYPES[st.type]}</td><td className="sm muted">{st.subject || String(st.text || "(sans note)").slice(0, 90)}</td></tr>
            ))}</tbody></table>
        </div>
        <div className="card" style={{ flex: "1 1 340px" }}>
          <h2 style={{ marginBottom: 8 }}>Activité récente</h2>
          {events.length ? events.map((e, i) => (
            <div className="li" key={i}><div><div className="note">{new Date(e.ts).toLocaleString("fr-FR", { timeZone: "Europe/Paris" })}</div><div style={{ fontSize: 14 }}>{e.contactName ? <b>{e.contactName} · </b> : null}{e.text}</div></div></div>
          )) : <p className="note">Aucune activité pour l’instant.</p>}
        </div>
      </div>
      <div className="card">
        <h2 style={{ marginBottom: 8 }}>Contacts de la campagne</h2>
        {members.length ? (
          <div className="scroll"><table className="tbl"><thead><tr><th>Contact</th><th>Cabinet</th><th>Statut</th><th>1er contact</th><th>Dernière action</th><th>Prochaine étape</th></tr></thead>
            <tbody>{members.map(({ contact: ct, state }) => {
              const stt = ST[state.status] || ST.queued;
              const next = c.steps[Number(state.step || 0)];
              const acts = [["Invitation", state.inviteAt], ["Acceptation", state.acceptedAt], ["Message LinkedIn", state.messageAt], ["Mail", state.lastMailAt], [state.status === "stopped" ? "Stop" : "Réponse", state.repliedAt]]
                .map(([l, v]) => [l, toDate(v)]).filter(([, d]) => d).sort((a, b) => b[1] - a[1]);
              const first = toDate(state.contactedAt) || toDate(state.inviteAt) || toDate(state.messageAt);
              const live = next && !["replied", "stopped", "bounced", "done"].includes(state.status);
              return (
                <tr key={ct.id}><td><b>{[ct.prenom, ct.nom].filter(Boolean).join(" ") || ct.email}</b><div className="note">{ct.email}</div></td><td className="sm">{ct.cabinet}</td>
                  <td><span className={`pill ${stt[1]}`}>{stt[0]}</span></td><td className="sm">{first ? frDate(first) : "—"}</td>
                  <td className="sm">{acts[0] ? <>{acts[0][0]}<div className="note">{frDate(acts[0][1])}</div></> : "—"}</td>
                  <td className="sm">{live ? <>{STEP_TYPES[next.type]}<div className="note">{state.status === "queued" ? "en attente de démarrage" : state.due ? frDate(state.due) : ""}</div></> : state.note ? <span className="muted">{state.note}</span> : "—"}</td></tr>
              );
            })}</tbody></table></div>
        ) : <p className="note">La liste sera figée à la validation.</p>}
      </div>
    </>
  );
}
