/* ============================================================
   CENTRAL INTERNA — CENTRAL.JS
   Usa o MESMO projeto Supabase do site/CRM da barbearia.
   Tabelas: leads, lead_atividades, mensagens_prospeccao
   (supabase/migrations/20261019000000_crm_prospeccao.sql).
   ============================================================ */

// Mostra um erro visível na tela (não só no console) — assim dá
// pra diagnosticar sem precisar abrir o DevTools.
function mostrarErroFatal(mensagem) {
  const banner = document.createElement("div");
  banner.style.cssText =
    "position:fixed;top:0;left:0;right:0;z-index:9999;background:#b3261e;" +
    "color:#fff;padding:12px 20px;font-family:sans-serif;font-size:13.5px;" +
    "text-align:center;";
  banner.textContent = "Erro: " + mensagem;
  document.body.prepend(banner);
  console.error(mensagem);
}

if (typeof window.supabase === "undefined") {
  document.addEventListener("DOMContentLoaded", () => {
    mostrarErroFatal(
      "A biblioteca do Supabase não carregou (cdn.jsdelivr.net bloqueado, offline, ou sem internet). Confira sua conexão e recarregue a página.",
    );
  });
  throw new Error("supabase-js não carregado — abortando central.js");
}

// Mesmas credenciais do projeto já usado no site/CRM.
const SUPABASE_URL = "https://jzqiqrymqbzullysukja.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_lqY19MJcqfYcVAABzRgiNg_6h4DIWUO";
const supabaseCentral = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_ANON_KEY,
);

// login-interno.html fica na mesma pasta que central.html.
const LOGIN_URL = "login-interno.html";

// Mesma ordem e nomes da planilha de prospecção.
const STAGES = [
  { status: "novo_lead", label: "Novo" },
  { status: "contato_feito", label: "Contatado" },
  { status: "respondeu", label: "Respondeu" },
  { status: "demo_agendada", label: "Demo" },
  { status: "teste_gratis", label: "Teste grátis" },
  { status: "fechado_ganho", label: "Cliente" },
  { status: "perdido", label: "Perdido" },
];
const ETAPAS_ENCERRADAS = ["fechado_ganho", "perdido"];
// só leads nessas etapas entram numa safra (o n8n confere de novo antes de enviar)
const ETAPAS_SAFRA = ["novo_lead", "contato_feito"];
const NA_FILA = "Na fila do n8n";
const SAFRA_MAX = 30;
const SAFRA_URL = "https://n8n.srv2088418.hstgr.cloud/webhook/safra-prospeccao";

let leadsCache = [];
let mensagensCache = [];
let meuNome = "";
const selecionados = new Set();
const filtros = { busca: "", status: "", bairro: "", lista: "", hoje: false };

