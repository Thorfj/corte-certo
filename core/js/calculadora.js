const defaults = {
  monthlyPrice: 67.0,
  clients: 10,
  // setup cobrado de cada cliente novo: entra como receita do mês (com impostos e Asaas da cobrança)
  directSetupPrice: 200.0,
  directSetups: 10,
  asaasCost: 2.0,
  taxRate: 6.0,
};

// Custos da operação direta: cada item é por mês, por ano (vira 1/12 por mês)
// ou por cliente. A lista fica salva neste navegador para não precisar digitar de novo.
// grupo "atual" = já pago hoje; "futuro" = gasto que ainda vai começar (também entra na conta).
const defaultCosts = [
  { name: "Supabase", value: 120.0, type: "fixo", grupo: "futuro" },
  { name: "Google", value: 100.0, type: "fixo", grupo: "futuro" },
  { name: "Apple Store", value: 560.0, type: "ano", grupo: "futuro" },
  { name: "Contador", value: 300.0, type: "fixo", grupo: "futuro" },
  { name: "n8n (VPS)", value: 425.0, type: "ano" },
  { name: "Evolution API", value: 400.0, type: "ano" },
  // a Evolution cobra mais conforme cresce o número de clientes: +R$ 35/mês a cada 10 ativos
  { name: "Evolution API (aumento por clientes)", value: 35.0, type: "faixa10" },
  { name: "Domínio", value: 180.0, type: "ano" },
  { name: "WhatsApp", value: 60.0, type: "fixo" },
  { name: "Claude", value: 120.0, type: "fixo" },
  // IA que lê as respostas da prospecção (Claude Haiku 5.5): 30 leads por dia útil = ~660 por mês,
  // ~40% respondem (com respostas automáticas) e ~2 leituras por conversa = ~530 chamadas x R$ 0,005
  { name: "IA prospecção (Claude Haiku)", value: 3.0, type: "fixo" },
  // API da IA do Assistente do dono (Claude Haiku 5.5), cobrada por uso: estimativa por barbearia
  { name: "Claude Console (IA do assistente)", value: 4.0, type: "cliente" },
];
const CUSTO_IA = defaultCosts[defaultCosts.length - 1];
const CUSTO_IA_PROSPECCAO = defaultCosts.find((c) => c.name.startsWith("IA prospecção"));
const CUSTO_EVOLUTION_FAIXA = defaultCosts.find((c) => c.type === "faixa10");
const NOVOS_FUTUROS = defaultCosts.filter((c) => ["Google", "Apple Store", "Contador"].includes(c.name));
const COSTS_KEY = "barbozap-calculadora-custos-v3";
const costLists = {
  atual: document.getElementById("costList"),
  futuro: document.getElementById("costListFuturo"),
};
const costBreakdown = document.getElementById("costBreakdown");

// listas antigas não tinham grupo: tudo vira "atual", menos o Supabase, que ainda não é pago
function grupoDoCusto(cost) {
  if (cost.grupo === "atual" || cost.grupo === "futuro") return cost.grupo;
  return String(cost.name || "").startsWith("Supabase") ? "futuro" : "atual";
}

function loadCosts() {
  try {
    const saved = JSON.parse(localStorage.getItem(COSTS_KEY));
    if (Array.isArray(saved)) {
      // listas salvas antes do assistente de IA ganham o custo do Claude Console
      if (!saved.some((c) => String(c.name || "").startsWith("Claude Console"))) saved.push({ ...CUSTO_IA });
      // listas salvas antes da IA da prospecção ganham esse custo
      if (!saved.some((c) => String(c.name || "").startsWith("IA prospecção"))) saved.push({ ...CUSTO_IA_PROSPECCAO });
      // listas salvas antes do aumento da Evolution por faixa de clientes: entra logo depois da Evolution API
      if (!saved.some((c) => c.type === "faixa10")) {
        const i = saved.findIndex((c) => String(c.name || "").startsWith("Evolution API"));
        saved.splice(i >= 0 ? i + 1 : saved.length, 0, { ...CUSTO_EVOLUTION_FAIXA });
      }
      // listas salvas antes dos gastos futuros Google, Apple Store e Contador ganham esses itens
      NOVOS_FUTUROS.forEach((novo) => {
        if (!saved.some((c) => String(c.name || "").trim() === novo.name)) saved.push({ ...novo });
      });
      // o WhatsApp dobrou (R$ 30 -> R$ 60/mês): listas salvas com o valor antigo são atualizadas
      saved.forEach((c) => {
        if (String(c.name || "").trim() === "WhatsApp" && Number(c.value) === 30) c.value = 60;
      });
      return saved.map((c) => ({ ...c, grupo: grupoDoCusto(c) }));
    }
  } catch (err) {
    // sem armazenamento disponível: usa o exemplo
  }
  return defaultCosts.map((cost) => ({ ...cost, grupo: grupoDoCusto(cost) }));
}

