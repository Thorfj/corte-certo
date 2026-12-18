/* ============================================================
   BARBOZAP — ORDENS-MODULO.JS (Core › CRM 2.0 › Operacional)
   Ordens de serviço: os cadastros do formulário do setup
   (/cadastro-setup/, tabela pedidos_setup). A página que usa
   chama OrdensServico.iniciar(clienteSupabase) depois de checar
   o acesso da equipe interna.
   ============================================================ */
window.OrdensServico = (function () {
  let supabaseCentral = null;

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
    // as cobranças do setup aparecem no card da ordem (para ligar no "Liberar acesso")
    if (window.CobrancasSetup) await window.CobrancasSetup.carregar();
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
    // soma as ordens novas e os pedidos de placa novos (pedidos-placa.js)
    const novas = ordensCache.filter((o) => o.status === "novo").length + (window.PedidosPlaca?.qtdNovos() || 0);
    const el = document.getElementById("ordensQtd");
    if (!el) return;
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

  // ---------- cobrança do setup ligada à ordem ----------
  const digitos = (v) => String(v ?? "").replace(/\D/g, "");
  function cobrancas() {
    return window.CobrancasSetup ? window.CobrancasSetup.lista() : [];
  }
  // a cobrança paga desta ordem: mesmo CPF/CNPJ, senão mesmo e-mail
  function cobrancaSugerida(o, livres) {
    const doc = digitos(o.cnpj);
    const email = String(o.email || "").trim().toLowerCase();
    return (
      (doc && livres.find((c) => c.cpf_cnpj === doc)) ||
      livres.find((c) => c.email === email) ||
      null
    );
  }
  function seletorCobranca(o) {
    const livres = cobrancas().filter((c) => c.status === "pago" && !c.barbearia_id);
    const sugerida = cobrancaSugerida(o, livres);
    const fmt = window.CobrancasSetup ? window.CobrancasSetup.formatarDoc : (d) => d;
    return `<label class="os-cobranca-rotulo">Cobrança do setup (paga)
      <select class="os-cobranca toolbar-input" data-id="${esc(o.id)}">
        <option value="">Nenhuma: liberar sem ligar a assinatura</option>
        ${livres
          .map(
            (c) =>
              `<option value="${esc(c.id)}"${sugerida && sugerida.id === c.id ? " selected" : ""}>${esc(c.nome)} · ${esc(fmt(c.cpf_cnpj))} · ${esc(c.email)}</option>`,
          )
          .join("")}
      </select>
    </label>`;
  }

  // Liberar acesso: cria a conta do cliente e manda o e-mail para ele criar a senha
  function acessoOrdem(o) {
    if (o.barbearia_id) {
      const ligada = cobrancas().find((c) => c.pedido_id === o.id || c.barbearia_id === o.barbearia_id);
      const livres = cobrancas().filter((c) => c.status === "pago" && !c.barbearia_id);
      const assinatura = ligada
        ? `<span class="os-assinatura-ok">💳 Assinatura ligada: R$ 67/mês no cartão do cliente, 2ª cobrança 30 dias depois da liberação.</span>`
        : livres.length
          ? `<span class="os-assinatura-falta">Sem assinatura ligada.</span>${seletorCobranca(o)}
             <button type="button" class="btn os-acesso-btn" data-acao="vincular" data-id="${esc(o.id)}">Ligar cobrança</button>`
          : `<span class="os-assinatura-falta">Sem assinatura ligada.</span>`;
      return `<div class="os-acesso os-acesso-ok">
        <span>✅ Acesso liberado em ${esc(formatarDataHora(o.liberado_em))} · barbearia #${esc(o.barbearia_id)}. O cliente recebeu o e-mail para criar a senha.</span>
        <button type="button" class="btn os-acesso-btn" data-acao="reenviar" data-id="${esc(o.id)}">Reenviar e-mail</button>
        <div class="os-assinatura">${assinatura}</div>
      </div>`;
    }
    if (o.status === "cancelado") return "";
    return `<div class="os-acesso">
      <span>Quando o setup estiver pronto, libere o acesso: a conta é criada com os dados abaixo, o 1º mês (30 dias) começa a contar e o cliente recebe um e-mail em <strong>${esc(o.email)}</strong> para criar a senha. Com a cobrança do setup escolhida, a mensalidade de R$ 67 passa a vencer 30 dias depois da liberação, no cartão dele.</span>
      <button type="button" class="btn btn-primary os-acesso-btn" data-acao="liberar" data-id="${esc(o.id)}">Liberar acesso</button>
      <div class="os-assinatura">${seletorCobranca(o)}</div>
    </div>`;
  }

  async function liberarAcesso(btn) {
    const id = Number(btn.dataset.id);
    const acao = btn.dataset.acao;
    const ordem = ordensCache.find((o) => o.id === id);
    if (!ordem) return;
    const sel = btn.closest(".os-acesso").querySelector(".os-cobranca");
    const cobrancaId = sel && sel.value ? Number(sel.value) : null;
    const cob = cobrancaId ? cobrancas().find((c) => c.id === cobrancaId) : null;
    if (acao === "vincular" && !cobrancaId) {
      alert("Escolha a cobrança do setup paga para ligar a esta barbearia.");
      return;
    }
    const pergunta =
      acao === "liberar"
        ? `Liberar o acesso de ${ordem.barbearia}?\n\nA conta é criada agora, os 30 dias inclusos começam a contar e o cliente recebe o e-mail em ${ordem.email} para criar a senha.\n\n` +
          (cob
            ? `Assinatura: a cobrança paga de ${cob.nome} fica ligada a esta barbearia e a 2ª cobrança (R$ 67) vence daqui a 30 dias.`
            : "ATENÇÃO: nenhuma cobrança do setup escolhida. A barbearia fica sem assinatura (o cliente teria que assinar pelo CRM).")
        : acao === "vincular"
          ? `Ligar a cobrança paga de ${cob ? cob.nome : ""} à barbearia #${ordem.barbearia_id}?\n\nA 2ª cobrança (R$ 67) passa a vencer daqui a 30 dias.`
          : `Reenviar o e-mail de primeiro acesso para ${ordem.email}?`;
    if (!confirm(pergunta)) return;

    const original = btn.textContent;
    btn.disabled = true;
    btn.textContent = acao === "liberar" ? "Liberando..." : acao === "vincular" ? "Ligando..." : "Enviando...";
    try {
      const { data, error } = await supabaseCentral.functions.invoke("liberar-acesso", {
        body: { pedido_id: id, acao, cobranca_id: acao === "reenviar" ? null : cobrancaId },
      });
      let msg = data && data.error;
      if (error) {
        try {
          msg = (await error.context.json()).error;
        } catch {
          msg = msg || error.message;
        }
      }
      if (msg) throw new Error(msg);
      if (acao === "liberar" || acao === "vincular") {
        if (data && data.aviso) alert(data.aviso);
        else if (acao === "liberar") alert(`Acesso liberado! ${ordem.email} vai receber o e-mail para criar a senha.` + (data && data.vinculada ? "\n\nAssinatura ligada: a 2ª cobrança vence daqui a 30 dias." : ""));
        else alert("Cobrança ligada. A 2ª cobrança vence daqui a 30 dias.");
        await carregarOrdens();
      } else {
        btn.textContent = "E-mail reenviado!";
        setTimeout(() => {
          btn.textContent = original;
          btn.disabled = false;
        }, 2000);
        return;
      }
    } catch (err) {
      console.error(err);
      alert("Não foi possível: " + err.message);
    }
    btn.disabled = false;
    btn.textContent = original;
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
          ${acessoOrdem(o)}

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
    lista.addEventListener("click", (e) => {
      const btn = e.target.closest(".os-acesso-btn");
      if (btn) liberarAcesso(btn);
    });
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

  let iniciado = false;
  return {
    async iniciar(cliente) {
      supabaseCentral = cliente;
      if (!iniciado) initOrdens();
      iniciado = true;
      await carregarOrdens();
    },
    recarregar: () => carregarOrdens(),
    atualizarContador: () => atualizarContadorOrdens(),
    ordens: () => ordensCache.slice(),
  };
})();
