const defaults = {
  monthlyPrice: 67.0,
  clients: 10,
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
  { name: "n8n (VPS)", value: 425.0, type: "ano" },
  { name: "Evolution API", value: 400.0, type: "ano" },
  // a Evolution cobra mais conforme cresce o número de clientes: +R$ 35/mês a cada 10 ativos
  { name: "Evolution API (aumento por clientes)", value: 35.0, type: "faixa10" },
  { name: "Domínio", value: 180.0, type: "ano" },
  { name: "WhatsApp", value: 30.0, type: "fixo" },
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
const NOVOS_FUTUROS = defaultCosts.filter((c) => ["Google", "Apple Store"].includes(c.name));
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
      // listas salvas antes dos gastos futuros Google e Apple Store ganham esses itens
      NOVOS_FUTUROS.forEach((novo) => {
        if (!saved.some((c) => String(c.name || "").trim() === novo.name)) saved.push({ ...novo });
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

  const revenue = price * clients;
  const taxes = revenue * taxRate;
  const asaasTotal = asaasPerClient * clients;
  const listedCosts = fixedCosts + otherPerClient * clients;

  const totalCosts = taxes + asaasTotal + listedCosts;
  const netProfit = revenue - totalCosts;
  const margin = revenue > 0 ? (netProfit / revenue) * 100 : 0;
  const profitPerClient = clients > 0 ? netProfit / clients : 0;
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
}

ids.forEach((id) => inputs[id].addEventListener("input", calculate));

document.getElementById("resetButton").addEventListener("click", () => {
  ids.forEach((id) => {
    inputs[id].value = defaults[id];
  });
  renderCosts(defaultCosts);
  saveCosts();
  calculate();
});

// ---------- Projeção Setup ----------
// Cada configuração cobra o setup uma vez e vira um cliente pagando a mensalidade.
// Mensalidade, impostos, Asaas, clientes atuais e custos vêm da aba Operação direta.
const setupDefaults = { setupPrice: 200.0, setupsPerMonth: 5, setupCost: 0.0, setupMonths: 12 };
const setupInputs = Object.fromEntries(
  Object.keys(setupDefaults).map((id) => [id, document.getElementById(id)]),
);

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
  const setupCost = setupNumber("setupCost");
  const meses = Math.min(Math.max(Math.floor(setupNumber("setupMonths")) || 1, 1), 36);

  // lucro de cada configuração: setup menos impostos, taxa do Asaas da cobrança e custo direto
  const lucroPorSetup = setupPrice * (1 - taxRate) - asaas - setupCost;
  const receitaSetupMes = setupPrice * novosPorMes;

  const linhas = [];
  let acumulado = 0;
  for (let m = 1; m <= meses; m += 1) {
    const clientes = clientesHoje + novosPorMes * m; // os novos já pagam a mensalidade no mês da configuração
    const mensalidades = price * clientes;
    const receitaSetup = receitaSetupMes;
    const receita = mensalidades + receitaSetup;
    const custos =
      receita * taxRate +
      asaas * (clientes + novosPorMes) +
      setupCost * novosPorMes +
      costs.reduce((total, cost) => total + monthlyAmount(cost, clientes), 0);
    const lucro = receita - custos;
    acumulado += lucro;
    linhas.push({ m, clientes, receitaSetup, mensalidades, custos, lucro, acumulado });
  }
  const fim = linhas[linhas.length - 1];

  document.getElementById("setupMonthRevenue").textContent = currency.format(receitaSetupMes);
  document.getElementById("setupMonthProfit").textContent = currency.format(lucroPorSetup * novosPorMes);
  document.getElementById("setupProfitEach").textContent = currency.format(lucroPorSetup);
  document.getElementById("setupPeriodRevenue").textContent = currency.format(receitaSetupMes * meses);
  const total = document.getElementById("setupTotalProfit");
  total.textContent = currency.format(fim.acumulado);
  total.classList.toggle("positive", fim.acumulado >= 0);
  total.classList.toggle("negative", fim.acumulado < 0);
  document.querySelector("#tab-setup .result-label").textContent = `Lucro da operação em ${meses} ${meses === 1 ? "mês" : "meses"}`;
  document.getElementById("setupClientsPill").textContent = `${fim.clientes} clientes no fim`;
  document.getElementById("setupMrrPill").textContent = `Mensalidades no fim: ${currency.format(fim.mensalidades)}`;

  document.getElementById("setupTableBody").innerHTML = linhas
    .map(
      (l) => `<tr>
        <td>${l.m}º</td>
        <td>${l.clientes}</td>
        <td>${currency.format(l.receitaSetup)}</td>
        <td>${currency.format(l.mensalidades)}</td>
        <td>${currency.format(l.custos)}</td>
        <td class="${l.lucro >= 0 ? "pos" : "neg"}">${currency.format(l.lucro)}</td>
        <td class="${l.acumulado >= 0 ? "pos" : "neg"}">${currency.format(l.acumulado)}</td>
      </tr>`,
    )
    .join("");
}

Object.values(setupInputs).forEach((input) => input.addEventListener("input", calculateSetup));
document.getElementById("resetSetupButton").addEventListener("click", () => {
  Object.entries(setupDefaults).forEach(([id, valor]) => {
    setupInputs[id].value = id === "setupPrice" || id === "setupCost" ? valor.toFixed(2) : valor;
  });
  calculateSetup();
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
