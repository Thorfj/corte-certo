/* ============================================================
   BARBOZAP — PEDIDOS-PLACA.JS (Core › CRM 2.0 › Operacional)
   Pedidos da Placa do balcão (QR code + NFC), feitos pelas
   barbearias em /app/placa/ (tabela pedidos_placa). A equipe
   cria a página, grava QR code e NFC, monta e envia a placa:
   novo -> em produção -> enviado -> entregue (ou cancelado).
   ============================================================ */
window.PedidosPlaca = (function () {
  let cliente = null;
  let pedidos = [];
  let iniciado = false;

  const STATUS = {
    novo: "Novo",
    producao: "Em produção",
    enviado: "Enviado",
    entregue: "Entregue",
    cancelado: "Cancelado",
  };

  function esc(v) {
    return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  const dataCurta = (iso) =>
    new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

  function formatarTelefone(d) {
    const local = String(d || "").startsWith("55") ? String(d).slice(2) : String(d || "");
    if (local.length < 10) return d || "";
    return `(${local.slice(0, 2)}) ${local.slice(2, -4)}-${local.slice(-4)}`;
  }
  const formatarCep = (c) => (c && c.length === 8 ? `${c.slice(0, 5)}-${c.slice(5)}` : c || "");

  function linkSeguro(url) {
    return /^https?:\/\//i.test(url || "") ? url : "";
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

  const qtdNovos = () => pedidos.filter((p) => p.status === "novo").length;

  async function carregar() {
    const { data, error } = await cliente
      .from("pedidos_placa")
      .select("*, barbearias(empresa, slug)")
      .order("criado_em", { ascending: false })
      .limit(200);
    if (error) {
      console.error(error);
      document.getElementById("placaInfo").textContent = "Erro ao carregar os pedidos de placa.";
      return;
    }
    pedidos = data || [];
    renderizar();
    window.OrdensServico?.atualizarContador?.();
  }

  function renderizar() {
    const lista = document.getElementById("placaLista");
    const filtro = document.getElementById("placaFiltro")?.value || "abertos";
    const visiveis = pedidos.filter((p) =>
      filtro === "todos" ? true : filtro === "abertos" ? ["novo", "producao", "enviado"].includes(p.status) : p.status === filtro,
    );
    const novos = qtdNovos();
    const producao = pedidos.filter((p) => p.status === "producao").length;
    const enviados = pedidos.filter((p) => p.status === "enviado").length;
    document.getElementById("placaInfo").textContent = pedidos.length
      ? `${novos} ${novos === 1 ? "novo" : "novos"} · ${producao} em produção · ${enviados} ${enviados === 1 ? "enviado" : "enviados"}`
      : "Nenhum pedido de placa ainda.";
    if (!visiveis.length) {
      lista.innerHTML = pedidos.length ? `<p class="text-secondary">Nenhum pedido neste filtro.</p>` : "";
      return;
    }
    lista.innerHTML = `
      <div class="table-wrap">
        <table class="cob-tabela placa-tabela">
          <thead><tr><th>Barbearia</th><th>Entrega</th><th>Links da página</th><th>Status</th><th></th></tr></thead>
          <tbody>
            ${visiveis
              .map((p) => {
                const google = linkSeguro(p.link_google);
                const insta = String(p.instagram || "").replace(/^@/, "");
                const endereco = `${p.endereco_entrega} · CEP ${formatarCep(p.cep)}`;
                return `
              <tr data-id="${esc(p.id)}">
                <td><strong>${esc(p.barbearias?.empresa || "Barbearia #" + p.barbearia_id)}</strong>
                  <span class="lt-sub">pedido em ${esc(dataCurta(p.criado_em))}</span>
                  ${p.observacoes ? `<span class="lt-sub placa-obs">“${esc(p.observacoes)}”</span>` : ""}</td>
                <td>${esc(p.responsavel)}
                  <span class="lt-sub"><a href="https://wa.me/${esc(p.whatsapp)}" target="_blank" rel="noopener">${esc(formatarTelefone(p.whatsapp))}</a></span>
                  <span class="lt-sub">${esc(endereco)}</span></td>
                <td>${google ? `<a href="${esc(google)}" target="_blank" rel="noopener">Google</a>` : `<span class="lt-sub">Google: procurar</span>`}
                  ${insta ? `<span class="lt-sub"><a href="https://instagram.com/${esc(encodeURIComponent(insta))}" target="_blank" rel="noopener">@${esc(insta)}</a></span>` : ""}
                  ${p.barbearias?.slug ? `<span class="lt-sub"><a href="/b/${esc(p.barbearias.slug)}/" target="_blank" rel="noopener">página de agendamento</a></span>` : ""}</td>
                <td>
                  <select class="toolbar-input os-select" data-placa="status" aria-label="Status do pedido">
                    ${Object.entries(STATUS)
                      .map(([v, r]) => `<option value="${v}"${v === p.status ? " selected" : ""}>${r}</option>`)
                      .join("")}
                  </select>
                  <input class="toolbar-input placa-rastreio" data-placa="rastreio" maxlength="60" placeholder="Código de rastreio" value="${esc(p.codigo_rastreio || "")}">
                </td>
                <td><div class="cob-acoes">
                  <button type="button" class="btn btn-sm" data-placa="copiar-endereco">Copiar endereço</button>
                </div></td>
              </tr>`;
              })
              .join("")}
          </tbody>
        </table>
      </div>`;
  }

  async function salvar(id, campos, el) {
    el.disabled = true;
    const { error } = await cliente.from("pedidos_placa").update(campos).eq("id", id);
    el.disabled = false;
    if (error) {
      console.error(error);
      alert("Não foi possível salvar: " + error.message);
      return carregar();
    }
    const p = pedidos.find((x) => x.id === id);
    if (p) Object.assign(p, campos);
    renderizar();
    window.OrdensServico?.atualizarContador?.();
  }

  function init() {
    iniciado = true;
    document.getElementById("placaFiltro").addEventListener("change", renderizar);
    document.getElementById("placaAtualizar").addEventListener("click", carregar);
    const lista = document.getElementById("placaLista");
    lista.addEventListener("change", (e) => {
      const tr = e.target.closest("tr[data-id]");
      if (!tr) return;
      const id = Number(tr.dataset.id);
      if (e.target.dataset.placa === "status") salvar(id, { status: e.target.value }, e.target);
      if (e.target.dataset.placa === "rastreio") salvar(id, { codigo_rastreio: e.target.value.trim() || null }, e.target);
    });
    lista.addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-placa='copiar-endereco']");
      if (!btn) return;
      const p = pedidos.find((x) => x.id === Number(btn.closest("tr").dataset.id));
      if (p) copiar(btn, `${p.responsavel}\n${p.endereco_entrega}\nCEP ${formatarCep(p.cep)}\nWhatsApp ${formatarTelefone(p.whatsapp)}`);
    });
  }

  return {
    async iniciar(c) {
      cliente = c;
      if (!iniciado) init();
      await carregar();
    },
    qtdNovos,
  };
})();
