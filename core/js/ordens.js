/* ============================================================
   BARBOZAP — ORDENS.JS (Core › Ordens de serviço)
   Lista os cadastros do formulário do setup (/cadastro-setup/),
   tabela pedidos_setup. Só a equipe interna entra.
   ============================================================ */
if (!window.supabase) throw new Error("supabase-js não carregado");

const supabaseCentral = window.supabase.createClient(
  "https://jzqiqrymqbzullysukja.supabase.co",
  "sb_publishable_lqY19MJcqfYcVAABzRgiNg_6h4DIWUO",
);

// ---------- utilitários ----------
function esc(valor) {
  return String(valor ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatarDataHora(iso) {
  return new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function formatarTelefone(digitos) {
  if (!digitos) return "";
  const local = digitos.startsWith("55") ? digitos.slice(2) : digitos;
  if (local.length < 10) return digitos;
  const ddd = local.slice(0, 2);
  const numero = local.slice(2);
  return `(${ddd}) ${numero.slice(0, -4)}-${numero.slice(-4)}`;
}

// ---------- sessão + equipe interna ----------
async function checarAcesso() {
  const {
    data: { session },
  } = await supabaseCentral.auth.getSession();
  if (!session) {
    window.location.href = "login-interno.html?volta=ordens.html";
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
  document.getElementById("topbarStatus").textContent = `${membro.nome} · ${membro.papel}`;
  return true;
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
  // link do formulário do setup, para mandar ao cliente
  const LINK_FORM = "https://barbozap.com.br/cadastro-setup/";
  const MENSAGEM_FORM =
    "Oi! Pagamento do setup confirmado, obrigado 🙌\n\n" +
    "Para eu configurar o Barbozap da sua barbearia, preencha este formulário (leva uns 5 minutos):\n" +
    LINK_FORM +
    "\n\nSe tiver a tabela de preços em foto, pode mandar por lá mesmo.";
  async function copiarComAviso(btn, texto) {
    const original = btn.textContent;
    try {
      await navigator.clipboard.writeText(texto);
      btn.textContent = "Copiado!";
    } catch {
      btn.textContent = "Não deu para copiar";
    }
    setTimeout(() => (btn.textContent = original), 1500);
  }
  document.getElementById("osCopiarLink").addEventListener("click", (e) => copiarComAviso(e.currentTarget, LINK_FORM));
  document.getElementById("osCopiarMensagem").addEventListener("click", (e) => copiarComAviso(e.currentTarget, MENSAGEM_FORM));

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
  // link do formulário do setup, para mandar ao cliente
  const LINK_FORM = "https://barbozap.com.br/cadastro-setup/";
  const MENSAGEM_FORM =
    "Oi! Pagamento do setup confirmado, obrigado 🙌\n\n" +
    "Para eu configurar o Barbozap da sua barbearia, preencha este formulário (leva uns 5 minutos):\n" +
    LINK_FORM +
    "\n\nSe tiver a tabela de preços em foto, pode mandar por lá mesmo.";
  async function copiarComAviso(btn, texto) {
    const original = btn.textContent;
    try {
      await navigator.clipboard.writeText(texto);
      btn.textContent = "Copiado!";
    } catch {
      btn.textContent = "Não deu para copiar";
    }
    setTimeout(() => (btn.textContent = original), 1500);
  }
  document.getElementById("osCopiarLink").addEventListener("click", (e) => copiarComAviso(e.currentTarget, LINK_FORM));
  document.getElementById("osCopiarMensagem").addEventListener("click", (e) => copiarComAviso(e.currentTarget, MENSAGEM_FORM));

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

document.addEventListener("DOMContentLoaded", async () => {
  initOrdens();
  try {
    if (await checarAcesso()) await carregarOrdens();
  } catch (err) {
    console.error(err);
    document.getElementById("ordensInfo").textContent = "Falha ao carregar: " + (err.message || err);
  }
});
