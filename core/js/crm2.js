/* ============================================================
   BARBOZAP — CRM2.JS (Core › CRM 2.0)
   Funil da prospecção ativa/direta (visitas, ligações, Instagram,
   indicações), separado da Central de Aquisição (prospecção
   automática por WhatsApp). Tabelas crm2_leads e crm2_atividades;
   só a equipe interna entra (RLS).
   ============================================================ */
if (!window.supabase) throw new Error("supabase-js não carregado");

const supabaseCentral = window.supabase.createClient(
  "https://jzqiqrymqbzullysukja.supabase.co",
  "sb_publishable_lqY19MJcqfYcVAABzRgiNg_6h4DIWUO",
);

const ETAPAS = [
  { id: "prospect", nome: "Prospect", cor: "#6b7280" },
  { id: "contato", nome: "Contato feito", cor: "#c99a3d" },
  { id: "demonstracao", nome: "Demonstração", cor: "#3e6e8e" },
  { id: "proposta", nome: "Proposta / cobrança", cor: "#6f5aa8" },
  { id: "ganho", nome: "Ganho (setup pago)", cor: "#12804a" },
  { id: "perdido", nome: "Perdido", cor: "#a3a196" },
];
const ENCERRADAS = ["ganho", "perdido"];
const ORIGENS = {
  visita: "Visita",
  ligacao: "Ligação",
  instagram: "Instagram",
  whatsapp: "WhatsApp",
  indicacao: "Indicação",
  evento: "Evento",
  outro: "Outro",
};
const TIPOS_ATIV = {
  nota: "📝 Nota",
  visita: "🚶 Visita",
  ligacao: "📞 Ligação",
  mensagem: "💬 Mensagem",
  reuniao: "🤝 Reunião",
  etapa: "➡️ Etapa",
};

let eu = null; // { id, nome }
let equipe = []; // [{ auth_user_id, nome }]
let leads = [];
let leadAberto = null; // lead em edição (null = novo)

