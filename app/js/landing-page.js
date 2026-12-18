/* ============================================================
   BARBOZAP — LANDING-PAGE.JS
   Aba "Landing page" do CRM: escolhe o link (barbozap.com.br/b/<slug>),
   a apresentação, o endereço e o Instagram, e publica a página.
   Serviços e horários a página pública lê direto do cadastro.
   ============================================================ */

if (typeof lucide !== "undefined") lucide.createIcons();

const SITE = "https://barbozap.com.br";
const SLUG_FORMATO = /^[a-z0-9]([a-z0-9-]{1,38}[a-z0-9])$/;

let barbearia = null;
let slugSalvo = null;
let checagemSlug = 0;

// "Barbearia do João" -> "barbearia-do-joao"
function sugerirSlug(nome) {
  return String(nome || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
}

function limparSlug(valor) {
  return String(valor || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-{2,}/g, "-")
    .slice(0, 40);
}

function limparInstagram(valor) {
  return String(valor || "")
    .trim()
    .replace(/^https?:\/\/(www\.)?instagram\.com\//i, "")
    .replace(/^@/, "")
    .replace(/[/?#].*$/, "")
    .trim();
}

function linkDaPagina(slug) {
  return `${SITE}/b/${slug}`;
}

// ---------------- Link disponível? ----------------
function mostrarHintSlug(texto, tipo) {
  const hint = document.getElementById("lpc-slug-hint");
  hint.textContent = texto;
  hint.className = "field-hint" + (tipo ? ` lpc-hint-${tipo}` : "");
}

async function checarSlug() {
  const slug = document.getElementById("lpc-slug").value;
  const minha = ++checagemSlug;
  if (!slug) {
    mostrarHintSlug("Só letras minúsculas, números e hífen. Ex.: barbearia-do-joao");
    return false;
  }
  if (!SLUG_FORMATO.test(slug)) {
    mostrarHintSlug("Use de 3 a 40 caracteres: letras minúsculas, números e hífen (sem hífen no começo ou no fim).", "erro");
    return false;
  }
  if (slug === slugSalvo) {
    mostrarHintSlug("Este é o seu link atual.", "ok");
    return true;
  }
  const { data, error } = await supabaseClient.rpc("slug_disponivel", { p_slug: slug });
  if (minha !== checagemSlug) return false; // o usuário já digitou outra coisa
  if (error) {
    mostrarHintSlug("Não foi possível conferir agora. Tente salvar mesmo assim.");
    return true;
  }
  if (!data) {
    mostrarHintSlug("Esse link já está em uso. Tente outro.", "erro");
    return false;
  }
  mostrarHintSlug("Link disponível!", "ok");
  return true;
}

let timerSlug = null;
document.getElementById("lpc-slug").addEventListener("input", (e) => {
  const limpo = limparSlug(e.target.value);
  if (limpo !== e.target.value) e.target.value = limpo;
  clearTimeout(timerSlug);
  timerSlug = setTimeout(checarSlug, 400);
});

document.getElementById("lpc-descricao").addEventListener("input", (e) => {
  document.getElementById("lpc-descricao-cont").textContent = e.target.value.length;
});

// ---------------- Avisos ----------------
function mostrarAvisoBot() {
  const aviso = document.getElementById("lpc-aviso-bot");
  let texto = "";
  if (barbearia.status_fluxo !== "Sim") {
    texto = 'O agendamento pela página já funciona. Com o bot desligado, porém, os clientes não recebem lembretes no WhatsApp e o botão "WhatsApp" leva a uma conversa sem resposta automática. Ligue o bot em Mensagens.';
  }
  aviso.textContent = texto;
  aviso.style.display = texto ? "block" : "none";
}

// ---------------- Divulgar (link + QR Code) ----------------
function mostrarDivulgar() {
  const publicada = barbearia.landing_publicada && slugSalvo;
  document.getElementById("lpc-divulgar-vazio").style.display = publicada ? "none" : "block";
  document.getElementById("lpc-divulgar-ok").style.display = publicada ? "block" : "none";
  if (!publicada) return;

  const url = linkDaPagina(slugSalvo);
  const link = document.getElementById("lpc-link");
  link.href = url;
  link.textContent = url.replace(/^https:\/\//, "");
  document.getElementById("lpc-abrir-btn").href = url;

  const qr = document.getElementById("lpc-qr");
  qr.innerHTML = "";
  if (typeof QRCode !== "undefined") {
    new QRCode(qr, {
      // ?o=qr: no relatório, as visitas pelo QR code aparecem separadas
      text: `${url}?o=qr`,
      width: 200,
      height: 200,
      colorDark: "#1c1c1a",
      colorLight: "#ffffff",
      correctLevel: QRCode.CorrectLevel.M,
    });
  }
  document.getElementById("lpc-baixar-qr-btn").style.display =
    typeof QRCode !== "undefined" ? "" : "none";
}

document.getElementById("lpc-copiar-btn").addEventListener("click", async (e) => {
  const btn = e.currentTarget;
  const url = linkDaPagina(slugSalvo);
  try {
    await navigator.clipboard.writeText(url);
  } catch {
    window.prompt("Copie o link:", url);
    return;
  }
  btn.innerHTML = '<i data-lucide="check"></i> Copiado!';
  lucide.createIcons();
  setTimeout(() => {
    btn.innerHTML = '<i data-lucide="copy"></i> Copiar link';
    lucide.createIcons();
  }, 2000);
});

document.getElementById("lpc-baixar-qr-btn").addEventListener("click", () => {
  const canvas = document.querySelector("#lpc-qr canvas");
  if (!canvas) return;
  // QR com margem branca, num tamanho bom pra imprimir
  const tamanho = 800;
  const margem = 64;
  const saida = document.createElement("canvas");
  saida.width = tamanho;
  saida.height = tamanho;
  const ctx = saida.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, tamanho, tamanho);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(canvas, margem, margem, tamanho - margem * 2, tamanho - margem * 2);
  const a = document.createElement("a");
  a.href = saida.toDataURL("image/png");
  a.download = `qrcode-${slugSalvo}.png`;
  a.click();
});

// ---------------- Cores da página ----------------
// O dono escolhe o fundo e o destaque; lp-cores.js calcula texto, cartões e o
// texto do botão para manter o contraste. A prévia usa o mesmo cálculo da página.
const CORES_FUNDO = [
  ["#ffffff", "Branco"],
  ["#f6f1e7", "Creme"],
  ["#eef1f4", "Cinza claro"],
  ["#1f2326", "Grafite"],
  ["#0d0d0d", "Preto"],
  ["#0f1b2d", "Azul-marinho"],
];
const CORES_DESTAQUE = [
  ["#0f8a4f", "Verde"],
  ["#c9a227", "Dourado"],
  ["#b3261e", "Vermelho"],
  ["#1d4ed8", "Azul"],
  ["#e0701a", "Laranja"],
  ["#111111", "Preto"],
];
const cores = { fundo: LPCores.PADRAO.fundo, destaque: LPCores.PADRAO.destaque };

function montarOpcoesCor(containerId, lista, chave) {
  const container = document.getElementById(containerId);
  container.innerHTML = lista
    .map(
      ([cor, nome]) =>
        `<button type="button" class="lpc-cor-opcao" role="radio" data-cor="${cor}" title="${nome}" aria-label="${nome}" style="background:${cor}"></button>`,
    )
    .join("");
  container.querySelectorAll(".lpc-cor-opcao").forEach((btn) => {
    btn.addEventListener("click", () => escolherCor(chave, btn.dataset.cor));
  });
}

function escolherCor(chave, cor) {
  if (!LPCores.valido(cor)) return;
  cores[chave] = cor.toLowerCase();
  atualizarCores();
}

function atualizarCores() {
  [
    ["lpc-fundo-opcoes", "lpc-cor-fundo", "fundo"],
    ["lpc-destaque-opcoes", "lpc-cor-destaque", "destaque"],
  ].forEach(([opcoesId, inputId, chave]) => {
    document.querySelectorAll(`#${opcoesId} .lpc-cor-opcao`).forEach((btn) => {
      btn.setAttribute("aria-checked", String(btn.dataset.cor === cores[chave]));
    });
    document.getElementById(inputId).value = cores[chave];
  });
  const tema = LPCores.aplicar(document.getElementById("lpc-previa"), cores.fundo, cores.destaque);
  const aviso = document.getElementById("lpc-aviso-cores");
  aviso.textContent = tema.parecidas
    ? "O destaque está muito parecido com o fundo. O botão ganha uma borda para aparecer, mas uma cor mais diferente fica melhor."
    : "";
  aviso.style.display = tema.parecidas ? "block" : "none";
}

montarOpcoesCor("lpc-fundo-opcoes", CORES_FUNDO, "fundo");
montarOpcoesCor("lpc-destaque-opcoes", CORES_DESTAQUE, "destaque");
document.getElementById("lpc-cor-fundo").addEventListener("input", (e) => escolherCor("fundo", e.target.value));
document.getElementById("lpc-cor-destaque").addEventListener("input", (e) => escolherCor("destaque", e.target.value));
document.getElementById("lpc-cores-padrao").addEventListener("click", () => {
  cores.fundo = LPCores.PADRAO.fundo;
  cores.destaque = LPCores.PADRAO.destaque;
  atualizarCores();
});
atualizarCores();

// ---------------- Foto de capa (banner) ----------------
// A foto escolhida é reduzida no navegador (até 1600px de largura, JPEG) e só sobe
// para o Storage ao salvar. Fica em landing-banners/<id da barbearia>/.
const BANNER_BUCKET = "landing-banners";
const BANNER_LARGURA_MAX = 1600;
// url = o que está na tela; atual = o que está salvo no banco; arquivo = foto nova ainda não enviada
const banner = { url: null, atual: null, arquivo: null };

function mostrarBanner() {
  const tem = !!banner.url;
  document.getElementById("lpc-banner-previa").classList.toggle("hidden", !tem);
  document.getElementById("lpc-banner-remover").classList.toggle("hidden", !tem);
  document.getElementById("lpc-banner-nome-campo").classList.toggle("hidden", !tem);
  document.getElementById("lpc-banner-btn-texto").textContent = tem ? "Trocar foto" : "Escolher foto";
  if (tem) document.getElementById("lpc-banner-img").src = banner.url;

  // prévia de cores: banner no lugar do círculo com a letra
  const previaBanner = document.getElementById("lpc-previa-banner");
  previaBanner.classList.toggle("hidden", !tem);
  if (tem) previaBanner.src = banner.url;
  document.getElementById("lpc-previa-avatar").classList.toggle("hidden", tem);
  const mostrarNome = !tem || document.getElementById("lpc-banner-mostrar-nome").checked;
  document.getElementById("lpc-previa-nome").classList.toggle("hidden", !mostrarNome);
}

function reduzirFoto(arquivo) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(arquivo);
    img.onload = () => {
      const escala = Math.min(1, BANNER_LARGURA_MAX / img.naturalWidth);
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.naturalWidth * escala);
      canvas.height = Math.round(img.naturalHeight * escala);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("falha ao converter"))), "image/jpeg", 0.85);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("imagem inválida"));
    };
    img.src = url;
  });
}