// ---------- utilitários ----------
function esc(valor) {
  return String(valor ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function stageLabel(status) {
  return STAGES.find((s) => s.status === status)?.label || status || "—";
}

function stageIndex(status) {
  return STAGES.findIndex((s) => s.status === status);
}

// data local no formato AAAA-MM-DD (o mesmo do <input type="date">)
function hojeISO(somarDias = 0) {
  const d = new Date();
  d.setDate(d.getDate() + somarDias);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

function formatarData(iso) {
  if (!iso) return "";
  // "2026-10-22" é data pura: sem isso o fuso desloca um dia
  const d = iso.length === 10 ? new Date(iso + "T12:00:00") : new Date(iso);
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

function formatarDataHora(iso) {
  const d = new Date(iso);
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// telefone guardado só com dígitos e DDI: 5541999990000
function normalizarTelefone(valor) {
  const digitos = String(valor || "").replace(/\D/g, "");
  if (!digitos) return null;
  if (digitos.length === 10 || digitos.length === 11) return "55" + digitos;
  return digitos;
}

function formatarTelefone(digitos) {
  if (!digitos) return "";
  const local = digitos.startsWith("55") ? digitos.slice(2) : digitos;
  if (local.length < 10) return digitos;
  const ddd = local.slice(0, 2);
  const numero = local.slice(2);
  return `(${ddd}) ${numero.slice(0, -4)}-${numero.slice(-4)}`;
}

function leadParaHoje(lead) {
  return (
    !!lead.data_proximo_passo &&
    lead.data_proximo_passo <= hojeISO() &&
    !ETAPAS_ENCERRADAS.includes(lead.status)
  );
}

// ---------- sessão + checagem de equipe interna ----------
async function checarAcesso() {
  try {
    const {
      data: { session },
    } = await supabaseCentral.auth.getSession();

    if (!session) {
      window.location.href = LOGIN_URL;
      return false;
    }

    const { data: membro, error } = await supabaseCentral
      .from("equipe_interna")
      .select("nome, papel")
      .eq("auth_user_id", session.user.id)
      .maybeSingle();

    if (error || !membro) {
      // encerra a sessão: sem isso, login-interno.js vê que já tem sessão
      // ativa e te manda de volta pra central automaticamente, sem nunca
      // mostrar o formulário de login.
      await supabaseCentral.auth.signOut();
      document.getElementById("accessDenied").classList.remove("hidden");
      return false;
    }

    meuNome = (membro.nome || "").split(" ")[0];
    document.getElementById("topbarStatus").textContent =
      `${membro.nome} · ${membro.papel}`;
    return true;
  } catch (err) {
    mostrarErroFatal("Falha ao checar sessão/acesso — " + (err.message || err));
    return false;
  }
}

// ---------- abas ----------
function initTabs() {
  const tabBtns = document.querySelectorAll(".tab-btn");
  const secaoBtns = document.querySelectorAll(".secao-btn");
  // última aba aberta em cada menu, para voltar nela ao trocar de menu
  const ultimaAba = {};

  // mostra só as abas do menu escolhido
  function mostrarSecao(secao) {
    secaoBtns.forEach((b) => {
      const ativo = b.dataset.secao === secao;
      b.classList.toggle("active", ativo);
      b.setAttribute("aria-pressed", String(ativo));
    });
    tabBtns.forEach((b) => b.classList.toggle("fora", b.dataset.secao !== secao));
  }

  secaoBtns.forEach((sb) => {
    sb.addEventListener("click", () => {
      const secao = sb.dataset.secao;
      const atual = document.querySelector(".tab-btn.active");
      if (atual && atual.dataset.secao === secao) return;
      const alvo =
        document.querySelector(`.tab-btn[data-tab="${ultimaAba[secao]}"]`) ||
        document.querySelector(`.tab-btn[data-secao="${secao}"]`);
      alvo.click();
    });
  });

  tabBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      mostrarSecao(btn.dataset.secao);
      ultimaAba[btn.dataset.secao] = btn.dataset.tab;
      tabBtns.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      document
        .querySelectorAll(".tab-panel")
        .forEach((p) => p.classList.remove("active"));
      document.getElementById("tab-" + btn.dataset.tab).classList.add("active");
      if (btn.dataset.tab === "relatorios") carregarRelatorios();
      if (btn.dataset.tab === "comercial") carregarComercial();
      if (btn.dataset.tab === "respostas") carregarRespostas();
      if (btn.dataset.tab === "ordens") carregarOrdens();
      if (btn.dataset.tab === "conversas") carregarConversas();
      if (btn.dataset.tab === "whatsapp") {
        atualizarStatusWhatsapp();
        carregarSafras();
      }
    });
  });
}

// ---------- ordens de serviço (cadastros do formulário do setup) ----------
// Cada envio de /cadastro-setup/ vira uma linha em pedidos_setup. Aqui a equipe lê as
// respostas, abre as fotos (bucket privado, links assinados de 1h), copia os dados para
// fazer o cadastro no CRM e muda o status: novo -> em andamento -> concluído (ou cancelado).
const STATUS_ORDEM = {
  novo: "Nova",
  em_andamento: "Em andamento",
  concluido: "Concluída",
  cancelado: "Cancelada",
};
let ordensCache = [];

async function carregarOrdens() {
  const info = document.getElementById("ordensInfo");
  const { data, error } = await supabaseCentral
    .from("pedidos_setup")
    .select("*")
    .order("criado_em", { ascending: false })
    .limit(200);
  if (error) {
    console.error(error);
    info.textContent = "Erro ao carregar as ordens de serviço.";
    return;
  }
  ordensCache = data || [];
  atualizarContadorOrdens();
  await renderizarOrdens();
}

function atualizarContadorOrdens() {
  const novas = ordensCache.filter((o) => o.status === "novo").length;
  const el = document.getElementById("ordensQtd");
  el.textContent = novas;
  el.classList.toggle("hidden", !novas);
}

async function linksAnexos(caminhos) {
  if (!caminhos.length) return {};
  const { data, error } = await supabaseCentral.storage.from("pedidos-setup").createSignedUrls(caminhos, 3600);
  if (error) {
    console.error(error);
    return {};
  }
  return Object.fromEntries((data || []).filter((d) => d.signedUrl).map((d) => [d.path, d.signedUrl]));
}

function campoOrdem(rotulo, valor, { copiar = true, multilinha = false, html = null } = {}) {
  if (valor === null || valor === undefined || valor === "") return "";
  const texto = String(valor);
  return `
    <div class="os-campo${multilinha ? " os-campo-longo" : ""}">
      <span class="os-rotulo">${esc(rotulo)}</span>
      <div class="os-valor">
        ${html !== null ? `<span>${html}</span>` : multilinha ? `<pre>${esc(texto)}</pre>` : `<span>${esc(texto)}</span>`}
        ${copiar ? `<button type="button" class="os-copiar" data-copiar="${esc(texto)}">copiar</button>` : ""}
      </div>
    </div>`;
}

function anexosOrdem(caminhos, links) {
  if (!caminhos || !caminhos.length) return "";
  return `<div class="os-anexos">${caminhos
    .map((c) => {
      const url = links[c];
      const nome = c.split("/").pop();
      if (!url) return `<span class="os-anexo-falha">${esc(nome)} (sem acesso)</span>`;
      return /\.pdf$/i.test(c)
        ? `<a class="os-anexo os-anexo-pdf" href="${esc(url)}" target="_blank" rel="noopener">📄 ${esc(nome)}</a>`
        : `<a class="os-anexo" href="${esc(url)}" target="_blank" rel="noopener" title="${esc(nome)}"><img src="${esc(url)}" alt="${esc(nome)}" loading="lazy"></a>`;
    })
    .join("")}</div>`;
}

async function renderizarOrdens() {
  const filtro = document.getElementById("ordensFiltro").value;
  const lista = document.getElementById("ordensLista");
  const info = document.getElementById("ordensInfo");
  const visiveis = ordensCache.filter((o) =>
    filtro === "todas" ? true : filtro === "abertas" ? ["novo", "em_andamento"].includes(o.status) : o.status === filtro,
  );
  const novas = ordensCache.filter((o) => o.status === "novo").length;
  const andamento = ordensCache.filter((o) => o.status === "em_andamento").length;
  info.textContent = ordensCache.length
    ? `${novas} ${novas === 1 ? "nova" : "novas"} · ${andamento} em andamento · ${ordensCache.length} no total.`
    : "Nenhum cadastro recebido ainda. Quando uma barbearia preencher o formulário do setup, a ordem aparece aqui.";
  if (!visiveis.length) {
    lista.innerHTML = ordensCache.length ? '<p class="text-secondary">Nenhuma ordem neste filtro.</p>' : "";
    return;
  }

  const links = await linksAnexos(visiveis.flatMap((o) => [...(o.anexos_servicos || []), ...(o.anexos_marca || [])]));
  const opcoes = Object.entries(STATUS_ORDEM);

  lista.innerHTML = visiveis
    .map((o) => {
      const wa = (num, nome) =>
        num
          ? `<a href="https://wa.me/${esc(num)}" target="_blank" rel="noopener">${esc(formatarTelefone(num))}</a>`
          : "";
      const insta = o.instagram
        ? `<a href="https://instagram.com/${esc(o.instagram)}" target="_blank" rel="noopener">@${esc(o.instagram)}</a>`
        : null;
      const ehGmail = /@(gmail|googlemail)\.com$/i.test(o.email || "");
      return `
      <div class="resp-card os-card" data-id="${esc(o.id)}" data-status="${esc(o.status)}">
        <div class="resp-head">
          <div>
            <span class="lt-nome">${esc(o.barbearia)}</span>
            <span class="lt-sub">OS #${esc(o.id)} · recebida em ${esc(formatarDataHora(o.criado_em))}</span>
          </div>
          <div class="resp-tags">
            <select class="os-status" data-id="${esc(o.id)}" aria-label="Status da ordem">
              ${opcoes.map(([v, t]) => `<option value="${v}"${v === o.status ? " selected" : ""}>${t}</option>`).join("")}
            </select>
          </div>
        </div>

        <div class="os-grupo">
          <p class="os-grupo-titulo">Barbearia</p>
          ${campoOrdem("Nome", o.barbearia)}
          ${campoOrdem("CNPJ / CPF", o.cnpj)}
          ${campoOrdem("Endereço", o.endereco)}
          ${campoOrdem("Instagram", o.instagram, { html: insta })}
          ${campoOrdem("Horário de funcionamento", o.horario, { multilinha: true })}
        </div>

        <div class="os-grupo">
          <p class="os-grupo-titulo">Responsável e acesso</p>
          ${campoOrdem("Nome", o.responsavel)}
          ${campoOrdem("WhatsApp", o.whatsapp, { html: wa(o.whatsapp) })}
          ${campoOrdem("E-mail (login)", o.email, { html: esc(o.email) + (ehGmail ? "" : ' <span class="resp-tag">não é Gmail</span>') })}
          ${campoOrdem("Gmail p/ Google Agenda", o.gmail)}
          ${campoOrdem("WhatsApp da barbearia (bot)", o.whatsapp_barbearia, { html: wa(o.whatsapp_barbearia) })}
        </div>

        <div class="os-grupo">
          <p class="os-grupo-titulo">Equipe</p>
          ${campoOrdem("Pessoas que atendem", o.funcionarios, { copiar: false })}
          ${campoOrdem("Dono atende clientes?", o.dono_atende ? "Sim" : "Não, só administra", { copiar: false })}
          ${campoOrdem("Quem atende", o.equipe, { multilinha: true })}
        </div>

        <div class="os-grupo">
          <p class="os-grupo-titulo">Serviços e preços</p>
          ${campoOrdem("Serviços", o.servicos, { multilinha: true })}
          ${(o.anexos_servicos || []).length ? `<span class="os-rotulo">Tabela de preços (fotos)</span>${anexosOrdem(o.anexos_servicos, links)}` : ""}
          ${!o.servicos && !(o.anexos_servicos || []).length ? '<p class="text-secondary">Não informado.</p>' : ""}
        </div>

        ${
          (o.anexos_marca || []).length || o.observacoes
            ? `<div class="os-grupo">
          <p class="os-grupo-titulo">Página e observações</p>
          ${(o.anexos_marca || []).length ? `<span class="os-rotulo">Logo / fotos da barbearia</span>${anexosOrdem(o.anexos_marca, links)}` : ""}
          ${campoOrdem("Observações", o.observacoes, { multilinha: true })}
        </div>`
            : ""
        }
      </div>`;
    })
    .join("");
}

function initOrdens() {
  document.getElementById("ordensAtualizar").addEventListener("click", () => carregarOrdens().catch(console.error));
  document.getElementById("ordensFiltro").addEventListener("change", () => renderizarOrdens().catch(console.error));
  const lista = document.getElementById("ordensLista");
  lista.addEventListener("click", async (e) => {
    const btn = e.target.closest(".os-copiar");
    if (!btn) return;
    try {
      await navigator.clipboard.writeText(btn.dataset.copiar);
      btn.textContent = "copiado";
    } catch {
      btn.textContent = "não deu";
    }
    setTimeout(() => (btn.textContent = "copiar"), 1500);
  });
  lista.addEventListener("change", async (e) => {
    const sel = e.target.closest(".os-status");
    if (!sel) return;
    const id = Number(sel.dataset.id);
    const ordem = ordensCache.find((o) => o.id === id);
    const anterior = ordem ? ordem.status : null;
    sel.disabled = true;
    const { error } = await supabaseCentral.from("pedidos_setup").update({ status: sel.value }).eq("id", id);
    sel.disabled = false;
    if (error) {
      console.error(error);
      alert("Não foi possível mudar o status. Tente de novo.");
      if (anterior) sel.value = anterior;
      return;
    }
    if (ordem) ordem.status = sel.value;
    sel.closest(".os-card").dataset.status = sel.value;
    atualizarContadorOrdens();
    // some da lista se saiu do filtro atual
    renderizarOrdens().catch(console.error);
  });
}

// ---------- leads: carregar ----------
async function carregarLeads() {
  const { data, error } = await supabaseCentral
    .from("leads")
    .select("*")
    .order("nome_barbearia", { ascending: true });

  if (error) {
    console.error(error);
    document.getElementById("leadsBody").innerHTML =
      '<tr><td colspan="7" class="loading">Erro ao carregar os leads. Confira se a tabela `leads` existe.</td></tr>';
    document.getElementById("kanban").innerHTML =
      '<div class="loading">Erro ao carregar o funil.</div>';
    return;
  }

  leadsCache = data || [];
  atualizarFiltroBairros();
  atualizarFiltroListas();
  renderizarTudo();
}

function renderizarTudo() {
  renderizarLista();
  renderizarKanban();
  if (relatoriosCarregados) renderizarFunilResumo();
  atualizarContadorFollowup();
}

// ---------- leads: lista com filtros ----------
function initFiltros() {
  const fStatus = document.getElementById("fStatus");
  STAGES.forEach((s) => fStatus.add(new Option(s.label, s.status)));

  document.getElementById("fBusca").addEventListener("input", (e) => {
    filtros.busca = e.target.value.trim().toLowerCase();
    renderizarLista();
  });
  fStatus.addEventListener("change", (e) => {
    filtros.status = e.target.value;
    renderizarLista();
  });
  document.getElementById("fBairro").addEventListener("change", (e) => {
    filtros.bairro = e.target.value;
    renderizarLista();
  });
  document.getElementById("fLista").addEventListener("change", (e) => {
    filtros.lista = e.target.value;
    renderizarLista();
  });
  document.getElementById("fHoje").addEventListener("click", (e) => {
    filtros.hoje = !filtros.hoje;
    e.currentTarget.classList.toggle("active", filtros.hoje);
    renderizarLista();
  });
}

function atualizarFiltroBairros() {
  const select = document.getElementById("fBairro");
  const atual = select.value;
  const bairros = [
    ...new Set(leadsCache.map((l) => l.bairro).filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b, "pt-BR"));
  select.innerHTML = '<option value="">Todos os bairros</option>';
  bairros.forEach((b) => select.add(new Option(b, b)));
  select.value = bairros.includes(atual) ? atual : "";
  filtros.bairro = select.value;
}

// listas = de qual safra de busca o lead veio (coluna leads.lista)
function atualizarFiltroListas() {
  const select = document.getElementById("fLista");
  const atual = select.value;
  const listas = [...new Set(leadsCache.map((l) => l.lista).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, "pt-BR"),
  );
  select.innerHTML = '<option value="">Todas as listas</option>';
  listas.forEach((nome) => select.add(new Option(nome, nome)));
  select.value = listas.includes(atual) ? atual : "";
  filtros.lista = select.value;
  document.getElementById("ldListaOpcoes").innerHTML = listas
    .map((nome) => `<option value="${esc(nome)}"></option>`)
    .join("");
}

function leadsFiltrados() {
  const buscaDigitos = filtros.busca.replace(/\D/g, "");
  return leadsCache.filter((l) => {
    if (filtros.status && l.status !== filtros.status) return false;
    if (filtros.bairro && l.bairro !== filtros.bairro) return false;
    if (filtros.lista && l.lista !== filtros.lista) return false;
    if (filtros.hoje && !leadParaHoje(l)) return false;
    if (filtros.busca) {
      const texto = [l.nome_barbearia, l.bairro, l.nome_contato, l.instagram]
        .join(" ")
        .toLowerCase();
      const bateTexto = texto.includes(filtros.busca);
      const bateTelefone =
        buscaDigitos.length >= 4 &&
        [l.telefone, l.telefone_2].some((t) => (t || "").includes(buscaDigitos));
      if (!bateTexto && !bateTelefone) return false;
    }
    return true;
  });
}

function renderizarLista() {
  const body = document.getElementById("leadsBody");
  const lista = leadsFiltrados();

  document.getElementById("fHojeQtd").textContent =
    leadsCache.filter(leadParaHoje).length;
  document.getElementById("leadsInfo").textContent =
    lista.length === leadsCache.length
      ? `${leadsCache.length} leads`
      : `${lista.length} de ${leadsCache.length} leads`;

  if (!lista.length) {
    body.innerHTML =
      '<tr><td colspan="7" class="loading">Nenhum lead com esses filtros.</td></tr>';
    atualizarSelecao();
    return;
  }

  const hoje = hojeISO();
  body.innerHTML = lista
    .map((l) => {
      let proximo = "";
      if (l.proximo_passo || l.data_proximo_passo) {
        const atrasado =
          l.data_proximo_passo &&
          l.data_proximo_passo <= hoje &&
          !ETAPAS_ENCERRADAS.includes(l.status);
        proximo = `<span class="${atrasado ? "atrasado" : ""}">${
          l.data_proximo_passo ? esc(formatarData(l.data_proximo_passo)) + " · " : ""
        }${esc(l.proximo_passo || "")}</span>`;
      }
      const podeSafra = podeEntrarNaSafra(l);
      return `
      <tr data-id="${esc(l.id)}">
        <td class="col-sel"><input type="checkbox" class="sel-lead" data-id="${esc(l.id)}"
          ${selecionados.has(String(l.id)) ? "checked" : ""} ${podeSafra ? "" : "disabled"}
          title="${podeSafra ? "Incluir na safra" : l.safra_agendada_id ? `Já está na safra agendada #${l.safra_agendada_id}` : "Só leads em Novo ou Contatado, com telefone, fora de outra safra"}"></td>
        <td><span class="lt-nome">${esc(l.nome_barbearia)}</span>
          ${l.endereco ? `<span class="lt-sub">${esc(l.endereco)}</span>` : ""}
          ${l.lista ? `<span class="tag tag-lista">${esc(l.lista)}</span>` : ""}
          ${l.safra_agendada_id ? `<span class="tag tag-agendada" title="Reservado para a safra agendada; não entra em outra safra">Safra agendada #${esc(l.safra_agendada_id)}</span>` : ""}</td>
        <td>${esc(l.bairro || "")}
          ${l.cidade && l.cidade !== "Curitiba" ? `<span class="lt-sub">${esc(l.cidade)}</span>` : ""}</td>
        <td class="nowrap">${esc(formatarTelefone(l.telefone))}
          ${l.tipo_telefone === "Fixo" ? '<span class="tag">fixo</span>' : ""}</td>
        <td><span class="status-badge" data-status="${esc(l.status)}">${esc(stageLabel(l.status))}</span></td>
        <td class="nowrap">${l.ultimo_contato ? esc(formatarData(l.ultimo_contato)) : ""}</td>
        <td>${proximo}</td>
      </tr>`;
    })
    .join("");

  body.querySelectorAll("tr[data-id]").forEach((tr) => {
    tr.addEventListener("click", (e) => {
      if (e.target.closest(".col-sel")) return; // clique na caixinha não abre o lead
      const lead = leadsCache.find((l) => String(l.id) === tr.dataset.id);
      if (lead) abrirModalEdicao(lead);
    });
  });
  body.querySelectorAll(".sel-lead").forEach((cb) => {
    cb.addEventListener("change", () => {
      if (cb.checked) selecionados.add(cb.dataset.id);
      else selecionados.delete(cb.dataset.id);
      atualizarSelecao();
    });
  });
  atualizarSelecao();
}

// ---------- seleção e safra ----------
function podeEntrarNaSafra(lead) {
  return ETAPAS_SAFRA.includes(lead.status) && lead.proximo_passo !== NA_FILA && !!lead.telefone && !lead.safra_agendada_id;
}

function atualizarSelecao() {
  // tira da seleção quem deixou de poder entrar (mudou de etapa, foi para a fila...)
  selecionados.forEach((id) => {
    const lead = leadsCache.find((l) => String(l.id) === id);
    if (!lead || !podeEntrarNaSafra(lead)) selecionados.delete(id);
  });
  const qtd = selecionados.size;
  document.getElementById("selBar").classList.toggle("hidden", qtd === 0);
  document.getElementById("selInfo").textContent =
    qtd > SAFRA_MAX
      ? `${qtd} selecionados: o máximo por safra é ${SAFRA_MAX}`
      : `${qtd} ${qtd === 1 ? "lead selecionado" : "leads selecionados"}`;
  document.getElementById("selMontar").disabled = qtd === 0 || qtd > SAFRA_MAX;

  const visiveis = leadsFiltrados().filter(podeEntrarNaSafra);
  const todos = document.getElementById("selTodos");
  const marcados = visiveis.filter((l) => selecionados.has(String(l.id))).length;
  todos.checked = visiveis.length > 0 && marcados === visiveis.length;
  todos.indeterminate = marcados > 0 && marcados < visiveis.length;
  todos.disabled = visiveis.length === 0;
}

function mostrarAvisoSafra(msg) {
  const el = document.getElementById("avisoSafra");
  el.textContent = msg || "";
  el.classList.toggle("hidden", !msg);
}

function initSafra() {
  const overlay = document.getElementById("modalSafra");
  const lista = document.getElementById("safraLista");
  const erroEl = document.getElementById("safraErro");
  const enviarBtn = document.getElementById("safraEnviarBtn");

  document.getElementById("selTodos").addEventListener("change", (e) => {
    const visiveis = leadsFiltrados().filter(podeEntrarNaSafra);
    if (e.target.checked) {
      // marca os visíveis, até completar o máximo da safra
      for (const l of visiveis) {
        if (selecionados.size >= SAFRA_MAX) break;
        selecionados.add(String(l.id));
      }
    } else {
      visiveis.forEach((l) => selecionados.delete(String(l.id)));
    }
    renderizarLista();
  });

  document.getElementById("selLimpar").addEventListener("click", () => {
    selecionados.clear();
    renderizarLista();
  });

  const fechar = () => overlay.classList.add("hidden");
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) fechar();
  });
  document
    .querySelectorAll("[data-close='modalSafra']")
    .forEach((b) => b.addEventListener("click", fechar));

  function atualizarInfo() {
    const qtd = lista.querySelectorAll(".safra-item").length;
    document.getElementById("safraInfo").textContent = qtd
      ? `${qtd} ${qtd === 1 ? "mensagem" : "mensagens"} pelo WhatsApp da prospecção. ` +
        `Entre um envio e outro o n8n espera de 3 a 7 minutos (cerca de ${qtd * 5} min no total). ` +
        "Dá para trocar o roteiro, editar o texto ou tirar um lead antes de enviar."
      : "Nenhum lead na safra.";
    enviarBtn.disabled = qtd === 0;
  }

  document.getElementById("selMontar").addEventListener("click", () => {
    const leads = leadsCache.filter((l) => selecionados.has(String(l.id)));
    const primeiros = roteirosAbertura();
    let novos = 0;
    lista.innerHTML = leads
      .map((l) => {
        // primeiro contato: reveza os fluxos (Saudação e Apresentação, meio a meio) dentro da safra;
        // contatado: follow-up do dia 3 ou 7;
        // parcerias (escolas) recebem os roteiros de parceria
        const roteiro =
          l.status === "novo_lead" && primeiros.length && l.origem !== "parceria"
            ? primeiros[novos++ % primeiros.length]
            : roteiroSugerido(l);
        const opcoes = roteirosParaEnviar()
          .map(
            (m) =>
              `<option value="${m.id}"${roteiro && m.id === roteiro.id ? " selected" : ""}>${esc(m.etapa)}</option>`,
          )
          .join("");
        return `
        <div class="safra-item" data-id="${esc(l.id)}">
          <div class="safra-item-head">
            <div>
              <span class="lt-nome">${esc(l.nome_barbearia)}</span>
              <span class="lt-sub">${esc([l.bairro, formatarTelefone(l.telefone), stageLabel(l.status)].filter(Boolean).join(" · "))}</span>
            </div>
            <button type="button" class="safra-remover" title="Tirar da safra">&times;</button>
          </div>
          <select class="safra-roteiro">${opcoes}</select>
          <textarea class="safra-texto" rows="3">${esc(roteiro ? preencherMensagem(roteiro.texto, l) : "")}</textarea>
        </div>`;
      })
      .join("");

    lista.querySelectorAll(".safra-item").forEach((item) => {
      const lead = leadsCache.find((l) => String(l.id) === item.dataset.id);
      item.querySelector(".safra-roteiro").addEventListener("change", (e) => {
        const m = mensagensCache.find((x) => String(x.id) === e.target.value);
        if (m) item.querySelector(".safra-texto").value = preencherMensagem(m.texto, lead);
      });
      item.querySelector(".safra-remover").addEventListener("click", () => {
        item.remove();
        selecionados.delete(item.dataset.id);
        atualizarInfo();
        renderizarLista();
      });
    });

    // um roteiro para todos (ex.: fluxo Saudação ou Apresentação)
    const todosSel = document.getElementById("safraTodos");
    todosSel.innerHTML =
      '<option value="">Escolher por lead</option>' +
      roteirosParaEnviar()
        .map((m) => `<option value="${m.id}">${esc(m.etapa)}</option>`)
        .join("");
    todosSel.onchange = () => {
      if (!todosSel.value) return;
      const m = mensagensCache.find((x) => String(x.id) === todosSel.value);
      lista.querySelectorAll(".safra-item").forEach((item) => {
        const lead = leadsCache.find((l) => String(l.id) === item.dataset.id);
        item.querySelector(".safra-roteiro").value = todosSel.value;
        if (m && lead) item.querySelector(".safra-texto").value = preencherMensagem(m.texto, lead);
      });
    };

    document.querySelector('input[name="safraQuando"][value="agora"]').checked = true;
    document.getElementById("safraAgendarPara").value = "";
    document.querySelector('input[name="safraQuando"]').dispatchEvent(new Event("change"));

    erroEl.classList.remove("show");
    atualizarInfo();
    overlay.classList.remove("hidden");
    overlay.querySelector(".modal").scrollTop = 0;
  });

  enviarBtn.addEventListener("click", async () => {
    const itens = [...lista.querySelectorAll(".safra-item")].map((item) => ({
      lead_id: item.dataset.id,
      roteiro_id: Number(item.querySelector(".safra-roteiro").value) || null,
      texto: item.querySelector(".safra-texto").value.trim(),
    }));
    erroEl.classList.remove("show");
    if (!itens.length) return;
    if (itens.some((i) => !i.texto)) {
      erroEl.textContent = "Tem lead sem mensagem. Escreva o texto ou tire o lead da safra.";
      erroEl.classList.add("show");
      return;
    }

    const agendar = document.querySelector('input[name="safraQuando"]:checked').value === "agendar";
    const quandoEl = document.getElementById("safraAgendarPara");
    let agendarPara = null;
    if (agendar) {
      const d = quandoEl.value ? new Date(quandoEl.value) : null;
      if (!d || isNaN(d.getTime())) {
        erroEl.textContent = "Escolha a data e o horário da safra.";
        erroEl.classList.add("show");
        return;
      }
      if (d.getTime() < Date.now() + 2 * 60 * 1000) {
        erroEl.textContent = "Escolha um horário pelo menos 2 minutos no futuro (ou envie agora).";
        erroEl.classList.add("show");
        return;
      }
      agendarPara = d.toISOString();
    }

    enviarBtn.disabled = true;
    enviarBtn.textContent = agendar ? "Agendando..." : "Enviando...";
    try {
      // safra agendada: a conexão é conferida pelo n8n na hora marcada
      if (!agendar) {
        const { estado } = await chamarWhatsapp("status");
        if (estado !== "open") {
          throw new Error("O WhatsApp da prospecção não está conectado. Conecte na aba WhatsApp e tente de novo.");
        }
      }
      const {
        data: { session },
      } = await supabaseCentral.auth.getSession();
      const resp = await fetch(SAFRA_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session?.access_token || ""}`,
        },
        body: JSON.stringify(agendarPara ? { itens, agendar_para: agendarPara } : { itens }),
      });
      const dados = await resp.json().catch(() => ({}));
      if (!resp.ok || dados.erro) {
        throw new Error(dados.erro || "Não foi possível iniciar a safra agora.");
      }

      fechar();
      selecionados.clear();
      renderizarLista();
      const ignorados = (dados.ignorados || []).map((i) => i.nome || "lead");
      mostrarAvisoSafra(
        (agendarPara
          ? `Safra #${dados.safra_id} agendada para ${formatarDataHora(agendarPara)} com ${dados.total} ${dados.total === 1 ? "lead" : "leads"}. ` +
            "Os leads ficam reservados e não entram em outra safra. No horário, o n8n confere o WhatsApp e começa sozinho; " +
            "dá para cancelar na aba WhatsApp > Safras."
          : `Safra #${dados.safra_id} criada com ${dados.total} ${dados.total === 1 ? "lead" : "leads"}. ` +
            "Se outra safra estiver enviando, esta entra na fila e começa sozinha quando a outra terminar. " +
            "Os leads vão sendo atualizados aqui conforme as mensagens saem, e no fim chega o e-mail com o resumo.") +
          (ignorados.length ? ` Ficaram de fora: ${ignorados.join(", ")}.` : ""),
      );
      // o n8n põe os leads "Na fila do n8n" logo depois de responder
      setTimeout(() => carregarLeads().catch(console.error), 2500);
      carregarSafras();
    } catch (err) {
      console.error(err);
      erroEl.textContent = err.message;
      erroEl.classList.add("show");
    } finally {
      enviarBtn.disabled = false;
      atualizarQuando();
    }
  });

  // "Quando enviar": agora ou agendar (data e hora)
  const quandoEl = document.getElementById("safraAgendarPara");
  function atualizarQuando() {
    const agendar = document.querySelector('input[name="safraQuando"]:checked').value === "agendar";
    quandoEl.disabled = !agendar;
    enviarBtn.textContent = agendar ? "Agendar safra" : "Enviar safra";
    document.getElementById("safraQuandoHint").textContent = agendar
      ? "No horário marcado o n8n começa sozinho (se outra safra estiver enviando, entra na fila depois dela). O Bom dia/Boa tarde/Boa noite é escolhido na hora de cada envio."
      : "";
  }
  document.querySelectorAll('input[name="safraQuando"]').forEach((r) => r.addEventListener("change", () => {
    if (r.value === "agendar" && r.checked && !quandoEl.value) {
      // sugestão: amanhã às 14:00
      const d = new Date(Date.now() + 864e5);
      d.setHours(14, 0, 0, 0);
      const p = (n) => String(n).padStart(2, "0");
      quandoEl.value = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T14:00`;
    }
    atualizarQuando();
  }));
  atualizarQuando();
}

const SAFRA_STATUS = {
  previa: "Prévia",
  agendada: "Agendada",
  nao_enviada: "Não enviada",
  na_fila: "Na fila",
  enviando: "Enviando",
  concluida: "Concluída",
  cancelada: "Cancelada",
};

// enquanto alguma safra estiver enviando, a lista se atualiza sozinha
const SAFRAS_ATUALIZA_MS = 30000;
let safrasTimer = null;

async function carregarSafras() {
  const body = document.getElementById("safrasBody");
  clearTimeout(safrasTimer);
  const { data, error } = await supabaseCentral
    .from("safras_prospeccao")
    .select("id, criado_em, status, total, resumo, agendada_para")
    .order("id", { ascending: false })
    .limit(20);
  if (error) {
    console.error(error);
    body.innerHTML = '<tr><td colspan="5" class="loading">Erro ao carregar as safras.</td></tr>';
    return;
  }
  if (!data.length) {
    body.innerHTML = '<tr><td colspan="5" class="loading">Nenhuma safra ainda.</td></tr>';
    return;
  }
  // quantos leads de cada safra em andamento o n8n já processou (lead_atividades)
  const progresso = new Map();
  const enviando = data.filter((s) => s.status === "enviando").map((s) => s.id);
  if (enviando.length) {
    const { data: prog, error: erroProg } = await supabaseCentral.rpc("safras_progresso", { p_ids: enviando });
    if (erroProg) console.error(erroProg);
    (prog || []).forEach((p) => progresso.set(Number(p.safra_id), p.processados));
  }

  body.innerHTML = data
    .map((s) => {
      const r = s.resumo || {};
      const partes = [
        r.enviado ? `${r.enviado} ${r.enviado === 1 ? "enviada" : "enviadas"}` : "",
        r.sem_whatsapp ? `${r.sem_whatsapp} sem WhatsApp` : "",
        r.respondeu ? `${r.respondeu} já ${r.respondeu === 1 ? "tinha" : "tinham"} respondido` : "",
        r.pulado ? `${r.pulado} ${r.pulado === 1 ? "pulado" : "pulados"}` : "",
        r.erro ? `${r.erro} com erro` : "",
      ].filter(Boolean);
      let resultado = partes.join(" · ") || (s.status === "concluida" ? "—" : "");
      if (s.status === "na_fila") resultado = "Começa quando a safra da frente terminar";
      if (s.status === "agendada")
        resultado = `Começa em ${formatarDataHora(s.agendada_para)}`;
      if (s.status === "nao_enviada") resultado = r.motivo || "Não foi enviada";
      if (s.status === "enviando") {
        const feitos = Math.min(progresso.get(Number(s.id)) || 0, s.total || 0);
        const pct = s.total ? Math.round((feitos / s.total) * 100) : 0;
        resultado = `<div class="safra-progresso" title="${feitos} de ${s.total} leads processados">
            <div class="safra-progresso-barra"><span style="width:${pct}%"></span></div>
            <span class="safra-progresso-texto"><strong>${pct}%</strong> · ${feitos} de ${esc(s.total)}</span>
          </div>`;
      } else {
        resultado = esc(resultado);
      }
      return `
      <tr>
        <td>${esc(s.id)}</td>
        <td class="nowrap">${esc(formatarDataHora(s.criado_em))}</td>
        <td><span class="safra-status" data-status="${esc(s.status)}">${esc(SAFRA_STATUS[s.status] || s.status)}</span></td>
        <td>${esc(s.total ?? "—")}</td>
        <td>${resultado}${
          s.status === "agendada"
            ? ` <button type="button" class="btn btn-sm safra-cancelar" data-id="${esc(s.id)}">Cancelar</button>`
            : ""
        }</td>
      </tr>`;
    })
    .join("");

  body.querySelectorAll(".safra-cancelar").forEach((b) =>
    b.addEventListener("click", async () => {
      if (!confirm(`Cancelar a safra #${b.dataset.id}? Os leads dela ficam livres para outra safra.`)) return;
      b.disabled = true;
      const { error: erroCancelar } = await supabaseCentral.rpc("cancelar_safra_agendada", { p_safra_id: Number(b.dataset.id) });
      if (erroCancelar) {
        alert(erroCancelar.message || "Não foi possível cancelar a safra.");
        b.disabled = false;
        return;
      }
      carregarSafras();
      carregarLeads().catch(console.error);
    }),
  );

  // safra na fila começa sozinha quando a da frente termina: continua atualizando
  if ((enviando.length || data.some((s) => s.status === "na_fila")) && !document.hidden) {
    safrasTimer = setTimeout(() => {
      if (document.getElementById("tab-whatsapp").classList.contains("active")) carregarSafras();
    }, SAFRAS_ATUALIZA_MS);
  }
}

