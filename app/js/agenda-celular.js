/* ============================================================
   BARBOZAP — AGENDA-CELULAR.JS
   Cartão "Agenda no celular" (Configurações › Geral).
   Cada profissional já tem uma agenda no Google da barbearia. Aqui
   o dono (para qualquer barbeiro) ou o próprio barbeiro (só para ele)
   pede para compartilhar essa agenda com um e-mail Google. A função
   agenda_celular_compartilhar() confere a permissão e avisa o n8n,
   que compartilha e grava o resultado (enviada | erro).
   ============================================================ */
const AgendaCelular = (() => {
  const MENSAGENS = {
    sem_acesso: "Você não tem permissão para enviar essa agenda.",
    email_invalido: "Confira o e-mail.",
    google_desconectado: "O Google Agenda da barbearia está desconectado.",
    sem_agenda: "A agenda desse barbeiro ainda não foi criada.",
    aguarde: "Acabamos de enviar. Espere alguns segundos para mandar de novo.",
  };
  const esc = (t) =>
    String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  let barbearia = null;
  let eu = null;
  let pollTimer = null;

  function dataCurta(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) +
      " às " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  }

  function textoStatus(p) {
    if (p.agenda_celular_status === "enviando") return { classe: "", texto: "Enviando o convite..." };
    if (p.agenda_celular_status === "enviada") {
      return { classe: "ok", texto: `Convite enviado para ${p.agenda_celular_email} em ${dataCurta(p.agenda_celular_em)}. Veja "Como ver no celular" abaixo.` };
    }
    if (p.agenda_celular_status === "erro") {
      return { classe: "erro", texto: `Não deu certo: ${p.agenda_celular_erro || "erro no Google"}. Confira o e-mail e tente de novo.` };
    }
    if (!p.agendas) return { classe: "", texto: "A agenda desse barbeiro ainda não foi criada." };
    return { classe: "", texto: "Ainda não enviado." };
  }

  async function carregar() {
    const lista = document.getElementById("ac-lista");
    let q = supabaseClient
      .from("profissionais")
      .select("id, nome, email, agendas, atende_clientes, agenda_celular_email, agenda_celular_status, agenda_celular_em, agenda_celular_erro")
      .eq("barbearia_id", barbearia.id)
      .is("removido_em", null)
      .eq("atende_clientes", true)
      .order("nome", { ascending: true });
    if (eu.acesso !== "admin") q = q.eq("id", eu.id);
    const { data, error } = await q;
    if (error) {
      lista.innerHTML = '<p class="text-secondary">Não foi possível carregar agora.</p>';
      return [];
    }
    lista.innerHTML = (data || []).map((p) => {
      const st = textoStatus(p);
      const pode = !!p.agendas && barbearia.google_calendar_status === "conectado";
      const email = p.agenda_celular_email || p.email || "";
      return `<div class="ac-linha" data-prof="${p.id}">
        <span class="ac-nome">${esc(p.nome)}${p.id === eu.id ? " (você)" : ""}</span>
        <input type="email" aria-label="E-mail Google de ${esc(p.nome)}" placeholder="email@gmail.com" value="${esc(email)}" ${pode ? "" : "disabled"}>
        <button type="button" class="btn btn-primary" data-enviar ${pode && p.agenda_celular_status !== "enviando" ? "" : "disabled"}>
          ${p.agenda_celular_status === "enviada" ? "Enviar de novo" : "Enviar"}
        </button>
        <p class="ac-status ${st.classe}" role="status">${esc(st.texto)}</p>
      </div>`;
    }).join("") || '<p class="text-secondary">Nenhum barbeiro que atende clientes.</p>';
    return data || [];
  }

  // Depois de pedir, confere o resultado algumas vezes (o n8n leva poucos segundos)
  function acompanhar() {
    clearTimeout(pollTimer);
    let tentativas = 0;
    const passo = async () => {
      tentativas += 1;
      const dados = await carregar();
      if (dados.some((p) => p.agenda_celular_status === "enviando") && tentativas < 10) {
        pollTimer = setTimeout(passo, 3000);
      }
    };
    pollTimer = setTimeout(passo, 2500);
  }

  async function enviar(linha) {
    const btn = linha.querySelector("[data-enviar]");
    const status = linha.querySelector(".ac-status");
    const email = linha.querySelector("input").value.trim();
    btn.disabled = true;
    status.className = "ac-status";
    status.textContent = "Enviando o convite...";
    const { data, error } = await supabaseClient.rpc("agenda_celular_compartilhar", {
      p_prof: Number(linha.dataset.prof),
      p_email: email,
    });
    if (error || !data || !data.ok) {
      status.className = "ac-status erro";
      status.textContent = MENSAGENS[data && data.reason] || "Não foi possível enviar agora. Tente de novo.";
      btn.disabled = false;
      return;
    }
    acompanhar();
  }

  async function iniciar(dadosBarbearia, profissional) {
    barbearia = dadosBarbearia;
    eu = profissional;
    const card = document.getElementById("card-agenda-celular");
    if (!card || !barbearia || !eu) return;
    if (eu.acesso !== "admin" && !eu.atende_clientes) return;
    card.classList.remove("hidden");

    const aviso = document.getElementById("ac-aviso");
    const conectado = barbearia.google_calendar_status === "conectado";
    aviso.classList.toggle("hidden", conectado);
    if (!conectado) {
      aviso.textContent = eu.acesso === "admin"
        ? "Conecte o Google Calendar no cartão acima para liberar o envio."
        : "Peça para o dono da barbearia conectar o Google Calendar nas Configurações.";
    }

    document.getElementById("ac-lista").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-enviar]");
      if (btn) enviar(btn.closest(".ac-linha"));
    });
    const dados = await carregar();
    if (dados.some((p) => p.agenda_celular_status === "enviando")) acompanhar();
    if (window.lucide) lucide.createIcons();
  }

  return { iniciar };
})();
