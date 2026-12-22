import type { VercelRequest, VercelResponse } from "@vercel/node";
import { Resend } from "resend";
import { supabaseAdmin as supabase, verificaAdmin } from "./_lib/admin.js";
import { iso, daIso, lavorativo, fmtOre } from "../src/operai/date.js";

// Report ore della settimana precedente (lun-dom).
// - Cron di Vercel (lunedì mattina, Authorization: Bearer CRON_SECRET): invia agli uffici,
//   ma solo se REPORT_ATTIVO=si (blocco finché l'app non è in uso davvero).
// - Admin dal portale (POST con il suo token): invia SOLO all'admin che lo chiede, per prova.

const resend = new Resend(process.env.RESEND_API_KEY);
const DESTINATARI = [
  "segreteriatecnica@glgcostruzioni.it",
  "ufficiotecnico@glgcostruzioni.it",
  "ufficioacquisti@glgcostruzioni.it",
  "amministrazione@glgcostruzioni.it",
];

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

// Cella CSV: virgolette raddoppiate e niente formule (testo scritto dagli operai)
const cella = (v: string | number | null) => {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
};

const hhmm = (t: string | null) => (t ? t.slice(0, 5) : "");

// Lunedì della settimana scorsa, in ora italiana
function lunediScorso() {
  const d = daIso(new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Rome" }));
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) - 7);
  return iso(d);
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  let destinatari = DESTINATARI;
  let prova = false;

  const cron = process.env.CRON_SECRET;
  if (req.method === "GET" && cron && req.headers.authorization === `Bearer ${cron}`) {
    // Blocco: l'invio automatico agli uffici parte solo con REPORT_ATTIVO=si su Vercel
    if (process.env.REPORT_ATTIVO !== "si") {
      console.log("Report settimanale: invio automatico disattivato (REPORT_ATTIVO)");
      return res.status(200).json({ ok: true, inviato: false });
    }
  } else if (req.method === "POST") {
    const admin = await verificaAdmin(req);
    if (Array.isArray(admin)) return res.status(admin[0]).json({ error: admin[1] });
    const { data } = await supabase.auth.admin.getUserById(admin);
    if (!data.user?.email) return res.status(400).json({ error: "Email admin mancante" });
    destinatari = [data.user.email];
    prova = true;
  } else {
    return res.status(401).json({ error: "Non autorizzato" });
  }

  const dal = lunediScorso();
  const giorni = Array.from({ length: 7 }, (_, i) => {
    const d = daIso(dal);
    d.setDate(d.getDate() + i);
    return iso(d);
  });
  const al = giorni[6];

  const [operai, ore, assenze, chiusure, categorie] = await Promise.all([
    supabase.from("profiles").select("id, nome, cognome, attivo, created_at").eq("ruolo", "operaio").order("cognome"),
    supabase
      .from("registro_ore")
      .select("user_id, data, ora_inizio, ora_fine, pausa_inizio, pausa_fine, ore, nota, categoria_id, altre_categorie, cantieri(nome)")
      .gte("data", dal).lte("data", al).order("data").order("ora_inizio"),
    supabase.from("assenze").select("user_id, data").gte("data", dal).lte("data", al),
    supabase.from("chiusure_aziendali").select("dal, al").lte("dal", al).gte("al", dal),
    supabase.from("categorie_lavorazione").select("id, nome"),
  ]);
  const errore = operai.error || ore.error || assenze.error || chiusure.error || categorie.error;
  if (errore) {
    console.error("Report: lettura dati", errore);
    return res.status(500).json({ error: "Errore lettura dati" });
  }

  type RigaOre = {
    user_id: string; data: string; ora_inizio: string; ora_fine: string;
    pausa_inizio: string | null; pausa_fine: string | null; ore: number; nota: string | null;
    cantieri: { nome: string } | null; categoria_id: number; altre_categorie: number[];
  };
  const righe = (ore.data ?? []) as unknown as RigaOre[];
  const assenti = new Set((assenze.data ?? []).map((a) => `${a.user_id}|${a.data}`));
  const nomeDi = new Map((operai.data ?? []).map((o) => [o.id, `${o.cognome} ${o.nome}`]));

  const nomeCategoria = new Map((categorie.data ?? []).map((c) => [c.id, c.nome]));

  // Operai da mostrare: attivi + chi ha ore/assenze in settimana anche se disattivato
  const conDati = new Set([...righe.map((r) => r.user_id), ...(assenze.data ?? []).map((a) => a.user_id)]);
  const elenco = (operai.data ?? []).filter((o) => o.attivo || conDati.has(o.id));

  // Tabella operai x giorni
  const intestazione = giorni
    .map((g) => {
      const d = daIso(g);
      const label = d.toLocaleDateString("it-IT", { weekday: "short", day: "numeric" });
      return `<th style="padding:4px 6px;border:1px solid #ddd">${label}</th>`;
    })
    .join("");
  let mancanti = 0;
  const righeOperai = elenco
    .map((o) => {
      let totale = 0;
      const celle = giorni
        .map((g) => {
          const h = righe.filter((r) => r.user_id === o.id && r.data === g).reduce((s, r) => s + Number(r.ore), 0);
          totale += h;
          let testo = "";
          let stile = "";
          if (h > 0) testo = fmtOre(h);
          else if (assenti.has(`${o.id}|${g}`)) { testo = "Ass."; stile = "color:#666"; }
          else if (o.attivo && lavorativo(g, chiusure.data ?? []) && g >= o.created_at.slice(0, 10)) {
            testo = "!"; stile = "color:#E30613;font-weight:bold"; mancanti++;
          }
          return `<td style="padding:4px 6px;border:1px solid #ddd;text-align:center;${stile}">${testo}</td>`;
        })
        .join("");
      return `<tr><td style="padding:4px 6px;border:1px solid #ddd">${esc(nomeDi.get(o.id) ?? "")}</td>${celle}<td style="padding:4px 6px;border:1px solid #ddd;text-align:right;font-weight:bold">${fmtOre(totale)}</td></tr>`;
    })
    .join("");

  // Ore per cantiere, divise per operaio
  const perCantiere = new Map<string, Map<string, number>>();
  for (const r of righe) {
    const c = r.cantieri?.nome ?? "?";
    const m = perCantiere.get(c) ?? new Map<string, number>();
    m.set(r.user_id, (m.get(r.user_id) ?? 0) + Number(r.ore));
    perCantiere.set(c, m);
  }
  const righeCantieri = [...perCantiere.entries()]
    .sort(([a], [b]) => a.localeCompare(b, "it"))
    .map(([c, m]) => {
      const tot = [...m.values()].reduce((s, h) => s + h, 0);
      const dettaglio = [...m.entries()].map(([u, h]) => `${esc(nomeDi.get(u) ?? "")} ${fmtOre(h)}`).join(", ");
      return `<tr><td style="padding:4px 6px;border:1px solid #ddd">${esc(c)}</td><td style="padding:4px 6px;border:1px solid #ddd;text-align:right;font-weight:bold">${fmtOre(tot)}</td><td style="padding:4px 6px;border:1px solid #ddd;color:#555">${dettaglio}</td></tr>`;
    })
    .join("");

  const totaleSettimana = righe.reduce((s, r) => s + Number(r.ore), 0);
  const periodo = `${daIso(dal).toLocaleDateString("it-IT", { day: "numeric", month: "long" })} – ${daIso(al).toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" })}`;

  const html = `
<div style="font-family:Arial,sans-serif;color:#1a1a1a;font-size:14px">
  <h2 style="margin:0 0 4px">Report ore settimanale</h2>
  <p style="margin:0 0 16px;color:#555">${periodo} · totale ${fmtOre(totaleSettimana)} h${mancanti ? ` · <b style="color:#E30613">${mancanti} giornate da compilare</b>` : ""}</p>
  <h3 style="margin:16px 0 6px">Ore per operaio</h3>
  <table style="border-collapse:collapse;font-size:13px">
    <tr style="background:#f3f3f3"><th style="padding:4px 6px;border:1px solid #ddd;text-align:left">Operaio</th>${intestazione}<th style="padding:4px 6px;border:1px solid #ddd">Totale</th></tr>
    ${righeOperai || `<tr><td colspan="9" style="padding:6px">Nessun operaio</td></tr>`}
  </table>
  <p style="font-size:12px;color:#666;margin:6px 0 0">Ass. = assente · <span style="color:#E30613;font-weight:bold">!</span> = giorno lavorativo non compilato</p>
  <h3 style="margin:20px 0 6px">Ore per cantiere</h3>
  <table style="border-collapse:collapse;font-size:13px">
    <tr style="background:#f3f3f3"><th style="padding:4px 6px;border:1px solid #ddd;text-align:left">Cantiere</th><th style="padding:4px 6px;border:1px solid #ddd">Ore</th><th style="padding:4px 6px;border:1px solid #ddd;text-align:left">Operai</th></tr>
    ${righeCantieri || `<tr><td colspan="3" style="padding:6px">Nessuna ora registrata</td></tr>`}
  </table>
  <p style="font-size:12px;color:#666;margin-top:20px">In allegato il dettaglio di tutte le righe (apribile con Excel).</p>
</div>`;

  // Dettaglio CSV (separatore ; e BOM per Excel italiano)
  const csv =
    "\uFEFF" +
    [
      ["Data", "Operaio", "Cantiere", "Inizio", "Fine", "Pausa", "Ore", "Lavorazione", "Nota"].map(cella).join(";"),
      ...righe.map((r) =>
        [
          r.data, nomeDi.get(r.user_id) ?? "", r.cantieri?.nome ?? "", hhmm(r.ora_inizio), hhmm(r.ora_fine),
          r.pausa_inizio ? `${hhmm(r.pausa_inizio)}-${hhmm(r.pausa_fine)}` : "",
          String(r.ore).replace(".", ","), [r.categoria_id, ...r.altre_categorie].map((c) => nomeCategoria.get(c) ?? "?").join(", "), r.nota ?? "",
        ].map(cella).join(";")
      ),
    ].join("\r\n");

  const { error: invio } = await resend.emails.send({
    from: "GLG Costruzioni <noreply@mail.glgcostruzioni.it>",
    to: destinatari,
    subject: `${prova ? "[PROVA] " : ""}Report ore ${periodo}`,
    html,
    attachments: [{ filename: `ore_${dal}_${al}.csv`, content: Buffer.from(csv, "utf8").toString("base64") }],
  });
  if (invio) {
    console.error("Report: errore Resend", invio);
    return res.status(502).json({ error: "Invio email non riuscito" });
  }
  return res.status(200).json({ ok: true, destinatari, dal, al });
}