// ---------- kanban ----------
function renderizarKanban() {
  const kanban = document.getElementById("kanban");
  kanban.innerHTML = "";

  STAGES.forEach((stage) => {
    const itens = leadsCache.filter((l) => l.status === stage.status);

    const col = document.createElement("div");
    col.className = "kanban-column";
    col.dataset.status = stage.status;

    const header = document.createElement("div");
    header.className = "kanban-column-header";
    header.innerHTML = `<span class="kanban-column-title">${esc(stage.label)} (${itens.length})</span>`;
    col.appendChild(header);

    const cards = document.createElement("div");
    cards.className = "kanban-cards";
    if (itens.length === 0) {
      cards.innerHTML = '<div class="kanban-empty">Nenhum lead</div>';
    }
    itens.forEach((lead) => cards.appendChild(criarCard(lead)));
    col.appendChild(cards);

    // drop target
    col.addEventListener("dragover", (e) => {
      e.preventDefault();
      col.classList.add("drag-over");
    });
    col.addEventListener("dragleave", () => col.classList.remove("drag-over"));
    col.addEventListener("drop", async (e) => {
      e.preventDefault();
      col.classList.remove("drag-over");
      const leadId = e.dataTransfer.getData("text/plain");
      await moverLead(leadId, stage.status);
    });

    kanban.appendChild(col);
  });
}

function criarCard(lead) {
  const card = document.createElement("div");
  card.className = "lead-card";
  card.draggable = true;
  card.innerHTML = `
    <p class="lc-nome">${esc(lead.nome_barbearia)}</p>
    <p class="lc-detalhe">${esc(lead.bairro || [lead.cidade, lead.estado].filter(Boolean).join("/") || "—")}</p>
    ${lead.proximo_passo ? `<p class="lc-detalhe${leadParaHoje(lead) ? " atrasado" : ""}">${esc(lead.data_proximo_passo ? formatarData(lead.data_proximo_passo) + " · " : "")}${esc(lead.proximo_passo)}</p>` : ""}
  `;
  card.addEventListener("dragstart", (e) => {
    card.classList.add("dragging");
    e.dataTransfer.setData("text/plain", lead.id);
  });
  card.addEventListener("dragend", () => card.classList.remove("dragging"));
  card.addEventListener("click", () => abrirModalEdicao(lead));
  return card;
}

async function moverLead(leadId, novoStatus) {
  const lead = leadsCache.find((l) => String(l.id) === String(leadId));
  if (!lead || lead.status === novoStatus) return;

  // atualização otimista: já move na tela, depois confirma no banco
  lead.status = novoStatus;
  renderizarTudo();

  const { error } = await supabaseCentral
    .from("leads")
    .update({ status: novoStatus })
    .eq("id", leadId);
  if (error) {
    console.error(error);
    await carregarLeads(); // desfaz a mudança otimista se der erro
  }
}

// ---------- mensagens (roteiros) ----------
async function carregarMensagens() {
  const { data, error } = await supabaseCentral
    .from("mensagens_prospeccao")
    .select("*")
    .order("ordem", { ascending: true });

  if (error) {
    console.error(error);
    document.getElementById("mensagensLista").innerHTML =
      '<div class="loading">Erro ao carregar as mensagens.</div>';
    return;
  }
  mensagensCache = data || [];
  renderizarMensagens();
}

// mensagens que o n8n manda sozinho: aparecem na aba Mensagens (para ver e editar), mas não são enviadas à mão
const MENSAGENS_AUTOMATICAS = {
  pitch_resposta:
    "Enviada sozinha pelo n8n, 12 minutos depois que uma pessoa responde a saudação. A IA segue este modelo: troca [resposta ao cumprimento] por uma resposta ao que a pessoa disse e [tempo] pelo tempo que ela levou para responder. Se a resposta veio em menos de 15 minutos, a IA reescreve só o trecho do tempo.",
  apresentacao_2:
    "Enviada sozinha pelo n8n, 60 segundos depois da mensagem 1 do fluxo Apresentação. Sai exatamente como está aqui; [barbearia] vira o nome da barbearia.",
  black_friday_conta:
    "Não é para leads: é o follow-up para barbearias que já criaram conta. Mande pelo botão \"Black Friday\" da aba Onboarding, que abre o WhatsApp da barbearia com este texto ([barbearia] vira o nome da barbearia).",
};
function roteirosParaEnviar() {
  return mensagensCache.filter((m) => !MENSAGENS_AUTOMATICAS[m.automacao]);
}

// primeira mensagem de cada fluxo de abertura (Saudação e Apresentação): a safra reveza meio a meio
const AUTOMACOES_ABERTURA = ["pitch_tempo", "apresentacao"];
function roteirosAbertura() {
  const fluxos = roteirosParaEnviar().filter((m) => AUTOMACOES_ABERTURA.includes(m.automacao));
  return fluxos.length ? fluxos : roteirosParaEnviar().filter((m) => /primeiro contato/i.test(m.etapa));
}

function opcoesEtapa(selecionada) {
  return (
    '<option value="">Não muda</option>' +
    STAGES.filter((s) => !ETAPAS_ENCERRADAS.includes(s.status))
      .map(
        (s) =>
          `<option value="${s.status}"${s.status === selecionada ? " selected" : ""}>${esc(s.label)}</option>`,
      )
      .join("")
  );
}

function renderizarMensagens() {
  const wrap = document.getElementById("mensagensLista");
  if (!mensagensCache.length) {
    wrap.innerHTML = '<div class="loading">Nenhuma mensagem cadastrada.</div>';
    return;
  }

  wrap.innerHTML = mensagensCache
    .map(
      (m) => `
    <form class="msg-card" data-id="${m.id}">
      <div class="field-row">
        <div class="field">
          <label>Etapa</label>
          <input type="text" name="etapa" value="${esc(m.etapa)}" required>
        </div>
        <div class="field">
          <label>Quando usar</label>
          <input type="text" name="quando_usar" value="${esc(m.quando_usar || "")}">
        </div>
      </div>
      <div class="field">
        <label>Mensagem</label>
        <textarea name="texto" rows="${MENSAGENS_AUTOMATICAS[m.automacao] ? 9 : 4}" required>${esc(m.texto)}</textarea>
      </div>
      ${
        MENSAGENS_AUTOMATICAS[m.automacao]
          ? `<p class="hint msg-automatica">${esc(MENSAGENS_AUTOMATICAS[m.automacao])}</p>`
          : ""
      }
      <div class="field-row"${MENSAGENS_AUTOMATICAS[m.automacao] ? " hidden" : ""}>
        <div class="field">
          <label>Ao enviar, mover para</label>
          <select name="status_depois">${opcoesEtapa(m.status_depois)}</select>
        </div>
        <div class="field">
          <label>Próximo passo</label>
          <input type="text" name="proximo_passo" value="${esc(m.proximo_passo || "")}">
        </div>
        <div class="field field-dias">
          <label>Em quantos dias</label>
          <input type="number" name="dias_proximo_passo" min="0" value="${m.dias_proximo_passo ?? ""}">
        </div>
      </div>
      <div class="msg-card-footer">
        <span class="hint msg-salvo"></span>
        <button type="submit" class="btn">Salvar</button>
      </div>
    </form>`,
    )
    .join("");

  wrap.querySelectorAll(".msg-card").forEach((form) => {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const dias = fd.get("dias_proximo_passo");
      const payload = {
        etapa: fd.get("etapa").trim(),
        quando_usar: fd.get("quando_usar").trim() || null,
        texto: fd.get("texto").trim(),
        status_depois: fd.get("status_depois") || null,
        proximo_passo: fd.get("proximo_passo").trim() || null,
        dias_proximo_passo: dias === "" ? null : Number(dias),
        atualizado_em: new Date().toISOString(),
      };
      const aviso = form.querySelector(".msg-salvo");
      const { error } = await supabaseCentral
        .from("mensagens_prospeccao")
        .update(payload)
        .eq("id", form.dataset.id);
      if (error) {
        console.error(error);
        aviso.textContent = "Erro ao salvar.";
        return;
      }
      Object.assign(
        mensagensCache.find((m) => String(m.id) === form.dataset.id),
        payload,
      );
      aviso.textContent = "Salvo.";
      setTimeout(() => (aviso.textContent = ""), 2000);
    });
  });
}

// troca as variáveis do roteiro pelos dados do lead
function preencherMensagem(texto, lead) {
  let t = texto;
  // "Wellington (direção)" vira "Wellington"
  const contato = (lead.nome_contato || "").replace(/\s*\(.*?\)/g, "").trim();
  // sem nome do contato: "Oi, [nome]!" vira "Oi!"
  if (!contato) t = t.replace(/,?\s*\[nome\]/g, "");
  const bairro = (lead.bairro || "").split("/")[0].replace(/\s*\(.*?\)/g, "").trim();
  return t
    .replaceAll("[nome]", contato)
    .replaceAll("[barbearia]", lead.nome_barbearia || "sua barbearia")
    .replaceAll("[bairro]", bairro || "região")
    .replaceAll("[seu nome]", meuNome || "[seu nome]")
    .replaceAll("[Google/Instagram]", lead.instagram ? "Instagram" : "Google")
    // a safra recalcula a saudação na hora em que cada mensagem sai
    .replace(/\[sauda[çc][ãa]o\]/gi, saudacaoAgora());
}

// bom dia (5h às 11h59), boa tarde (12h às 17h59) ou boa noite, pelo horário de Brasília
function saudacaoAgora() {
  const hora = Number(
    new Intl.DateTimeFormat("pt-BR", { hour: "numeric", hourCycle: "h23", timeZone: "America/Sao_Paulo" }).format(new Date()),
  );
  if (hora >= 5 && hora < 12) return "Bom dia";
  if (hora >= 12 && hora < 18) return "Boa tarde";
  return "Boa noite";
}

// roteiro sugerido para a etapa do lead
function roteiroSugerido(lead) {
  if (lead.origem === "parceria") {
    // convite para quem ainda não foi contatado, follow-up para quem não respondeu,
    // proposta depois que a escola responde
    const etapa = { novo_lead: /convite/i, contato_feito: /follow-up/i, respondeu: /proposta/i }[lead.status];
    return etapa ? mensagensCache.find((m) => /^parceria/i.test(m.etapa) && etapa.test(m.etapa)) : null;
  }
  const primeiros = roteirosAbertura();
  if (lead.status === "novo_lead" && primeiros.length) {
    // reparte os fluxos de abertura entre os leads de forma estável (mesmo lead, mesma versão)
    const soma = [...String(lead.id)].reduce((acc, c) => acc + c.charCodeAt(0), 0);
    return primeiros[soma % primeiros.length];
  }
  if (lead.status === "contato_feito") {
    const dia = /dia 7/i.test(lead.proximo_passo || "") ? "dia 7" : "dia 3";
    return mensagensCache.find((m) => m.etapa.toLowerCase().includes(dia));
  }
  return null;
}

