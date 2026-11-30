import { redis } from "./redis";
import { normEmail, normLinkedin, nameKey, upsertContacts, getContacts } from "./store";
import { track } from "./metrics";

// Opt-out : une personne demande à ne plus être contactée. On la retrouve dans la base
// (email, profil LinkedIn ou nom), on la met en « stop » et on la sort de toutes les campagnes.

const NAME_LINE = /^[A-Za-zÀ-ÖØ-öø-ÿ'’-]+(?:\s+[A-Za-zÀ-ÖØ-öø-ÿ'’-]+){1,3}$/;

/** Analyse une signature ou un message collé. */
export function parseOptout(text) {
  const raw = String(text || "");
  const emails = [...new Set((raw.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || []).map(normEmail).filter(Boolean))];
  const linkedins = [...new Set((raw.match(/linkedin\.com\/in\/[^\s)\]>"]+/gi) || []).map((u) => normLinkedin(`https://www.${u}`)).filter(Boolean))];
  const lines = raw.split(/\r?\n/).map((l) => l.replace(/[*_`>#\[\]]/g, "").trim()).filter(Boolean);
  const nameLine = lines.find((l) => NAME_LINE.test(l) && !/@|\d|avocat|associ|partner|cabinet|notaire|expert|bonjour|merci|cordialement/i.test(l)) || "";
  const [prenom, ...rest] = nameLine.split(/\s+/);
  return { emails, linkedins, name: nameLine, prenom: prenom || "", nom: rest.join(" ") };
}

/** Construit une fois l'index des noms pour les contacts importés avant son ajout. */
async function ensureNameIndex() {
  if (await redis.get("cfg:nameIdx")) return;
  const ids = await redis.zrange("z:contacts", 0, -1);
  for (let i = 0; i < ids.length; i += 1000) {
    const chunk = ids.slice(i, i + 1000);
    const p = redis.pipeline();
    chunk.forEach((id) => p.hmget(`c:${id}`, "prenom", "nom"));
    const rows = await p.exec();
    const w = redis.pipeline();
    rows.forEach((r, k) => {
      const v = Array.isArray(r) ? r : [r?.prenom, r?.nom];
      const nk = nameKey(v[0], v[1]);
      if (nk.includes(" ")) w.sadd(`idx:name:${nk}`, chunk[k]);
    });
    await w.exec();
  }
  await redis.set("cfg:nameIdx", Date.now());
}

async function campaignsOf(ids) {
  const camps = await redis.zrange("z:campaigns", 0, -1);
  const out = Object.fromEntries(ids.map((id) => [id, []]));
  if (!camps.length || !ids.length) return out;
  const meta = await Promise.all(camps.map((c) => redis.get(`camp:${c}`)));
  const p = redis.pipeline();
  for (const c of camps) for (const id of ids) { p.zscore(`camp:${c}:queued`, id); p.zscore(`camp:${c}:due`, id); p.sismember(`camp:${c}:done`, id); }
  const r = await p.exec();
  let k = 0;
  camps.forEach((c, ci) => ids.forEach((id) => {
    const [q, d, done] = [r[k++], r[k++], r[k++]];
    if (q !== null || d !== null) out[id].push({ id: c, name: meta[ci]?.name || c, state: q !== null ? "à contacter" : "en séquence" });
    else if (done) out[id].push({ id: c, name: meta[ci]?.name || c, state: "terminé" });
  }));
  return out;
}

export async function findOptout(text) {
  const parsed = parseOptout(text);
  const found = new Map(); // id → motif
  for (const e of parsed.emails) { const id = await redis.get(`idx:email:${e}`); if (id) found.set(id, `email ${e}`); }
  for (const l of parsed.linkedins) { const id = await redis.get(`idx:li:${l}`); if (id && !found.has(id)) found.set(id, "profil LinkedIn"); }
  if (parsed.name) {
    await ensureNameIndex();
    const ids = await redis.smembers(`idx:name:${nameKey(parsed.prenom, parsed.nom)}`);
    for (const id of ids) if (!found.has(id)) found.set(id, "même nom");
  }
  const ids = [...found.keys()];
  const [contacts, camps, stop] = await Promise.all([getContacts(ids), campaignsOf(ids), redis.smembers("s:excl:stop")]);
  const S = new Set(stop);
  return {
    parsed,
    candidates: contacts.map((c) => ({
      id: c.id, nom: [c.prenom, c.nom].filter(Boolean).join(" "), email: c.email || "", cabinet: c.cabinet || "", titre: c.titre || "",
      motif: found.get(c.id), dejaStop: S.has(c.id), campagnes: camps[c.id] || [],
    })),
  };
}

/** Met en stop et retire de toutes les campagnes. Crée la fiche si l'email n'est pas encore en base. */
export async function applyOptout({ ids = [], email = "", prenom = "", nom = "", note = "" }) {
  const all = new Set(ids);
  const e = normEmail(email);
  if (!all.size && e) {
    const r = await upsertContacts([{ email: e, prenom, nom }], { source: "opt-out", mode: "exclusion", exclusion: "stop" });
    r.ids.filter(Boolean).forEach((id) => all.add(id));
  }
  const camps = await redis.zrange("z:campaigns", 0, -1);
  let removed = 0;
  for (const id of all) {
    await redis.sadd("s:excl:stop", id);
    await redis.hset(`c:${id}`, { statut: "stop", optoutAt: Date.now(), ...(note ? { optoutNote: note.slice(0, 300) } : {}) });
    await redis.srem("s:incampaign", id);
    for (const c of camps) {
      const [q, d] = await Promise.all([redis.zscore(`camp:${c}:queued`, id), redis.zscore(`camp:${c}:due`, id)]);
      if (q === null && d === null) continue;
      await redis.zrem(`camp:${c}:queued`, id);
      await redis.zrem(`camp:${c}:due`, id);
      await redis.sadd(`camp:${c}:done`, id);
      await redis.hset(`cm:${c}:${id}`, { status: "stopped", note: "opt-out", repliedAt: Date.now() });
      await track(c, "stops");
      removed++;
    }
  }
  const [contact] = all.size ? await getContacts([...all].slice(0, 1)) : [];
  const entry = { ts: Date.now(), nom: [prenom, nom].filter(Boolean).join(" ") || [contact?.prenom, contact?.nom].filter(Boolean).join(" "), email: e || contact?.email || "", fiches: all.size, campagnes: removed };
  await redis.lpush("optouts", entry);
  await redis.ltrim("optouts", 0, 199);
  return entry;
}
