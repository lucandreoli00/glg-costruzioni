import type { VercelRequest, VercelResponse } from "@vercel/node";
import * as webpush from "web-push";
import { supabaseAdmin as db } from "./_lib/admin.js";
import { lavorativo } from "../src/operai/date.js";
import { VAPID_PUBBLICA } from "../src/lib/vapid.js";

// Notifiche push dell'app operai.
// - Cron di Vercel (GET, Authorization: Bearer CRON_SECRET): promemoria agli operai che
//   non hanno ancora inserito le ore di oggi. Nei giorni di chiusura non parte.
// - Operaio dall'app (POST con il suo token): registra il telefono; con conferma=true
//   gli manda subito una notifica, così vede che funziona.
// - Chiunque altro in GET: dice solo se le notifiche sono configurate su Vercel.

// Ora italiana del promemoria. Per cambiarla vanno spostati anche i due orari in vercel.json,
// che sono in UTC: uno per l'ora legale (ORA - 2) e uno per l'ora solare (ORA - 1).
const ORA = 17;

interface Iscrizione { id: string; user_id: string; endpoint: string; p256dh: string; auth_key: string }
interface Messaggio { titolo: string; testo: string; tag: string }

// Solo i servizi push dei browser: l'indirizzo arriva dal telefono, il server non deve chiamare altro
const SERVIZI = [
  /^fcm\.googleapis\.com$/, // Chrome, Brave, Samsung Internet
  /\.push\.apple\.com$/,
  /\.push\.services\.mozilla\.com$/,
  /\.notify\.windows\.com$/,
];
function endpointValido(s: unknown): s is string {
  if (typeof s !== "string" || s.length > 2000) return false;
  try {
    const u = new URL(s);
    return u.protocol === "https:" && !u.port && SERVIZI.some((r) => r.test(u.hostname));
  } catch {
    return false;
  }
}

// Manda il messaggio a un telefono e annota l'esito. I telefoni non più iscritti si tolgono.
async function manda(i: Iscrizione, m: Messaggio): Promise<boolean> {
  let esito = "ok";
  try {
    if (!endpointValido(i.endpoint)) throw new Error("endpoint non ammesso");
    await webpush.sendNotification(
      { endpoint: i.endpoint, keys: { p256dh: i.p256dh, auth: i.auth_key } },
      JSON.stringify(m),
      // Dopo 4 ore un telefono rimasto spento non lo riceve più: sarebbe fuori tempo
      { TTL: 4 * 3600, urgency: "high", timeout: 10_000 }
    );
  } catch (e) {
    const stato = (e as { statusCode?: number }).statusCode;
    if (stato === 404 || stato === 410) {
      await db.from("iscrizioni_push").delete().eq("id", i.id);
      return false;
    }
    esito = `errore ${stato ?? (e as Error).message}`.slice(0, 200);
    console.error("Push non inviata", i.id, esito);
  }
  await db.from("iscrizioni_push").update({ ultimo_invio: new Date().toISOString(), ultimo_esito: esito }).eq("id", i.id);
  return esito === "ok";
}

