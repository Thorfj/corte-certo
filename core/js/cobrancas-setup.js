/* ============================================================
   BARBOZAP — COBRANCAS-SETUP.JS (Core › CRM 2.0 › Operacional)
   Cobrança do setup com recorrência: cada cliente ganha uma
   assinatura própria no Asaas (R$ 67/mês) cuja 1ª fatura é de
   R$ 200 (R$ 133 de setup + R$ 67 do 1º mês). Pagando no cartão,
   os meses seguintes são cobrados sozinhos no mesmo cartão.
   Quem fala com o Asaas é a Edge Function cobranca-setup.
   No "Liberar acesso" da ordem, a cobrança paga é ligada à
   barbearia e a 2ª cobrança vence 30 dias depois da liberação.
   ============================================================ */
window.CobrancasSetup = (function () {
  let cliente = null;
  let cobrancas = [];
  let iniciado = false;

  const STATUS = {
    aguardando: "Aguardando pagamento",
    pago: "Paga",
    vinculado: "Paga · ligada à barbearia",
    cancelado: "Cancelada",
  };

  const esc = (v) =>
    String(v ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  const soDigitos = (v) => String(v ?? "").replace(/\D/g, "");
  const dataCurta = (iso) =>
    iso ? new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" }) : "";

  function formatarDoc(d) {
    d = soDigitos(d);
    if (d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
    if (d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5");
    return d;
  }

  async function chamar(body) {
    const { data, error } = await cliente.functions.invoke("cobranca-setup", { body });
    let msg = data && data.error;
    if (error) {
      try {
        msg = (await error.context.json()).error;
      } catch {
        msg = msg || error.message;
      }
    }
    if (msg) throw new Error(msg);
    return data;
  }

  // ---------- mensagem pronta (texto editável no Dossiê, com {link}) ----------
  const MENSAGEM_PADRAO =
    "Oi! Que bom que você vai começar com o Barbozap 💈\n\n" +
    "O setup custa R$ 200 e já inclui:\n" +
    "• toda a configuração feita pela nossa equipe (serviços, horários, equipe, WhatsApp e agenda Google)\n" +
    "• o 1º mês de uso\n\n" +
    "Pode pagar no cartão por este link:\n{link}\n\n" +
    "A partir do 2º mês, a mensalidade de R$ 67 é cobrada automaticamente no mesmo cartão, 30 dias depois de liberarmos o seu acesso. Você não precisa fazer mais nada.\n\n" +
    "Assim que o pagamento confirmar, te mando o formulário para a gente começar a configuração.";

  // link da página de pagamento do Barbozap (só cartão, sem a página do Asaas)
  const linkPagamento = (c) =>
    c.token && c.forma !== "cartao_pix" ? `https://barbozap.com.br/pagamento/?c=${c.token}` : c.fatura_url || "";

  async function mensagemPronta(c) {
    let modelo = MENSAGEM_PADRAO;
    try {
      const { data } = await cliente.from("dossie_itens").select("titulo, conteudo");
      const item = (data || []).find((i) => /mensagem pronta.*cobrar/i.test(i.titulo) && /\{link\}/.test(i.conteudo || ""));
      if (item) modelo = item.conteudo;
    } catch (e) {
      console.error(e);
    }
    let texto = modelo.replace(/\{link\}/g, linkPagamento(c));
    if (c.forma === "cartao_pix") {
      texto = texto.replace("Pode pagar no cartão por este link:", "Pode pagar por este link (cartão ou Pix):");
      texto = texto.replace(
        /A partir do 2º mês[^\n]*/,
        "Pagando no cartão, a mensalidade de R$ 67 passa a ser cobrada automaticamente nele a partir do 2º mês (30 dias depois de liberarmos o seu acesso). No Pix, a gente te manda a fatura todo mês.",
      );
    }
    return texto;
  }

  async function copiar(btn, texto) {
    const original = btn.textContent;
    try {
      await navigator.clipboard.writeText(texto);
      btn.textContent = "Copiado!";
    } catch {
      btn.textContent = "Não deu para copiar";
    }
    setTimeout(() => (btn.textContent = original), 1500);
  }

  // mensagem do formulário do setup (a mesma que o n8n manda sozinho depois do pagamento)
  const MENSAGEM_FORMULARIO =
    "Oi! Pagamento do setup confirmado, obrigado 🙌\n\n" +
    "Para eu configurar o Barbozap da sua barbearia, preencha este formulário (leva uns 5 minutos):\n" +
    "https://barbozap.com.br/cadastro-setup/" +
    "\n\nSe tiver a tabela de preços em foto, pode mandar por lá mesmo.";

  // ---------- dados ----------
  async function carregar() {
    if (!cliente) return cobrancas;
    const { data, error } = await cliente
      .from("cobrancas_setup")
      .select("*")
      .order("criado_em", { ascending: false })
      .limit(100);
    if (error) {
      console.error(error);
      return cobrancas;
    }
    cobrancas = data || [];
    renderizar();
    return cobrancas;
  }

  // ---------- tela ----------
  function renderizar() {
    const lista = document.getElementById("cobLista");
    if (!lista) return;
    const mostrarCanceladas = document.getElementById("cobVerCanceladas")?.checked;
    const visiveis = cobrancas.filter((c) => mostrarCanceladas || c.status !== "cancelado");
    const aguardando = cobrancas.filter((c) => c.status === "aguardando").length;
    const pagas = cobrancas.filter((c) => c.status === "pago").length;
    const semFormulario = cobrancas.filter((c) => c.formulario_erro && !c.formulario_enviado_em).length;
    document.getElementById("cobInfo").textContent = cobrancas.length
      ? `${aguardando} aguardando pagamento · ${pagas} ${pagas === 1 ? "paga esperando" : "pagas esperando"} o "Liberar acesso".` +
        (semFormulario ? ` ⚠ ${semFormulario} com formulário NÃO enviado.` : "")
      : "Nenhuma cobrança gerada ainda.";
    if (!visiveis.length) {
      lista.innerHTML = "";
      return;
    }
    lista.innerHTML = `
      <div class="table-wrap">
        <table class="cob-tabela">
          <thead><tr><th>Cliente</th><th>CPF/CNPJ</th><th>Forma</th><th>Status</th><th>Criada</th><th></th></tr></thead>
          <tbody>
            ${visiveis
              .map(
                (c) => `
              <tr data-id="${esc(c.id)}">
                <td><strong>${esc(c.nome)}</strong><span class="lt-sub">${esc(c.email)}</span></td>
                <td>${esc(formatarDoc(c.cpf_cnpj))}</td>
                <td>${c.forma === "cartao_pix" ? "Cartão ou Pix" : "Cartão (recorrente)"}</td>
                <td><span class="cob-status cob-${esc(c.status)}">${esc(STATUS[c.status] || c.status)}</span>${
                  c.pago_em ? `<span class="lt-sub">paga em ${esc(dataCurta(c.pago_em))}</span>` : ""
                }${
                  c.formulario_enviado_em
                    ? `<span class="lt-sub">formulário enviado ${esc(dataCurta(c.formulario_enviado_em))}</span>`
                    : c.formulario_erro
                      ? `<span class="lt-sub cob-form-erro">⚠ Formulário NÃO enviado: ${esc(c.formulario_erro)}</span>`
                    : c.status === "pago"
                      ? `<span class="lt-sub">formulário: envio automático em até 2 min</span>`
                      : ""
                }${c.barbearia_id ? `<span class="lt-sub">barbearia #${esc(c.barbearia_id)}</span>` : ""}</td>
                <td>${esc(dataCurta(c.criado_em))}</td>
                <td><div class="cob-acoes">
                  ${
                    c.status === "aguardando"
                      ? `<button type="button" class="btn btn-sm" data-cob="mensagem">Copiar mensagem</button>
                         <button type="button" class="btn btn-sm" data-cob="link">Copiar link</button>
                         <button type="button" class="btn btn-sm" data-cob="atualizar" title="Confere no Asaas se já foi paga">Conferir</button>
                         <button type="button" class="btn btn-sm cob-cancelar" data-cob="cancelar">Cancelar</button>`
                      : `${
                          c.formulario_erro && !c.formulario_enviado_em
                            ? `<button type="button" class="btn btn-sm" data-cob="form-reenviar" title="O envio automático tenta de novo em até 2 min">Tentar de novo</button>
                               <button type="button" class="btn btn-sm" data-cob="form-msg">Copiar msg do formulário</button>
                               <button type="button" class="btn btn-sm" data-cob="form-manual">Já mandei na mão</button>`
                            : ""
                        }${
                          c.fatura_url
                            ? `<a class="btn btn-sm" href="${esc(c.fatura_url)}" target="_blank" rel="noopener" title="Fatura no Asaas">Ver no Asaas</a>`
                            : ""
                        }`
                  }
                </div></td>
              </tr>`,
              )
              .join("")}
          </tbody>
        </table>
      </div>`;
  }

  function abrirForm(dados = {}) {
    const form = document.getElementById("cobForm");
    form.reset();
    form.classList.remove("hidden");
    document.getElementById("cobResultado").classList.add("hidden");
    form.elements.nome.value = dados.nome || "";
    form.elements.whatsapp.value = dados.whatsapp || "";
    form.elements.email.value = dados.email || "";
    form.elements.cpf_cnpj.value = dados.cpf_cnpj || "";
    form.elements.cep.value = dados.cep || "";
    form.elements.numero_endereco.value = dados.numero_endereco || "";
    form.dataset.leadId = dados.lead_id || "";
    document.getElementById("cobNova").classList.add("hidden");
    form.scrollIntoView({ behavior: "smooth", block: "center" });
    // foco no primeiro campo obrigatório que ficou vazio
    const vazio = ["nome", "cpf_cnpj", "email", "cep", "numero_endereco"].find((n) => !form.elements[n].value);
    (vazio ? form.elements[vazio] : form.querySelector('button[type="submit"]')).focus();
  }

  function fecharForm() {
    document.getElementById("cobForm").classList.add("hidden");
    document.getElementById("cobNova").classList.remove("hidden");
  }

  async function gerar(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const btn = form.querySelector('button[type="submit"]');
    const corpo = {
      acao: "criar",
      nome: form.elements.nome.value.trim(),
      cpf_cnpj: soDigitos(form.elements.cpf_cnpj.value),
      email: form.elements.email.value.trim(),
      whatsapp: soDigitos(form.elements.whatsapp.value),
      cep: soDigitos(form.elements.cep.value),
      numero_endereco: form.elements.numero_endereco.value.trim(),
      forma: form.elements.forma.value,
      lead_id: Number(form.dataset.leadId) || null,
    };
    if (![11, 14].includes(corpo.cpf_cnpj.length)) {
      alert("Confira o CPF (11 números) ou CNPJ (14 números).");
      form.elements.cpf_cnpj.focus();
      return;
    }
    if (corpo.cep.length !== 8) {
      alert("Confira o CEP (8 números).");
      form.elements.cep.focus();
      return;
    }
    if (!corpo.numero_endereco) {
      alert("Informe o número do endereço.");
      form.elements.numero_endereco.focus();
      return;
    }
    btn.disabled = true;
    btn.textContent = "Gerando no Asaas...";
    try {
      const res = await chamar(corpo);
      await carregar();
      form.classList.add("hidden");
      const box = document.getElementById("cobResultado");
      box.classList.remove("hidden");
      box.dataset.id = res.id;
      const nova = cobrancas.find((x) => x.id === res.id);
      const link = nova ? linkPagamento(nova) : res.fatura_url || "";
      document.getElementById("cobResultadoLink").textContent = link;
      document.getElementById("cobResultadoLink").href = link || "#";
      document.getElementById("cobNova").classList.remove("hidden");
      if (corpo.lead_id && window.CRM2 && window.CRM2.registrarAtividade) {
        window.CRM2.registrarAtividade(corpo.lead_id, "mensagem", "Cobrança do setup gerada no Asaas (R$ 200, recorrente).").catch(console.error);
      }
    } catch (err) {
      alert("Não foi possível gerar a cobrança: " + err.message);
    }
    btn.disabled = false;
    btn.textContent = "Gerar cobrança no Asaas";
  }

  async function acaoLinha(btn) {
    const tr = btn.closest("tr");
    const c = cobrancas.find((x) => x.id === Number(tr.dataset.id));
    if (!c) return;
    const acao = btn.dataset.cob;
    if (acao === "mensagem") return copiar(btn, await mensagemPronta(c));
    if (acao === "link") return copiar(btn, linkPagamento(c));
    if (acao === "form-msg") return copiar(btn, MENSAGEM_FORMULARIO);
    if (acao === "form-reenviar" || acao === "form-manual") {
      btn.disabled = true;
      const { error } = await cliente.rpc("formulario_setup_acao", {
        p_id: c.id,
        p_acao: acao === "form-reenviar" ? "reenviar" : "manual",
      });
      if (error) {
        alert("Não foi possível: " + error.message);
        btn.disabled = false;
        return;
      }
      return carregar();
    }
    if (acao === "cancelar" && !confirm(`Cancelar a cobrança de ${c.nome}? A assinatura é apagada no Asaas e o link deixa de funcionar.`)) return;
    const original = btn.textContent;
    btn.disabled = true;
    btn.textContent = "...";
    try {
      const res = await chamar({ acao, id: c.id });
      if (acao === "atualizar" && res.status === "aguardando") {
        btn.textContent = "Ainda não pago";
        setTimeout(() => {
          btn.textContent = original;
          btn.disabled = false;
        }, 1800);
        return;
      }
      await carregar();
      if (window.OrdensServico) window.OrdensServico.recarregar().catch(console.error);
    } catch (err) {
      alert("Não foi possível: " + err.message);
      btn.disabled = false;
      btn.textContent = original;
    }
  }

  function init() {
    document.getElementById("cobNova").addEventListener("click", () => abrirForm());
    document.getElementById("cobFormCancelar").addEventListener("click", fecharForm);
    document.getElementById("cobForm").addEventListener("submit", gerar);
    document.getElementById("cobVerCanceladas").addEventListener("change", renderizar);
    document.getElementById("cobLista").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-cob]");
      if (btn) acaoLinha(btn);
    });
    document.getElementById("cobResultadoMensagem").addEventListener("click", async (e) => {
      const c = cobrancas.find((x) => x.id === Number(document.getElementById("cobResultado").dataset.id));
      if (c) copiar(e.currentTarget, await mensagemPronta(c));
    });
    document.getElementById("cobResultadoCopiarLink").addEventListener("click", (e) =>
      copiar(e.currentTarget, document.getElementById("cobResultadoLink").textContent),
    );
  }

  return {
    async iniciar(c) {
      cliente = c;
      if (!iniciado) init();
      iniciado = true;
      // a lista é carregada junto com as ordens (OrdensServico.carregarOrdens)
    },
    carregar,
    lista: () => cobrancas.slice(),
    abrirForm,
    formatarDoc,
  };
})();
