import type { VercelRequest, VercelResponse } from "@vercel/node";
import { Resend } from "resend";

const resend = new Resend(process.env.RESEND_API_KEY);

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const { name, email, phone, subject, message, website, elapsed } = req.body;

  // Anti-spam: campo trappola compilato o invio troppo rapido/fuori dal form
  // -> finto successo, nessuna email inviata (il bot non capisce di essere bloccato)
  if (website || typeof elapsed !== "number" || elapsed < 3000) {
    return res.status(200).json({ success: true });
  }

  if (!name || !email || !subject || !message) {
    return res.status(400).json({ error: "Campi obbligatori mancanti" });
  }

  if (
    String(name).length > 100 ||
    String(email).length > 200 ||
    String(phone ?? "").length > 30 ||
    String(subject).length > 50 ||
    String(message).length > 5000
  ) {
    return res.status(400).json({ error: "Campi troppo lunghi" });
  }

  // Testo dell'utente inserito come testo semplice: niente HTML attivo nell'email
  const esc = (v: unknown) =>
    String(v ?? "").replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!)
    );
  const oneLine = (v: unknown) => String(v ?? "").replace(/[\r\n]+/g, " ");

  try {
    const { error: sendError } = await resend.emails.send({
      from: "GLG Costruzioni <noreply@mail.glgcostruzioni.it>",
      to: "segreteriatecnica@glgcostruzioni.it",
      replyTo: email,
      subject: `[Sito Web] ${oneLine(subject)} — ${oneLine(name)}`,
      html: `
        <h2>Nuova richiesta dal sito web</h2>
        <table style="border-collapse:collapse;width:100%;max-width:600px">
          <tr><td style="padding:8px;font-weight:bold;width:140px">Nome</td><td style="padding:8px">${esc(name)}</td></tr>
          <tr style="background:#f9f9f9"><td style="padding:8px;font-weight:bold">Email</td><td style="padding:8px">${esc(email)}</td></tr>
          <tr><td style="padding:8px;font-weight:bold">Telefono</td><td style="padding:8px">${phone ? esc(phone) : "Non fornito"}</td></tr>
          <tr style="background:#f9f9f9"><td style="padding:8px;font-weight:bold">Oggetto</td><td style="padding:8px">${esc(subject)}</td></tr>
          <tr><td style="padding:8px;font-weight:bold;vertical-align:top">Messaggio</td><td style="padding:8px;white-space:pre-wrap">${esc(message)}</td></tr>
        </table>
      `,
    });

    if (sendError) {
      console.error("Errore Resend:", sendError);
      return res.status(500).json({ error: "Errore durante l'invio" });
    }

    return res.status(200).json({ success: true });
  } catch (error) {
    console.error("Errore invio email:", error);
    return res.status(500).json({ error: "Errore durante l'invio" });
  }
}