async function promemoria(res: VercelResponse) {
  const adesso = new Date();
  const ora = Number(adesso.toLocaleString("en-GB", { timeZone: "Europe/Rome", hour: "2-digit", hour12: false }));
  // Dei due orari in vercel.json vale solo quello che in Italia cade all'ora giusta
  if (ora !== ORA) return res.status(200).json({ ok: true, inviati: 0, motivo: "non è l'ora" });

  const oggi = adesso.toLocaleDateString("sv-SE", { timeZone: "Europe/Rome" });
  const [chiusure, operai, ore, assenze, iscrizioni] = await Promise.all([
    db.from("chiusure_aziendali").select("dal, al").lte("dal", oggi).gte("al", oggi),
    db.from("profiles").select("id").eq("ruolo", "operaio").eq("attivo", true),
    db.from("registro_ore").select("user_id").eq("data", oggi),
    db.from("assenze").select("user_id").eq("data", oggi),
    db.from("iscrizioni_push").select("id, user_id, endpoint, p256dh, auth_key"),
  ]);
  const errore = chiusure.error || operai.error || ore.error || assenze.error || iscrizioni.error;
  if (errore) throw errore;
  if (!lavorativo(oggi, chiusure.data ?? [])) {
    return res.status(200).json({ ok: true, inviati: 0, motivo: "giorno di chiusura" });
  }

  const aPosto = new Set([...(ore.data ?? []), ...(assenze.data ?? [])].map((r) => r.user_id));
  const telefoni = (iscrizioni.data ?? []) as Iscrizione[];
  const daAvvisare = (operai.data ?? [])
    .map((o) => o.id)
    .filter((id) => !aPosto.has(id) && telefoni.some((t) => t.user_id === id));

  const esiti = await Promise.all(daAvvisare.map(async (user_id) => {
    // La riga si scrive prima dell'invio: se il cron parte due volte, il secondo giro si ferma qui
    const { data: riga, error } = await db
      .from("promemoria_inviati")
      .insert({ user_id, data_riferimento: oggi, tipo: "stesso_giorno" })
      .select("id").single();
    if (error) {
      if (error.code !== "23505") console.error("Promemoria: registro", error);
      return false;
    }
    const inviati = await Promise.all(telefoni.filter((t) => t.user_id === user_id).map((t) => manda(t, {
      titolo: "Ore di oggi",
      testo: "Non risultano le tue ore di oggi. Tocca per inserirle.",
      tag: "promemoria-ore",
    })));
    const ok = inviati.some(Boolean);
    await db.from("promemoria_inviati").update({ esito: ok ? "ok" : "non consegnato" }).eq("id", riga.id);
    return ok;
  }));
  return res.status(200).json({ ok: true, inviati: esiti.filter(Boolean).length, daAvvisare: daAvvisare.length });
}

async function iscrivi(req: VercelRequest, res: VercelResponse) {
  const token = (req.headers.authorization || "").replace("Bearer ", "");
  const { data: { user } } = token ? await db.auth.getUser(token) : { data: { user: null } };
  if (!user) return res.status(401).json({ error: "Non autenticato" });
  const { data: p } = await db.from("profiles").select("ruolo, attivo").eq("id", user.id).single();
  if (p?.ruolo !== "operaio" || !p.attivo) return res.status(403).json({ error: "Non autorizzato" });

  const { endpoint, keys } = req.body?.iscrizione ?? {};
  const chiave = (s: unknown) => typeof s === "string" && /^[\w-]{16,200}=*$/.test(s);
  if (!endpointValido(endpoint) || !chiave(keys?.p256dh) || !chiave(keys?.auth)) {
    return res.status(400).json({ error: "Iscrizione non valida" });
  }
  // Un telefono appartiene all'ultimo operaio che ci è entrato
  const { data, error } = await db
    .from("iscrizioni_push")
    .upsert({ user_id: user.id, endpoint, p256dh: keys.p256dh, auth_key: keys.auth }, { onConflict: "endpoint" })
    .select("id, user_id, endpoint, p256dh, auth_key").single();
  if (error) throw error;

  if (req.body.conferma === true) {
    const ok = await manda(data, {
      titolo: "Promemoria attivi",
      testo: "Ti avviseremo qui se a fine giornata mancano le ore.",
      tag: "promemoria-attivi",
    });
    if (!ok) return res.status(502).json({ error: "Notifica di conferma non inviata" });
  }
  return res.status(200).json({ ok: true });
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const cron = process.env.CRON_SECRET;
  const daCron = req.method === "GET" && !!cron && req.headers.authorization === `Bearer ${cron}`;
  const privata = process.env.VAPID_PRIVATE_KEY;

  // L'app chiede se le notifiche sono configurate: senza entrambe le chiavi non le propone
  if (req.method === "GET" && !daCron) return res.status(200).json({ attive: !!cron && !!privata });
  if (!daCron && req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  if (!privata) {
    console.error("Promemoria: manca VAPID_PRIVATE_KEY");
    return res.status(503).json({ error: "Notifiche non configurate" });
  }
  try {
    webpush.setVapidDetails("https://www.glgcostruzioni.it", VAPID_PUBBLICA, privata.trim());
    return await (daCron ? promemoria(res) : iscrivi(req, res));
  } catch (e) {
    console.error("Promemoria", e);
    return res.status(500).json({ error: "Errore del server" });
  }
}