function caminhoDoBanner(url) {
  const marca = `/object/public/${BANNER_BUCKET}/`;
  const i = String(url || "").indexOf(marca);
  return i >= 0 ? decodeURIComponent(url.slice(i + marca.length)) : null;
}

document.getElementById("lpc-banner-arquivo").addEventListener("change", async (e) => {
  const arquivo = e.target.files && e.target.files[0];
  e.target.value = "";
  const status = document.getElementById("lpc-banner-status");
  status.textContent = "";
  if (!arquivo) return;
  if (!/^image\/(jpeg|png|webp)$/.test(arquivo.type)) {
    status.textContent = "Use uma foto JPG, PNG ou WebP.";
    return;
  }
  if (arquivo.size > 15 * 1024 * 1024) {
    status.textContent = "Foto muito grande (máx. 15 MB).";
    return;
  }
  try {
    banner.arquivo = await reduzirFoto(arquivo);
    if (banner.url && banner.url.startsWith("blob:")) URL.revokeObjectURL(banner.url);
    banner.url = URL.createObjectURL(banner.arquivo);
    status.textContent = "Foto escolhida. Clique em Salvar para publicar.";
    mostrarBanner();
  } catch (err) {
    console.error(err);
    status.textContent = "Não foi possível ler essa foto. Tente outra.";
  }
});

