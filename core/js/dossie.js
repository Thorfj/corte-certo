/* ============================================================
   BARBOZAP — DOSSIE.JS (Core › Dossiê)
   Links, regras, processos e contatos da operação (tabela
   dossie_itens). O conteúdo fica só no banco, porque o repositório
   do site é público. Só a equipe interna lê e edita (RLS).
   ============================================================ */
if (!window.supabase) throw new Error("supabase-js não carregado");

const supabaseCentral = window.supabase.createClient(
  "https://jzqiqrymqbzullysukja.supabase.co",
  "sb_publishable_lqY19MJcqfYcVAABzRgiNg_6h4DIWUO",
);

let itens = [];
// ordem em que as seções aparecem; seções novas vão para o fim, em ordem alfabética
const ORDEM_SECOES = ["Venda e cobrança", "Processo do setup", "Preços e regras", "Pendências", "Acessos e páginas", "Contatos", "Contas especiais"];
function posicaoSecao(s) {
  const i = ORDEM_SECOES.indexOf(s);
  return i === -1 ? ORDEM_SECOES.length : i;
}
let editando = null; // id do item em edição, ou "novo"

function esc(valor) {
  return String(valor ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function slug(texto) {
  return String(texto).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

// texto com quebras de linha e links clicáveis
function formatarConteudo(texto) {
  return esc(texto).replace(/https?:\/\/[^\s<]+/g, (url) => `<a href="${url}" target="_blank" rel="noopener">${url}</a>`);
}

async function checarAcesso() {
  const {
    data: { session },
  } = await supabaseCentral.auth.getSession();
  if (!session) {
    window.location.href = "login-interno.html?volta=dossie.html";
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

async function carregar() {
  const { data, error } = await supabaseCentral
    .from("dossie_itens")
    .select("*")
    .order("secao")
    .order("ordem")
    .order("id");
  if (error) throw error;
  itens = (data || []).sort(
    (a, b) => posicaoSecao(a.secao) - posicaoSecao(b.secao) || a.secao.localeCompare(b.secao) || a.ordem - b.ordem || a.id - b.id,
  );
  renderizar();
}

function secoesExistentes() {
  return [...new Set(itens.map((i) => i.secao))];
}

function formularioItem(item) {
  const i = item || { secao: "", titulo: "", link: "", conteudo: "", ordem: 100 };
  const opcoes = secoesExistentes().map((s) => `<option value="${esc(s)}">`).join("");
  return `
    <form class="resp-card ds-form" data-id="${item ? esc(item.id) : "novo"}">
      <div class="ds-form-linha">
        <label>Seção<input name="secao" class="toolbar-input" list="dsSecoes" required maxlength="80" value="${esc(i.secao)}"></label>
        <label>Ordem<input name="ordem" class="toolbar-input" type="number" value="${esc(i.ordem)}"></label>
      </div>
      <datalist id="dsSecoes">${opcoes}</datalist>
      <label>Título<input name="titulo" class="toolbar-input" required maxlength="160" value="${esc(i.titulo)}"></label>
      <label>Link (opcional)<input name="link" class="toolbar-input" type="url" placeholder="https://..." value="${esc(i.link)}"></label>
      <label>Conteúdo (opcional)<textarea name="conteudo" class="toolbar-input" rows="6" maxlength="10000">${esc(i.conteudo)}</textarea></label>
      <div class="ds-acoes">
        <button type="submit" class="btn btn-primary">Salvar</button>
        <button type="button" class="btn" data-acao="cancelar">Cancelar</button>
        ${item ? '<button type="button" class="btn ds-excluir" data-acao="excluir">Excluir</button>' : ""}
      </div>
    </form>`;
}

function cardItem(i) {
  if (editando === i.id) return formularioItem(i);
  return `
    <article class="resp-card ds-item" data-id="${esc(i.id)}">
      <div class="ds-item-topo">
        <h3>${esc(i.titulo)}</h3>
        <button type="button" class="btn ds-editar" data-acao="editar">Editar</button>
      </div>
      ${i.link ? `<div class="ds-link">
          <a href="${esc(i.link)}" target="_blank" rel="noopener">${esc(i.link)}</a>
          <button type="button" class="os-copiar" data-copiar="${esc(i.link)}">copiar link</button>
        </div>` : ""}
      ${i.conteudo ? `<div class="ds-conteudo">${formatarConteudo(i.conteudo)}</div>
        <button type="button" class="os-copiar" data-copiar="${esc(i.conteudo)}">copiar texto</button>` : ""}
    </article>`;
}

function renderizar() {
  const termo = document.getElementById("dsBusca").value.trim().toLowerCase();
  const visiveis = termo
    ? itens.filter((i) => [i.secao, i.titulo, i.link, i.conteudo].join(" ").toLowerCase().includes(termo))
    : itens;
  const secoes = [...new Set(visiveis.map((i) => i.secao))];

  document.getElementById("dsInfo").textContent = itens.length
    ? `${itens.length} ${itens.length === 1 ? "item" : "itens"} em ${secoesExistentes().length} seções${termo ? ` · ${visiveis.length} encontrado(s)` : ""}.`
    : "O dossiê está vazio. Clique em \"+ Novo item\".";

  document.getElementById("dsIndice").innerHTML = secoes
    .map((s) => `<a href="#sec-${slug(s)}">${esc(s)}</a>`)
    .join("");

  document.getElementById("dsLista").innerHTML =
    (editando === "novo" ? formularioItem(null) : "") +
    secoes
      .map(
        (s) => `
      <section class="ds-secao" id="sec-${slug(s)}">
        <p class="os-grupo-titulo">${esc(s)}</p>
        ${visiveis.filter((i) => i.secao === s).map(cardItem).join("")}
      </section>`,
      )
      .join("");
}

async function salvar(form) {
  const dados = Object.fromEntries(new FormData(form));
  const registro = {
    secao: dados.secao.trim(),
    titulo: dados.titulo.trim(),
    link: dados.link.trim() || null,
    conteudo: dados.conteudo.trim() || null,
    ordem: Number(dados.ordem) || 100,
    atualizado_em: new Date().toISOString(),
  };
  const id = form.dataset.id;
  const { error } =
    id === "novo"
      ? await supabaseCentral.from("dossie_itens").insert(registro)
      : await supabaseCentral.from("dossie_itens").update(registro).eq("id", Number(id));
  if (error) {
    alert("Não foi possível salvar: " + error.message);
    return;
  }
  editando = null;
  await carregar();
}

async function excluir(id) {
  const item = itens.find((i) => i.id === id);
  if (!item || !confirm(`Excluir "${item.titulo}" do dossiê?`)) return;
  const { error } = await supabaseCentral.from("dossie_itens").delete().eq("id", id);
  if (error) {
    alert("Não foi possível excluir: " + error.message);
    return;
  }
  editando = null;
  await carregar();
}

document.addEventListener("DOMContentLoaded", async () => {
  const lista = document.getElementById("dsLista");
  document.getElementById("dsBusca").addEventListener("input", renderizar);
  document.getElementById("dsNovo").addEventListener("click", () => {
    editando = "novo";
    renderizar();
    window.scrollTo({ top: 0, behavior: "smooth" });
    lista.querySelector(".ds-form input[name=secao]")?.focus();
  });

  lista.addEventListener("submit", (e) => {
    e.preventDefault();
    salvar(e.target);
  });

  lista.addEventListener("click", async (e) => {
    const copiar = e.target.closest(".os-copiar");
    if (copiar) {
      const original = copiar.textContent;
      try {
        await navigator.clipboard.writeText(copiar.dataset.copiar);
        copiar.textContent = "copiado";
      } catch {
        copiar.textContent = "não deu";
      }
      setTimeout(() => (copiar.textContent = original), 1500);
      return;
    }
    const botao = e.target.closest("[data-acao]");
    if (!botao) return;
    const alvo = botao.closest("[data-id]");
    const id = alvo.dataset.id === "novo" ? "novo" : Number(alvo.dataset.id);
    if (botao.dataset.acao === "editar") editando = id;
    if (botao.dataset.acao === "cancelar") editando = null;
    if (botao.dataset.acao === "excluir") return excluir(id);
    renderizar();
  });

  try {
    if (await checarAcesso()) await carregar();
  } catch (err) {
    console.error(err);
    document.getElementById("dsInfo").textContent = "Falha ao carregar: " + (err.message || err);
  }
});
