const defaults = {
  monthlyPrice: 67.0,
  clients: 10,
  asaasCost: 2.0,
  taxRate: 6.0,
};

// Custos da operação direta: cada item é por mês, por ano (vira 1/12 por mês)
// ou por cliente. A lista fica salva neste navegador para não precisar digitar de novo.
const defaultCosts = [
  { name: "Supabase", value: 120.0, type: "fixo" },
  { name: "n8n (VPS)", value: 425.0, type: "ano" },
  { name: "Evolution API", value: 400.0, type: "ano" },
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
const COSTS_KEY = "barbozap-calculadora-custos-v3";
const costList = document.getElementById("costList");
const costBreakdown = document.getElementById("costBreakdown");

function loadCosts() {
  try {
    const saved = JSON.parse(localStorage.getItem(COSTS_KEY));
    if (Array.isArray(saved)) {
      // listas salvas antes do assistente de IA ganham o custo do Claude Console
      if (!saved.some((c) => String(c.name || "").startsWith("Claude Console"))) saved.push({ ...CUSTO_IA });
      // listas salvas antes da IA da prospecção ganham esse custo
      if (!saved.some((c) => String(c.name || "").startsWith("IA prospecção"))) saved.push({ ...CUSTO_IA_PROSPECCAO });
      return saved;
    }
  } catch (err) {
    // sem armazenamento disponível: usa o exemplo
  }
  return defaultCosts.map((cost) => ({ ...cost }));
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
  return cost.value;
}

function costDetail(cost) {
  const per = { fixo: "/mês", ano: "/ano", cliente: " por cliente" }[cost.type] || "";
  return `${currency.format(cost.value)}${per}`;
}

function addCostRow(cost = { name: "", value: 0, type: "fixo" }) {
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
    </select>
    <button class="cost-remove" type="button" aria-label="Remover custo" title="Remover custo">&times;</button>
  `;
  row.querySelector(".cost-name").value = cost.name || "";
  row.querySelector(".cost-value").value = Number(cost.value || 0).toFixed(2);
  row.querySelector(".cost-type").value = ["fixo", "ano", "cliente"].includes(cost.type) ? cost.type : "fixo";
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
  costList.appendChild(row);
  return row;
}

function readCosts() {
  return [...costList.querySelectorAll(".cost-row")].map((row) => {
    const value = Number.parseFloat(row.querySelector(".cost-value").value);
    return {
      name: row.querySelector(".cost-name").value.trim(),
      value: Number.isFinite(value) && value >= 0 ? value : 0,
      type: row.querySelector(".cost-type").value,
    };
  });
}

function renderCosts(costs) {
  costList.innerHTML = "";
  costs.forEach((cost) => addCostRow(cost));
}

document.getElementById("addCost").addEventListener("click", () => {
  addCostRow().querySelector(".cost-name").focus();
  saveCosts();
  calculate();
});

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

  const contributionPerClient = price * (1 - taxRate) - asaasPerClient - otherPerClient;
  const breakEvenClients =
    contributionPerClient > 0
      ? Math.ceil(fixedCosts / contributionPerClient)
      : null;

  output.revenue.textContent = currency.format(revenue);
  output.taxes.textContent = currency.format(taxes);
  output.asaasTotal.textContent = currency.format(asaasTotal);
  costBreakdown.innerHTML = "";
  costs.forEach((cost) => {
    const line = document.createElement("div");
    line.className = "breakdown-row";
    const label = document.createElement("span");
    label.textContent = `${cost.name || "Custo sem nome"} (${costDetail(cost)})`;
    const amount = document.createElement("strong");
    amount.textContent = currency.format(monthlyAmount(cost, clients));
    line.append(label, amount);
    costBreakdown.appendChild(line);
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

renderCosts(loadCosts());
calculate();