// ---------- histórico ----------
async function carregarHistorico(leadId) {
  const ul = document.getElementById("ldHistorico");
  ul.innerHTML = '<li class="loading">Carregando...</li>';
  const { data, error } = await supabaseCentral
    .from("lead_atividades")
    .select("*")
    .eq("lead_id", leadId)
    .order("criado_em", { ascending: false })
    .limit(50);

  if (error) {
    console.error(error);
    ul.innerHTML = '<li class="loading">Erro ao carregar o histórico.</li>';
    return;
  }
  if (!data.length) {
    ul.innerHTML = '<li class="loading">Nada registrado ainda.</li>';
    return;
  }
  ul.innerHTML = data
    .map((a) => {
      let texto;
      if (a.tipo === "status") {
        texto = `Etapa: ${esc(stageLabel(a.status_de))} → <strong>${esc(stageLabel(a.status_para))}</strong>`;
      } else if (a.tipo === "mensagem") {
        texto = `WhatsApp enviado: ${esc(a.descricao || "mensagem livre")}`;
      } else {
        texto = esc(a.descricao);
      }
      return `<li><span class="hist-data">${esc(formatarDataHora(a.criado_em))}</span><span>${texto}</span></li>`;
    })
    .join("");
}

// ---------- modal: novo / editar lead ----------
function initModal() {
  const overlay = document.getElementById("modalLead");
  const form = document.getElementById("formLead");
  const statusSelect = document.getElementById("ldStatus");
  const motivoField = document.getElementById("ldMotivoPerdaField");
  const excluirBtn = document.getElementById("ldExcluirBtn");
  const extras = [
    document.getElementById("ldEnvio"),
    document.getElementById("ldHistoricoSec"),
  ];
  const roteiroSelect = document.getElementById("ldRoteiro");
  const mensagemEl = document.getElementById("ldMensagem");
  const fonteInput = document.getElementById("ldFonte");
  const fonteLink = document.getElementById("ldFonteLink");
  let leadAtual = null;

  STAGES.forEach((s) => statusSelect.add(new Option(s.label, s.status)));

  document.getElementById("novoLeadBtn").addEventListener("click", () => {
    abrirModalNovo();
  });
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) fecharModal();
  });
  document
    .querySelectorAll("[data-close='modalLead']")
    .forEach((b) => b.addEventListener("click", fecharModal));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !overlay.classList.contains("hidden")) fecharModal();
  });

  statusSelect.addEventListener("change", () => {
    motivoField.classList.toggle("hidden", statusSelect.value !== "perdido");
  });

  function atualizarLinkFonte() {
    const url = fonteInput.value.trim();
    fonteLink.classList.toggle("hidden", !/^https?:\/\//.test(url));
    fonteLink.href = url || "#";
  }
  fonteInput.addEventListener("input", atualizarLinkFonte);

  function fecharModal() {
    overlay.classList.add("hidden");
    leadAtual = null;
  }

  function abrirModalNovo() {
    form.reset();
    leadAtual = null;
    document.getElementById("ldId").value = "";
    document.getElementById("modalLeadTitulo").textContent = "Novo Lead";
    document.getElementById("ldErro").classList.remove("show");
    document.getElementById("ldOrigem").value = "prospeccao";
    statusSelect.value = "novo_lead";
    motivoField.classList.add("hidden");
    excluirBtn.style.display = "none";
    extras.forEach((el) => el.classList.add("hidden"));
    atualizarLinkFonte();
    overlay.classList.remove("hidden");
    overlay.querySelector(".modal").scrollTop = 0;
  }

  window.abrirModalEdicao = function (lead) {
    form.reset();
    leadAtual = lead;
    document.getElementById("ldId").value = lead.id;
    document.getElementById("ldNome").value = lead.nome_barbearia || "";
    document.getElementById("ldBairro").value = lead.bairro || "";
    document.getElementById("ldCidade").value = lead.cidade || "";
    document.getElementById("ldEstado").value = lead.estado || "";
    document.getElementById("ldEndereco").value = lead.endereco || "";
    document.getElementById("ldTelefone").value = formatarTelefone(lead.telefone);
    document.getElementById("ldTipoTel").value = lead.tipo_telefone || "Celular";
    document.getElementById("ldTelefone2").value = formatarTelefone(lead.telefone_2);
    document.getElementById("ldInstagram").value = lead.instagram || "";
    document.getElementById("ldContato").value = lead.nome_contato || "";
    document.getElementById("ldOrigem").value = lead.origem || "outro";
    document.getElementById("ldLista").value = lead.lista || "";
    statusSelect.value = lead.status || "novo_lead";
    document.getElementById("ldDataProximo").value = lead.data_proximo_passo || "";
    document.getElementById("ldProximo").value = lead.proximo_passo || "";
    document.getElementById("ldNotas").value = lead.notas || "";
    document.getElementById("ldMotivoPerda").value = lead.motivo_perda || "";
    fonteInput.value = lead.fonte_url || "";
    atualizarLinkFonte();
    motivoField.classList.toggle("hidden", lead.status !== "perdido");
    document.getElementById("modalLeadTitulo").textContent = lead.nome_barbearia;
    document.getElementById("ldErro").classList.remove("show");
    excluirBtn.style.display = "inline-flex";

    // roteiros
    roteiroSelect.innerHTML = '<option value="">Mensagem livre</option>';
    roteirosParaEnviar().forEach((m) => roteiroSelect.add(new Option(m.etapa, m.id)));
    const sugerido = roteiroSugerido(lead);
    roteiroSelect.value = sugerido ? String(sugerido.id) : "";
    mensagemEl.value = sugerido ? preencherMensagem(sugerido.texto, lead) : "";
    atualizarHintEnvio();

    extras.forEach((el) => el.classList.remove("hidden"));
    overlay.classList.remove("hidden");
    overlay.querySelector(".modal").scrollTop = 0;
    carregarHistorico(lead.id);
  };

  function roteiroSelecionado() {
    return mensagensCache.find((m) => String(m.id) === roteiroSelect.value) || null;
  }

  // o que muda no lead quando a mensagem é enviada
  function efeitosDoEnvio(lead, roteiro) {
    const mudancas = { ultimo_contato: new Date().toISOString() };
    if (
      roteiro?.status_depois &&
      stageIndex(roteiro.status_depois) > stageIndex(lead.status)
    ) {
      mudancas.status = roteiro.status_depois;
    }
    if (roteiro?.dias_proximo_passo != null) {
      mudancas.proximo_passo = roteiro.proximo_passo;
      mudancas.data_proximo_passo = hojeISO(roteiro.dias_proximo_passo);
    } else if (roteiro?.proximo_passo) {
      // sem prazo (ex.: primeiro contato → "Aguardando resposta"): sem data de follow-up
      mudancas.proximo_passo = roteiro.proximo_passo;
      mudancas.data_proximo_passo = null;
    }
    return mudancas;
  }

  function atualizarHintEnvio() {
    const hint = document.getElementById("ldEnvioHint");
    if (!leadAtual) return;
    const m = efeitosDoEnvio(leadAtual, roteiroSelecionado());
    const partes = [];
    if (m.status) partes.push(`o lead vai para <strong>${esc(stageLabel(m.status))}</strong>`);
    if (m.proximo_passo)
      partes.push(
        `o próximo passo fica "${esc(m.proximo_passo)}"` +
          (m.data_proximo_passo ? ` em ${esc(formatarData(m.data_proximo_passo))}` : ""),
      );
    hint.innerHTML = partes.length
      ? `Ao abrir o WhatsApp, ${partes.join(" e ")}.`
      : "Ao abrir o WhatsApp, o envio fica registrado no histórico.";
    document.getElementById("ldWhatsBtn").disabled = !leadAtual.telefone;
  }

  roteiroSelect.addEventListener("change", () => {
    const r = roteiroSelecionado();
    if (r && leadAtual) mensagemEl.value = preencherMensagem(r.texto, leadAtual);
    atualizarHintEnvio();
  });

  document.getElementById("ldCopiarBtn").addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    try {
      await navigator.clipboard.writeText(mensagemEl.value);
      btn.textContent = "Copiado!";
    } catch {
      mensagemEl.select();
      btn.textContent = "Selecionado";
    }
    setTimeout(() => (btn.textContent = "Copiar"), 1500);
  });

  document.getElementById("ldWhatsBtn").addEventListener("click", async () => {
    const lead = leadAtual;
    if (!lead?.telefone) return;
    const texto = mensagemEl.value.trim();
    // abre antes de qualquer await, senão o navegador bloqueia o pop-up
    window.open(
      `https://wa.me/${lead.telefone}${texto ? "?text=" + encodeURIComponent(texto) : ""}`,
      "_blank",
      "noopener",
    );

    const roteiro = roteiroSelecionado();
    const mudancas = efeitosDoEnvio(lead, roteiro);
    const { error } = await supabaseCentral
      .from("leads")
      .update(mudancas)
      .eq("id", lead.id);
    if (error) {
      console.error(error);
      alert("O WhatsApp abriu, mas não deu pra registrar o envio no lead.");
      return;
    }
    await supabaseCentral.from("lead_atividades").insert({
      lead_id: lead.id,
      tipo: "mensagem",
      descricao: roteiro ? roteiro.etapa : null,
    });

    Object.assign(lead, mudancas);
    if (mudancas.status) {
      statusSelect.value = mudancas.status;
      motivoField.classList.toggle("hidden", mudancas.status !== "perdido");
    }
    if (mudancas.proximo_passo) {
      document.getElementById("ldProximo").value = mudancas.proximo_passo;
      document.getElementById("ldDataProximo").value = mudancas.data_proximo_passo;
    }
    atualizarHintEnvio();
    renderizarTudo();
    carregarHistorico(lead.id);
  });

  document.getElementById("ldNotaBtn").addEventListener("click", async () => {
    const input = document.getElementById("ldNovaNota");
    const texto = input.value.trim();
    if (!texto || !leadAtual) return;
    const { error } = await supabaseCentral
      .from("lead_atividades")
      .insert({ lead_id: leadAtual.id, tipo: "nota", descricao: texto });
    if (error) {
      console.error(error);
      alert("Erro ao registrar a nota.");
      return;
    }
    input.value = "";
    carregarHistorico(leadAtual.id);
  });
  document.getElementById("ldNovaNota").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      document.getElementById("ldNotaBtn").click();
    }
  });

  excluirBtn.addEventListener("click", async () => {
    const id = document.getElementById("ldId").value;
    if (!id) return;
    if (!confirm("Excluir este lead? Essa ação não pode ser desfeita.")) return;
    const { error } = await supabaseCentral.from("leads").delete().eq("id", id);
    if (error) {
      alert("Erro ao excluir.");
      return;
    }
    fecharModal();
    await carregarLeads();
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const erroEl = document.getElementById("ldErro");
    erroEl.classList.remove("show");

    const id = document.getElementById("ldId").value;
    const valor = (campo) => document.getElementById(campo).value.trim() || null;
    const payload = {
      nome_barbearia: document.getElementById("ldNome").value.trim(),
      bairro: valor("ldBairro"),
      cidade: valor("ldCidade"),
      estado: valor("ldEstado")?.toUpperCase() || null,
      endereco: valor("ldEndereco"),
      telefone: normalizarTelefone(valor("ldTelefone")),
      tipo_telefone: document.getElementById("ldTipoTel").value,
      telefone_2: normalizarTelefone(valor("ldTelefone2")),
      instagram: valor("ldInstagram"),
      nome_contato: valor("ldContato"),
      origem: document.getElementById("ldOrigem").value,
      lista: valor("ldLista"),
      status: statusSelect.value,
      proximo_passo: valor("ldProximo"),
      data_proximo_passo: valor("ldDataProximo"),
      notas: valor("ldNotas"),
      fonte_url: valor("ldFonte"),
      motivo_perda:
        statusSelect.value === "perdido" ? valor("ldMotivoPerda") : null,
    };

    if (!payload.nome_barbearia) {
      erroEl.textContent = "Informe o nome da barbearia.";
      erroEl.classList.add("show");
      return;
    }

    const salvarBtn = document.getElementById("ldSalvarBtn");
    salvarBtn.disabled = true;
    salvarBtn.textContent = "Salvando...";

    try {
      const { error } = id
        ? await supabaseCentral.from("leads").update(payload).eq("id", id)
        : await supabaseCentral.from("leads").insert(payload);
      if (error) throw error;
      fecharModal();
      await carregarLeads();
    } catch (err) {
      console.error(err);
      // a regra do banco diz qual lead já tem esse telefone (ou esse nome na mesma cidade)
      erroEl.textContent =
        err.code === "23505"
          ? /^Lead duplicado/.test(err.message || "")
            ? err.message
            : "Já existe um lead com esse telefone."
          : "Erro ao salvar o lead.";
      erroEl.classList.add("show");
    } finally {
      salvarBtn.disabled = false;
      salvarBtn.textContent = "Salvar";
    }
  });
}

// ---------- respostas da prospecção (lidas pela IA no n8n) ----------
// O n8n ("Barbozap - Respostas da prospecção (IA)") grava cada resposta em prospeccao_respostas
// com a classificação e a sugestão. Aqui o Thor revisa, edita e envia, ou marca como tratada.
const RESPONDER_URL = "https://n8n.srv2088418.hstgr.cloud/webhook/prospeccao-responder";
const CATEGORIAS_RESPOSTA = {
  interesse: "Tem interesse",
  chamar_depois: "Pediu para chamar depois",
  passou_contato: "Passou outro contato",
  ja_usa_sistema: "Já usa sistema",
  agora_nao: "Agora não",
  sem_interesse: "Sem interesse",
  nao_entendeu: "Não entendeu",
  numero_errado: "Número errado",
  audio_ou_midia: "Áudio ou mídia",
  resposta_automatica: "Resposta automática",
  outro: "Outro",
};
const ORDEM_PRIORIDADE = { alta: 0, media: 1, baixa: 2 };
// motivo sugerido ao dar o lead como perdido a partir da resposta dele
const MOTIVO_PERDA_RESPOSTA = {
  sem_interesse: "Sem interesse",
  ja_usa_sistema: "Já usa outro sistema",
  agora_nao: "Agora não é o momento",
  numero_errado: "Número errado",
};
let respostasCache = [];

// respostas que ficaram fora da aba porque o pitch automático da Saudação vai responder
let respostasNoPitch = 0;

async function carregarRespostas() {
  const lista = document.getElementById("respostasLista");
  const { data, error } = await supabaseCentral
    .from("prospeccao_respostas")
    .select("*")
    .eq("status", "nova")
    .not("classificada_em", "is", null)
    .order("recebida_em", { ascending: false })
    .limit(60);
  if (error) {
    console.error(error);
    document.getElementById("respostasInfo").textContent = "Erro ao carregar as respostas.";
    return;
  }
  // fluxo da Saudação: quem responde o cumprimento recebe o pitch automático, então a resposta não
  // entra aqui enquanto o pitch não sai. Se o pitch for cancelado ou der erro, ela volta a aparecer.
  // Fluxo encerrado por robô/IA de atendimento também fica de fora.
  const { data: fluxos } = await supabaseCentral
    .from("prospeccao_pitch")
    .select("lead_id, fluxo, status")
    .in("status", ["aguardando", "agendado", "enviando", "encerrado_ia"]);
  const foraDaAba = new Set(
    (fluxos || [])
      .filter((f) => f.status === "encerrado_ia" || f.fluxo === "saudacao")
      .map((f) => String(f.lead_id)),
  );
  respostasNoPitch = (data || []).filter((r) => r.lead_id && foraDaAba.has(String(r.lead_id))).length;
  respostasCache = (data || []).filter((r) => !(r.lead_id && foraDaAba.has(String(r.lead_id)))).sort(
    (a, b) =>
      (ORDEM_PRIORIDADE[a.prioridade] ?? 3) - (ORDEM_PRIORIDADE[b.prioridade] ?? 3) ||
      new Date(b.recebida_em) - new Date(a.recebida_em),
  );
  atualizarContadorRespostas();
  renderizarRespostas(lista);
  renderizarFollowup();

  const seteDias = new Date(Date.now() - 7 * 864e5).toISOString();
  const { count } = await supabaseCentral
    .from("prospeccao_respostas")
    .select("id", { count: "exact", head: true })
    .eq("status", "ignorada")
    .eq("humano", false)
    .gte("recebida_em", seteDias);
  document.getElementById("respostasAutomaticas").textContent = count
    ? `A IA deixou de fora ${count} ${count === 1 ? "resposta automática" : "respostas automáticas"} nos últimos 7 dias (menus, links de agendamento, "responderemos em breve").`
    : "";
}

