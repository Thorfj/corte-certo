/* ============================================================
   BARBOZAP — PLACA.JS
   Pedido da Placa do balcão (QR code + NFC). O dono preenche os
   dados de entrega, a função solicitar_placa grava em pedidos_placa
   e o pedido aparece no Operacional do CRM 2.0 para a equipe
   montar e enviar a placa.
   ============================================================ */
window.PlacaPedido = (function () {
  // Ideia ainda em validação: o botão "Quero solicitar a minha placa" fica
  // desativado (com cadeado) até virar true. A tabela, a função
  // solicitar_placa e a lista no CRM já estão prontas.
  const PEDIDOS_LIBERADOS = false;

  const STATUS = {
    novo: { titulo: "Pedido recebido", texto: "Já recebemos o seu pedido. Vamos montar a sua página e preparar a placa." },
    producao: { titulo: "Placa em produção", texto: "Estamos criando a sua página e gravando o QR code e o NFC na placa." },
    enviado: { titulo: "Placa enviada", texto: "A sua placa já está a caminho do endereço informado." },
    entregue: { titulo: "Placa entregue", texto: "A sua placa foi entregue. Coloque no balcão e peça para os clientes encostarem o celular ou lerem o QR code." },
  };

  let barbearia = null;
  let pedidoAberto = null;

  const $ = (id) => document.getElementById(id);
  const digitos = (v) => String(v || "").replace(/\D/g, "");

  function esc(v) {
    return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function formatarCep(v) {
    const d = digitos(v).slice(0, 8);
    return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
  }

  function formatarTelefone(v) {
    let d = digitos(v);
    if (d.startsWith("55") && d.length > 11) d = d.slice(2);
    d = d.slice(0, 11);
    if (d.length < 3) return d;
    if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
    return `(${d.slice(0, 2)}) ${d.slice(2, d.length - 4)}-${d.slice(-4)}`;
  }

  function mostrarPedido(pedido) {
    const caixa = $("placa-pedido");
    if (!caixa) return;
    const info = STATUS[pedido?.status];
    if (!info) {
      caixa.classList.add("hidden");
      return;
    }
    const data = new Date(pedido.criado_em).toLocaleDateString("pt-BR");
    const rastreio = pedido.codigo_rastreio
      ? `<span class="eb-pedido-rastreio">Código de rastreio: <strong>${esc(pedido.codigo_rastreio)}</strong></span>`
      : "";
    caixa.innerHTML = `
      <i data-lucide="${pedido.status === "entregue" ? "circle-check" : "package-check"}"></i>
      <div>
        <strong>${info.titulo}</strong>
        <span>${info.texto} Pedido feito em ${data}.</span>
        ${rastreio}
      </div>`;
    caixa.classList.remove("hidden");
    if (typeof lucide !== "undefined") lucide.createIcons();

    // Com pedido em aberto, o botão de pedir vira só um lembrete do status.
    const emAberto = ["novo", "producao", "enviado"].includes(pedido.status);
    document.querySelectorAll("[data-pedir-placa]").forEach((btn) => {
      btn.disabled = emAberto;
      btn.lastChild.textContent = emAberto ? " Placa solicitada" : " Quero solicitar a minha placa";
    });
  }

  async function carregar() {
    const prof = await obterMeuProfissional();
    const [{ data: barb }, { data: pedidos }] = await Promise.all([
      supabaseClient
        .from("barbearias")
        .select("empresa, nome, whatsapp, whatsapp_barbearia, endereco, instagram")
        .eq("id", prof.barbearia_id)
        .maybeSingle(),
      supabaseClient
        .from("pedidos_placa")
        .select("*")
        .eq("barbearia_id", prof.barbearia_id)
        .neq("status", "cancelado")
        .order("criado_em", { ascending: false })
        .limit(1),
    ]);
    barbearia = barb || {};
    pedidoAberto = pedidos?.[0] || null;
    if (pedidoAberto) mostrarPedido(pedidoAberto);
  }

  function abrirForm() {
    const b = barbearia || {};
    $("pl-responsavel").value = b.nome || "";
    $("pl-whatsapp").value = formatarTelefone(b.whatsapp || b.whatsapp_barbearia || "");
    $("pl-cep").value = "";
    $("pl-endereco").value = b.endereco || "";
    $("pl-google").value = "";
    $("pl-instagram").value = b.instagram || "";
    $("pl-obs").value = "";
    $("pl-erro").textContent = "";
    $("modal-placa").classList.remove("hidden");
    const primeiroVazio = ["pl-responsavel", "pl-whatsapp", "pl-cep", "pl-endereco"].map($).find((el) => !el.value.trim());
    (primeiroVazio || $("pl-cep")).focus();
  }

  async function enviar(e) {
    e.preventDefault();
    const erro = $("pl-erro");
    erro.textContent = "";
    const responsavel = $("pl-responsavel").value.trim();
    const whatsapp = digitos($("pl-whatsapp").value);
    const cep = digitos($("pl-cep").value);
    const endereco = $("pl-endereco").value.trim();
    const google = $("pl-google").value.trim();

    if (responsavel.length < 2) return (erro.textContent = "Informe quem vai receber a placa.");
    if (whatsapp.length < 10 || whatsapp.length > 13) return (erro.textContent = "Informe um WhatsApp válido, com DDD.");
    if (cep.length !== 8) return (erro.textContent = "O CEP precisa ter 8 números.");
    if (endereco.length < 5) return (erro.textContent = "Informe o endereço completo de entrega.");
    if (google && !/^https?:\/\//i.test(google)) return (erro.textContent = "O link do Google precisa começar com https://");

    const btn = $("pl-enviar");
    btn.disabled = true;
    btn.textContent = "Enviando...";
    const { data, error } = await supabaseClient.rpc("solicitar_placa", {
      p_responsavel: responsavel,
      p_whatsapp: whatsapp,
      p_cep: cep,
      p_endereco: endereco,
      p_link_google: google || null,
      p_instagram: $("pl-instagram").value.trim() || null,
      p_observacoes: $("pl-obs").value.trim() || null,
    });
    btn.disabled = false;
    btn.textContent = "Enviar pedido";
    if (error) {
      console.error(error);
      erro.textContent = error.message?.includes("dono")
        ? "Só o dono da barbearia pode solicitar a placa."
        : "Não foi possível enviar o pedido. Tente de novo em instantes.";
      return;
    }
    pedidoAberto = data;
    $("modal-placa").classList.add("hidden");
    mostrarPedido(data);
    $("placa-pedido").scrollIntoView({ behavior: "smooth", block: "center" });
  }

  async function iniciar() {
    if (!PEDIDOS_LIBERADOS) return;
    document.querySelectorAll("[data-pedir-placa]").forEach((btn) => {
      btn.disabled = false;
      btn.removeAttribute("title");
      btn.addEventListener("click", abrirForm);
    });
    $("form-placa").addEventListener("submit", enviar);
    $("pl-cep").addEventListener("input", (e) => (e.target.value = formatarCep(e.target.value)));
    $("pl-whatsapp").addEventListener("input", (e) => (e.target.value = formatarTelefone(e.target.value)));
    try {
      await carregar();
    } catch (err) {
      console.error("Erro ao carregar o pedido da placa:", err);
    }
  }

  return { iniciar };
})();