function saveCosts() {
  try {
    localStorage.setItem(COSTS_KEY, JSON.stringify(readCosts()));
  } catch (err) {
    // navegador sem armazenamento: a lista vale só nesta visita
  }
}

// quanto o custo pesa no mês
function monthlyAmount(cost, clients) {
  if (cost.type === "ano") return cost.value / 12;
  if (cost.type === "cliente") return cost.value * clients;
  if (cost.type === "faixa10") return cost.value * Math.floor(clients / 10);
  return cost.value;
}

function costDetail(cost) {
  const per = { fixo: "/mês", ano: "/ano", cliente: " por cliente", faixa10: "/mês a cada 10 clientes" }[cost.type] || "";
  return `${currency.format(cost.value)}${per}`;
}

function addCostRow(cost = { name: "", value: 0, type: "fixo", grupo: "atual" }) {
  const row = document.createElement("div");
  row.className = "cost-row";
  row.innerHTML = `
    <input class="cost-name" type="text" placeholder="Nome do custo" aria-label="Nome do custo">
    <div class="input-wrap">
      <span class="input-prefix">R$</span>
      <input class="cost-value" type="number" inputmode="decimal" min="0" step="0.01" aria-label="Valor do custo">
    </div>
    <select class="cost-type" aria-label="Frequência do custo">
      <option value="fixo">por mês</option>
      <option value="ano">por ano</option>
      <option value="cliente">por cliente</option>
      <option value="faixa10">a cada 10 clientes</option>
    </select>
    <button class="cost-remove" type="button" aria-label="Remover custo" title="Remover custo">&times;</button>
  `;
  row.querySelector(".cost-name").value = cost.name || "";
  row.querySelector(".cost-value").value = Number(cost.value || 0).toFixed(2);
  row.querySelector(".cost-type").value = ["fixo", "ano", "cliente", "faixa10"].includes(cost.type) ? cost.type : "fixo";
  row.querySelectorAll("input, select").forEach((el) =>
    el.addEventListener("input", () => {
      saveCosts();
      calculate();
    }),
  );
  row.querySelector(".cost-remove").addEventListener("click", () => {
    row.remove();
    saveCosts();
    calculate();
  });
  costLists[grupoDoCusto(cost)].appendChild(row);
  return row;
}

function readCosts() {
  return Object.entries(costLists).flatMap(([grupo, lista]) =>
    [...lista.querySelectorAll(".cost-row")].map((row) => {
      const value = Number.parseFloat(row.querySelector(".cost-value").value);
      return {
        name: row.querySelector(".cost-name").value.trim(),
        value: Number.isFinite(value) && value >= 0 ? value : 0,
        type: row.querySelector(".cost-type").value,
        grupo,
      };
    }),
  );
}

function renderCosts(costs) {
  Object.values(costLists).forEach((lista) => {
    lista.innerHTML = "";
  });
  costs.forEach((cost) => addCostRow(cost));
}

[
  ["addCost", "atual"],
  ["addCostFuturo", "futuro"],
].forEach(([botao, grupo]) =>
  document.getElementById(botao).addEventListener("click", () => {
    addCostRow({ name: "", value: 0, type: "fixo", grupo }).querySelector(".cost-name").focus();
    saveCosts();
    calculate();
  }),
);

const ids = Object.keys(defaults);
const inputs = Object.fromEntries(
  ids.map((id) => [id, document.getElementById(id)]),
);

const output = {
  netProfit: document.getElementById("netProfit"),
  revenue: document.getElementById("revenue"),
  profitPerClient: document.getElementById("profitPerClient"),
  costPerClient: document.getElementById("costPerClient"),
  breakEven: document.getElementById("breakEven"),
  taxes: document.getElementById("taxes"),
  asaasTotal: document.getElementById("asaasTotal"),
  totalCosts: document.getElementById("totalCosts"),
  marginPill: document.getElementById("marginPill"),
  statusPill: document.getElementById("statusPill"),
};

const currency = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

const percent = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