function atualizarContadorRespostas() {
  atualizarContadorAba();
  document.getElementById("respostasInfo").textContent = respostasCache.length
    ? `${respostasCache.length} ${respostasCache.length === 1 ? "conversa esperando" : "conversas esperando"} resposta. A IA leu cada uma e sugeriu o que mandar: revise, ajuste se quiser e envie.`
    : "Nenhuma resposta esperando por você. Quando um lead responder no WhatsApp da prospecção, ela aparece aqui em até 2 minutos.";
  if (respostasNoPitch)
    document.getElementById("respostasInfo").textContent += ` ${respostasNoPitch} ${
      respostasNoPitch === 1 ? "resposta do fluxo Saudação está" : "respostas do fluxo Saudação estão"
    } com o pitch automático (sai 12 minutos depois da resposta) e não ${respostasNoPitch === 1 ? "aparece" : "aparecem"} aqui.`;
}

function renderizarRespostas(lista) {
  lista.innerHTML = respostasCache
    .map((r) => {
      const lead = leadsCache.find((l) => String(l.id) === String(r.lead_id));
      const nome = lead ? lead.nome_barbearia : r.nome_whatsapp || formatarTelefone(r.telefone);
      const sub = [
        lead ? null : "fora do CRM",
        formatarTelefone(r.telefone),
        lead ? stageLabel(lead.status) : null,
        formatarDataHora(r.recebida_em),
      ].filter(Boolean);
      return `
      <div class="resp-card" data-id="${esc(r.id)}" data-prioridade="${esc(r.prioridade || "")}">
        <div class="resp-head">
          <div>
            <span class="lt-nome">${esc(nome)}</span>
            <span class="lt-sub">${esc(sub.join(" · "))}</span>
          </div>
          <div class="resp-tags">
            ${r.prioridade === "alta" ? '<span class="resp-tag resp-quente">🔥 Quente</span>' : ""}
            <span class="resp-tag">${esc(CATEGORIAS_RESPOSTA[r.categoria] || r.categoria || "")}</span>
          </div>
        </div>
        <p class="resp-resumo">${esc(r.resumo || "")}</p>
        <details class="resp-conversa">
          <summary>Ver a conversa</summary>
          <pre>${esc(r.conversa || r.texto || "")}</pre>
        </details>
        <label class="resp-label" for="resp-texto-${esc(r.id)}">Resposta sugerida</label>
        <textarea class="resp-texto" id="resp-texto-${esc(r.id)}" rows="5">${esc(r.sugestao_resposta || "")}</textarea>
        <p class="modal-error resp-erro"></p>
        <div class="resp-acoes">
          <button type="button" class="btn btn-primary resp-enviar">Enviar pelo WhatsApp</button>
          <button type="button" class="btn resp-feito" title="Você já respondeu direto no celular">Já respondi</button>
          <button type="button" class="btn resp-ignorar">Ignorar</button>
          ${lead && !ETAPAS_ENCERRADAS.includes(lead.status) ? '<button type="button" class="btn resp-perdido">Dar como perdido</button>' : ""}
          ${lead ? '<button type="button" class="btn resp-lead">Abrir lead</button>' : ""}
        </div>
        ${
          lead
            ? `<div class="fu-perda hidden">
          <label class="resp-label" for="resp-motivo-${esc(r.id)}">Motivo da perda</label>
          <input type="text" class="fu-motivo" id="resp-motivo-${esc(r.id)}" value="${esc(MOTIVO_PERDA_RESPOSTA[r.categoria] || "")}" placeholder="Ex.: sem interesse, já usa outro sistema">
          <div class="resp-acoes">
            <button type="button" class="btn btn-primary resp-perda-ok">Confirmar perda</button>
            <button type="button" class="btn resp-perda-cancelar">Cancelar</button>
          </div>
        </div>`
            : ""
        }
      </div>`;
    })
    .join("");

  lista.querySelectorAll(".resp-card").forEach((card) => {
    const r = respostasCache.find((x) => String(x.id) === card.dataset.id);
    card.querySelector(".resp-enviar").addEventListener("click", () => enviarResposta(card, r));
    card.querySelector(".resp-feito").addEventListener("click", () => tratarResposta(card, r, "respondida"));
    card.querySelector(".resp-ignorar").addEventListener("click", () => tratarResposta(card, r, "ignorada"));
    const perdido = card.querySelector(".resp-perdido");
    if (perdido) {
      const perda = card.querySelector(".fu-perda");
      perdido.addEventListener("click", () => {
        perda.classList.remove("hidden");
        card.querySelector(".fu-motivo").focus();
      });
      card.querySelector(".resp-perda-cancelar").addEventListener("click", () => perda.classList.add("hidden"));
      card.querySelector(".resp-perda-ok").addEventListener("click", () =>
        darRespostaPerdida(card, r, card.querySelector(".fu-motivo").value.trim()),
      );
    }
    const abrir = card.querySelector(".resp-lead");
    if (abrir)
      abrir.addEventListener("click", () =>
        window.abrirModalEdicao(leadsCache.find((l) => String(l.id) === String(r.lead_id))),
      );
  });
}

function mostrarErroResposta(card, msg) {
  const el = card.querySelector(".resp-erro");
  el.textContent = msg || "";
  el.classList.toggle("show", Boolean(msg));
}

function tirarResposta(card, r) {
  respostasCache = respostasCache.filter((x) => x.id !== r.id);
  card.remove();
  atualizarContadorRespostas();
  renderizarFollowup();
}

async function enviarResposta(card, r) {
  const texto = card.querySelector(".resp-texto").value.trim();
  if (!texto) return mostrarErroResposta(card, "Escreva a mensagem antes de enviar.");
  const botoes = card.querySelectorAll("button");
  botoes.forEach((b) => (b.disabled = true));
  mostrarErroResposta(card, "");
  try {
    const {
      data: { session },
    } = await supabaseCentral.auth.getSession();
    const resp = await fetch(RESPONDER_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session?.access_token || ""}`,
      },
      body: JSON.stringify({ resposta_id: r.id, texto }),
    });
    const dados = await resp.json().catch(() => ({}));
    if (!resp.ok || dados.erro) throw new Error(dados.erro || "Não foi possível enviar agora.");
    tirarResposta(card, r);
    carregarLeads().catch(console.error);
  } catch (err) {
    console.error(err);
    mostrarErroResposta(card, err.message);
    botoes.forEach((b) => (b.disabled = false));
  }
}

// o lead respondeu que não quer: dá como perdido e tira a conversa da lista
async function darRespostaPerdida(card, r, motivo) {
  const botoes = card.querySelectorAll("button");
  botoes.forEach((b) => (b.disabled = true));
  const mudancas = {
    status: "perdido",
    motivo_perda: motivo || "Sem interesse",
    proximo_passo: null,
    data_proximo_passo: null,
  };
  const { error } = await supabaseCentral.from("leads").update(mudancas).eq("id", r.lead_id);
  if (error) {
    console.error(error);
    botoes.forEach((b) => (b.disabled = false));
    return mostrarErroResposta(card, "Não foi possível salvar. Tente de novo.");
  }
  const lead = leadsCache.find((l) => String(l.id) === String(r.lead_id));
  if (lead) Object.assign(lead, mudancas);
  renderizarLista();
  renderizarKanban();
  await tratarResposta(card, r, "ignorada");
}

async function tratarResposta(card, r, status) {
  // marca a conversa inteira (mensagens seguidas do mesmo número)
  const { error } = await supabaseCentral
    .from("prospeccao_respostas")
    .update({ status, tratada_em: new Date().toISOString() })
    .eq("telefone", r.telefone)
    .in("status", ["nova", "agrupada"]);
  if (error) {
    console.error(error);
    return mostrarErroResposta(card, "Não foi possível salvar. Tente de novo.");
  }
  tirarResposta(card, r);
}

// ---------- follow-up ----------
// Leads com o próximo passo vencendo: a mensagem já vem do roteiro certo para a etapa.
// O Thor revisa e envia pelo WhatsApp da prospecção (mesmo webhook da aba Respostas,
// com lead_id), ou dá o lead como perdido. Depois do envio o próximo passo é reagendado.
const FOLLOWUP_DIAS_ADIANTE = 7;
const filtroFollowup = { lista: "" };

// Só quem já respondeu recebe follow-up: quem não respondeu ao primeiro contato não volta a
// ser chamado (o número da prospecção caiu como spam com os follow-ups automáticos).
const ETAPAS_SEM_FOLLOWUP = ["novo_lead", "contato_feito"];

function precisaFollowup(l) {
  return (
    !ETAPAS_SEM_FOLLOWUP.includes(l.status) &&
    !respostasCache.some((r) => String(r.lead_id) === String(l.id)) &&
    !!l.data_proximo_passo &&
    !!l.telefone &&
    !ETAPAS_ENCERRADAS.includes(l.status) &&
    l.proximo_passo !== NA_FILA
  );
}

// "Sem resposta: marcar como Perdido": os follow-ups já foram e ninguém respondeu
function followupEsgotado(l) {
  return /perdido/i.test(l.proximo_passo || "");
}

function roteiroFollowup(l) {
  if (followupEsgotado(l)) return null;
  if (l.status === "contato_feito") {
    const r = roteiroSugerido(l);
    if (r) return r;
  }
  return mensagensCache.find((m) => /cobrar retorno/i.test(m.etapa)) || null;
}

function proximoDepoisDoFollowup(roteiro) {
  if (roteiro && roteiro.dias_proximo_passo != null && roteiro.proximo_passo) {
    return { proximo_passo: roteiro.proximo_passo, data: hojeISO(roteiro.dias_proximo_passo) };
  }
  return { proximo_passo: "Cobrar retorno de novo", data: hojeISO(4) };
}

function diasDeAtraso(l) {
  const hoje = new Date(hojeISO() + "T12:00:00");
  const data = new Date(l.data_proximo_passo + "T12:00:00");
  return Math.round((hoje - data) / 864e5);
}

function followupsDeHoje() {
  const hoje = hojeISO();
  return leadsCache.filter((l) => precisaFollowup(l) && l.data_proximo_passo <= hoje);
}

function atualizarContadorFollowup() {
  atualizarContadorAba();
}

// o número na aba Respostas soma as respostas esperando e os follow-ups vencidos
function atualizarContadorAba() {
  const n = respostasCache.length + followupsDeHoje().length;
  // o mesmo número aparece na aba Respostas e no menu Operacional (para ver de dentro dos Relatórios)
  ["respostasQtd", "operacionalQtd"].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = n;
    el.classList.toggle("hidden", !n);
  });
}

function initFollowup() {
  document.getElementById("followupTodos").addEventListener("click", enviarTodosFollowups);
  const sel = document.getElementById("followupLista");
  sel.addEventListener("change", () => {
    filtroFollowup.lista = sel.value;
    renderizarFollowup();
  });
}

function cardFollowup(l) {
  const atraso = diasDeAtraso(l);
  const quando =
    atraso > 0
      ? `Atrasado ${atraso} ${atraso === 1 ? "dia" : "dias"} (${formatarData(l.data_proximo_passo)})`
      : atraso === 0
        ? "Hoje"
        : formatarData(l.data_proximo_passo);
  const esgotado = followupEsgotado(l);
  const roteiro = roteiroFollowup(l);
  const opcoes =
    '<option value="">Escrever do zero</option>' +
    roteirosParaEnviar()
      .map(
        (m) =>
          `<option value="${m.id}"${roteiro && m.id === roteiro.id ? " selected" : ""}>${esc(m.etapa)}</option>`,
      )
      .join("");
  const contato = [l.nome_contato, formatarTelefone(l.telefone)].filter(Boolean).join(" · ");
  const sub = [stageLabel(l.status), [l.bairro, l.cidade].filter(Boolean).join(", "), l.lista].filter(Boolean);
  const motivo = l.status === "contato_feito" ? "Sem resposta aos follow-ups" : "Parou de responder";
  return `
    <div class="resp-card fu-card" data-id="${esc(l.id)}" data-atrasado="${atraso > 0 ? "1" : ""}">
      <div class="resp-head">
        <div>
          <span class="lt-nome">${esc(l.nome_barbearia)}</span>
          <span class="lt-sub">${esc(sub.join(" · "))}</span>
        </div>
        <div class="resp-tags">
          <span class="resp-tag fu-quando${atraso > 0 ? " fu-atrasado" : ""}">${esc(quando)}</span>
        </div>
      </div>
      <p class="resp-resumo"><strong>Contato:</strong> ${esc(contato || "—")}<br><strong>Próximo passo:</strong> ${esc(l.proximo_passo || "—")}</p>
      ${esgotado ? '<p class="fu-aviso">Os follow-ups já foram enviados e ninguém respondeu. A sugestão é dar como perdido, mas dá para mandar mais uma mensagem se quiser.</p>' : ""}
      <label class="resp-label" for="fu-roteiro-${esc(l.id)}">Mensagem</label>
      <select class="fu-roteiro" id="fu-roteiro-${esc(l.id)}">${opcoes}</select>
      <textarea class="resp-texto fu-texto" rows="6" aria-label="Texto do follow-up">${esc(roteiro ? preencherMensagem(roteiro.texto, l) : "")}</textarea>
      <p class="fu-hint"></p>
      <p class="modal-error resp-erro"></p>
      <div class="resp-acoes">
        <button type="button" class="btn${esgotado ? "" : " btn-primary"} fu-enviar">Enviar pelo WhatsApp</button>
        <button type="button" class="btn${esgotado ? " btn-primary" : ""} fu-perdido">Dar como perdido</button>
        <button type="button" class="btn fu-lead">Abrir lead</button>
      </div>
      <div class="fu-perda hidden">
        <label class="resp-label" for="fu-motivo-${esc(l.id)}">Motivo da perda</label>
        <input type="text" class="fu-motivo" id="fu-motivo-${esc(l.id)}" value="${esc(motivo)}">
        <div class="resp-acoes">
          <button type="button" class="btn btn-primary fu-perda-ok">Confirmar perda</button>
          <button type="button" class="btn fu-perda-cancelar">Cancelar</button>
        </div>
      </div>
    </div>`;
}

function renderizarFollowup() {
  const hoje = hojeISO();
  const limite = hojeISO(FOLLOWUP_DIAS_ADIANTE);
  const todos = leadsCache.filter(precisaFollowup);

  // listas que têm follow-up, para o filtro
  const sel = document.getElementById("followupLista");
  const listas = [...new Set(todos.map((l) => l.lista).filter(Boolean))].sort();
  if (filtroFollowup.lista && !listas.includes(filtroFollowup.lista)) filtroFollowup.lista = "";
  sel.innerHTML =
    '<option value="">Todas as listas</option>' +
    listas.map((x) => `<option${x === filtroFollowup.lista ? " selected" : ""}>${esc(x)}</option>`).join("");

  const base = todos.filter((l) => !filtroFollowup.lista || l.lista === filtroFollowup.lista);
  const ordem = (a, b) =>
    a.data_proximo_passo.localeCompare(b.data_proximo_passo) ||
    String(a.nome_barbearia).localeCompare(String(b.nome_barbearia));
  const vencidos = base.filter((l) => l.data_proximo_passo <= hoje).sort(ordem);
  const proximos = base
    .filter((l) => l.data_proximo_passo > hoje && l.data_proximo_passo <= limite)
    .sort(ordem);

  const atrasados = vencidos.filter((l) => l.data_proximo_passo < hoje).length;
  document.getElementById("followupInfo").textContent = vencidos.length
    ? `${vencidos.length} ${vencidos.length === 1 ? "follow-up para hoje" : "follow-ups para hoje"}` +
      (atrasados ? ` (${atrasados} ${atrasados === 1 ? "atrasado" : "atrasados"})` : "") +
      ". A mensagem já vem do roteiro da etapa: revise, envie ou dê como perdido."
    : "Nenhum follow-up para hoje. 🎉";

  const hojeEl = document.getElementById("followupLista_hoje");
  hojeEl.innerHTML = vencidos.map(cardFollowup).join("");
  atualizarBotaoTodos(vencidos.length);
  const proxEl = document.getElementById("followupLista_proximos");
  proxEl.innerHTML = proximos.map(cardFollowup).join("");
  document.getElementById("followupProximosTitulo").textContent = proximos.length
    ? `Próximos ${FOLLOWUP_DIAS_ADIANTE} dias (${proximos.length})`
    : `Nada agendado para os próximos ${FOLLOWUP_DIAS_ADIANTE} dias`;
  document.getElementById("followupProximosBox").classList.toggle("vazio", !proximos.length);

  document.querySelectorAll("#followupBox .fu-card").forEach((card) => {
    const l = leadsCache.find((x) => String(x.id) === card.dataset.id);
    const sel = card.querySelector(".fu-roteiro");
    const hint = () => {
      const r = mensagensCache.find((m) => String(m.id) === sel.value) || null;
      const p = proximoDepoisDoFollowup(r);
      card.querySelector(".fu-hint").textContent =
        `Depois de enviar, o próximo passo fica "${p.proximo_passo}" em ${formatarData(p.data)}.`;
    };
    sel.addEventListener("change", () => {
      const r = mensagensCache.find((m) => String(m.id) === sel.value);
      card.querySelector(".fu-texto").value = r ? preencherMensagem(r.texto, l) : "";
      hint();
    });
    hint();
    card.querySelector(".fu-enviar").addEventListener("click", () => enviarFollowup(card, l));
    card.querySelector(".fu-lead").addEventListener("click", () => window.abrirModalEdicao(l));
    const perda = card.querySelector(".fu-perda");
    card.querySelector(".fu-perdido").addEventListener("click", () => {
      perda.classList.remove("hidden");
      card.querySelector(".fu-motivo").focus();
    });
    card.querySelector(".fu-perda-cancelar").addEventListener("click", () => perda.classList.add("hidden"));
    card.querySelector(".fu-perda-ok").addEventListener("click", () =>
      darFollowupPerdido(card, l, card.querySelector(".fu-motivo").value.trim()),
    );
  });
  atualizarContadorFollowup();
}

function tirarCardFollowup(card) {
  card.remove();
  renderizarLista();
  renderizarKanban();
  atualizarContadorFollowup();
  const n = document.querySelectorAll("#followupLista_hoje .fu-card").length;
  atualizarBotaoTodos(n);
  if (!n) document.getElementById("followupInfo").textContent = "Nenhum follow-up para hoje. 🎉";
}

async function enviarFollowup(card, l) {
  const texto = card.querySelector(".fu-texto").value.trim();
  if (!texto) return mostrarErroResposta(card, "Escreva a mensagem antes de enviar.");
  const roteiro = mensagensCache.find((m) => String(m.id) === card.querySelector(".fu-roteiro").value) || null;
  const prox = proximoDepoisDoFollowup(roteiro);
  const botoes = card.querySelectorAll("button");
  botoes.forEach((b) => (b.disabled = true));
  mostrarErroResposta(card, "");
  try {
    const {
      data: { session },
    } = await supabaseCentral.auth.getSession();
    const resp = await fetch(RESPONDER_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session?.access_token || ""}`,
      },
      body: JSON.stringify({
        lead_id: l.id,
        texto,
        proximo_passo: prox.proximo_passo,
        data_proximo_passo: prox.data,
      }),
    });
    const dados = await resp.json().catch(() => ({}));
    if (!resp.ok || dados.erro) throw new Error(dados.erro || "Não foi possível enviar agora.");
    Object.assign(l, {
      proximo_passo: prox.proximo_passo,
      data_proximo_passo: prox.data,
      ultimo_contato: new Date().toISOString(),
    });
    tirarCardFollowup(card);
    return true;
  } catch (err) {
    console.error(err);
    mostrarErroResposta(card, err.message);
    botoes.forEach((b) => (b.disabled = false));
    return false;
  }
}

