// ============================================================
// BARBOZAP — Edge Function: agenda-ics
//
// Gera o arquivo de calendário (.ics) do horário que o cliente acabou de
// marcar na página da barbearia (/b/<link>). No iPhone, abrir este link
// mostra "Adicionar ao Calendário"; o compromisso aparece no app
// Calendário e no CarPlay, com o endereço para abrir a rota.
//
// GET ?s=<slug>&d=AAAA-MM-DD&h=HH:MM&m=<minutos>&sv=<id,id>
// Nome, endereço e serviços vêm do banco (pagina_publica), nunca do link:
// o arquivo só tem texto da própria barbearia.
// Pública (sem login): publicar com verify_jwt = false.
// ============================================================

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const FUSO_HORAS = 3; // Brasília (UTC-3, sem horário de verão)

function erro(status: number, texto: string) {
  return new Response(texto, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Access-Control-Allow-Origin": "*" },
  });
}

// Texto do iCalendar: escapa \ ; , e quebras de linha
function txt(v: unknown) {
  return String(v ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

// Linhas com no máximo 75 bytes (RFC 5545), continuação com espaço
function dobrar(linha: string) {
  const enc = new TextEncoder();
  const partes: string[] = [];
  let atual = "";
  for (const ch of linha) {
    const limite = partes.length ? 74 : 75;
    if (enc.encode(atual + ch).length > limite) {
      partes.push(atual);
      atual = ch;
    } else {
      atual += ch;
    }
  }
  partes.push(atual);
  return partes.join("\r\n ");
}

const dois = (n: number) => String(n).padStart(2, "0");
function utc(d: Date) {
  return `${d.getUTCFullYear()}${dois(d.getUTCMonth() + 1)}${dois(d.getUTCDate())}T${dois(d.getUTCHours())}${dois(d.getUTCMinutes())}00Z`;
}

Deno.serve(async (req) => {
  if (req.method !== "GET") return erro(405, "Use GET");
  const u = new URL(req.url);
  const slug = u.searchParams.get("s") ?? "";
  const data = u.searchParams.get("d") ?? "";
  const hora = u.searchParams.get("h") ?? "";
  const minutos = Number(u.searchParams.get("m") ?? "30");
  const ids = (u.searchParams.get("sv") ?? "")
    .split(",")
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0)
    .slice(0, 10);

  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return erro(400, "Link inválido");
  const md = data.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const mh = hora.match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  if (!md || !mh) return erro(400, "Data ou horário inválido");
  if (!Number.isInteger(minutos) || minutos < 5 || minutos > 600) return erro(400, "Duração inválida");

  const dia = new Date(Date.UTC(+md[1], +md[2] - 1, +md[3]));
  if (dia.getUTCMonth() !== +md[2] - 1 || dia.getUTCDate() !== +md[3]) return erro(400, "Data inválida");
  const inicio = new Date(Date.UTC(+md[1], +md[2] - 1, +md[3], +mh[1] + FUSO_HORAS, +mh[2]));
  const fim = new Date(inicio.getTime() + minutos * 60000);

  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/pagina_publica`, {
    method: "POST",
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ p_slug: slug }),
  });
  if (!r.ok) return erro(502, "Não foi possível montar o arquivo agora");
  const p = await r.json();
  const nome = p && (p.empresa || p.nome);
  if (!nome) return erro(404, "Barbearia não encontrada");

  const servicos = (p.servicos ?? [])
    .filter((s: { id: number }) => ids.includes(Number(s.id)))
    .map((s: { nome: string }) => s.nome);
  const titulo = `${servicos.length ? servicos.join(" + ") : "Horário"} · ${nome}`;
  const whats = String(p.whatsapp ?? "").replace(/\D/g, "");
  const desc = [
    `Seu horário na ${nome}.`,
    whats ? `Para remarcar, fale com a barbearia no WhatsApp: https://wa.me/${whats.startsWith("55") ? whats : "55" + whats}` : "",
  ].filter(Boolean).join("\n");

  const linhas = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Barbozap//Agenda//PT-BR",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${slug}-${data}-${hora.replace(":", "")}-${ids.join("_") || "h"}@barbozap.com.br`,
    `DTSTAMP:${utc(new Date())}`,
    `DTSTART:${utc(inicio)}`,
    `DTEND:${utc(fim)}`,
    `SUMMARY:${txt(titulo)}`,
    p.endereco ? `LOCATION:${txt(p.endereco)}` : "",
    `DESCRIPTION:${txt(desc)}`,
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${txt(titulo)}`,
    "TRIGGER:-PT1H",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].filter(Boolean).map(dobrar);

  return new Response(linhas.join("\r\n") + "\r\n", {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="horario.ics"',
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "*",
    },
  });
});
