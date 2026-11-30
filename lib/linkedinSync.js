import { redis, redisConfigured } from "./redis";
import { unipile, unipileConfigured } from "./unipile";
import { recomputeStats } from "./linkedinImport";
import { parisDay } from "./metrics";

// Suivi en direct des campagnes LinkedIn pilotées par les tâches programmées (executor = "taches").
// À l'ouverture du tableau de bord (au plus une fois toutes les 10 minutes), on lit LinkedIn via Unipile
// et on met à jour l'état de chaque contact : invitation envoyée, acceptée, message envoyé.
// Rien n'est envoyé ici : lecture seule côté LinkedIn.

const LI = () => process.env.UNIPILE_LINKEDIN_ACCOUNT_ID || "acc_01m876t0xxfahtc4pwnqsfty88";
const THROTTLE_S = 600;
const MAX_CHAT_CHECKS = 10;

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("délai dépassé")), ms))]);

async function readLinkedin() {
  const pending = new Map();
  let cursor;
  for (let page = 0; page < 5; page++) {
    const r = await unipile(`/${LI()}/users/me/relation-requests`, { query: { type: "sent", limit: 100, cursor } });
    for (const x of r.data || []) if (x.user?.id) pending.set(x.user.id, x);
    cursor = r.cursor || r.next_cursor;
    if (!cursor || !(r.data || []).length) break;
  }
  const relations = new Map();
  const rel = await unipile(`/${LI()}/users/me/relations`, { query: { limit: 100 } });
  for (const x of rel.data || []) {
    const id = x.id || x.user?.id || x.user_id;
    if (id) relations.set(id, x.created_at || null);
  }
  return { pending, relations };
}

async function hasConversation(userId) {
  try {
    const chat = await unipile(`/${LI()}/users/${encodeURIComponent(userId)}/chat`);
    return Boolean(chat && (chat.id || chat.chat_id) && (chat.last_message || chat.messages_count > 0));
  } catch {
    return false;
  }
}

export async function syncTaskCampaigns({ force = false } = {}) {
  if (!redisConfigured || !unipileConfigured) return { skipped: "configuration" };
  if (!force) {
    const ok = await redis.set("lock:liTaskSync", Date.now(), { nx: true, ex: THROTTLE_S });
    if (!ok) return { skipped: "récent" };
  }
  const ids = await redis.zrange("z:campaigns", 0, -1);
  const camps = (await Promise.all(ids.map((id) => redis.get(`camp:${id}`)))).filter((c) => (c?.executor === "taches" || c?.dryRun) && c.status !== "done");
  if (!camps.length) return { skipped: "aucune campagne" };

  const { pending, relations } = await readLinkedin();
  const today = parisDay();
  const changed = new Set();
  let chatChecks = 0;
  const out = { invites: 0, accepted: 0, messages: 0 };

  for (const c of camps) {
    const [queued, due] = await Promise.all([redis.zrange(`camp:${c.id}:queued`, 0, -1), redis.zrange(`camp:${c.id}:due`, 0, -1)]);
    const all = [...queued.map((id) => [id, "queued"]), ...due.map((id) => [id, "due"])];
    if (!all.length) continue;
    const p = redis.pipeline();
    all.forEach(([id]) => p.hgetall(`cm:${c.id}:${id}`));
    const states = await p.exec();
    const w = redis.pipeline();
    let writes = 0;
    for (let i = 0; i < all.length; i++) {
      const [cid, set] = all[i];
      const st = states[i];
      const uid = st?.liUserId;
      if (!uid) continue;
      const upd = {};
      // invitation envoyée par la tâche
      // (ou invitation déjà acceptée entre deux relevés : relation créée dans les 7 derniers jours)
      const recentRelation = relations.has(uid) && relations.get(uid) && Date.now() - new Date(relations.get(uid)).getTime() < 7 * 864e5;
      if (!st.inviteAt && (pending.has(uid) || recentRelation)) {
        const inv = pending.get(uid);
        upd.inviteAt = inv?.created_at ? parisDay(new Date(inv.created_at)) : today;
        upd.status = "running";
        upd.step = 1;
        out.invites++;
      }
      // acceptation
      if (!st.acceptedAt && (st.inviteAt || upd.inviteAt) && relations.has(uid)) {
        const at = relations.get(uid);
        upd.acceptedAt = at ? parisDay(new Date(at)) : today;
        out.accepted++;
      }
      // message envoyé après acceptation
      if ((st.acceptedAt || upd.acceptedAt) && !st.messageAt && chatChecks < MAX_CHAT_CHECKS) {
        chatChecks++;
        if (await hasConversation(uid)) {
          upd.messageAt = today;
          upd.status = "done";
          upd.step = 2;
          out.messages++;
        }
      }
      if (!Object.keys(upd).length) continue;
      w.hset(`cm:${c.id}:${cid}`, upd);
      if (upd.status === "done") {
        w.zrem(`camp:${c.id}:due`, cid);
        w.zrem(`camp:${c.id}:queued`, cid);
        w.sadd(`camp:${c.id}:done`, cid);
        w.hset(`c:${cid}`, { statut: "contacte", dernier_contact: today, updated: Date.now() });
      } else if (set === "queued" && upd.status === "running") {
        w.zrem(`camp:${c.id}:queued`, cid);
        w.zadd(`camp:${c.id}:due`, { score: Date.now(), member: cid });
        w.hset(`c:${cid}`, { statut: "en_campagne", dernier_contact: upd.inviteAt, updated: Date.now() });
      }
      writes++;
    }
    if (writes) {
      await w.exec();
      changed.add(c.id);
    }
  }
  for (const id of changed) await recomputeStats(id);
  await redis.set("cfg:lastLiTaskSync", Date.now());
  return { ...out, campaigns: [...changed] };
}

/** Version sûre pour les pages : ne bloque jamais l'affichage plus de 12 secondes et n'échoue jamais. */
export async function syncTaskCampaignsSafe() {
  try {
    return await withTimeout(syncTaskCampaigns(), 12000);
  } catch (e) {
    return { error: e.message };
  }
}
