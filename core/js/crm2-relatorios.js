/* ============================================================
   BARBOZAP — CRM2-RELATORIOS.JS (Core › CRM 2.0 › Relatórios)
   - Ordens de serviço: tempo de espera (fila e setup), ordens
     abertas, ordens por semana. Tabela pedidos_setup (os horários
     iniciado_em / concluido_em / cancelado_em são marcados no banco
     quando o status muda).
   - Funil do CRM 2.0: etapas, origens, responsáveis, perdas.
   - Central de Aquisição: os relatórios da Central num iframe
     (central.html?embed=relatorios), sempre iguais aos de lá.
   Usa window.CRM2 (crm2.js).
   ============================================================ */
window.CRM2Relatorios = (function () {
  const esc = (v) => window.CRM2.esc(v);
  let abaAtual = "ordens";
  let ordens = null; // cache; "Atualizar" busca de novo
  let iniciado = false;

  // ---------- utilitários ----------
  const HORA = 3600000;
  function duracao(ms) {
    if (ms === null || ms === undefined || isNaN(ms)) return "—";
    if (ms < HORA) return `${Math.max(1, Math.round(ms / 60000))} min`;
    if (ms < 48 * HORA) return `${Math.round(ms / HORA)} h`;
    return `${(ms / (24 * HORA)).toFixed(1).replace(".", ",")} dias`;
  }
  const entre = (a, b) => (a && b ? new Date(b) - new Date(a) : null);
  function media(lista) {
    const v = lista.filter((x) => x !== null && x >= 0);
    return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
  }
  function mediana(lista) {
    const v = lista.filter((x) => x !== null && x >= 0).sort((a, b) => a - b);
    if (!v.length) return null;
    const m = Math.floor(v.length / 2);
    return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
  }
  const pct = (parte, todo) => (todo ? Math.round((parte / todo) * 100) : 0);
  function dataCurta(iso) {
    return iso ? new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) : "—";
  }
  function noPeriodo(iso, dias) {
    return !dias || (iso && new Date(iso) >= new Date(Date.now() - dias * 24 * HORA));
  }
  function inicioDaSemana(data) {
    const d = new Date(data);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return d;
  }
  function ultimasSemanas(datas, qtd = 12) {
    const hoje = inicioDaSemana(new Date());
    const semanas = [];
    for (let i = qtd - 1; i >= 0; i--) {
      const ini = new Date(hoje);
      ini.setDate(ini.getDate() - i * 7);
      semanas.push({ ini, rotulo: ini.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }), total: 0 });
    }
    datas.forEach((iso) => {
      const s = semanas.find((x) => x.ini.getTime() === inicioDaSemana(iso).getTime());
      if (s) s.total++;
    });
    return semanas;
  }
  function colunasSemanais(semanas, vazio) {
    if (!semanas.some((s) => s.total > 0)) return `<div class="loading">${esc(vazio)}</div>`;
    const max = Math.max(...semanas.map((s) => s.total), 1);
    return semanas
      .map(
        (s) => `
      <div class="chart-bar-col" title="Semana de ${esc(s.rotulo)}: ${s.total}">
        <span class="chart-bar-value">${s.total || ""}</span>
        <div class="chart-bar" style="height:${s.total ? Math.max((s.total / max) * 100, 4) : 0}%"></div>
        <span class="chart-bar-label">${esc(s.rotulo)}</span>
      </div>`,
      )
      .join("");
  }
  function barras(linhas, vazio, formatar = (v) => v) {
    if (!linhas.some((l) => l.valor > 0)) return `<div class="loading">${esc(vazio)}</div>`;
    const max = Math.max(...linhas.map((l) => l.valor), 1);
    return linhas
      .map(
        (l) => `
      <div class="bar-row">
        <div class="bar-row-head"><span>${esc(l.rotulo)}</span><span>${esc(formatar(l.valor))}${l.extra ? ` <small class="text-secondary">${esc(l.extra)}</small>` : ""}</span></div>
        <div class="bar-track"><div class="bar-fill" style="width:${l.valor ? Math.max((l.valor / max) * 100, 2) : 0}%"></div></div>
      </div>`,
      )
      .join("");
  }
  function tabela(cabecalho, linhas, vazio) {
    if (!linhas.length) return `<div class="loading">${esc(vazio)}</div>`;
    return `<div class="table-wrap"><table class="leads-table com-tabela"><thead><tr>${cabecalho
      .map((c, i) => `<th${i ? ' class="num"' : ""}>${esc(c)}</th>`)
      .join("")}</tr></thead><tbody>${linhas
      .map((l) => `<tr>${l.map((c, i) => `<td${i ? ' class="num"' : ""}>${c}</td>`).join("")}</tr>`)
      .join("")}</tbody></table></div>`;
  }
  const kpi = (rotulo, valor, sub) =>
    `<div class="metric-card"><p class="metric-label">${esc(rotulo)}</p><p class="metric-value">${esc(valor)}</p>${
      sub ? `<p class="metric-sub">${esc(sub)}</p>` : ""
    }</div>`;

  // ---------- Ordens de serviço ----------
  const STATUS = { novo: "Nova", em_andamento: "Em andamento", concluido: "Concluída", cancelado: "Cancelada" };

  async function carregarOrdens(forcar = false) {
    if (ordens && !forcar) return renderizarOrdens();
    document.getElementById("relOsKpis").innerHTML = '<div class="loading">Carregando...</div>';
    const { data, error } = await window.CRM2.cliente
      .from("pedidos_setup")
      .select("id, barbearia, status, criado_em, iniciado_em, liberado_em, concluido_em, cancelado_em")
      .order("criado_em", { ascending: false })
      .limit(2000);
    if (error) {
      document.getElementById("relOsKpis").innerHTML = `<div class="loading">Erro: ${esc(error.message)}</div>`;
      return;
    }
    ordens = data || [];
    renderizarOrdens();
  }

  function renderizarOrdens() {
    const dias = Number(document.getElementById("relOsPeriodo").value);
    const doPeriodo = ordens.filter((o) => noPeriodo(o.criado_em, dias));
    const validas = doPeriodo.filter((o) => o.status !== "cancelado");
    const fim = (o) => o.liberado_em || o.concluido_em;
    const fila = validas.map((o) => entre(o.criado_em, o.iniciado_em));
    const setup = validas.map((o) => entre(o.iniciado_em, fim(o)));
    const total = validas.map((o) => entre(o.criado_em, fim(o)));
    const abertas = ordens
      .filter((o) => ["novo", "em_andamento"].includes(o.status))
      .sort((a, b) => a.criado_em.localeCompare(b.criado_em));
    const agora = Date.now();
    const maisAntiga = abertas[0] ? agora - new Date(abertas[0].criado_em) : null;
    const concluidas = doPeriodo.filter((o) => o.status === "concluido").length;
    const canceladas = doPeriodo.filter((o) => o.status === "cancelado").length;

    document.getElementById("relOsKpis").innerHTML = [
      kpi("Ordens recebidas", doPeriodo.length, `${concluidas} concluídas · ${canceladas} canceladas`),
      kpi("Abertas agora", abertas.length, maisAntiga !== null ? `a mais antiga espera há ${duracao(maisAntiga)}` : "nenhuma esperando"),
      kpi("Tempo até liberar", duracao(media(total)), media(total) !== null ? `mediana ${duracao(mediana(total))}` : "nenhuma liberada ainda"),
      kpi("Tempo na fila", duracao(media(fila)), "da chegada até começar o setup"),
    ].join("");

    const mFila = media(fila);
    const mSetup = media(setup);
    const mTotal = media(total);
    document.getElementById("relOsFases").innerHTML = barras(
      [
        { rotulo: "Fila (chegou → começou)", valor: mFila || 0 },
        { rotulo: "Setup (começou → liberou)", valor: mSetup || 0 },
        { rotulo: "Total (chegou → liberou)", valor: mTotal || 0 },
      ],
      "Ainda não há ordens com tempos registrados neste período.",
      (v) => (v ? duracao(v) : "—"),
    );

    document.getElementById("relOsSemanas").innerHTML = colunasSemanais(
      ultimasSemanas(ordens.map((o) => o.criado_em)),
      "Nenhuma ordem nas últimas 12 semanas.",
    );

    document.getElementById("relOsAbertas").innerHTML = tabela(
      ["Barbearia", "Status", "Recebida", "Esperando há"],
      abertas.map((o) => [
        `#${esc(o.id)} ${esc(o.barbearia)}`,
        esc(STATUS[o.status]),
        esc(dataCurta(o.criado_em)),
        `<strong>${esc(duracao(agora - new Date(o.criado_em)))}</strong>`,
      ]),
      "Nenhuma ordem esperando. 🎉",
    );

    document.getElementById("relOsTabela").innerHTML = tabela(
      ["Barbearia", "Recebida", "Fila", "Setup", "Total", "Status"],
      doPeriodo.map((o) => [
        `#${esc(o.id)} ${esc(o.barbearia)}`,
        esc(dataCurta(o.criado_em)),
        esc(duracao(entre(o.criado_em, o.iniciado_em))),
        esc(duracao(entre(o.iniciado_em, fim(o)))),
        esc(duracao(entre(o.criado_em, fim(o)))),
        esc(STATUS[o.status] || o.status),
      ]),
      "Nenhuma ordem neste período.",
    );
  }

  // ---------- Funil do CRM 2.0 ----------
  function renderizarFunil() {
    const { ETAPAS, ORIGENS, nomeResponsavel } = window.CRM2;
    const sel = document.getElementById("relFunilResp");
    if (sel.options.length <= 1) {
      sel.innerHTML += window.CRM2.equipe()
        .map((m) => `<option value="${esc(m.auth_user_id)}">${esc(m.nome)}</option>`)
        .join("");
    }
    const dias = Number(document.getElementById("relFunilPeriodo").value);
    const resp = sel.value;
    const leads = window.CRM2.leads().filter((l) => noPeriodo(l.criado_em, dias) && (!resp || l.responsavel_id === resp));
    const ganhos = leads.filter((l) => l.etapa === "ganho");
    const perdidos = leads.filter((l) => l.etapa === "perdido");
    const andamento = leads.length - ganhos.length - perdidos.length;
    const encerrados = ganhos.length + perdidos.length;

    document.getElementById("relFunilKpis").innerHTML = [
      kpi("Leads", leads.length, `${andamento} em andamento`),
      kpi("Ganhos (setup pago)", ganhos.length, leads.length ? `${pct(ganhos.length, leads.length)}% dos leads` : ""),
      kpi("Perdidos", perdidos.length, ""),
      kpi("Taxa de fechamento", `${pct(ganhos.length, encerrados)}%`, encerrados ? `dos ${encerrados} encerrados` : "nenhum encerrado ainda"),
    ].join("");

    document.getElementById("relFunilEtapas").innerHTML = barras(
      ETAPAS.map((e) => ({ rotulo: e.nome, valor: leads.filter((l) => l.etapa === e.id).length })),
      "Nenhum lead neste período.",
    );

    const porGrupo = (chave, nome) => {
      const grupos = {};
      leads.forEach((l) => {
        const k = l[chave] || "";
        grupos[k] = grupos[k] || { leads: 0, ganhos: 0 };
        grupos[k].leads++;
        if (l.etapa === "ganho") grupos[k].ganhos++;
      });
      return Object.entries(grupos)
        .sort((a, b) => b[1].leads - a[1].leads)
        .map(([k, g]) => [esc(nome(k)), g.leads, g.ganhos, `${pct(g.ganhos, g.leads)}%`]);
    };
    document.getElementById("relFunilOrigens").innerHTML = tabela(
      ["Origem", "Leads", "Ganhos", "Conversão"],
      porGrupo("origem", (k) => ORIGENS[k] || k || "—"),
      "Nenhum lead neste período.",
    );
    document.getElementById("relFunilResps").innerHTML = tabela(
      ["Responsável", "Leads", "Ganhos", "Conversão"],
      porGrupo("responsavel_id", (k) => nomeResponsavel(k) || "Sem responsável"),
      "Nenhum lead neste período.",
    );

    const motivos = {};
    perdidos.forEach((l) => {
      const m = (l.motivo_perda || "Sem motivo informado").trim();
      const k = m.toLowerCase();
      motivos[k] = motivos[k] || { rotulo: m, valor: 0 };
      motivos[k].valor++;
    });
    document.getElementById("relFunilPerdas").innerHTML = barras(
      Object.values(motivos).sort((a, b) => b.valor - a.valor),
      "Nenhum lead perdido neste período.",
    );

    document.getElementById("relFunilSemanas").innerHTML = colunasSemanais(
      ultimasSemanas(leads.map((l) => l.criado_em)),
      "Nenhum lead novo nas últimas 12 semanas.",
    );
  }

  // ---------- Central de Aquisição (iframe) ----------
  function abrirCentral() {
    const frame = document.getElementById("relCentralFrame");
    if (!frame.src) frame.src = "central.html?embed=relatorios";
  }
  window.addEventListener("message", (e) => {
    if (e.origin !== location.origin || !e.data || e.data.tipo !== "central-altura") return;
    document.getElementById("relCentralFrame").style.height = Math.max(400, e.data.altura) + "px";
  });

  // ---------- abas ----------
  function mostrarAba(aba) {
    abaAtual = aba;
    document.querySelectorAll("#secao-relatorios .tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.rel === aba));
    document.querySelectorAll("#secao-relatorios .c2-rel").forEach((p) => p.classList.toggle("hidden", p.id !== "rel-" + aba));
    if (aba === "ordens") carregarOrdens().catch(console.error);
    if (aba === "funil") renderizarFunil();
    if (aba === "central") abrirCentral();
  }

  function iniciar() {
    if (iniciado) return;
    iniciado = true;
    document.querySelectorAll("#secao-relatorios .tab-btn").forEach((b) => b.addEventListener("click", () => mostrarAba(b.dataset.rel)));
    document.getElementById("relOsPeriodo").addEventListener("change", renderizarOrdens);
    document.getElementById("relOsAtualizar").addEventListener("click", () => carregarOrdens(true).catch(console.error));
    document.getElementById("relFunilPeriodo").addEventListener("change", renderizarFunil);
    document.getElementById("relFunilResp").addEventListener("change", renderizarFunil);
  }

  return {
    abrir() {
      iniciar();
      mostrarAba(abaAtual);
    },
  };
})();
