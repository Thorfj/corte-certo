/* ============================================================
   BARBOZAP — CAIXA.JS
   Fechamento do caixa do dia.

   Os números vêm do banco (RPC caixa_resumo), que soma o que foi
   recebido no dia por forma de pagamento. Aqui o dono informa o troco
   do início do dia e o dinheiro que contou na gaveta; a diferença é
   contado − (troco + entradas em dinheiro). O fechamento fica salvo
   (RPC caixa_fechar) e pode ser refeito se algo mudar depois.
   ============================================================ */

if (typeof lucide !== "undefined") lucide.createIcons();

const CX_FORMAS = [
  ["dinheiro", "Dinheiro"],
  ["pix", "Pix"],
  ["debito", "Cartão de débito"],
  ["credito", "Cartão de crédito"],
  ["outro", "Outro"],
  ["nao_informada", "Não informada"],
];

const cxMoeda = (v) =>
  Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const cxIso = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const cxEsc = (t) =>
  String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function cxDataBr(iso) {
  const [a, m, d] = String(iso).split("-");
  return `${d}/${m}/${a}`;
}

function cxDiaSemana(iso) {
  const [a, m, d] = iso.split("-").map(Number);
  return new Date(a, m - 1, d).toLocaleDateString("pt-BR", { weekday: "long" });
}