// ---------- utilitários ----------
function esc(valor) {
  return String(valor ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function hojeISO() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function formatarData(iso) {
  if (!iso) return "";
  const [a, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}${a !== String(new Date().getFullYear()) ? "/" + a : ""}`;
}

function formatarDataHora(iso) {
  return new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

// guarda com 55 + DDD + número (igual à Central)
function normalizarTelefone(texto) {
  let d = String(texto || "").replace(/\D/g, "");
  if (!d) return null;
  if (d.length === 10 || d.length === 11) d = "55" + d;
  return d.length >= 12 && d.length <= 13 ? d : "invalido";
}

function formatarTelefone(digitos) {
  if (!digitos) return "";
  const local = digitos.startsWith("55") ? digitos.slice(2) : digitos;
  if (local.length < 10) return digitos;
  return `(${local.slice(0, 2)}) ${local.slice(2, -4)}-${local.slice(-4)}`;
}

function nomeResponsavel(id) {
  return (equipe.find((m) => m.auth_user_id === id) || {}).nome || "";
}

// ---------- acesso ----------
async function checarAcesso() {
  const {
    data: { session },
  } = await supabaseCentral.auth.getSession();
  if (!session) {
    window.location.href = "login-interno.html?volta=crm2.html";
    return false;
  }
  const { data: membro, error } = await supabaseCentral
    .from("equipe_interna")
    .select("nome, papel")
    .eq("auth_user_id", session.user.id)
    .maybeSingle();
  if (error || !membro) {
    await supabaseCentral.auth.signOut();
    document.getElementById("accessDenied").classList.remove("hidden");
    return false;
  }
  eu = { id: session.user.id, nome: membro.nome };
  document.getElementById("topbarStatus").textContent = `${membro.nome} · ${membro.papel}`;
  return true;
}

// ---------- dados ----------
async function carregarEquipe() {
  const { data } = await supabaseCentral.from("equipe_interna").select("auth_user_id, nome").order("nome");
  equipe = data || [];
  const opcoes = equipe.map((m) => `<option value="${esc(m.auth_user_id)}">${esc(m.nome)}</option>`).join("");
  document.getElementById("c2FiltroResp").innerHTML =
    '<option value="">Todos os responsáveis</option><option value="eu">Só os meus</option>' + opcoes;
  document.getElementById("c2Responsavel").innerHTML = '<option value="">Ninguém</option>' + opcoes;
}

async function carregarLeads() {
  const { data, error } = await supabaseCentral
    .from("crm2_leads")
    .select("*")
    .order("atualizado_em", { ascending: false });
  if (error) throw error;
  leads = data || [];
  renderizar();
}

function filtrados() {
  const termo = document.getElementById("c2Busca").value.trim().toLowerCase();
  let resp = document.getElementById("c2FiltroResp").value;
  if (resp === "eu") resp = eu.id;
  const origem = document.getElementById("c2FiltroOrigem").value;
  return leads.filter(
    (l) =>
      (!resp || l.responsavel_id === resp) &&
      (!origem || l.origem === origem) &&
      (!termo ||
        [l.barbearia, l.contato, l.bairro, l.cidade, l.instagram, l.whatsapp, l.proximo_passo]
          .join(" ")
          .toLowerCase()
          .includes(termo)),
  );
}

// ---------- tela ----------
function cardLead(l) {
  const hoje = hojeISO();
  const atrasado = l.proximo_contato && l.proximo_contato < hoje && !ENCERRADAS.includes(l.etapa);
  const ehHoje = l.proximo_contato === hoje && !ENCERRADAS.includes(l.etapa);
  const local = [l.bairro, l.cidade].filter(Boolean).join(", ");
  return `
    <div class="lead-card" draggable="true" data-id="${esc(l.id)}">
      <p class="lc-nome">${esc(l.barbearia)}</p>
      ${l.contato || local ? `<p class="lc-detalhe">${esc([l.contato, local].filter(Boolean).join(" · "))}</p>` : ""}
      ${l.proximo_passo ? `<p class="lc-detalhe">→ ${esc(l.proximo_passo)}</p>` : ""}
      <div class="c2-card-rodape">
        <span class="c2-tag">${esc(ORIGENS[l.origem] || l.origem)}</span>
        ${l.responsavel_id ? `<span class="c2-tag">${esc(nomeResponsavel(l.responsavel_id))}</span>` : ""}
        ${l.proximo_contato ? `<span class="c2-tag ${atrasado ? "c2-atrasado" : ehHoje ? "c2-hoje-tag" : ""}">📅 ${esc(formatarData(l.proximo_contato))}</span>` : ""}
      </div>
    </div>`;
}

function renderizar() {
  const lista = filtrados();
  const hoje = hojeISO();

  const ativos = leads.filter((l) => !ENCERRADAS.includes(l.etapa)).length;
  const mes = hoje.slice(0, 7);
  const ganhosMes = leads.filter((l) => l.etapa === "ganho" && (l.atualizado_em || "").slice(0, 7) === mes).length;
  const paraHoje = lista.filter((l) => l.proximo_contato && l.proximo_contato <= hoje && !ENCERRADAS.includes(l.etapa));
  document.getElementById("c2Info").textContent = leads.length
    ? `${ativos} em andamento · ${paraHoje.length} para hoje · ${ganhosMes} ${ganhosMes === 1 ? "ganho" : "ganhos"} este mês · ${leads.length} no total.`
    : 'Nenhum lead ainda. Clique em "+ Novo lead" para começar.';

  // para hoje (inclui atrasados)
  const secHoje = document.getElementById("c2Hoje");
  secHoje.classList.toggle("hidden", !paraHoje.length);
  document.getElementById("c2HojeQtd").textContent = paraHoje.length;
  document.getElementById("c2HojeLista").innerHTML = paraHoje
    .sort((a, b) => a.proximo_contato.localeCompare(b.proximo_contato))
    .map(cardLead)
    .join("");

  // funil
  document.getElementById("c2Kanban").innerHTML = ETAPAS.map((et) => {
    const doEtapa = lista.filter((l) => l.etapa === et.id);
    return `
      <div class="kanban-column" data-etapa="${et.id}" style="--col-accent:${et.cor}">
        <div class="kanban-column-header">
          <span class="kanban-column-title">${esc(et.nome)}</span>
          <span class="text-secondary c2-qtd">${doEtapa.length}</span>
        </div>
        <div class="kanban-cards">
          ${doEtapa.length ? doEtapa.map(cardLead).join("") : '<p class="kanban-empty">Nenhum lead.</p>'}
        </div>
      </div>`;
  }).join("");
}

// ---------- mudar de etapa ----------
async function mudarEtapa(id, etapa) {
  const lead = leads.find((l) => l.id === id);
  if (!lead || lead.etapa === etapa) return;
  const mudanca = { etapa, atualizado_em: new Date().toISOString() };
  if (etapa === "perdido") {
    const motivo = prompt(`Por que ${lead.barbearia} foi perdido?`, lead.motivo_perda || "");
    if (motivo === null) return renderizar();
    mudanca.motivo_perda = motivo.trim() || null;
  }
  const { error } = await supabaseCentral.from("crm2_leads").update(mudanca).eq("id", id);
  if (error) {
    alert("Não foi possível mudar a etapa: " + error.message);
    return renderizar();
  }
  await registrarAtividade(id, "etapa", `${nomeEtapa(lead.etapa)} → ${nomeEtapa(etapa)}${mudanca.motivo_perda ? ` (${mudanca.motivo_perda})` : ""}`);
  Object.assign(lead, mudanca);
  renderizar();
  if (etapa === "ganho") {
    alert(`${lead.barbearia} fechou! 🎉\n\nPróximo passo: mandar o formulário do setup (CRM 2.0 › Operacional › "Copiar mensagem pronta") depois que o pagamento cair no Asaas.`);
  }
}

function nomeEtapa(id) {
  return (ETAPAS.find((e) => e.id === id) || {}).nome || id;
}

async function registrarAtividade(leadId, tipo, descricao) {
  const { error } = await supabaseCentral.from("crm2_atividades").insert({ lead_id: leadId, tipo, descricao });
  if (error) console.error(error);
}

// ---------- ficha do lead ----------
function abrirFicha(lead) {
  leadAberto = lead || null;
  const f = document.getElementById("c2Form");
  f.reset();
  document.getElementById("c2ModalTitulo").textContent = lead ? lead.barbearia : "Novo lead";
  const valores = lead || { origem: "visita", etapa: "prospect", responsavel_id: eu.id };
  for (const campo of ["barbearia", "contato", "instagram", "cidade", "bairro", "origem", "etapa", "responsavel_id", "proximo_passo", "proximo_contato", "motivo_perda", "pagador_nome", "email", "numero_endereco"]) {
    if (f.elements[campo]) f.elements[campo].value = valores[campo] ?? "";
  }
  f.elements.cpf_cnpj.value = valores.cpf_cnpj ? formatarDocumento(valores.cpf_cnpj) : "";
  f.elements.cep.value = formatarCep(valores.cep);
  f.elements.whatsapp.value = formatarTelefone(valores.whatsapp);
  document.getElementById("c2Erro").classList.remove("show");
  document.getElementById("c2Duplicado").classList.add("hidden");
  document.getElementById("c2Excluir").classList.toggle("hidden", !lead);
  document.getElementById("c2Historico").classList.toggle("hidden", !lead);
  atualizarCamposDependentes();
  document.getElementById("c2Modal").classList.remove("hidden");
  if (lead) carregarHistorico(lead.id);
  else f.elements.barbearia.focus();
}

function fecharFicha() {
  document.getElementById("c2Modal").classList.add("hidden");
  leadAberto = null;
}

function atualizarCamposDependentes() {
  const f = document.getElementById("c2Form");
  const etapa = f.elements.etapa.value;
  document.getElementById("c2MotivoCampo").classList.toggle("hidden", etapa !== "perdido");
  document.getElementById("c2CopiarCobranca").classList.toggle("hidden", !["proposta", "ganho"].includes(etapa));
  const tel = normalizarTelefone(f.elements.whatsapp.value);
  const wa = document.getElementById("c2AbrirWhats");
  wa.classList.toggle("hidden", !tel || tel === "invalido");
  if (tel && tel !== "invalido") wa.href = `https://wa.me/${tel}`;
}

// avisa se o WhatsApp já está no CRM 2.0 ou na Central de Aquisição
async function checarDuplicado() {
  // o aviso só muda depois da consulta: esconder na hora do blur fazia o botão
  // Salvar pular de lugar no meio do clique
  const aviso = document.getElementById("c2Duplicado");
  const tel = normalizarTelefone(document.getElementById("c2Whatsapp").value);
  if (!tel || tel === "invalido") return;
  const fim = tel.slice(-8);
  const [{ data: noCrm2 }, { data: naCentral }] = await Promise.all([
    supabaseCentral.from("crm2_leads").select("id, barbearia, etapa, responsavel_id").like("whatsapp", `%${fim}`).limit(3),
    supabaseCentral.from("leads").select("nome_barbearia, status").like("telefone", `%${fim}`).limit(3),
  ]);
  const avisos = [];
  for (const l of noCrm2 || []) {
    if (leadAberto && l.id === leadAberto.id) continue;
    avisos.push(`já está no CRM 2.0: ${l.barbearia} (${nomeEtapa(l.etapa)}${l.responsavel_id ? ", com " + nomeResponsavel(l.responsavel_id) : ""})`);
  }
  for (const l of naCentral || []) {
    avisos.push(`já está na Central de Aquisição: ${l.nome_barbearia} (etapa ${l.status})`);
  }
  if (avisos.length) {
    aviso.textContent = "⚠️ Esse WhatsApp " + avisos.join("; ") + ". Combine antes de chamar, para não abordar a mesma barbearia duas vezes.";
    aviso.classList.remove("hidden");
  } else {
    aviso.classList.add("hidden");
  }
}

async function salvarFicha(e) {
  e.preventDefault();
  const f = e.target;
  const erro = document.getElementById("c2Erro");
  erro.classList.remove("show");
  const tel = normalizarTelefone(f.elements.whatsapp.value);
  if (tel === "invalido") {
    erro.textContent = "WhatsApp inválido. Use DDD + número, ex.: (41) 99999-0000.";
    erro.classList.add("show");
    return;
  }
  const texto = (campo) => f.elements[campo].value.trim() || null;
  const doc = f.elements.cpf_cnpj.value.replace(/\D/g, "");
  const cep = f.elements.cep.value.replace(/\D/g, "");
  const email = f.elements.email.value.trim().toLowerCase();
  const problema =
    doc && ![11, 14].includes(doc.length) ? "CPF ou CNPJ inválido (11 ou 14 números)."
    : email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? "E-mail inválido."
    : cep && cep.length !== 8 ? "CEP inválido (8 números)."
    : "";
  if (problema) {
    erro.textContent = problema;
    erro.classList.add("show");
    return;
  }
  const registro = {
    barbearia: f.elements.barbearia.value.trim(),
    contato: texto("contato"),
    whatsapp: tel,
    instagram: texto("instagram") ? texto("instagram").replace(/^@/, "") : null,
    cidade: texto("cidade"),
    bairro: texto("bairro"),
    origem: f.elements.origem.value,
    etapa: f.elements.etapa.value,
    responsavel_id: f.elements.responsavel_id.value || null,
    proximo_passo: texto("proximo_passo"),
    proximo_contato: f.elements.proximo_contato.value || null,
    motivo_perda: f.elements.etapa.value === "perdido" ? texto("motivo_perda") : null,
    pagador_nome: texto("pagador_nome"),
    cpf_cnpj: doc || null,
    email: email || null,
    cep: cep || null,
    numero_endereco: texto("numero_endereco"),
    atualizado_em: new Date().toISOString(),
  };
  const botao = document.getElementById("c2Salvar");
  botao.disabled = true;
  try {
    if (leadAberto) {
      const { error } = await supabaseCentral.from("crm2_leads").update(registro).eq("id", leadAberto.id);
      if (error) throw error;
      if (leadAberto.etapa !== registro.etapa) {
        await registrarAtividade(leadAberto.id, "etapa", `${nomeEtapa(leadAberto.etapa)} → ${nomeEtapa(registro.etapa)}`);
      }
    } else {
      const { data, error } = await supabaseCentral.from("crm2_leads").insert(registro).select("id").single();
      if (error) throw error;
      await registrarAtividade(data.id, "nota", `Lead criado (${ORIGENS[registro.origem]}).`);
    }
    fecharFicha();
    await carregarLeads();
  } catch (err) {
    console.error(err);
    erro.textContent = "Não foi possível salvar: " + (err.message || err);
    erro.classList.add("show");
  } finally {
    botao.disabled = false;
  }
}

async function excluirLead() {
  if (!leadAberto || !confirm(`Excluir ${leadAberto.barbearia} e todo o histórico?`)) return;
  const { error } = await supabaseCentral.from("crm2_leads").delete().eq("id", leadAberto.id);
  if (error) return alert("Não foi possível excluir: " + error.message);
  fecharFicha();
  await carregarLeads();
}

async function carregarHistorico(leadId) {
  const ul = document.getElementById("c2Timeline");
  ul.innerHTML = '<li class="text-secondary">Carregando...</li>';
  const { data, error } = await supabaseCentral
    .from("crm2_atividades")
    .select("*")
    .eq("lead_id", leadId)
    .order("criado_em", { ascending: false });
  if (error) {
    ul.innerHTML = `<li class="text-secondary">Erro: ${esc(error.message)}</li>`;
    return;
  }
  ul.innerHTML = (data || []).length
    ? data
        .map(
          (a) => `
      <li>
        <span class="c2-tl-topo">${esc(TIPOS_ATIV[a.tipo] || a.tipo)} · ${esc(formatarDataHora(a.criado_em))}${a.autor_id ? " · " + esc(nomeResponsavel(a.autor_id)) : ""}</span>
        <span class="c2-tl-texto">${esc(a.descricao)}</span>
      </li>`,
        )
        .join("")
    : '<li class="text-secondary">Nada registrado ainda.</li>';
}

// Gera a cobrança do setup (R$ 200 no cartão + R$ 67/mês recorrente) com os dados do lead:
// abre o formulário de cobrança em Operacional já preenchido.
function gerarCobranca() {
  if (!leadAberto || !window.CobrancasSetup) return;
  // usa o que está na ficha agora (mesmo se ainda não clicou em Salvar)
  const f = document.getElementById("c2Form");
  const v = (campo) => f.elements[campo].value.trim();
  const dados = {
    nome: v("pagador_nome") || v("contato") || v("barbearia"),
    whatsapp: normalizarTelefone(v("whatsapp")) || "",
    cpf_cnpj: v("cpf_cnpj"),
    email: v("email"),
    cep: v("cep"),
    numero_endereco: v("numero_endereco"),
    lead_id: leadAberto.id,
  };
  if (dados.whatsapp === "invalido") dados.whatsapp = "";
  fecharFicha();
  abrirSecao("operacional");
  window.CobrancasSetup.abrirForm(dados);
}

function formatarDocumento(v) {
  return window.CobrancasSetup ? window.CobrancasSetup.formatarDoc(v) : String(v || "");
}
function formatarCep(v) {
  const d = String(v || "").replace(/\D/g, "").slice(0, 8);
  return d.length > 5 ? d.slice(0, 5) + "-" + d.slice(5) : d;
}

// ---------- seções: Aquisição / Operacional / Relatórios ----------
const SECOES = ["aquisicao", "operacional", "relatorios"];
function abrirSecao(secao, { atualizarHash = true } = {}) {
  if (!SECOES.includes(secao)) secao = "aquisicao";
  document.querySelectorAll(".secao-btn").forEach((b) => {
    const ativo = b.dataset.secao === secao;
    b.classList.toggle("active", ativo);
    b.setAttribute("aria-pressed", String(ativo));
  });
  SECOES.forEach((s) => document.getElementById("secao-" + s).classList.toggle("hidden", s !== secao));
  document.getElementById("c2Novo").classList.toggle("hidden", secao !== "aquisicao");
  if (atualizarHash) history.replaceState(null, "", "#" + secao);
  if (secao === "relatorios" && window.CRM2Relatorios) window.CRM2Relatorios.abrir();
}

// dados que a aba Relatórios usa
window.CRM2 = {
  cliente: supabaseCentral,
  leads: () => leads,
  equipe: () => equipe,
  ETAPAS,
  ORIGENS,
  nomeResponsavel,
  esc,
  registrarAtividade,
};

// ---------- eventos ----------
document.addEventListener("DOMContentLoaded", async () => {
  document.querySelectorAll(".secao-btn").forEach((b) => b.addEventListener("click", () => abrirSecao(b.dataset.secao)));
  abrirSecao(location.hash.slice(1), { atualizarHash: false });

  document.getElementById("c2FiltroOrigem").innerHTML +=
    Object.entries(ORIGENS).map(([v, t]) => `<option value="${v}">${t}</option>`).join("");
  document.getElementById("c2Origem").innerHTML = Object.entries(ORIGENS)
    .map(([v, t]) => `<option value="${v}">${t}</option>`)
    .join("");
  document.getElementById("c2Etapa").innerHTML = ETAPAS.map((e) => `<option value="${e.id}">${e.nome}</option>`).join("");

  for (const id of ["c2Busca", "c2FiltroResp", "c2FiltroOrigem"]) {
    document.getElementById(id).addEventListener("input", renderizar);
  }
  document.getElementById("c2Novo").addEventListener("click", () => abrirFicha(null));
  document.getElementById("c2Form").addEventListener("submit", salvarFicha);
  document.getElementById("c2Form").addEventListener("input", atualizarCamposDependentes);
  document.getElementById("c2Whatsapp").addEventListener("blur", () => checarDuplicado().catch(console.error));
  document.getElementById("c2Cpf").addEventListener("input", (e) => (e.target.value = formatarDocumento(e.target.value.replace(/\D/g, "").slice(0, 14))));
  document.getElementById("c2Cep").addEventListener("input", (e) => (e.target.value = formatarCep(e.target.value)));
  document.getElementById("c2Excluir").addEventListener("click", excluirLead);
  document.getElementById("c2CopiarCobranca").addEventListener("click", gerarCobranca);
  document.querySelector("#c2Modal [data-fechar]").addEventListener("click", fecharFicha);
  document.getElementById("c2Modal").addEventListener("click", (e) => {
    if (e.target.id === "c2Modal") fecharFicha();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !document.getElementById("c2Modal").classList.contains("hidden")) fecharFicha();
  });

  document.getElementById("c2AtivForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!leadAberto) return;
    const input = document.getElementById("c2AtivTexto");
    const texto = input.value.trim();
    if (!texto) return;
    await registrarAtividade(leadAberto.id, document.getElementById("c2AtivTipo").value, texto);
    await supabaseCentral.from("crm2_leads").update({ atualizado_em: new Date().toISOString() }).eq("id", leadAberto.id);
    input.value = "";
    await carregarHistorico(leadAberto.id);
  });

  // abrir ficha ao clicar num cartão (funil ou "para hoje")
  document.querySelector("main").addEventListener("click", (e) => {
    const card = e.target.closest(".lead-card");
    if (!card) return;
    abrirFicha(leads.find((l) => l.id === Number(card.dataset.id)));
  });

  // arrastar entre colunas
  const kanban = document.getElementById("c2Kanban");
  kanban.addEventListener("dragstart", (e) => {
    const card = e.target.closest(".lead-card");
    if (!card) return;
    card.classList.add("dragging");
    e.dataTransfer.setData("text/plain", card.dataset.id);
  });
  kanban.addEventListener("dragend", (e) => e.target.closest(".lead-card")?.classList.remove("dragging"));
  kanban.addEventListener("dragover", (e) => {
    const col = e.target.closest(".kanban-column");
    if (!col) return;
    e.preventDefault();
    kanban.querySelectorAll(".drag-over").forEach((c) => c !== col && c.classList.remove("drag-over"));
    col.classList.add("drag-over");
  });
  kanban.addEventListener("dragleave", (e) => {
    const col = e.target.closest(".kanban-column");
    if (col && !col.contains(e.relatedTarget)) col.classList.remove("drag-over");
  });
  kanban.addEventListener("drop", (e) => {
    const col = e.target.closest(".kanban-column");
    if (!col) return;
    e.preventDefault();
    col.classList.remove("drag-over");
    const id = Number(e.dataTransfer.getData("text/plain"));
    if (id) mudarEtapa(id, col.dataset.etapa).catch(console.error);
  });

  try {
    if (await checarAcesso()) {
      await carregarEquipe();
      await Promise.all([
        carregarLeads(),
        // ordens (e cobranças do setup) carregam já, para o contador de novas aparecer no menu Operacional
        window.CobrancasSetup.iniciar(supabaseCentral)
          .then(() => window.PedidosPlaca.iniciar(supabaseCentral))
          .then(() => window.OrdensServico.iniciar(supabaseCentral))
          .catch((err) => {
          console.error(err);
          document.getElementById("ordensInfo").textContent = "Falha ao carregar as ordens: " + (err.message || err);
        }),
      ]);
      if (location.hash === "#relatorios" && window.CRM2Relatorios) window.CRM2Relatorios.abrir();
    }
  } catch (err) {
    console.error(err);
    document.getElementById("c2Info").textContent = "Falha ao carregar: " + (err.message || err);
  }
});