document.getElementById("lpc-banner-remover").addEventListener("click", () => {
  if (banner.url && banner.url.startsWith("blob:")) URL.revokeObjectURL(banner.url);
  banner.url = null;
  banner.arquivo = null;
  document.getElementById("lpc-banner-status").textContent = banner.atual
    ? "Foto removida. Clique em Salvar para confirmar."
    : "";
  mostrarBanner();
});
document.getElementById("lpc-banner-mostrar-nome").addEventListener("change", mostrarBanner);

// envia a foto nova (se houver) e devolve a URL pública que vai para o banco
async function prepararBanner() {
  if (!banner.url) return null;
  if (!banner.arquivo) return banner.atual;
  const caminho = `${barbearia.id}/banner-${Date.now()}.jpg`;
  const { error } = await supabaseClient.storage
    .from(BANNER_BUCKET)
    .upload(caminho, banner.arquivo, { contentType: "image/jpeg", cacheControl: "31536000", upsert: false });
  if (error) throw error;
  return supabaseClient.storage.from(BANNER_BUCKET).getPublicUrl(caminho).data.publicUrl;
}

// ---------------- Carregar / salvar ----------------
async function carregar() {
  const barbeariaId = await obterBarbeariaId();
  const { data, error } = await supabaseClient
    .from("barbearias")
    .select("id, empresa, slug, landing_publicada, landing_descricao, endereco, instagram, whatsapp_barbearia, status_fluxo, landing_cor_fundo, landing_cor_destaque, landing_banner_url, landing_banner_mostrar_nome")
    .eq("id", barbeariaId)
    .single();
  if (error) throw error;
  barbearia = data;
  slugSalvo = data.slug;

  document.getElementById("lpc-slug").value = data.slug || sugerirSlug(data.empresa);
  document.getElementById("lpc-descricao").value = data.landing_descricao || "";
  document.getElementById("lpc-descricao-cont").textContent = (data.landing_descricao || "").length;
  document.getElementById("lpc-endereco").value = data.endereco || "";
  document.getElementById("lpc-instagram").value = data.instagram ? "@" + data.instagram : "";
  // primeira vez: já deixa marcado pra publicar
  document.getElementById("lpc-publicada").checked = data.slug ? !!data.landing_publicada : true;

  cores.fundo = LPCores.valido(data.landing_cor_fundo) ? data.landing_cor_fundo.toLowerCase() : LPCores.PADRAO.fundo;
  cores.destaque = LPCores.valido(data.landing_cor_destaque) ? data.landing_cor_destaque.toLowerCase() : LPCores.PADRAO.destaque;
  document.getElementById("lpc-previa-nome").textContent = data.empresa || "Sua barbearia";
  document.getElementById("lpc-previa-avatar").textContent = iniciaisPrevia(data.empresa);
  atualizarCores();

  banner.url = data.landing_banner_url || null;
  banner.atual = banner.url;
  banner.arquivo = null;
  document.getElementById("lpc-banner-mostrar-nome").checked = data.landing_banner_mostrar_nome !== false;
  mostrarBanner();

  mostrarAvisoBot();
  mostrarDivulgar();
  checarSlug();
}