function cxDataHora(ts) {
  const d = new Date(ts);
  return `${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} às ${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
}

// "1.234,56", "95", "95,5", "R$ 20" → número; vazio → null; inválido → NaN
function cxLerValor(txt) {
  let s = String(txt || "").replace(/R\$|\s/g, "");
  if (!s) return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return NaN;
  return Number(s);
}

const cxValorCampo = (v) => (v == null ? "" : Number(v).toFixed(2).replace(".", ","));

const el = (id) => document.getElementById(id);

const estado = { dia: null, atual: null, fechamento: null };

// ---------------- Dia ----------------
function hojeIso() {
  return cxIso(new Date());
}

function mudarDia(iso) {
  const hoje = hojeIso();
  if (!iso || iso > hoje) iso = hoje;
  estado.dia = iso;
  el("cx-data").value = iso;
  el("cx-data").max = hoje;
  el("cx-proximo").disabled = iso >= hoje;
  el("cx-hoje").classList.toggle("active", iso === hoje);
  carregar();
}

function somarDias(iso, n) {
  const [a, m, d] = iso.split("-").map(Number);
  return cxIso(new Date(a, m - 1, d + n));
}

el("cx-anterior").addEventListener("click", () => mudarDia(somarDias(estado.dia, -1)));
el("cx-proximo").addEventListener("click", () => mudarDia(somarDias(estado.dia, 1)));
el("cx-hoje").addEventListener("click", () => mudarDia(hojeIso()));
el("cx-data").addEventListener("change", (e) => e.target.value && mudarDia(e.target.value));

// ---------------- Carregamento ----------------
let carregamento = 0;

async function carregar() {
  const meu = ++carregamento;
  const dia = estado.dia;
  el("cx-erro").classList.add("hidden");
  el("cx-form-erro").classList.add("hidden");

  try {
    const [resumo, atend] = await Promise.all([
      supabaseClient.rpc("caixa_resumo", { p_dia: dia }),
      carregarAtendimentos(dia),
    ]);
    if (meu !== carregamento) return;
    if (resumo.error) throw resumo.error;
    const r = resumo.data || {};
    if (!r.ok) {
      throw new Error(r.reason === "sem_acesso" ? "Só o administrador pode ver o caixa." : "Não foi possível carregar o caixa.");
    }
    estado.atual = r.atual;
    estado.fechamento = r.fechamento || null;

    renderizarStatus();
    renderizarKpis();
    renderizarFormas();
    preencherFormulario();
    renderizarPendentes(atend);
    renderizarAtendimentos(atend);
  } catch (err) {
    if (meu !== carregamento) return;
    console.error(err);
    el("cx-erro").textContent = err.message && !err.code ? err.message : "Não foi possível carregar o caixa agora.";
    el("cx-erro").classList.remove("hidden");
  }
}

async function carregarAtendimentos(dia) {
  const barbeariaId = await obterBarbeariaId();
  const { data, error } = await supabaseClient
    .from("atendimentos")
    .select("id, data_agend, horario, custo, compareceu, pagamento, forma_pagamento, clientes ( nome ), profissionais ( nome )")
    .eq("barbearia_id", barbeariaId)
    .eq("data_agend", dia)
    .order("horario", { ascending: true });
  if (error) throw error;
  const agora = new Date();
  return (data || []).map((a) => {
    const inicio = new Date(`${a.data_agend}T${String(a.horario || "00:00").slice(0, 5)}:00`);
    let situacao;
    if (a.compareceu === false) situacao = "falta";
    else if (inicio > agora) situacao = "agendado";
    else if (a.pagamento === "pago") situacao = "pago";
    else if (a.pagamento === "pendente") situacao = "pendente";
    else situacao = "sem_info";
    return { ...a, situacao, valor: Number(a.custo) || 0 };
  });
}

// ---------------- Status / aviso ----------------
function mudouDepoisDoFechamento() {
  const f = estado.fechamento;
  if (!f || !f.resumo) return false;
  const a = estado.atual;
  const igual = (x, y) => Math.abs(Number(x || 0) - Number(y || 0)) < 0.005;
  return !(
    igual(a.recebido, f.resumo.recebido) &&
    igual(a.dinheiro, f.resumo.dinheiro) &&
    igual(a.pendente_valor, f.resumo.pendente_valor)
  );
}

function renderizarStatus() {
  const f = estado.fechamento;
  const st = el("cx-status");
  if (f) {
    st.className = "cx-status cx-fechado";
    st.innerHTML = `<i data-lucide="lock"></i> Fechado${f.fechado_por ? ` por ${cxEsc(f.fechado_por)}` : ""} em ${cxDataHora(f.fechado_em)}`;
  } else {
    st.className = "cx-status cx-aberto";
    st.innerHTML = `<i data-lucide="unlock"></i> Aberto · ${cxEsc(cxDiaSemana(estado.dia))}, ${cxDataBr(estado.dia)}`;
  }

  const aviso = el("cx-mudou");
  if (f && mudouDepoisDoFechamento()) {
    aviso.innerHTML = `<i data-lucide="alert-triangle"></i><span>Houve mudanças depois do fechamento: no fechamento o recebido era <strong>${cxMoeda(f.resumo.recebido)}</strong> (${cxMoeda(f.resumo.dinheiro)} em dinheiro), agora é <strong>${cxMoeda(estado.atual.recebido)}</strong> (${cxMoeda(estado.atual.dinheiro)} em dinheiro). Confira e feche de novo.</span>`;
    aviso.classList.remove("hidden");
  } else {
    aviso.classList.add("hidden");
  }
  if (typeof lucide !== "undefined") lucide.createIcons();
}

// ---------------- Indicadores ----------------
function renderizarKpis() {
  const a = estado.atual;
  const kpi = (rotulo, valor, sub = "", classe = "") => `
    <div class="metric-card ${classe}">
      <p class="metric-label">${rotulo}</p>
      <p class="metric-value">${valor}</p>
      ${sub ? `<p class="metric-sub">${sub}</p>` : ""}
    </div>`;
  el("cx-kpis").innerHTML = [
    kpi("Recebido no dia", cxMoeda(a.recebido), `${a.recebido_qtd} pagamento(s)`, "fin-destaque"),
    kpi("Atendimentos", String(a.atendimentos), a.agendados ? `+ ${a.agendados} ainda por vir` : "já realizados"),
    kpi("A receber", cxMoeda(a.pendente_valor), `${a.pendente_qtd} sem pagamento`, a.pendente_qtd ? "fin-alerta" : ""),
    kpi("Faltas", String(a.faltas), a.faltas ? "cliente(s) não vieram" : "nenhuma"),
  ].join("");
}

function renderizarFormas() {
  const entradas = estado.atual.entradas || {};
  const total = Number(estado.atual.recebido) || 0;
  const itens = CX_FORMAS.map(([k, nome]) => ({ k, nome, ...(entradas[k] || { valor: 0, qtd: 0 }) })).filter(
    (i) => i.qtd > 0 || ["dinheiro", "pix", "debito", "credito"].includes(i.k),
  );
  el("cx-formas").innerHTML = `
    <ul class="cx-formas">
      ${itens
        .map(
          (i) => `
        <li class="${i.qtd ? "" : "cx-zero"}">
          <span>${i.nome}${i.qtd ? ` <small>· ${i.qtd}</small>` : ""}</span>
          <strong>${cxMoeda(i.valor)}</strong>
          <div class="fin-lista-barra"><span style="width:${total ? Math.round((Number(i.valor) / total) * 100) : 0}%"></span></div>
        </li>`,
        )
        .join("")}
      <li class="cx-total"><span>Total recebido</span><strong>${cxMoeda(total)}</strong></li>
    </ul>
    ${entradas.nao_informada ? '<p class="cx-dica">“Não informada” são pagamentos marcados sem a forma. Dá pra corrigir no atendimento.</p>' : ""}`;
}

// ---------------- Conferência ----------------
function preencherFormulario() {
  const f = estado.fechamento;
  el("cx-troco").value = f ? cxValorCampo(f.troco_inicial) : "";
  el("cx-contado").value = f ? cxValorCampo(f.dinheiro_contado) : "";
  el("cx-obs").value = f ? f.observacao || "" : "";
  el("cx-fechar").textContent = f ? "Fechar de novo" : "Fechar o caixa";
  atualizarConta();
}

function atualizarConta() {
  const troco = cxLerValor(el("cx-troco").value);
  const contado = cxLerValor(el("cx-contado").value);
  const dinheiro = Number(estado.atual?.dinheiro) || 0;
  const esperado = (Number.isNaN(troco) ? 0 : troco || 0) + dinheiro;

  let resultado = "";
  if (contado != null && !Number.isNaN(contado) && !Number.isNaN(troco)) {
    const dif = Math.round((contado - esperado) * 100) / 100;
    if (dif === 0) resultado = `<div class="cx-resultado cx-ok"><i data-lucide="check-circle-2"></i> Confere: o dinheiro bate certinho.</div>`;
    else if (dif < 0) resultado = `<div class="cx-resultado cx-falta"><i data-lucide="alert-circle"></i> Faltam ${cxMoeda(-dif)} na gaveta.</div>`;
    else resultado = `<div class="cx-resultado cx-sobra"><i data-lucide="info"></i> Sobram ${cxMoeda(dif)} na gaveta.</div>`;
  }

  el("cx-conta").innerHTML = `
    <div class="cx-linha"><span>Troco no início</span><span>${cxMoeda(Number.isNaN(troco) ? 0 : troco)}</span></div>
    <div class="cx-linha"><span>+ Entradas em dinheiro</span><span>${cxMoeda(dinheiro)}</span></div>
    <div class="cx-linha cx-esperado"><span>= Deveria ter na gaveta</span><strong>${cxMoeda(esperado)}</strong></div>
    ${resultado}`;
  if (typeof lucide !== "undefined") lucide.createIcons();
}

el("cx-troco").addEventListener("input", atualizarConta);
el("cx-contado").addEventListener("input", atualizarConta);

el("cx-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const erro = el("cx-form-erro");
  erro.classList.add("hidden");
  const troco = cxLerValor(el("cx-troco").value);
  const contado = cxLerValor(el("cx-contado").value);
  const falhar = (msg) => {
    erro.textContent = msg;
    erro.classList.remove("hidden");
  };
  if (Number.isNaN(troco)) return falhar("Troco inválido. Use só números, ex.: 50 ou 50,00.");
  if (contado == null) return falhar("Informe quanto dinheiro você contou na gaveta (pode ser 0).");
  if (Number.isNaN(contado)) return falhar("Valor contado inválido. Use só números, ex.: 230 ou 230,50.");

  const btn = el("cx-fechar");
  const texto = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Salvando...";
  try {
    const { data, error } = await supabaseClient.rpc("caixa_fechar", {
      p_dia: estado.dia,
      p_troco: troco || 0,
      p_contado: contado,
      p_obs: el("cx-obs").value,
    });
    if (error) throw error;
    if (!data?.ok) {
      const msgs = {
        sem_acesso: "Só o administrador pode fechar o caixa.",
        dia_invalido: "Não dá pra fechar um dia que ainda não chegou.",
        valor_invalido: "Confira os valores informados.",
        obs_longa: "A observação está muito longa.",
      };
      return falhar(msgs[data?.reason] || "Não foi possível fechar o caixa.");
    }
    await carregar();
  } catch (err) {
    console.error(err);
    falhar("Não foi possível fechar o caixa agora. Tente de novo.");
  } finally {
    btn.disabled = false;
    if (btn.textContent === "Salvando...") btn.textContent = texto;
  }
});

// ---------------- A receber ----------------
function renderizarPendentes(lista) {
  const box = el("cx-pendentes");
  const pend = lista.filter((a) => a.situacao === "pendente");
  if (!pend.length) {
    box.innerHTML = '<p class="fin-vazio">Nada a receber neste dia. 👍</p>';
    return;
  }
  const opcoes = CX_FORMAS.filter(([k]) => k !== "nao_informada")
    .map(([k, n]) => `<option value="${k}">${n}</option>`)
    .join("");
  box.innerHTML = `<ul class="cx-pend">
    ${pend
      .map(
        (a) => `
      <li data-id="${cxEsc(a.id)}">
        <div class="cx-pend-info">
          <strong>${cxEsc(a.clientes?.nome || "Cliente")}</strong>
          <small>${String(a.horario || "").slice(0, 5)} · ${cxEsc(a.profissionais?.nome || "—")}</small>
        </div>
        <span class="cx-pend-valor">${cxMoeda(a.valor)}</span>
        <div class="cx-pend-acao">
          <select aria-label="Forma de pagamento"><option value="">Forma…</option>${opcoes}</select>
          <button type="button" class="btn btn-sm">Recebi</button>
        </div>
      </li>`,
      )
      .join("")}
  </ul>`;

  box.querySelectorAll("li[data-id]").forEach((li) => {
    const sel = li.querySelector("select");
    const btn = li.querySelector("button");
    btn.addEventListener("click", async () => {
      if (!sel.value) {
        sel.classList.add("cx-invalido");
        sel.focus();
        return;
      }
      sel.classList.remove("cx-invalido");
      btn.disabled = true;
      btn.textContent = "Salvando...";
      const { error } = await supabaseClient
        .from("atendimentos")
        .update({ pagamento: "pago", forma_pagamento: sel.value, pago_em: new Date().toISOString() })
        .eq("id", li.dataset.id);
      if (error) {
        console.error(error);
        btn.disabled = false;
        btn.textContent = "Recebi";
        alert("Não foi possível marcar como recebido agora.");
        return;
      }
      carregar();
    });
    sel.addEventListener("change", () => sel.classList.remove("cx-invalido"));
  });
}

// ---------------- Atendimentos do dia ----------------
const SITUACOES = {
  pago: ["Pago", "cx-s-pago"],
  pendente: ["A receber", "cx-s-pendente"],
  falta: ["Faltou", "cx-s-falta"],
  agendado: ["Agendado", "cx-s-agendado"],
  sem_info: ["Realizado", "cx-s-agendado"],
};

function renderizarAtendimentos(lista) {
  const body = el("cx-atend-body");
  if (!lista.length) {
    body.innerHTML = '<tr><td colspan="5" class="empty">Nenhum atendimento neste dia.</td></tr>';
    return;
  }
  const forma = Object.fromEntries(CX_FORMAS);
  body.innerHTML = lista
    .map((a) => {
      const [rotulo, classe] = SITUACOES[a.situacao];
      const extra = a.situacao === "pago" && a.forma_pagamento ? ` · ${forma[a.forma_pagamento] || a.forma_pagamento}` : "";
      return `
      <tr>
        <td>${String(a.horario || "").slice(0, 5)}</td>
        <td>${cxEsc(a.clientes?.nome || "Cliente")}<small class="cx-prof-mob">${cxEsc(a.profissionais?.nome || "—")}</small></td>
        <td class="cx-col-prof">${cxEsc(a.profissionais?.nome || "—")}</td>
        <td class="num">${cxMoeda(a.valor)}</td>
        <td><span class="cx-situacao ${classe}">${rotulo}</span><small class="cx-forma">${cxEsc(extra)}</small></td>
      </tr>`;
    })
    .join("");
}

// ---------------- Início ----------------
(async () => {
  try {
    const session = await checarSessao();
    if (!session) return;
    await aplicarTemaUsuario();
    await carregarNomeBarbearia();
    mudarDia(hojeIso());
  } catch (err) {
    console.error(err);
  }
})();