function atualizarBotaoTodos(n) {
  const btn = document.getElementById("followupTodos");
  if (!btn || btn.dataset.enviando) return;
  btn.disabled = !n;
  btn.textContent = n ? `Enviar todos (${n})` : "Enviar todos";
}

function avisoFollowup(msg) {
  const el = document.getElementById("followupAviso");
  el.textContent = msg || "";
  el.classList.toggle("hidden", !msg);
}

// Envia de uma vez os follow-ups de hoje que estão na tela (respeita o filtro de lista).
// Quem nunca respondeu (Contatado) vai como safra: o n8n manda um a cada 3 a 7 minutos e
// reagenda o próximo passo pelo roteiro. Quem já respondeu sai na hora, um por um, pelo
// mesmo envio do botão do card. Card sem mensagem (os de "dar como perdido") fica de fora.
async function enviarTodosFollowups() {
  const btn = document.getElementById("followupTodos");
  const itens = [...document.querySelectorAll("#followupLista_hoje .fu-card")].map((card) => ({
    card,
    lead: leadsCache.find((x) => String(x.id) === card.dataset.id),
    texto: card.querySelector(".fu-texto").value.trim(),
    roteiro_id: Number(card.querySelector(".fu-roteiro").value) || null,
  }));
  const comTexto = itens.filter((i) => i.lead && i.texto);
  const pulados = itens.length - comTexto.length;
  const naSafra = comTexto.filter((i) => i.lead.status === "contato_feito");
  const diretos = comTexto.filter((i) => i.lead.status !== "contato_feito");
  if (!comTexto.length) {
    avisoFollowup("Nenhum follow-up com mensagem para enviar. Os que sobraram são para dar como perdido.");
    return;
  }

  const { data: rodando } = await supabaseCentral
    .from("safras_prospeccao")
    .select("id")
    .in("status", ["enviando", "na_fila"])
    .limit(1);
  const minutos = Math.max(1, Math.round(naSafra.length * 5));
  const linhas = [`Enviar ${comTexto.length} ${comTexto.length === 1 ? "follow-up" : "follow-ups"}?`, ""];
  if (naSafra.length)
    linhas.push(
      naSafra.length === 1
        ? "• 1 vai como safra (sai em alguns minutos)."
        : `• ${naSafra.length} vão como safra, um a cada 3 a 7 minutos (uns ${minutos} min no total).`,
    );
  if (diretos.length)
    linhas.push(
      diretos.length === 1
        ? "• 1 de quem já respondeu sai agora."
        : `• ${diretos.length} de quem já respondeu saem agora, um por um.`,
    );
  if (pulados)
    linhas.push(
      pulados === 1
        ? "• 1 sem mensagem fica de fora (é para dar como perdido)."
        : `• ${pulados} sem mensagem ficam de fora (são para dar como perdido).`,
    );
  if (rodando && rodando.length)
    linhas.push(
      "",
      "Já tem uma safra enviando: esta entra na fila e começa sozinha quando a outra terminar.",
    );
  if (!window.confirm(linhas.join("\n"))) return;

  btn.dataset.enviando = "1";
  btn.disabled = true;
  btn.textContent = "Enviando...";
  avisoFollowup("");
  const resumo = [];
  try {
    const { estado } = await chamarWhatsapp("status");
    if (estado !== "open") {
      throw new Error("O WhatsApp da prospecção não está conectado. Conecte na aba WhatsApp e tente de novo.");
    }

    if (naSafra.length) {
      const {
        data: { session },
      } = await supabaseCentral.auth.getSession();
      const resp = await fetch(SAFRA_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session?.access_token || ""}`,
        },
        body: JSON.stringify({
          itens: naSafra.map((i) => ({ lead_id: i.lead.id, roteiro_id: i.roteiro_id, texto: i.texto })),
        }),
      });
      const dados = await resp.json().catch(() => ({}));
      if (!resp.ok || dados.erro) throw new Error(dados.erro || "Não foi possível iniciar a safra agora.");
      const ignorados = new Set((dados.ignorados || []).map((x) => String(x.lead_id || x.nome)));
      naSafra.forEach((i) => {
        if (ignorados.has(String(i.lead.id)) || ignorados.has(String(i.lead.nome_barbearia))) return;
        i.lead.proximo_passo = NA_FILA;
        i.card.remove();
      });
      resumo.push(
        `Safra #${dados.safra_id} criada com ${dados.total} ${dados.total === 1 ? "follow-up" : "follow-ups"}` +
          (rodando && rodando.length ? ", na fila atrás da safra que está enviando" : "") +
          "; acompanhe na aba WhatsApp.",
      );
      if ((dados.ignorados || []).length)
        resumo.push(`Ficaram de fora da safra: ${dados.ignorados.map((x) => x.nome || "lead").join(", ")}.`);
    }

    let ok = 0;
    for (const i of diretos) {
      if (await enviarFollowup(i.card, i.lead)) ok += 1;
      await new Promise((r) => setTimeout(r, 1500));
    }
    if (diretos.length)
      resumo.push(
        `${ok} de ${diretos.length} ${diretos.length === 1 ? "mensagem enviada" : "mensagens enviadas"} para quem já respondeu` +
          (ok < diretos.length ? " (as que falharam continuam na lista com o erro)." : "."),
      );
  } catch (err) {
    console.error(err);
    resumo.push(err.message);
  } finally {
    delete btn.dataset.enviando;
    avisoFollowup(resumo.join(" "));
    renderizarLista();
    renderizarKanban();
    atualizarBotaoTodos(document.querySelectorAll("#followupLista_hoje .fu-card").length);
    atualizarContadorAba();
    // o n8n marca os leads da safra como "Na fila do n8n" logo depois de responder
    setTimeout(() => carregarLeads().catch(console.error), 2500);
  }
}

async function darFollowupPerdido(card, l, motivo) {
  const botoes = card.querySelectorAll("button");
  botoes.forEach((b) => (b.disabled = true));
  const mudancas = {
    status: "perdido",
    motivo_perda: motivo || "Sem resposta aos follow-ups",
    proximo_passo: null,
    data_proximo_passo: null,
  };
  const { error } = await supabaseCentral.from("leads").update(mudancas).eq("id", l.id);
  if (error) {
    console.error(error);
    botoes.forEach((b) => (b.disabled = false));
    return mostrarErroResposta(card, "Não foi possível salvar. Tente de novo.");
  }
  Object.assign(l, mudancas);
  tirarCardFollowup(card);
}

// ---------- conversas: relatório do WhatsApp da prospecção ----------
// Calculado aqui no navegador a partir de lead_atividades (mensagens enviadas e mudanças de
// etapa), prospeccao_respostas (respostas lidas pela IA) e da etapa atual dos leads.
const ETAPAS_RESPONDEU = ["respondeu", "demo_agendada", "teste_gratis", "fechado_ganho"];
let convDados = null;

function initConversas() {
  document.getElementById("convPeriodo").addEventListener("change", renderizarConversas);
  document.getElementById("convSafra").addEventListener("change", renderizarConversas);
  document.getElementById("convAtualizar").addEventListener("click", () => {
    convDados = null;
    carregarConversas();
  });
}

async function carregarConversas() {
  if (convDados) return renderizarConversas();
  document.getElementById("convInfo").textContent = "Carregando o relatório...";
  const [ativ, resp, safras, pitch] = await Promise.all([
    supabaseCentral
      .from("lead_atividades")
      .select("lead_id, tipo, descricao, status_para, criado_em")
      .in("tipo", ["mensagem", "status"])
      .order("criado_em", { ascending: true })
      .limit(10000),
    supabaseCentral
      .from("prospeccao_respostas")
      .select("id, lead_id, telefone, nome_whatsapp, humano, categoria, prioridade, resumo, status, recebida_em")
      .not("classificada_em", "is", null)
      .order("recebida_em", { ascending: false })
      .limit(5000),
    supabaseCentral.from("safras_prospeccao").select("id, criado_em, status").order("id", { ascending: false }).limit(300),
    supabaseCentral.from("prospeccao_pitch").select("lead_id, fluxo, status"),
  ]);
  if (ativ.error || resp.error) {
    console.error(ativ.error || resp.error);
    document.getElementById("convInfo").textContent = "Erro ao carregar o relatório.";
    return;
  }
  convDados = { ativ: ativ.data || [], resp: resp.data || [], safras: safras.data || [], pitch: pitch.data || [] };
  renderizarConversas();
}

function taxaHtml(resp, total) {
  const pct = total ? (resp / total) * 100 : 0;
  return `<div class="conv-taxa"><div class="conv-taxa-barra"><span style="width:${Math.min(100, pct).toFixed(1)}%"></span></div><strong>${pct.toFixed(pct && pct < 10 ? 1 : 0).replace(".", ",")}%</strong></div>`;
}

