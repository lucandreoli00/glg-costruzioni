import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";
import { supabaseAdmin as db } from "./_lib/admin.js";

// Accesso con nome utente per chi ha un'email vera (admin e clienti).
// L'email non viene mai restituita: nome utente inesistente e password
// sbagliata danno la stessa risposta.
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const { username, password } = req.body ?? {};
  if (typeof username !== "string" || typeof password !== "string" || !username || !password) {
    return res.status(400).json({ error: "Dati mancanti" });
  }

  try {
    const { data: profilo, error: profErr } = await db
      .from("profiles")
      .select("id")
      .eq("username", username.trim().toLowerCase())
      .maybeSingle();
    if (profErr) throw profErr;
    if (!profilo) return res.status(401).json({ error: "Credenziali non corrette" });

    const { data: u, error: utenteErr } = await db.auth.admin.getUserById(profilo.id);
    if (utenteErr) throw utenteErr;

    // Client a parte: l'accesso non deve sostituire la chiave service-role di db
    const client = createClient(process.env.VITE_SUPABASE_URL!, process.env.VITE_SUPABASE_ANON_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await client.auth.signInWithPassword({ email: u.user.email!, password });
    if (error) {
      if (error.status === 429) return res.status(429).json({ error: "Troppi tentativi" });
      if (!error.status || error.status >= 500) throw error;
      return res.status(401).json({ error: "Credenziali non corrette" });
    }

    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
    });
  } catch (error: any) {
    console.error("Errore api/accesso:", error);
    return res.status(500).json({ error: "Accesso non riuscito" });
  }
}
