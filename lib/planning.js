import { redis } from "./redis";
import { parisDate, isBusinessDay, addBusinessDays } from "./engine";

// Pilotage dans le temps : depuis quand une campagne tourne, à quel rythme, et quand elle finira.

const ACTIVITY = ["contacted", "invites", "emails", "messages"];
export const ACCEPT_WAIT = 5; // jours ouvrés moyens entre une invitation et son acceptation

function subBusinessDays(iso, n) {
  let d = new Date(`${iso}T12:00:00Z`), left = n;
  while (left > 0) { d = new Date(d.getTime() - 864e5); if (isBusinessDay(d.toISOString().slice(0, 10))) left--; }
  return d.toISOString().slice(0, 10);
}

export function businessDaysBetween(from, to) {
  let n = 0, d = from;
  while (d < to) { d = addBusinessDays(d, 1); if (d <= to) n++; }
  return n;
}

/** Date lisible à partir d'un timestamp, d'une date AAAA-MM-JJ ou d'une date ISO. */
export function toDate(v) {
  if (!v || v === "oui") return null;
  if (/^\d{12,}$/.test(String(v))) return new Date(Number(v));
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return new Date(`${s}T12:00:00`);
  const d = new Date(s);
  return isNaN(d) ? null : d;
}
export const frDate = (v, opts = { day: "numeric", month: "short" }) => {
  const d = toDate(v);
  return d ? d.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", ...opts }) : "—";
};

/** Rythme théorique : nouveaux contacts démarrés par jour ouvré. */
function configuredRate(c) {
  const first = c.steps?.[0]?.type;
  const L = c.limits || {};
  if (first === "li_invite") return Math.max(1, Math.min(L.invitesPerDay || L.newPerDay || 10, L.liPerDay || 20));
  if (first === "email") return Math.max(1, Math.min(L.newPerDay || 20, L.mailPerDay || 15));
  return Math.max(1, L.newPerDay || 10);
}

/** Durée de la séquence après le premier contact, en jours ouvrés. */
export function sequenceTail(c) {
  return (c.steps || []).slice(1).reduce((a, s) => a + Number(s.delay || 0) + (s.type === "li_message" ? ACCEPT_WAIT : 0), 0);
}

export async function campaignPlan(c, today = parisDate()) {
  const id = c.id;
  const [queued, inProgress, finished, cd] = await Promise.all([
    redis.zcard(`camp:${id}:queued`), redis.zcard(`camp:${id}:due`), redis.scard(`camp:${id}:done`), redis.hgetall(`cd:${id}`),
  ]);
  // activité jour par jour
  const days = {};
  for (const [k, v] of Object.entries(cd || {})) {
    const [day, metric] = k.split("|");
    if (ACTIVITY.includes(metric) && Number(v) > 0) days[day] = true;
  }
  const active = Object.keys(days).sort();
  const firstActivity = active[0] || null;
  const lastActivity = active.at(-1) || null;
  // rythme observé : nouveaux contacts sur les 10 derniers jours ouvrés d'activité
  const from = subBusinessDays(today, 10);
  const winStart = firstActivity && firstActivity > from ? firstActivity : from;
  const nDays = Math.max(1, businessDaysBetween(winStart, today) + (isBusinessDay(winStart) ? 1 : 0));
  let contactedRecent = 0;
  for (const [k, v] of Object.entries(cd || {})) {
    const [day, metric] = k.split("|");
    if (metric === "contacted" && day >= winStart && day <= today) contactedRecent += Number(v) || 0;
  }
  const observed = firstActivity ? Math.round((contactedRecent / nDays) * 10) / 10 : 0;
  const configured = configuredRate(c);
  const usesTask = c.executor === "taches";
  const rate = usesTask ? observed || configured : configured;
  const running = c.status === "active";
  const startFrom = c.startDate && c.startDate > today ? c.startDate : today;
  const daysForQueue = queued ? Math.ceil(queued / rate) : 0;
  const lastNewContact = running || c.status === "to_validate" ? (queued ? addBusinessDays(startFrom, Math.max(0, daysForQueue - 1)) : lastActivity) : null;
  const tail = sequenceTail(c);
  const endEstimate = lastNewContact ? addBusinessDays(lastNewContact > today ? lastNewContact : today, queued || inProgress ? tail : 0) : null;
  const since = firstActivity || (c.validatedAt ? parisDate(new Date(c.validatedAt)) : c.startDate);
  const sinceDays = since ? Math.max(0, Math.round((new Date(`${today}T12:00:00`) - new Date(`${since}T12:00:00`)) / 864e5)) : 0;
  return {
    queued, inProgress, finished, total: queued + inProgress + finished,
    firstActivity, lastActivity, since, sinceDays,
    observed, configured, rate, rateSource: usesTask && observed ? "observé" : "réglé",
    lastNewContact, endEstimate, tail,
    channel: c.steps?.[0]?.type?.startsWith("li_") ? "linkedin" : "email",
  };
}

/** Plans de toutes les campagnes + capacité LinkedIn et mail encore libre. */
export async function planning(campaigns, today = parisDate()) {
  const plans = await Promise.all(campaigns.map((c) => campaignPlan(c, today).then((p) => ({ c, p }))));
  // une campagne active sans personne à contacter ni en cours de séquence est terminée
  for (const { c, p } of plans) {
    if (c.status === "active" && p.total > 0 && !p.queued && !p.inProgress) {
      c.status = "done";
      c.doneAt = Date.now();
      const stored = await redis.get(`camp:${c.id}`);
      if (stored) await redis.set(`camp:${c.id}`, { ...stored, status: "done", doneAt: c.doneAt });
      await redis.lpush(`ev:camp:${c.id}`, { ts: c.doneAt, type: "info", text: "Campagne terminée : plus personne à contacter ni en séquence" });
    }
  }
  const live = plans.filter(({ c, p }) => c.status === "active" && (p.queued || p.inProgress));
  const liUsed = live.filter(({ p }) => p.channel === "linkedin" && p.queued).reduce((a, { p }) => a + p.rate, 0);
  const mailUsed = live.filter(({ p }) => p.channel === "email" && p.queued).reduce((a, { p }) => a + p.rate, 0);
  const nextEnd = live.filter(({ p }) => p.lastNewContact).sort((a, b) => (a.p.lastNewContact < b.p.lastNewContact ? -1 : 1))[0] || null;
  return { plans, live, liUsed, liMax: 20, mailUsed, nextEnd, today };
}

/** Libellé du taux d'accroche selon le canal de la campagne. */
export function hookLabel(type) {
  if (type === "linkedin") return "Invitations acceptées, rapportées aux invitations envoyées";
  if (type === "email") return "Mails ouverts, rapportés aux premiers mails envoyés";
  return "Invitations acceptées et mails ouverts, rapportés aux invitations et premiers mails";
}