function renderizarConversas() {
  if (!convDados) return;
  const safraSel = document.getElementById("convSafra");
  const safra = safraSel.value;
  // com uma safra escolhida, o período não vale: conta tudo o que aconteceu com os leads dela
  const periodoSel = document.getElementById("convPeriodo");
  periodoSel.disabled = !!safra;
  periodoSel.title = safra ? "Com uma safra escolhida, o relatório mostra tudo dela, sem limite de período." : "";
  const dias = safra ? 0 : Number(periodoSel.value);
  const desde = dias ? new Date(Date.now() - dias * 864e5).toISOString() : "";
  const leadPorId = new Map(leadsCache.map((l) => [String(l.id), l]));

  // primeiro contato de cada lead (a primeira mensagem de roteiro de abertura)
  const primeiro = new Map();
  convDados.ativ.forEach((a) => {
    if (a.tipo !== "mensagem" || primeiro.has(String(a.lead_id))) return;
    if (!/^(Primeiro contato|Saudação – 1|Apresentação – 1|Parceria escola – 1)/i.test(a.descricao || "")) return;
    // "Apresentação – 1. Cumprimento + 2ª mensagem" conta como o roteiro "Apresentação – 1. Cumprimento"
    const roteiro = (a.descricao || "").split(" · ")[0].replace(/ (\+ 2ª mensagem|\(a 2ª mensagem falhou\))$/, "");
    const safraId = ((a.descricao || "").match(/safra n8n #(\d+)/) || [])[1] || "";
    primeiro.set(String(a.lead_id), { roteiro, em: a.criado_em, safra: safraId });
  });

  // opções do seletor: só as safras que tiveram primeiro contato
  const porSafra = new Map();
  primeiro.forEach((p) => {
    if (!p.safra) return;
    const x = porSafra.get(p.safra) || { qtd: 0, em: p.em };
    x.qtd += 1;
    if (p.em < x.em) x.em = p.em;
    porSafra.set(p.safra, x);
  });
  const safraInfo = new Map(convDados.safras.map((x) => [String(x.id), x]));
  safraSel.innerHTML =
    '<option value="">Todas as safras</option>' +
    [...porSafra.entries()]
      .sort((a, b) => Number(b[0]) - Number(a[0]))
      .map(([id, x]) => {
        const quando = formatarDataHora((safraInfo.get(id) || {}).criado_em || x.em);
        return `<option value="${esc(id)}"${id === safra ? " selected" : ""}>Safra #${esc(id)} · ${esc(quando)} · ${x.qtd} ${x.qtd === 1 ? "lead" : "leads"}</option>`;
      })
      .join("");
  if (safra && !porSafra.has(safra)) safraSel.value = "";

  // quem respondeu (pessoa): etapa avançou para respondeu+, resposta humana lida pela IA, ou etapa atual
  const respondeu = new Set();
  convDados.ativ.forEach((a) => {
    if (a.tipo === "status" && ETAPAS_RESPONDEU.includes(a.status_para)) respondeu.add(String(a.lead_id));
  });
  convDados.resp.forEach((r) => {
    if (r.humano && r.lead_id) respondeu.add(String(r.lead_id));
  });
  leadsCache.forEach((l) => {
    if (ETAPAS_RESPONDEU.includes(l.status)) respondeu.add(String(l.id));
  });

  const contatados = [...primeiro.entries()].filter(([, p]) => (safra ? p.safra === safra : !desde || p.em >= desde));
  const idsContatados = new Set(contatados.map(([id]) => id));
  const responderam = contatados.filter(([id]) => respondeu.has(id));
  const respostasPeriodo = convDados.resp.filter((r) =>
    safra ? r.lead_id && idsContatados.has(String(r.lead_id)) : !desde || r.recebida_em >= desde,
  );
  // robôs de atendimento: uma por barbearia (não por mensagem)
  const robos = new Set(respostasPeriodo.filter((r) => r.humano === false).map((r) => r.lead_id || r.telefone)).size;
  const pitchesEnviados = convDados.pitch.filter((x) => x.status === "enviado" && idsContatados.has(String(x.lead_id))).length;
  const quentes = new Set(respostasPeriodo.filter((r) => r.humano && r.prioridade === "alta").map((r) => r.lead_id || r.telefone)).size;
  const avancaram = contatados.filter(([id]) => ["teste_gratis", "fechado_ganho"].includes(leadPorId.get(id)?.status)).length;

  const onde = safra ? `na safra #${safra}` : "no período";
  document.getElementById("convInfo").textContent = contatados.length
    ? `${contatados.length} ${contatados.length === 1 ? "primeiro contato" : "primeiros contatos"} ${onde}, ${responderam.length} ${responderam.length === 1 ? "pessoa respondeu" : "pessoas responderam"}.`
    : `Nenhum primeiro contato ${onde}.`;

  const pct = contatados.length ? ((responderam.length / contatados.length) * 100).toFixed(1).replace(".", ",") : "0";
  document.getElementById("convKpis").innerHTML = `
    <div class="metric-card"><p class="metric-label">Primeiros contatos</p><p class="metric-value">${contatados.length}</p></div>
    <div class="metric-card"><p class="metric-label">Responderam (pessoa)</p><p class="metric-value">${responderam.length}</p></div>
    <div class="metric-card"><p class="metric-label">Taxa de resposta</p><p class="metric-value">${pct}%</p></div>
    <div class="metric-card"><p class="metric-label">Robôs de atendimento</p><p class="metric-value">${robos}</p></div>
    <div class="metric-card"><p class="metric-label">Pitches automáticos enviados</p><p class="metric-value">${pitchesEnviados}</p></div>
    <div class="metric-card"><p class="metric-label">Leads quentes</p><p class="metric-value">${quentes}</p></div>
    <div class="metric-card"><p class="metric-label">Teste grátis ou cliente</p><p class="metric-value">${avancaram}</p></div>`;

  // por roteiro
  const porRoteiro = new Map();
  contatados.forEach(([id, p]) => {
    const r = porRoteiro.get(p.roteiro) || { env: 0, resp: 0 };
    r.env += 1;
    if (respondeu.has(id)) r.resp += 1;
    porRoteiro.set(p.roteiro, r);
  });
  document.getElementById("convRoteiros").innerHTML =
    [...porRoteiro.entries()]
      .sort((a, b) => b[1].resp / b[1].env - a[1].resp / a[1].env || b[1].env - a[1].env)
      .map(([nome, r]) => `<tr><td>${esc(nome)}</td><td>${r.env}</td><td>${r.resp}</td><td>${taxaHtml(r.resp, r.env)}</td></tr>`)
      .join("") || '<tr><td colspan="4" class="loading">Nada no período.</td></tr>';

  // por lista
  const porLista = new Map();
  contatados.forEach(([id]) => {
    const l = leadPorId.get(id);
    const nome = l?.lista || "(sem lista)";
    const x = porLista.get(nome) || { cont: 0, resp: 0, perd: 0 };
    x.cont += 1;
    if (respondeu.has(id)) x.resp += 1;
    if (l?.status === "perdido") x.perd += 1;
    porLista.set(nome, x);
  });
  document.getElementById("convListas").innerHTML =
    [...porLista.entries()]
      .sort((a, b) => b[1].cont - a[1].cont)
      .map(([nome, x]) => `<tr><td>${esc(nome)}</td><td>${x.cont}</td><td>${x.resp}</td><td>${taxaHtml(x.resp, x.cont)}</td><td>${x.perd}</td></tr>`)
      .join("") || '<tr><td colspan="5" class="loading">Nada no período.</td></tr>';

  // categorias (só respostas de pessoas, a última de cada conversa)
  const ultimaPorConversa = new Map();
  respostasPeriodo.forEach((r) => {
    const chave = r.lead_id || r.telefone;
    if (r.humano && r.categoria && !ultimaPorConversa.has(chave)) ultimaPorConversa.set(chave, r);
  });
  const cats = new Map();
  ultimaPorConversa.forEach((r) => cats.set(r.categoria, (cats.get(r.categoria) || 0) + 1));
  const maxCat = Math.max(1, ...cats.values());
  document.getElementById("convCategorias").innerHTML = cats.size
    ? [...cats.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(
          ([c, n]) => `<div class="conv-cat"><span class="conv-cat-nome">${esc(CATEGORIAS_RESPOSTA[c] || c)}</span><div class="conv-cat-barra"><span style="width:${((n / maxCat) * 100).toFixed(1)}%"></span></div><strong>${n}</strong></div>`,
        )
        .join("")
    : '<p class="loading">Nenhuma resposta de pessoa no período.</p>';

  // conversas recentes (pessoas)
  const recentes = [...ultimaPorConversa.values()].slice(0, 40);
  document.getElementById("convRecentes").innerHTML =
    recentes
      .map((r) => {
        const l = leadPorId.get(String(r.lead_id));
        const nome = l ? l.nome_barbearia : r.nome_whatsapp || formatarTelefone(r.telefone);
        return `<tr${l ? ` class="conv-linha" data-lead="${esc(l.id)}"` : ""}>
          <td class="nowrap">${esc(formatarDataHora(r.recebida_em))}</td>
          <td>${esc(nome)}${l ? "" : ' <span class="text-secondary">(fora do CRM)</span>'}</td>
          <td>${r.prioridade === "alta" ? "🔥 " : ""}${esc(CATEGORIAS_RESPOSTA[r.categoria] || r.categoria || "")}</td>
          <td class="conv-resumo">${esc(r.resumo || "")}</td>
          <td class="nowrap">${esc(l ? stageLabel(l.status) : "—")}</td>
        </tr>`;
      })
      .join("") || '<tr><td colspan="5" class="loading">Nenhuma conversa no período.</td></tr>';
  document.querySelectorAll("#convRecentes .conv-linha").forEach((tr) =>
    tr.addEventListener("click", () => window.abrirModalEdicao(leadPorId.get(tr.dataset.lead))),
  );
}

// ---------- WhatsApp da prospecção ----------
// Fala com o n8n (workflow "Barbozap - WhatsApp da prospecção"), que confere se o
// usuário é da equipe interna e usa sempre a instância "prospeccao" da Evolution,
// sem webhook. A chave da Evolution nunca passa pelo navegador.
const WHATSAPP_URL = "https://n8n.srv2088418.hstgr.cloud/webhook/whatsapp-prospeccao";
const WHATSAPP_POLL_MS = 4000; // confere se o QR já foi lido
const WHATSAPP_QR_RENOVA_MS = 35000; // o QR da Evolution expira em ~40s
const WHATSAPP_QR_LIMITE_MS = 180000; // depois de 3 min sem ler, para e pede para tentar de novo
let waPoll = null;
let waRenova = null;
let waLimite = null;

async function chamarWhatsapp(acao) {
  const {
    data: { session },
  } = await supabaseCentral.auth.getSession();
  const resp = await fetch(WHATSAPP_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session?.access_token || ""}`,
    },
    body: JSON.stringify({ acao }),
  });
  const dados = await resp.json().catch(() => ({}));
  if (!resp.ok || dados.erro) {
    throw new Error(dados.erro || "Não foi possível falar com o WhatsApp agora.");
  }
  return dados;
}

function pararEsperaWhatsapp() {
  clearInterval(waPoll);
  clearInterval(waRenova);
  clearTimeout(waLimite);
  waPoll = waRenova = waLimite = null;
}

function mostrarErroWhatsapp(msg) {
  const el = document.getElementById("waErro");
  el.textContent = msg || "";
  el.classList.toggle("show", Boolean(msg));
}

function mostrarEstadoWhatsapp(dados) {
  const estado = dados.estado;
  const conectado = estado === "open";
  const aguardando = estado === "connecting" && Boolean(waPoll);
  const badge = document.getElementById("waBadge");
  badge.textContent = conectado
    ? "Conectado"
    : aguardando
      ? "Aguardando leitura do QR Code…"
      : "Desconectado";
  badge.dataset.estado = conectado ? "open" : aguardando ? "connecting" : "close";

  const numeroEl = document.getElementById("waNumero");
  const numero = conectado && dados.numero ? formatarTelefone(dados.numero) : "";
  numeroEl.textContent = numero ? [numero, dados.nome].filter(Boolean).join(" · ") : "";
  numeroEl.classList.toggle("hidden", !numero);

  document.getElementById("waConectarBtn").classList.toggle("hidden", conectado || aguardando);
  document.getElementById("waSafraBtn").classList.toggle("hidden", !conectado);
  // dá para desconectar conectado ou no meio da leitura (cancela o QR)
  const desconectarBtn = document.getElementById("waDesconectarBtn");
  desconectarBtn.classList.toggle("hidden", !conectado && !aguardando);
  desconectarBtn.textContent = aguardando ? "Cancelar" : "Desconectar";
  if (!aguardando) document.getElementById("waQr").classList.add("hidden");
}

async function atualizarStatusWhatsapp() {
  if (waPoll) return; // já está esperando a leitura do QR
  mostrarErroWhatsapp("");
  try {
    mostrarEstadoWhatsapp(await chamarWhatsapp("status"));
  } catch (err) {
    console.error(err);
    mostrarEstadoWhatsapp({ estado: "close" });
    mostrarErroWhatsapp(err.message);
  }
}

async function pedirQrWhatsapp() {
  const dados = await chamarWhatsapp("conectar");
  if (dados.estado === "open") {
    pararEsperaWhatsapp();
    await atualizarStatusWhatsapp();
    return;
  }
  if (dados.qr) {
    document.getElementById("waQrImg").src = dados.qr;
    document.getElementById("waQr").classList.remove("hidden");
  }
}

function initWhatsapp() {
  const conectarBtn = document.getElementById("waConectarBtn");
  const desconectarBtn = document.getElementById("waDesconectarBtn");

  document.getElementById("waSafraBtn").addEventListener("click", () => {
    const fStatus = document.getElementById("fStatus");
    fStatus.value = "novo_lead";
    filtros.status = "novo_lead";
    document.querySelector('.tab-btn[data-tab="leads"]').click();
    renderizarLista();
    mostrarAvisoSafra("Marque os leads na lista (a caixinha do topo marca os visíveis) e clique em Montar safra.");
  });
  document.getElementById("safrasAtualizar").addEventListener("click", () => carregarSafras());
  document.getElementById("respostasAtualizar").addEventListener("click", () =>
    carregarRespostas().catch(console.error),
  );

  conectarBtn.addEventListener("click", async () => {
    mostrarErroWhatsapp("");
    conectarBtn.disabled = true;
    try {
      pararEsperaWhatsapp();
      // marca como "aguardando" antes do primeiro QR, para o botão sumir
      waPoll = setInterval(async () => {
        try {
          const dados = await chamarWhatsapp("status");
          if (dados.estado === "open") {
            pararEsperaWhatsapp();
            mostrarEstadoWhatsapp(dados);
          }
        } catch (err) {
          console.error(err);
        }
      }, WHATSAPP_POLL_MS);
      waRenova = setInterval(() => pedirQrWhatsapp().catch(console.error), WHATSAPP_QR_RENOVA_MS);
      waLimite = setTimeout(() => {
        pararEsperaWhatsapp();
        mostrarEstadoWhatsapp({ estado: "close" });
        mostrarErroWhatsapp("O QR Code expirou. Clique em Conectar WhatsApp para gerar outro.");
      }, WHATSAPP_QR_LIMITE_MS);
      mostrarEstadoWhatsapp({ estado: "connecting" });
      await pedirQrWhatsapp();
    } catch (err) {
      console.error(err);
      pararEsperaWhatsapp();
      mostrarEstadoWhatsapp({ estado: "close" });
      mostrarErroWhatsapp(err.message);
    } finally {
      conectarBtn.disabled = false;
    }
  });

  desconectarBtn.addEventListener("click", async () => {
    const cancelandoQr = Boolean(waPoll);
    if (
      !cancelandoQr &&
      !confirm(
        "Desconectar o WhatsApp da prospecção? As safras não conseguem enviar até você conectar de novo.",
      )
    )
      return;
    desconectarBtn.disabled = true;
    mostrarErroWhatsapp("");
    pararEsperaWhatsapp();
    try {
      mostrarEstadoWhatsapp(await chamarWhatsapp("desconectar"));
    } catch (err) {
      console.error(err);
      mostrarErroWhatsapp(err.message);
    } finally {
      desconectarBtn.disabled = false;
    }
  });
}

// ---------- performance comercial ----------
// Tudo calculado no navegador a partir de leads, lead_atividades e safras_prospeccao.
let comAtividades = null; // cache do histórico; "Atualizar" busca de novo
let comSafras = null;

function pct(parte, todo) {
  return todo ? Math.round((parte / todo) * 100) : 0;
}

// etapa mais avançada a que o lead já chegou (Perdido não conta como avanço)
function etapaMaxima(lead, historico) {
  let max = lead.status === "perdido" ? 0 : stageIndex(lead.status);
  (historico || []).forEach((a) => {
    if (a.tipo === "status" && a.status_para !== "perdido") {
      max = Math.max(max, stageIndex(a.status_para));
    }
  });
  if (max < 1 && lead.ultimo_contato) max = 1; // já recebeu mensagem
  return max;
}

function inicioDaSemana(data) {
  const d = new Date(data);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // segunda-feira
  return d;
}

function barrasHorizontais(linhas, vazio) {
  if (!linhas.some((l) => l.valor > 0)) return `<div class="loading">${esc(vazio)}</div>`;
  const max = Math.max(...linhas.map((l) => l.valor), 1);
  return linhas
    .map(
      (l) => `
    <div class="bar-row" title="${esc(l.rotulo)}: ${l.valor}${l.extra ? " (" + esc(l.extra) + ")" : ""}">
      <div class="bar-row-head"><span>${esc(l.rotulo)}</span><span>${l.valor}${l.extra ? ` <small class="text-secondary">${esc(l.extra)}</small>` : ""}</span></div>
      <div class="bar-track"><div class="bar-fill" style="width:${l.valor ? Math.max((l.valor / max) * 100, 2) : 0}%"></div></div>
    </div>`,
    )
    .join("");
}

function colunasSemanais(semanas, vazio) {
  if (!semanas.some((s) => s.total > 0)) return `<div class="loading">${esc(vazio)}</div>`;
  const max = Math.max(...semanas.map((s) => s.total), 1);
  return semanas
    .map(
      (s) => `
    <div class="chart-bar-col" title="Semana de ${esc(s.rotulo)}: ${s.total}">
      <span class="chart-bar-value">${s.total || ""}</span>
      <div class="chart-bar" style="height:${s.total ? Math.max((s.total / max) * 100, 4) : 0}%"></div>
      <span class="chart-bar-label">${esc(s.rotulo)}</span>
    </div>`,
    )
    .join("");
}

function tabela(cabecalho, linhas, vazio) {
  if (!linhas.length) return `<div class="loading">${esc(vazio)}</div>`;
  return `<table class="leads-table com-tabela"><thead><tr>${cabecalho
    .map((c, i) => `<th${i ? ' class="num"' : ""}>${esc(c)}</th>`)
    .join("")}</tr></thead><tbody>${linhas
    .map((l) => `<tr>${l.map((c, i) => `<td${i ? ' class="num"' : ""}>${c}</td>`).join("")}</tr>`)
    .join("")}</tbody></table>`;
}

async function carregarComercial(forcar = false) {
  if (forcar || !comAtividades) {
    document.getElementById("comKpis").innerHTML = '<div class="loading">Carregando...</div>';
    const [atv, saf] = await Promise.all([
      supabaseCentral
        .from("lead_atividades")
        .select("lead_id, tipo, descricao, status_de, status_para, criado_em")
        .order("criado_em", { ascending: true })
        .limit(20000),
      supabaseCentral
        .from("safras_prospeccao")
        .select("id, criado_em, status, total, resumo")
        .order("id", { ascending: false })
        .limit(500),
    ]);
    if (atv.error || saf.error) {
      console.error(atv.error || saf.error);
      document.getElementById("comKpis").innerHTML =
        '<div class="loading">Erro ao carregar os dados do relatório.</div>';
      return;
    }
    comAtividades = atv.data || [];
    comSafras = saf.data || [];
  }
  renderizarComercial();
}

function renderizarComercial() {
  const dias = Number(document.getElementById("comPeriodo").value);
  const desde = dias ? Date.now() - dias * 864e5 : 0;
  const noPeriodo = (iso) => new Date(iso).getTime() >= desde;

  const porLead = new Map();
  comAtividades.forEach((a) => {
    if (!porLead.has(a.lead_id)) porLead.set(a.lead_id, []);
    porLead.get(a.lead_id).push(a);
  });
  const atvPeriodo = comAtividades.filter((a) => noPeriodo(a.criado_em));
  const mensagens = atvPeriodo.filter((a) => a.tipo === "mensagem");
  const chegouEm = (etapa) =>
    new Set(atvPeriodo.filter((a) => a.tipo === "status" && a.status_para === etapa).map((a) => a.lead_id));

  // ---- KPIs do período ----
  const contatados = new Set(mensagens.map((a) => a.lead_id));
  const responderam = chegouEm("respondeu");
  const demos = chegouEm("demo_agendada");
  const testes = chegouEm("teste_gratis");
  const clientes = chegouEm("fechado_ganho");
  const kpi = (rotulo, valor, sub) =>
    `<div class="metric-card"><p class="metric-label">${esc(rotulo)}</p><p class="metric-value">${valor}</p>${
      sub ? `<p class="metric-sub">${esc(sub)}</p>` : ""
    }</div>`;
  document.getElementById("comKpis").innerHTML = [
    kpi("Mensagens enviadas", mensagens.length, `${contatados.size} ${contatados.size === 1 ? "lead" : "leads"}`),
    kpi("Responderam", responderam.size, contatados.size ? `${pct(responderam.size, contatados.size)}% dos contatados` : ""),
    kpi("Demos", demos.size, ""),
    kpi("Testes grátis", testes.size, ""),
    kpi("Novos clientes", clientes.size, contatados.size ? `${pct(clientes.size, contatados.size)}% dos contatados` : ""),
    kpi("Para hoje", leadsCache.filter(leadParaHoje).length, "próximos passos vencidos"),
  ].join("");

  // ---- funil acumulado (desde o início) ----
  const maximos = leadsCache.map((l) => etapaMaxima(l, porLead.get(l.id)));
  const etapasFunil = STAGES.slice(0, 6); // Novo ... Cliente
  let anterior = null;
  document.getElementById("comFunil").innerHTML = barrasHorizontais(
    etapasFunil.map((st, i) => {
      const valor = i === 0 ? leadsCache.length : maximos.filter((m) => m >= i).length;
      const extra = anterior ? `${pct(valor, anterior)}%` : "";
      anterior = valor;
      return { rotulo: i === 0 ? "Na base" : st.label, valor, extra };
    }),
    "Nenhum lead cadastrado.",
  );

  // ---- etapa atual ----
  document.getElementById("comEtapas").innerHTML = barrasHorizontais(
    STAGES.map((st) => ({
      rotulo: st.label,
      valor: leadsCache.filter((l) => l.status === st.status).length,
    })),
    "Nenhum lead cadastrado.",
  );

  // ---- semanas (fixo: últimas 8) ----
  const semanas = [];
  const segunda = inicioDaSemana(new Date());
  for (let i = 7; i >= 0; i--) {
    const ini = new Date(segunda);
    ini.setDate(ini.getDate() - i * 7);
    semanas.push({ ini: ini.getTime(), rotulo: ini.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) });
  }
  const contaSemanas = (lista) =>
    semanas.map((s, i) => {
      const fim = i < semanas.length - 1 ? semanas[i + 1].ini : Infinity;
      return { ...s, total: lista.filter((a) => { const t = new Date(a.criado_em).getTime(); return t >= s.ini && t < fim; }).length };
    });
  document.getElementById("comSemanaMsgs").innerHTML = colunasSemanais(
    contaSemanas(comAtividades.filter((a) => a.tipo === "mensagem")),
    "Nenhuma mensagem nas últimas 8 semanas.",
  );
  document.getElementById("comSemanaResp").innerHTML = colunasSemanais(
    contaSemanas(comAtividades.filter((a) => a.tipo === "status" && a.status_para === "respondeu")),
    "Nenhuma resposta nas últimas 8 semanas.",
  );

  // ---- roteiros ----
  const respondeuEm = new Map(); // lead -> data da primeira vez em Respondeu
  comAtividades.forEach((a) => {
    if (a.tipo === "status" && a.status_para === "respondeu" && !respondeuEm.has(a.lead_id)) {
      respondeuEm.set(a.lead_id, new Date(a.criado_em).getTime());
    }
  });
  const porRoteiro = new Map();
  mensagens.forEach((a) => {
    const nome = String(a.descricao || "Mensagem livre").replace(/\s*·\s*safra n8n #\d+$/, "");
    if (!porRoteiro.has(nome)) porRoteiro.set(nome, { envios: 0, leads: new Set(), responderam: new Set() });
    const r = porRoteiro.get(nome);
    r.envios += 1;
    r.leads.add(a.lead_id);
    const resp = respondeuEm.get(a.lead_id);
    if (resp && resp >= new Date(a.criado_em).getTime()) r.responderam.add(a.lead_id);
  });
  const ordem = (nome) => {
    const m = mensagensCache.find((x) => x.etapa === nome);
    return m ? m.ordem : 9999;
  };
  document.getElementById("comRoteiros").innerHTML = tabela(
    ["Roteiro", "Envios", "Leads", "Responderam", "Taxa de resposta"],
    [...porRoteiro.entries()]
      .sort((a, b) => ordem(a[0]) - ordem(b[0]))
      .map(([nome, r]) => {
        const taxa = pct(r.responderam.size, r.leads.size);
        return [
          esc(nome),
          r.envios,
          r.leads.size,
          r.responderam.size,
          `<span class="taxa"><span class="taxa-barra"><span style="width:${taxa}%"></span></span>${taxa}%</span>`,
        ];
      }),
    "Nenhuma mensagem enviada no período.",
  );

  // ---- bairros (desde o início) ----
  const porBairro = new Map();
  leadsCache.forEach((l, i) => {
    if (maximos[i] < 1) return; // nunca contatado
    const b = l.bairro || "Sem bairro";
    if (!porBairro.has(b)) porBairro.set(b, { contatados: 0, responderam: 0, clientes: 0 });
    const r = porBairro.get(b);
    r.contatados += 1;
    if (maximos[i] >= 2) r.responderam += 1;
    if (maximos[i] >= 5) r.clientes += 1;
  });
  document.getElementById("comBairros").innerHTML = tabela(
    ["Bairro", "Contatados", "Responderam", "Clientes", "Taxa de resposta"],
    [...porBairro.entries()]
      .sort((a, b) => b[1].contatados - a[1].contatados)
      .slice(0, 10)
      .map(([b, r]) => [esc(b), r.contatados, r.responderam, r.clientes, `${pct(r.responderam, r.contatados)}%`]),
    "Nenhum lead contatado ainda.",
  );

  // ---- safras ----
  const safrasPeriodo = comSafras.filter((s) => noPeriodo(s.criado_em) && s.status !== "cancelada" && s.status !== "previa");
  const soma = (campo) => safrasPeriodo.reduce((t, s) => t + Number((s.resumo || {})[campo] || 0), 0);
  document.getElementById("comSafras").innerHTML = safrasPeriodo.length
    ? `<ul class="com-lista">
        <li><span>Safras disparadas</span><strong>${safrasPeriodo.length}</strong></li>
        <li><span>Mensagens enviadas</span><strong>${soma("enviado")}</strong></li>
        <li><span>Números sem WhatsApp</span><strong>${soma("sem_whatsapp")}</strong></li>
        <li><span>Já tinham respondido (follow-up evitado)</span><strong>${soma("respondeu")}</strong></li>
        <li><span>Erros</span><strong>${soma("erro")}</strong></li>
      </ul>`
    : '<div class="loading">Nenhuma safra no período.</div>';

  // ---- motivos de perda ----
  const motivos = new Map();
  leadsCache
    .filter((l) => l.status === "perdido")
    .forEach((l) => {
      const m = (l.motivo_perda || "Sem motivo informado").trim();
      motivos.set(m, (motivos.get(m) || 0) + 1);
    });
  document.getElementById("comPerdas").innerHTML = motivos.size
    ? `<ul class="com-lista">${[...motivos.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([m, n]) => `<li><span>${esc(m)}</span><strong>${n}</strong></li>`)
        .join("")}</ul>`
    : '<div class="loading">Nenhum lead perdido.</div>';
}

function initComercial() {
  document.getElementById("comPeriodo").addEventListener("change", () => {
    if (comAtividades) renderizarComercial();
  });
  document.getElementById("comAtualizar").addEventListener("click", () =>
    carregarComercial(true).catch(console.error),
  );
}

// ---------- relatórios de SaaS ----------
let relatoriosCarregados = false;

async function carregarRelatorios() {
  if (relatoriosCarregados) return; // evita recarregar toda vez que troca de aba
  relatoriosCarregados = true;

  const grid = document.getElementById("metricsGrid");

  try {
    const { data: metricas, error: erroMetricas } = await supabaseCentral
      .from("vw_saas_metricas")
      .select("*")
      .single();
    if (erroMetricas) throw erroMetricas;

    grid.innerHTML = `
      <div class="metric-card"><p class="metric-label">Barbearias ativas</p><p class="metric-value">${metricas.barbearias_ativas ?? "—"}</p></div>
      <div class="metric-card"><p class="metric-label">Em teste grátis</p><p class="metric-value">${metricas.em_teste_gratis ?? "—"}</p></div>
      <div class="metric-card"><p class="metric-label">Canceladas</p><p class="metric-value">${metricas.canceladas ?? "—"}</p></div>
      <div class="metric-card"><p class="metric-label">MRR estimado</p><p class="metric-value">R$ ${metricas.mrr_estimado ?? "0"}</p></div>
      <div class="metric-card"><p class="metric-label">Conversão trial → pago</p><p class="metric-value">${metricas.taxa_conversao_pct ?? "—"}%</p></div>
    `;
  } catch (err) {
    console.error(err);
    grid.innerHTML =
      '<div class="loading">Erro ao carregar métricas — confira se a view `vw_saas_metricas` existe e se os nomes de coluna batem com sua tabela `barbearias` (ver TODOs no central-schema.sql).</div>';
  }

  try {
    const { data: porMes, error: erroMes } = await supabaseCentral
      .from("vw_novas_barbearias_por_mes")
      .select("*");
    if (erroMes) throw erroMes;
    renderizarChartBarras(porMes || []);
  } catch (err) {
    console.error(err);
    document.getElementById("chartNovasBarbearias").innerHTML =
      '<div class="loading">Erro ao carregar gráfico.</div>';
  }

  carregarOnboarding();
  renderizarFunilResumo();
}

// mesmos passos do checklist "Primeiros passos" do app (app/js/crm-global.js)
// Black Friday 2026: conta criada até 30/11 com o bot ligado até 15/12 tem 30 dias (igual à função dias_teste_gratis do banco)
function diasTeste(criadoEm, inicio) {
  return new Date(criadoEm) < new Date("2026-12-01T00:00:00-03:00") && new Date(inicio) < new Date("2026-12-16T00:00:00-03:00")
    ? 30
    : 14;
}
function promoBlackFridayConta(b) {
  return !b.cliente && !b.trial_iniciado_em && new Date(b.criado_em) < new Date("2026-12-01T00:00:00-03:00") && Date.now() < new Date("2026-12-16T00:00:00-03:00");
}

function passoOnboarding(b) {
  if (/cancel/i.test(b.status_assinatura || "")) return { texto: "Cancelou", tipo: "cancelada" };
  if (b.cliente) return { texto: "Assinante", tipo: "concluida" };
  if (b.bot_ligado || b.trial_iniciado_em) {
    const inicio = new Date(b.trial_iniciado_em || b.criado_em);
    const restam = diasTeste(b.criado_em, inicio) - Math.floor((Date.now() - inicio) / 86400000);
    return restam > 0
      ? { texto: `Teste grátis · ${restam} ${restam === 1 ? "dia" : "dias"}`, tipo: "enviando" }
      : { texto: "Teste acabou, não assinou", tipo: "atrasado" };
  }
  const bf = promoBlackFridayConta(b) ? " (Black Friday: até 15/12)" : "";
  if (!b.servicos) return { texto: "Cadastrar os serviços" + bf, tipo: "" };
  return { texto: "Ligar o bot" + bf, tipo: "" };
}

async function carregarOnboarding() {
  const body = document.getElementById("onboardingBody");
  const { data, error } = await supabaseCentral.rpc("saas_onboarding");
  if (error) {
    console.error(error);
    body.innerHTML = '<tr><td colspan="5" class="loading">Erro ao carregar as barbearias.</td></tr>';
    return;
  }
  if (!data.length) {
    body.innerHTML = '<tr><td colspan="5" class="loading">Nenhuma barbearia cadastrada ainda.</td></tr>';
    return;
  }
  body.innerHTML = data
    .map((b) => {
      const passo = passoOnboarding(b);
      const passos = [
        [b.servicos > 0, "Serviços"],
        [b.horario_ajustado, "Horário"],
        [b.bot_ligado, "Bot ligado"],
        [b.profissionais > 1, "Equipe", true],
        [b.google_conectado, "Google", true],
        [b.landing_publicada, "Página", true],
      ];
      const fone = String(b.whatsapp || "").replace(/\D/g, "");
      return `
      <tr>
        <td><span class="lt-nome">${esc(b.empresa || "Sem nome")}</span><span class="lt-sub">${esc(b.email || "—")}</span></td>
        <td class="nowrap">${esc(formatarData(b.criado_em))}</td>
        <td><span class="safra-status" data-status="${esc(passo.tipo)}">${esc(passo.texto)}</span></td>
        <td><div class="onb-passos">${passos
          .map(
            ([feito, nome, opcional]) =>
              `<span class="onb-passo${feito ? " feito" : ""}${opcional ? " opcional" : ""}">${feito ? "✓" : "○"} ${esc(nome)}</span>`,
          )
          .join("")}</div></td>
        <td class="nowrap">${fone ? `<a href="https://wa.me/${esc(fone)}" target="_blank" rel="noopener">${esc(formatarTelefone(fone))}</a>` : "—"}${
          fone && !b.cliente && Date.now() < new Date("2026-12-16T00:00:00-03:00")
            ? `<button type="button" class="btn-bf" data-bf-fone="${esc(fone)}" data-bf-nome="${esc(b.empresa || "")}">Black Friday</button>`
            : ""
        }</td>
      </tr>`;
    })
    .join("");
}

// botão "Black Friday" do Onboarding: abre o WhatsApp da barbearia com o follow-up da aba Mensagens
document.addEventListener("click", async (e) => {
  const btn = e.target.closest(".btn-bf");
  if (!btn) return;
  let msg = mensagensCache.find((m) => m.automacao === "black_friday_conta");
  if (!msg) {
    const { data } = await supabaseCentral.from("mensagens_prospeccao").select("texto, automacao").eq("automacao", "black_friday_conta").maybeSingle();
    msg = data;
  }
  if (!msg) {
    alert("Não encontrei a mensagem da Black Friday na aba Mensagens.");
    return;
  }
  const texto = msg.texto.replace(/\[barbearia\]/gi, btn.dataset.bfNome || "sua barbearia");
  window.open(`https://wa.me/${btn.dataset.bfFone}?text=${encodeURIComponent(texto)}`, "_blank", "noopener");
});

function renderizarChartBarras(dados) {
  const wrap = document.getElementById("chartNovasBarbearias");
  if (!dados.length) {
    wrap.innerHTML = '<div class="loading">Sem dados ainda.</div>';
    return;
  }
  const max = Math.max(...dados.map((d) => d.total), 1);
  wrap.innerHTML = dados
    .map(
      (d) => `
    <div class="chart-bar-col">
      <span class="chart-bar-value">${d.total}</span>
      <div class="chart-bar" style="height:${Math.max((d.total / max) * 100, 4)}%"></div>
      <span class="chart-bar-label">${d.mes}</span>
    </div>
  `,
    )
    .join("");
}

function renderizarFunilResumo() {
  const el = document.getElementById("funilResumo");
  const total = leadsCache.length || 1;
  el.innerHTML = STAGES.map((stage) => {
    const qtd = leadsCache.filter((l) => l.status === stage.status).length;
    const pct = Math.round((qtd / total) * 100);
    return `
      <div class="bar-row">
        <div class="bar-row-head"><span>${esc(stage.label)}</span><span>${qtd}</span></div>
        <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
      </div>
    `;
  }).join("");
}

// ---------- init ----------
document.addEventListener("DOMContentLoaded", async () => {
  // abas, filtros e modal não dependem de rede — inicializam sempre, mesmo
  // que a checagem de sessão abaixo falhe ou demore.
  initTabs();
  initFiltros();
  initModal();
  initWhatsapp();
  initSafra();
  initComercial();
  initFollowup();
  initConversas();
  initOrdens();

  try {
    const ok = await checarAcesso();
    if (!ok) return;
    await Promise.all([carregarLeads(), carregarMensagens()]);
    // contador da aba Respostas; o link do e-mail de lead quente abre direto nela
    // contador da aba Respostas (respostas + follow-ups do dia); o link do aviso de lead quente abre direto nela
    if (location.hash === "#respostas" || location.hash === "#followup")
      document.querySelector('.tab-btn[data-tab="respostas"]').click();
    else carregarRespostas().catch(console.error);
    // ordens de serviço: o link #ordens abre direto na aba; senão só atualiza o contador
    if (location.hash === "#ordens") document.querySelector('.tab-btn[data-tab="ordens"]').click();
    else carregarOrdens().catch(console.error);
  } catch (err) {
    mostrarErroFatal("Falha ao carregar a página — " + (err.message || err));
  }
});
