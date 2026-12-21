import type { VercelRequest } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";

// Client service-role: bypassa RLS, solo lato server.
export const supabaseAdmin = createClient(
  process.env.VITE_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

// Restituisce l'id dell'admin che chiama, oppure [status, messaggio] da rispondere.
export async function verificaAdmin(req: VercelRequest): Promise<string | [number, string]> {
  const token = (req.headers.authorization || "").replace("Bearer ", "");
  if (!token) return [401, "Non autenticato"];

  const { data: { user }, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !user) return [401, "Sessione non valida"];

  const { data: profile } = await supabaseAdmin
    .from("profiles")
    .select("ruolo")
    .eq("id", user.id)
    .single();
  if (profile?.ruolo !== "admin") return [403, "Non autorizzato"];

  return user.id;
}
