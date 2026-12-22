import type { VercelRequest, VercelResponse } from "@vercel/node";
import { randomInt } from "crypto";
import { supabaseAdmin as db, verificaAdmin } from "./_lib/admin.js";

// Dominio interno: non riceve posta, serve solo come identificativo di accesso.
const DOMINIO = "operai.glgcostruzioni.it";
// Niente caratteri ambigui (0/O, 1/l/I): la password viene dettata a voce.
const ALFABETO = "abcdefghjkmnpqrstuvwxyz23456789";

function passwordProvvisoria() {
  return Array.from({ length: 10 }, () => ALFABETO[randomInt(ALFABETO.length)]).join("");
}

// mario.rossi da "Mario" "Rossi", senza accenti, spazi o apostrofi: stesse regole di
// assegna_username nel database. Con gli omonimi si aggiunge un numero (mario.rossi2).
async function usernameLibero(nome: string, cognome: string) {
  const pulisci = (s: string) =>
    s.normalize("NFD").toLowerCase().replace(/[^a-z0-9]/g, "");
  const base = [pulisci(nome), pulisci(cognome)].filter(Boolean).join(".")
    .slice(0, 40).replace(/\.$/, "");
  if (!base) return null;

  for (let n = 1; ; n++) {
    const username = n === 1 ? base : `${base}${n}`;
    const { data, error } = await db
      .from("profiles").select("id").eq("username", username).maybeSingle();
    if (error) throw error;
    if (!data) return username;
  }
}

async function verificaOperaio(userId: unknown) {
  if (typeof userId !== "string") return false;
  const { data } = await db.from("profiles").select("ruolo").eq("id", userId).single();
  return data?.ruolo === "operaio";
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const admin = await verificaAdmin(req);
  if (Array.isArray(admin)) return res.status(admin[0]).json({ error: admin[1] });

  const { azione, user_id } = req.body ?? {};

  try {
    if (azione === "crea") {
      const nome = String(req.body.nome ?? "").trim();
      const cognome = String(req.body.cognome ?? "").trim();
      if (!nome || !cognome || nome.length > 60 || cognome.length > 60) {
        return res.status(400).json({ error: "Nome e cognome obbligatori" });
      }
      const username = await usernameLibero(nome, cognome);
      if (!username) {
        return res.status(400).json({ error: "Scrivi nome e cognome con le lettere dell'alfabeto" });
      }

      const password = passwordProvvisoria();
      const { data, error } = await db.auth.admin.createUser({
        email: `${username}@${DOMINIO}`,
        password,
        email_confirm: true, // nessuna email di conferma
        user_metadata: { nome, cognome, password_set: false },
      });
      if (error) {
        const giaUsato = /already|exists|registered/i.test(error.message);
        return res.status(giaUsato ? 409 : 500).json({
          error: giaUsato ? "Nome utente già in uso" : error.message,
        });
      }

      // Il trigger crea il profilo come 'cliente': lo promuoviamo a operaio
      const { error: profErr } = await db
        .from("profiles")
        .update({ ruolo: "operaio", username, attivo: true })
        .eq("id", data.user.id);
      if (profErr) {
        await db.auth.admin.deleteUser(data.user.id);
        throw profErr;
      }

      return res.status(200).json({ user_id: data.user.id, username, password });
    }

    if (!(await verificaOperaio(user_id))) {
      return res.status(404).json({ error: "Operaio non trovato" });
    }

    if (azione === "reimposta_password") {
      const password = passwordProvvisoria();
      const { data: u } = await db.auth.admin.getUserById(user_id);
      const { error } = await db.auth.admin.updateUserById(user_id, {
        password,
        user_metadata: { ...u.user?.user_metadata, password_set: false },
      });
      if (error) throw error;
      return res.status(200).json({ password });
    }

    if (azione === "disattiva" || azione === "riattiva") {
      const attivo = azione === "riattiva";
      const { error } = await db.auth.admin.updateUserById(user_id, {
        ban_duration: attivo ? "none" : "876000h", // ~100 anni
      });
      if (error) throw error;
      const { error: profErr } = await db.from("profiles").update({ attivo }).eq("id", user_id);
      if (profErr) throw profErr;
      if (!attivo) await db.from("iscrizioni_push").delete().eq("user_id", user_id);
      return res.status(200).json({ success: true });
    }

    return res.status(400).json({ error: "Azione non valida" });
  } catch (error: any) {
    console.error("Errore api/operai:", error);
    return res.status(500).json({ error: "Operazione non riuscita" });
  }
}