function iniciaisPrevia(nome) {
  const palavras = String(nome || "").trim().split(/\s+/).filter(Boolean);
  const uteis = palavras.filter((w) => !/^(barbearia|barber|shop|do|da|de|dos|das)$/i.test(w));
  const base = uteis.length ? uteis : palavras;
  return base.slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "B";
}

document.getElementById("lpc-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const erroEl = document.getElementById("lpc-erro");
  const okEl = document.getElementById("lpc-sucesso");
  const btn = document.getElementById("lpc-salvar-btn");
  erroEl.style.display = "none";
  okEl.style.display = "none";

  const slug = document.getElementById("lpc-slug").value;
  if (!(await checarSlug())) {
    erroEl.textContent = "Escolha um endereço válido e disponível para a página.";
    erroEl.style.display = "block";
    return;
  }

  const dados = {
    slug,
    landing_descricao: document.getElementById("lpc-descricao").value.trim() || null,
    endereco: document.getElementById("lpc-endereco").value.trim() || null,
    instagram: limparInstagram(document.getElementById("lpc-instagram").value) || null,
    landing_publicada: document.getElementById("lpc-publicada").checked,
    // cores padrão ficam nulas: se o padrão do Barbozap mudar, a página acompanha
    landing_cor_fundo: cores.fundo === LPCores.PADRAO.fundo ? null : cores.fundo,
    landing_cor_destaque: cores.destaque === LPCores.PADRAO.destaque ? null : cores.destaque,
  };

  btn.disabled = true;
  btn.textContent = "Salvando...";
  try {
    dados.landing_banner_url = await prepararBanner();
  } catch (err) {
    console.error(err);
    btn.disabled = false;
    btn.textContent = "Salvar";
    erroEl.textContent = "Não foi possível enviar a foto de capa. Tente de novo.";
    erroEl.style.display = "block";
    return;
  }
  dados.landing_banner_mostrar_nome = document.getElementById("lpc-banner-mostrar-nome").checked;
  const { error } = await supabaseClient.from("barbearias").update(dados).eq("id", barbearia.id);
  btn.disabled = false;
  btn.textContent = "Salvar";

  if (error) {
    console.error(error);
    erroEl.textContent =
      error.code === "23505"
        ? "Esse link acabou de ser usado por outra barbearia. Tente outro."
        : error.code === "23514"
          ? "Esse endereço não pode ser usado. Tente outro."
          : "Não foi possível salvar agora. Tente de novo.";
    erroEl.style.display = "block";
    return;
  }

  Object.assign(barbearia, dados);
  slugSalvo = slug;
  // foto antiga trocada ou removida: apaga do Storage (sem travar se falhar)
  const antigo = caminhoDoBanner(banner.atual);
  if (antigo && banner.atual !== dados.landing_banner_url) {
    supabaseClient.storage.from(BANNER_BUCKET).remove([antigo]).catch(() => {});
  }
  if (banner.url && banner.url.startsWith("blob:")) URL.revokeObjectURL(banner.url);
  banner.atual = dados.landing_banner_url;
  banner.url = banner.atual;
  banner.arquivo = null;
  document.getElementById("lpc-banner-status").textContent = "";
  mostrarBanner();
  document.getElementById("lpc-instagram").value = dados.instagram ? "@" + dados.instagram : "";
  okEl.textContent = dados.landing_publicada ? "Página salva e publicada." : "Página salva (não publicada).";
  okEl.style.display = "block";
  mostrarHintSlug("Este é o seu link atual.", "ok");
  mostrarDivulgar();
});

// ---------------- Início ----------------
(async () => {
  try {
    const session = await checarSessao();
    if (!session) return;
    await aplicarTemaUsuario();
    await carregarNomeBarbearia();
    await carregar();
  } catch (err) {
    console.error(err);
    const erroEl = document.getElementById("lpc-erro");
    erroEl.textContent = "Não foi possível carregar a página agora.";
    erroEl.style.display = "block";
  }
})();
