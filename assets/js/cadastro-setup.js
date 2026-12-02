/* ============================================================
   BARBOZAP — CADASTRO-SETUP.JS
   Formulário do setup: a barbearia que comprou o setup manda tudo o
   que a equipe precisa para configurar a conta. Fotos sobem para o
   bucket privado "pedidos-setup" (pasta = token do envio) e o resto
   vai pela função enviar_pedido_setup, que grava em pedidos_setup.
   ============================================================ */
(function () {
  const SUPABASE_URL = "https://jzqiqrymqbzullysukja.supabase.co";
  const SUPABASE_ANON_KEY = "sb_publishable_lqY19MJcqfYcVAABzRgiNg_6h4DIWUO";
  const BUCKET = "pedidos-setup";
  const MAX_MB = 10;

  const $ = (id) => document.getElementById(id);
  const form = $("csForm");
  const erroEl = $("csErro");
  const btn = $("csEnviar");
  const progresso = $("csProgresso");
  const token = crypto.randomUUID ? crypto.randomUUID() : gerarUuid();

  function gerarUuid() {
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = (crypto.getRandomValues(new Uint8Array(1))[0] & 15) >>> 0;
      return (c === "x" ? r : (r & 3) | 8).toString(16);
    });
  }

  // ---------- e-mail: se não for Gmail, pede um Gmail para o Google Agenda ----------
  const ehGmail = (email) => /@(gmail|googlemail)\.com$/i.test(String(email).trim());
  function atualizarGmail() {
    const email = $("email").value.trim();
    const mostrar = /@/.test(email) && /\.[a-z]{2,}$/i.test(email) && !ehGmail(email);
    $("csGmail").hidden = !mostrar;
    $("gmail").required = mostrar;
  }
  $("email").addEventListener("input", atualizarGmail);
  $("email").addEventListener("blur", atualizarGmail);

  // ---------- arquivos ----------
  const arquivos = { servicos: [], marca: [] };
  function montarArquivos(inputId, listaId, chave, limite) {
    const input = $(inputId);
    const lista = $(listaId);
    function render() {
      lista.innerHTML = "";
      arquivos[chave].forEach((f, i) => {
        const li = document.createElement("li");
        const nome = document.createElement("span");
        nome.textContent = `${f.name} (${(f.size / 1024 / 1024).toFixed(1)} MB)`;
        const remover = document.createElement("button");
        remover.type = "button";
        remover.textContent = "Remover";
        remover.addEventListener("click", () => {
          arquivos[chave].splice(i, 1);
          render();
        });
        li.append(nome, remover);
        lista.appendChild(li);
      });
    }
    input.addEventListener("change", () => {
      const novos = Array.from(input.files || []);
      input.value = "";
      const grandes = novos.filter((f) => f.size > MAX_MB * 1024 * 1024);
      const ok = novos.filter((f) => f.size <= MAX_MB * 1024 * 1024);
      arquivos[chave] = arquivos[chave].concat(ok).slice(0, limite);
      render();
      if (grandes.length) mostrarErro(`Arquivo acima de ${MAX_MB} MB não entra: ${grandes.map((f) => f.name).join(", ")}.`);
    });
  }
  montarArquivos("fotosServicos", "listaServicos", "servicos", 10);
  montarArquivos("fotosMarca", "listaMarca", "marca", 5);

  // ---------- validação ----------
  function mostrarErro(msg, campo) {
    erroEl.textContent = msg;
    erroEl.hidden = false;
    if (campo) {
      campo.classList.add("invalido");
      campo.focus({ preventScroll: true });
      campo.scrollIntoView({ behavior: "smooth", block: "center" });
    } else {
      erroEl.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }
  form.addEventListener("input", (e) => e.target.classList && e.target.classList.remove("invalido"));

  const soDigitos = (v) => String(v || "").replace(/\D/g, "");
  function telefone(v) {
    const d = soDigitos(v);
    if (d.length === 10 || d.length === 11) return "55" + d;
    return d;
  }
  const telefoneValido = (v) => /^55\d{10,11}$/.test(telefone(v));
  const emailValido = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v).trim());

  function validar() {
    const obrig = [
      ["barbearia", "Informe o nome da barbearia."],
      ["endereco", "Informe o endereço da barbearia."],
      ["horario", "Conte os dias e horários de funcionamento."],
      ["responsavel", "Informe o seu nome."],
    ];
    for (const [id, msg] of obrig) {
      if (!$(id).value.trim()) return mostrarErro(msg, $(id)), false;
    }
    if (!telefoneValido($("whatsapp").value)) return mostrarErro("Confira o seu WhatsApp, com DDD.", $("whatsapp")), false;
    if (!emailValido($("email").value)) return mostrarErro("Confira o seu e-mail.", $("email")), false;
    if (!$("csGmail").hidden && !ehGmail($("gmail").value))
      return mostrarErro("Informe um Gmail (termina em @gmail.com) para o Google Agenda.", $("gmail")), false;
    if (!telefoneValido($("whatsappBarbearia").value))
      return mostrarErro("Confira o WhatsApp da barbearia, com DDD.", $("whatsappBarbearia")), false;
    const n = Number.parseInt($("funcionarios").value, 10);
    if (!(n >= 1 && n <= 200)) return mostrarErro("Informe quantas pessoas atendem (1 ou mais).", $("funcionarios")), false;
    if (!$("servicos").value.trim() && !arquivos.servicos.length)
      return mostrarErro("Escreva os serviços ou mande uma foto da tabela de preços.", $("servicos")), false;
    if (!$("termos").checked) return mostrarErro("Para enviar, aceite os Termos de Uso e a Política de Privacidade."), false;
    return true;
  }

  // ---------- envio ----------
  let cliente = null;
  function supabase() {
    if (!cliente) cliente = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    return cliente;
  }

  function nomeSeguro(nome) {
    return String(nome)
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-zA-Z0-9._-]+/g, "-")
      .slice(-60);
  }

  async function enviarArquivos(lista, prefixo) {
    const caminhos = [];
    for (let i = 0; i < lista.length; i += 1) {
      const f = lista[i];
      progresso.textContent = `Enviando ${prefixo === "servicos" ? "tabela de preços" : "fotos"} (${i + 1}/${lista.length})...`;
      const caminho = `${token}/${prefixo}-${i + 1}-${nomeSeguro(f.name)}`;
      const { error } = await supabase().storage.from(BUCKET).upload(caminho, f, {
        contentType: f.type || "application/octet-stream",
        upsert: false,
      });
      if (error) throw error;
      caminhos.push(caminho);
    }
    return caminhos;
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    erroEl.hidden = true;
    atualizarGmail();
    if (!validar()) return;

    btn.disabled = true;
    btn.textContent = "Enviando...";
    try {
      const anexosServicos = await enviarArquivos(arquivos.servicos, "servicos");
      const anexosMarca = await enviarArquivos(arquivos.marca, "marca");
      progresso.textContent = "Salvando cadastro...";
      const insta = $("instagram").value.trim().replace(/^@+/, "").replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/\/.*$/, "");
      const { error } = await supabase().rpc("enviar_pedido_setup", {
        p: {
          token,
          barbearia: $("barbearia").value.trim(),
          cnpj: soDigitos($("cnpj").value) || null,
          endereco: $("endereco").value.trim(),
          instagram: insta || null,
          horario: $("horario").value.trim(),
          responsavel: $("responsavel").value.trim(),
          whatsapp: telefone($("whatsapp").value),
          email: $("email").value.trim().toLowerCase(),
          gmail: $("csGmail").hidden ? null : $("gmail").value.trim().toLowerCase(),
          whatsapp_barbearia: telefone($("whatsappBarbearia").value),
          funcionarios: Number.parseInt($("funcionarios").value, 10),
          dono_atende: form.querySelector('input[name="donoAtende"]:checked').value === "sim",
          equipe: $("equipe").value.trim(),
          servicos: $("servicos").value.trim(),
          anexos_servicos: anexosServicos,
          anexos_marca: anexosMarca,
          observacoes: $("observacoes").value.trim(),
        },
      });
      if (error) throw error;
      form.hidden = true;
      $("csSucesso").hidden = false;
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      console.error(err);
      progresso.textContent = "";
      mostrarErro(
        'Não conseguimos enviar agora. Tente de novo em instantes ou fale com a gente pelo <a href="https://wa.me/554137952535" target="_blank" rel="noopener">WhatsApp</a>.',
      );
      erroEl.innerHTML = erroEl.textContent;
      btn.disabled = false;
      btn.textContent = "Enviar cadastro";
    }
  });
})();