function getNumber(id) {
  const value = Number.parseFloat(inputs[id].value);
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

function calculate() {
  const price = getNumber("monthlyPrice");
  const clients = Math.floor(getNumber("clients"));
  const asaasPerClient = getNumber("asaasCost");
  const taxRate = Math.min(getNumber("taxRate"), 100) / 100;
  const costs = readCosts();
  const fixedCosts = costs
    .filter((cost) => cost.type !== "cliente")
    .reduce((total, cost) => total + monthlyAmount(cost, clients), 0);
  const otherPerClient = costs
    .filter((cost) => cost.type === "cliente")
    .reduce((total, cost) => total + monthlyAmount(cost, 1), 0);

  const setupPrice = getNumber("directSetupPrice");
  const setups = Math.floor(getNumber("directSetups"));
  const mensalidades = price * clients;
  const setupRevenue = setupPrice * setups;
  const revenue = mensalidades + setupRevenue;
  const taxes = revenue * taxRate;
  // o Asaas cobra cada mensalidade e cada setup
  const asaasTotal = asaasPerClient * (clients + setups);
  const listedCosts = fixedCosts + otherPerClient * clients;

  const totalCosts = taxes + asaasTotal + listedCosts;
  const netProfit = revenue - totalCosts;
  const margin = revenue > 0 ? (netProfit / revenue) * 100 : 0;
  // lucro por cliente só das mensalidades (o setup é cobrado uma vez, não todo mês)
  const lucroSemSetup = mensalidades * (1 - taxRate) - asaasPerClient * clients - listedCosts;
  const profitPerClient = clients > 0 ? lucroSemSetup / clients : 0;
  const costPerClient = clients > 0 ? totalCosts / clients : fixedCosts;

  // ponto de equilíbrio: menor número de clientes com lucro >= 0. Testado cliente a cliente
  // porque alguns custos mudam com o número de clientes (ex.: Evolution a cada 10 clientes).
  const lucroCom = (n) =>
    price * n * (1 - taxRate) -
    asaasPerClient * n -
    costs.reduce((total, cost) => total + monthlyAmount(cost, n), 0);
  let breakEvenClients = null;
  for (let n = 0; n <= 5000; n += 1) {
    if (lucroCom(n) >= 0) {
      breakEvenClients = n;
      break;
    }
  }

  output.revenue.textContent = currency.format(revenue);
  document.getElementById("revenueTotal2").textContent = currency.format(revenue);
  document.getElementById("mensalidadesLabel").textContent = `Mensalidades (${clients} × ${currency.format(price)})`;
  document.getElementById("mensalidadesTotal").textContent = currency.format(mensalidades);
  document.getElementById("setupDiretoLabel").textContent = `Setups (${setups} × ${currency.format(setupPrice)})`;
  document.getElementById("setupDiretoTotal").textContent = currency.format(setupRevenue);
  output.taxes.textContent = currency.format(taxes);
  output.asaasTotal.textContent = currency.format(asaasTotal);
  // detalhamento separado: gastos atuais e gastos futuros, cada um com subtotal
  costBreakdown.innerHTML = "";
  [
    ["atual", "Gastos atuais"],
    ["futuro", "Gastos futuros"],
  ].forEach(([grupo, titulo]) => {
    const doGrupo = costs.filter((cost) => cost.grupo === grupo);
    if (!doGrupo.length) return;
    const subtotal = doGrupo.reduce((total, cost) => total + monthlyAmount(cost, clients), 0);
    const cabecalho = document.createElement("div");
    cabecalho.className = "breakdown-row breakdown-group";
    const nome = document.createElement("span");
    nome.textContent = titulo;
    const valor = document.createElement("strong");
    valor.textContent = currency.format(subtotal);
    cabecalho.append(nome, valor);
    costBreakdown.appendChild(cabecalho);
    doGrupo.forEach((cost) => {
      const line = document.createElement("div");
      line.className = "breakdown-row breakdown-sub";
      const label = document.createElement("span");
      label.textContent = `${cost.name || "Custo sem nome"} (${costDetail(cost)})`;
      const amount = document.createElement("strong");
      amount.textContent = currency.format(monthlyAmount(cost, clients));
      line.append(label, amount);
      costBreakdown.appendChild(line);
    });
  });
  output.totalCosts.textContent = currency.format(totalCosts);
  output.netProfit.textContent = currency.format(netProfit);
  output.profitPerClient.textContent = currency.format(profitPerClient);
  output.costPerClient.textContent = currency.format(costPerClient);
  output.marginPill.textContent = `Margem: ${percent.format(margin)}%`;
  output.breakEven.textContent =
    breakEvenClients === null
      ? "Não atingível"
      : `${breakEvenClients} ${breakEvenClients === 1 ? "cliente" : "clientes"}`;

  output.netProfit.classList.toggle("positive", netProfit >= 0);
  output.netProfit.classList.toggle("negative", netProfit < 0);
  output.statusPill.textContent =
    netProfit >= 0 ? "Operação positiva" : "Operação no prejuízo";
  calculateSetup();
  calculateComercial();
  calculateMeta();
}

ids.forEach((id) => inputs[id].addEventListener("input", calculate));

document.getElementById("resetButton").addEventListener("click", () => {
  ids.forEach((id) => {
    inputs[id].value = ["monthlyPrice", "directSetupPrice", "asaasCost", "taxRate"].includes(id)
      ? defaults[id].toFixed(2)
      : defaults[id];
  });
  renderCosts(defaultCosts);
  saveCosts();
  calculate();
});

// ---------- Parceria comercial (aba "Parceria comercial") ----------
// Projeção só de janeiro a março de 2027. Em cada mês, os primeiros setups (ex.: 5) ficam com o
// parceiro comercial, já descontados os impostos e o Asaas da cobrança. Os demais setups e todas as
// mensalidades ficam com a empresa, que paga sozinha os custos da operação: o parceiro não entra
// nos gastos nem no lucro recorrente. Mensalidade, impostos, Asaas, clientes atuais e custos vêm da
// aba Operação direta.
const MESES_PARCERIA = ["Jan/2027", "Fev/2027", "Mar/2027"];
const setupDefaults = { setupPrice: 200.0, setupsPerMonth: 10, partnerSetups: 5 };
const setupInputs = Object.fromEntries(
  Object.keys(setupDefaults).map((id) => [id, document.getElementById(id)]),
);
const partnerNameInput = document.getElementById("partnerName");

function setupNumber(id) {
  const value = Number.parseFloat(setupInputs[id].value);
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

function calculateSetup() {
  const price = getNumber("monthlyPrice");
  const clientesHoje = Math.floor(getNumber("clients"));
  const asaas = getNumber("asaasCost");
  const taxRate = Math.min(getNumber("taxRate"), 100) / 100;
  const costs = readCosts();
  const setupPrice = setupNumber("setupPrice");
  const novosPorMes = Math.floor(setupNumber("setupsPerMonth"));
  const doParceiroPorMes = Math.floor(setupNumber("partnerSetups"));
  const parceiro = partnerNameInput.value.trim() || "Parceiro";

  // lucro das mensalidades com n clientes (sem setup), já com todos os custos da empresa
  const lucroRecorrente = (n) =>
    price * n * (1 - taxRate) - asaas * n - costs.reduce((total, cost) => total + monthlyAmount(cost, n), 0);
  // o que sobra de cada setup depois dos impostos e do Asaas da cobrança
  const setupLiquido = Math.max(setupPrice * (1 - taxRate) - asaas, 0);

  const linhas = MESES_PARCERIA.map((mes, i) => {
    const clientes = clientesHoje + novosPorMes * (i + 1);
    const qtdParceiro = Math.min(doParceiroPorMes, novosPorMes);
    const qtdEmpresa = novosPorMes - qtdParceiro;
    const valorParceiro = setupLiquido * qtdParceiro;
    const setupsEmpresa = setupLiquido * qtdEmpresa;
    const recorrente = lucroRecorrente(clientes);
    return { mes, clientes, qtdParceiro, qtdEmpresa, valorParceiro, setupsEmpresa, recorrente, voce: recorrente + setupsEmpresa };
  });
  const soma = (campo) => linhas.reduce((t, l) => t + l[campo], 0);

  const totalVoce = soma("voce");
  const totalParceiro = soma("valorParceiro");
  const principal = document.getElementById("setupTotalProfit");
  principal.textContent = currency.format(totalVoce);
  principal.classList.toggle("positive", totalVoce >= 0);
  principal.classList.toggle("negative", totalVoce < 0);
  document.getElementById("setupMainLabel").textContent = "Resultado da empresa no trimestre (você)";
  document.getElementById("setupPositivePill").textContent =
    `${parceiro}: ${Math.min(doParceiroPorMes, novosPorMes)} ${Math.min(doParceiroPorMes, novosPorMes) === 1 ? "setup" : "setups"} por mês`;
  const mesesPositivos = linhas.filter((l) => l.voce >= 0).length;
  document.getElementById("setupHalfPill").textContent =
    mesesPositivos === linhas.length
      ? "Empresa positiva nos 3 meses"
      : mesesPositivos === 0
        ? "Empresa no prejuízo nos 3 meses"
        : `Empresa positiva em ${mesesPositivos} de 3 meses`;
  document.getElementById("setupPartnerLabel").textContent = `Ganhos do ${parceiro}`;
  document.getElementById("setupPartnerTotal").textContent = currency.format(totalParceiro);
  document.getElementById("setupYouSetups").textContent = currency.format(soma("setupsEmpresa"));
  const recorrenteTotal = soma("recorrente");
  const recEl = document.getElementById("setupYouRecorrente");
  recEl.textContent = currency.format(recorrenteTotal);
  document.getElementById("setupClientesFim").textContent = `${linhas[linhas.length - 1].clientes} clientes`;
  document.getElementById("setupThParceiroQtd").textContent = `${parceiro}: setups`;
  document.getElementById("setupThParceiroValor").textContent = `${parceiro}: valor`;
  document.getElementById("setupTabelaNota").textContent =
    `${clientesHoje} clientes hoje + ${novosPorMes} setups por mês. Cada setup rende ${currency.format(setupLiquido)} ` +
    `depois de impostos e Asaas; os ${Math.min(doParceiroPorMes, novosPorMes)} primeiros de cada mês são do ${parceiro}.`;

  document.getElementById("setupTableBody").innerHTML = linhas
    .map(
      (l) => `<tr>
        <td>${l.mes}</td>
        <td>${l.qtdParceiro + l.qtdEmpresa}</td>
        <td>${l.clientes}</td>
        <td>${l.qtdParceiro}</td>
        <td>${currency.format(l.valorParceiro)}</td>
        <td>${currency.format(l.setupsEmpresa)}</td>
        <td class="${l.recorrente >= 0 ? "pos" : "neg"}">${currency.format(l.recorrente)}</td>
        <td class="${l.voce >= 0 ? "pos" : "neg"}">${currency.format(l.voce)}</td>
      </tr>`,
    )
    .join("")
    + `<tr class="marco">
        <td>Total</td>
        <td>${soma("qtdParceiro") + soma("qtdEmpresa")}</td>
        <td>—</td>
        <td>${soma("qtdParceiro")}</td>
        <td>${currency.format(totalParceiro)}</td>
        <td>${currency.format(soma("setupsEmpresa"))}</td>
        <td class="${recorrenteTotal >= 0 ? "pos" : "neg"}">${currency.format(recorrenteTotal)}</td>
        <td class="${totalVoce >= 0 ? "pos" : "neg"}">${currency.format(totalVoce)}</td>
      </tr>`;
}

Object.values(setupInputs).forEach((input) => input.addEventListener("input", calculateSetup));
partnerNameInput.addEventListener("input", calculateSetup);
document.getElementById("resetSetupButton").addEventListener("click", () => {
  Object.entries(setupDefaults).forEach(([id, valor]) => {
    setupInputs[id].value = id === "setupPrice" ? valor.toFixed(2) : valor;
  });
  partnerNameInput.value = "Enzo";
  calculateSetup();
  calculateComercial();
});

// ---------- Comercial (aba "Comercial") ----------
// Contratando um comercial pleno PJ (contra nota, sem encargos nem benefícios): fixo todo mês, mais comissão
// por cliente fechado (% do setup + N mensalidades). Os primeiros meses são de rampa: as vendas
// sobem em linha reta até o ritmo cheio. O setup de cada cliente novo fica com a empresa.
// A projeção vai até a meta de clientes ativos. Mensalidade, impostos, Asaas, clientes atuais e
// custos da operação vêm da aba Operação direta.
const comDefaults = {
  comSalario: 5000.0,
  comVendas: 20,
  comRampa: 3,
  comSetupPrice: 200.0,
  comPctSetup: 10,
  comMensalidades: 1,
  comMeta: 480,
};
const comInputs = Object.fromEntries(Object.keys(comDefaults).map((id) => [id, document.getElementById(id)]));
const comNumber = (id) => {
  const value = Number.parseFloat(comInputs[id].value);
  return Number.isFinite(value) && value >= 0 ? value : 0;
};

function calculateComercial() {
  const price = getNumber("monthlyPrice");
  const clientesHoje = Math.floor(getNumber("clients"));
  const asaas = getNumber("asaasCost");
  const taxRate = Math.min(getNumber("taxRate"), 100) / 100;
  const costs = readCosts();
  const fixo = comNumber("comSalario");
  const ritmo = Math.floor(comNumber("comVendas"));
  const rampa = Math.floor(comNumber("comRampa"));
  const setupPrice = comNumber("comSetupPrice");
  const comissaoPorVenda = setupPrice * (comNumber("comPctSetup") / 100) + price * comNumber("comMensalidades");
  const meta = Math.max(Math.floor(comNumber("comMeta")), 1);

  // vendas no mês m: na rampa sobe em linha reta (ex.: 3 meses = 1/3, 2/3, cheio)
  const vendasNoMes = (m) => (m <= rampa ? Math.round((ritmo * m) / (rampa + 1)) : ritmo);

  const linhas = [];
  let clientes = clientesHoje;
  let acumulado = 0;
  let mesPositivo = null;
  let mesMeta = clientes >= meta ? 0 : null;
  for (let m = 1; m <= 600 && mesMeta === null; m += 1) {
    const vendas = vendasNoMes(m);
    clientes += vendas;
    const receita = price * clientes + setupPrice * vendas;
    const operacao =
      receita * taxRate + asaas * (clientes + vendas) + costs.reduce((t, c) => t + monthlyAmount(c, clientes), 0);
    const comissao = comissaoPorVenda * vendas;
    const lucro = receita - operacao - fixo - comissao;
    acumulado += lucro;
    if (mesPositivo === null && lucro > 0) mesPositivo = m;
    if (clientes >= meta) mesMeta = m;
    linhas.push({ m, vendas, clientes, receita, operacao, comissao, lucro, acumulado });
    if (ritmo === 0 && m >= 12) break;
  }

  const meses = linhas.length;
  const totalVendas = linhas.reduce((t, l) => t + l.vendas, 0);
  const totalComissao = linhas.reduce((t, l) => t + l.comissao, 0);
  const custoTotal = fixo * meses + totalComissao;
  const anos = (n) => {
    const a = Math.floor(n / 12);
    const r = n % 12;
    return [a ? `${a} ${a === 1 ? "ano" : "anos"}` : "", r ? `${r} ${r === 1 ? "mês" : "meses"}` : ""]
      .filter(Boolean)
      .join(" e ");
  };

  const lucroTotal = meses ? linhas[meses - 1].acumulado : 0;
  const principal = document.getElementById("comLucroTotal");
  principal.textContent = currency.format(lucroTotal);
  principal.classList.toggle("positive", lucroTotal >= 0);
  principal.classList.toggle("negative", lucroTotal < 0);
  document.getElementById("comMainLabel").textContent =
    mesMeta === null
      ? `Lucro total em ${meses} meses (meta não chega)`
      : `Lucro total até bater a meta (${meses} ${meses === 1 ? "mês" : "meses"})`;
  document.getElementById("comMetaPill").textContent =
    mesMeta === null
      ? "Sem vendas por mês, a meta não chega"
      : mesMeta === 0
        ? "Meta de clientes já atingida"
        : `Meta em ${mesMeta} meses (${anos(mesMeta)})`;
  document.getElementById("comPositivoPill").textContent = mesPositivo
    ? `Paga o comercial e lucra a partir do ${mesPositivo}º mês`
    : "Não fica positivo no período";
  document.getElementById("comCustoTotal").textContent = currency.format(custoTotal);
  document.getElementById("comCac").textContent = totalVendas ? currency.format(custoTotal / totalVendas) : "—";
  document.getElementById("comCustoFixo").textContent = currency.format(fixo);
  document.getElementById("comGanhoMedio").textContent = meses
    ? `${currency.format(comNumber("comSalario") + totalComissao / meses)}/mês`
    : "—";
  document.getElementById("comTabelaNota").textContent =
    `${clientesHoje} clientes hoje + ${ritmo} vendas por mês (${rampa} ${rampa === 1 ? "mês" : "meses"} de rampa). ` +
    `Comissão de ${currency.format(comissaoPorVenda)} por cliente fechado.`;
  document.getElementById("comTableBody").innerHTML = linhas
    .map(
      (l) => `<tr class="${l.m === mesPositivo || l.m === mesMeta ? "marco" : ""}">
        <td>${l.m}º</td>
        <td>${l.vendas}</td>
        <td>${l.clientes}</td>
        <td>${currency.format(l.receita)}</td>
        <td>${currency.format(l.operacao)}</td>
        <td>${currency.format(fixo)}</td>
        <td>${currency.format(l.comissao)}</td>
        <td class="${l.lucro >= 0 ? "pos" : "neg"}">${currency.format(l.lucro)}</td>
        <td class="${l.acumulado >= 0 ? "pos" : "neg"}">${currency.format(l.acumulado)}</td>
      </tr>`,
    )
    .join("");
}

Object.values(comInputs).forEach((input) => input.addEventListener("input", calculateComercial));
document.getElementById("resetComButton").addEventListener("click", () => {
  Object.entries(comDefaults).forEach(([id, valor]) => {
    comInputs[id].value = ["comSalario", "comSetupPrice"].includes(id) ? valor.toFixed(2) : valor;
  });
  calculateComercial();
});

// ---------- Meta Ads (aba "Meta Ads") ----------
// Funil de mídia paga: investimento → impressões (CPM) → cliques (CTR) → leads → demonstrações → vendas.
// Cada venda paga o setup na hora; o 1º mês vem incluso no setup, então a mensalidade começa no mês
// seguinte. Os clientes pagantes cancelam numa taxa mensal fixa (churn). O resultado é o retorno da
// mídia: setups e margem das mensalidades menos o investimento, sem os custos fixos da empresa.
// Os cenários são hipóteses de partida (o Barbozap ainda não tem histórico de mídia paga).
const META_CENARIOS = {
  // CPL resultante com essas taxas: ~R$ 36 (conservador), ~R$ 20 (base), ~R$ 10 (otimista)
  conservador: { metaCpm: 35, metaCtr: 0.8, metaCliqueLead: 12, metaLeadDemo: 20, metaDemoVenda: 15, metaChurn: 8 },
  base: { metaCpm: 30, metaCtr: 1.0, metaCliqueLead: 15, metaLeadDemo: 25, metaDemoVenda: 20, metaChurn: 6 },
  otimista: { metaCpm: 25, metaCtr: 1.2, metaCliqueLead: 20, metaLeadDemo: 30, metaDemoVenda: 25, metaChurn: 4 },
};
const META_REFERENCIAS = [
  ["CPM", "metaCpm", (v) => currency.format(v), "Público de donos de barbearia é pequeno e disputado; dezembro e datas de varejo encarecem."],
  ["CTR no link", "metaCtr", (v) => `${percent.format(v)}%`, "Criativo com o bot marcando horário no WhatsApp e promessa concreta (\"agenda sozinha\")."],
  ["Clique → lead", "metaCliqueLead", (v) => `${percent.format(v)}%`, "Clique para WhatsApp converte mais que formulário ou página; página com vídeo curto ajuda."],
  ["Lead → demonstração", "metaLeadDemo", (v) => `${percent.format(v)}%`, "Velocidade de resposta (minutos, não horas) e horário: o dono está cortando cabelo de dia."],
  ["Demonstração → venda", "metaDemoVenda", (v) => `${percent.format(v)}%`, "Mostrar o bot funcionando no número dele; objeções de preço do setup e de \"já uso outro app\"."],
  ["Cancelamento por mês", "metaChurn", (v) => `${percent.format(v)}%`, "Micro e pequena empresa cancela mais; onboarding feito (bot ligado e com serviços) segura o cliente."],
];
const metaIds = ["metaInvest", "metaMeses", "metaCpm", "metaCtr", "metaCliqueLead", "metaLeadDemo", "metaDemoVenda", "metaChurn", "metaMetaVendas"];
const metaInputs = Object.fromEntries(metaIds.map((id) => [id, document.getElementById(id)]));
const metaNumber = (id) => {
  const value = Number.parseFloat(metaInputs[id].value);
  return Number.isFinite(value) && value >= 0 ? value : 0;
};
const umaCasa = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const inteiro = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });

function aplicarCenarioMeta(nome) {
  const cenario = META_CENARIOS[nome];
  if (!cenario) return;
  Object.entries(cenario).forEach(([id, valor]) => {
    metaInputs[id].value = valor;
  });
  document.querySelectorAll(".meta-cenario").forEach((b) => b.classList.toggle("active", b.dataset.cenario === nome));
  calculateMeta();
}

function calculateMeta() {
  const price = getNumber("monthlyPrice");
  const taxRate = Math.min(getNumber("taxRate"), 100) / 100;
  const asaas = getNumber("asaasCost");
  const setupPrice = getNumber("directSetupPrice");
  // custo variável por cliente: itens "por cliente" + a parte de "a cada 10 clientes"
  const custoPorCliente = readCosts().reduce(
    (t, c) => t + (c.type === "cliente" ? c.value : c.type === "faixa10" ? c.value / 10 : 0),
    0,
  );

  const invest = metaNumber("metaInvest");
  const meses = Math.min(Math.max(Math.floor(metaNumber("metaMeses")), 1), 36);
  const cpm = Math.max(metaNumber("metaCpm"), 0.01);
  const ctr = metaNumber("metaCtr") / 100;
  const cliqueLead = Math.min(metaNumber("metaCliqueLead"), 100) / 100;
  const leadDemo = Math.min(metaNumber("metaLeadDemo"), 100) / 100;
  const demoVenda = Math.min(metaNumber("metaDemoVenda"), 100) / 100;
  const churn = Math.min(Math.max(metaNumber("metaChurn"), 0.1), 100) / 100;
  const metaVendas = metaNumber("metaMetaVendas");

  // funil do mês
  const impressoes = (invest / cpm) * 1000;
  const cliques = impressoes * ctr;
  const leads = cliques * cliqueLead;
  const demos = leads * leadDemo;
  const vendas = demos * demoVenda;
  const leadParaVenda = leadDemo * demoVenda;
  const custo = (n) => (n > 0 ? invest / n : null);
  const cac = custo(vendas);

  // economia de um cliente
  const margem = price * (1 - taxRate) - asaas - custoPorCliente;
  const setupLiq = Math.max(setupPrice * (1 - taxRate) - asaas, 0);
  // mensalidades esperadas: a partir do 2º mês, cada uma com chance (1 − churn) de continuar
  const mensalidadesEsperadas = (1 - churn) / churn;
  const ltv = setupLiq + margem * mensalidadesEsperadas;
  const cacMax = ltv / 3;
  const cplMax = cacMax * leadParaVenda;

  // projeção mês a mês
  const linhas = [];
  let pagantes = 0; // clientes pagando mensalidade
  let acumulado = 0;
  let mesPayback = null;
  for (let m = 1; m <= meses; m += 1) {
    const setups = vendas * setupLiq;
    const mensal = pagantes * margem;
    const resultado = setups + mensal - invest;
    acumulado += resultado;
    if (mesPayback === null && acumulado >= 0) mesPayback = m;
    linhas.push({ m, leads, vendas, pagantes, setups, mensal, resultado, acumulado });
    // fim do mês: quem paga cancela na taxa de churn; quem comprou neste mês começa a pagar no próximo
    pagantes = pagantes * (1 - churn) + vendas;
  }

  const fmt = (v) => (v === null ? "—" : currency.format(v));
  const retorno = acumulado;
  const principal = document.getElementById("metaRetorno");
  principal.textContent = currency.format(retorno);
  principal.classList.toggle("positive", retorno >= 0);
  principal.classList.toggle("negative", retorno < 0);
  const investTotal = invest * meses;
  document.getElementById("metaMainLabel").textContent = `Retorno da mídia em ${meses} ${meses === 1 ? "mês" : "meses"}`;
  document.getElementById("metaResumoPeriodo").textContent =
    `${currency.format(investTotal)} investidos em ${meses} ${meses === 1 ? "mês" : "meses"}` +
    (investTotal > 0 ? ` · ROAS de ${umaCasa.format((retorno + investTotal) / investTotal)}x` : "");
  document.getElementById("metaPaybackPill").textContent =
    mesPayback === null ? `Não se paga em ${meses} meses` : `Se paga no ${mesPayback}º mês`;
  const ltvCac = cac ? ltv / cac : null;
  document.getElementById("metaLtvPill").textContent =
    ltvCac === null ? "LTV/CAC —" : `LTV/CAC ${umaCasa.format(ltvCac)}x${ltvCac >= 3 ? " · saudável" : ltvCac >= 1 ? " · apertado" : " · prejuízo"}`;

  document.getElementById("metaCpc").textContent = fmt(custo(cliques));
  document.getElementById("metaCpl").textContent = fmt(custo(leads));
  document.getElementById("metaCpd").textContent = fmt(custo(demos));
  document.getElementById("metaCac").textContent = fmt(cac);
  document.getElementById("metaVendasMes").textContent = `${umaCasa.format(vendas)} (${inteiro.format(leads)} leads)`;
  document.getElementById("metaAtivosFim").textContent = `${inteiro.format(pagantes)} clientes`;
  document.getElementById("metaLtv").textContent = currency.format(ltv);
  document.getElementById("metaInvestMetaLabel").textContent = `Investimento para ${inteiro.format(metaVendas)} vendas/mês`;
  document.getElementById("metaInvestMeta").textContent = cac ? `${currency.format(cac * metaVendas)}/mês` : "—";
  document.getElementById("metaMargem").textContent = currency.format(margem);
  document.getElementById("metaSetupLiq").textContent = currency.format(setupLiq);
  document.getElementById("metaCacMax").textContent = currency.format(cacMax);
  document.getElementById("metaCplMax").textContent = currency.format(cplMax);
  document.getElementById("metaTabelaNota").textContent =
    `${currency.format(invest)} por mês · ${inteiro.format(impressoes)} impressões, ${inteiro.format(cliques)} cliques, ` +
    `${inteiro.format(leads)} leads, ${umaCasa.format(demos)} demonstrações e ${umaCasa.format(vendas)} vendas por mês · ` +
    `${percent.format(leadParaVenda * 100)}% dos leads viram cliente.`;

  document.getElementById("metaTableBody").innerHTML = linhas
    .map(
      (l) => `<tr class="${l.m === mesPayback ? "marco" : ""}">
        <td>${l.m}º</td>
        <td>${currency.format(invest)}</td>
        <td>${inteiro.format(l.leads)}</td>
        <td>${umaCasa.format(l.vendas)}</td>
        <td>${inteiro.format(l.pagantes)}</td>
        <td>${currency.format(l.setups)}</td>
        <td>${currency.format(l.mensal)}</td>
        <td class="${l.resultado >= 0 ? "pos" : "neg"}">${currency.format(l.resultado)}</td>
        <td class="${l.acumulado >= 0 ? "pos" : "neg"}">${currency.format(l.acumulado)}</td>
      </tr>`,
    )
    .join("");
}

document.getElementById("metaRefBody").innerHTML = META_REFERENCIAS.map(
  ([nome, id, formato, nota]) => `<tr>
    <td>${nome}</td>
    <td>${formato(META_CENARIOS.conservador[id])}</td>
    <td>${formato(META_CENARIOS.base[id])}</td>
    <td>${formato(META_CENARIOS.otimista[id])}</td>
    <td class="meta-ref-nota">${nota}</td>
  </tr>`,
).join("");

metaIds.forEach((id) =>
  metaInputs[id].addEventListener("input", () => {
    // mexeu no funil à mão: nenhum cenário fica marcado
    if (!["metaInvest", "metaMeses", "metaMetaVendas"].includes(id)) {
      document.querySelectorAll(".meta-cenario").forEach((b) => b.classList.remove("active"));
    }
    calculateMeta();
  }),
);
document.querySelectorAll(".meta-cenario").forEach((b) => b.addEventListener("click", () => aplicarCenarioMeta(b.dataset.cenario)));
document.getElementById("resetMetaButton").addEventListener("click", () => {
  metaInputs.metaInvest.value = "3000.00";
  metaInputs.metaMeses.value = 12;
  metaInputs.metaMetaVendas.value = 20;
  aplicarCenarioMeta("base");
});

// ---------- abas ----------
document.querySelectorAll(".tab-button").forEach((button) => {
  button.addEventListener("click", () => {
    const target = button.dataset.tab;
    document.querySelectorAll(".tab-button").forEach((item) => {
      const active = item === button;
      item.classList.toggle("active", active);
      item.setAttribute("aria-selected", String(active));
    });
    document
      .querySelectorAll(".tab-panel")
      .forEach((panel) => panel.classList.toggle("active", panel.dataset.panel === target));
  });
});

renderCosts(loadCosts());
calculate();
