/* ============================================================
   BARBOZAP — PAGAMENTO.JS
   Página de pagamento do setup (/pagamento/?c=<código>). O código
   vem do CRM 2.0 (Cobranças do setup). Quem fala com o Asaas é a
   Edge Function pública pagar-setup: o cartão só passa por ela a
   caminho do Asaas e fica salvo na assinatura (R$ 67/mês).
   ============================================================ */
(function () {
  const FUNCAO = "https://jzqiqrymqbzullysukja.supabase.co/functions/v1/pagar-setup";
  const ANON = "sb_publishable_lqY19MJcqfYcVAABzRgiNg_6h4DIWUO";

  const $ = (id) => document.getElementById(id);
  const token = new URLSearchParams(location.search).get("c") || "";
  const soDigitos = (v) => String(v || "").replace(/\D/g, "");

  function mostrar(id) {
    for (const s of ["pgCarregando", "pgInvalido", "pgConteudo", "pgPago"]) $(s).hidden = s !== id;
    window.scrollTo({ top: 0 });
  }

  async function chamar(body) {
    const resp = await fetch(FUNCAO, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: ANON },
      body: JSON.stringify({ token, ...body }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const err = new Error(data.error || "Não foi possível concluir agora. Tente de novo.");
      err.status = resp.status;
      throw err;
    }
    return data;
  }

  // ---------- máscaras ----------
  function mascara(el, fn) {
    el.addEventListener("input", () => {
      el.value = fn(el.value);
      el.classList.remove("invalido");
    });
  }
  mascara($("cNumero"), (v) => soDigitos(v).slice(0, 19).replace(/(\d{4})(?=\d)/g, "$1 "));
  mascara($("cValidade"), (v) => {
    const d = soDigitos(v).slice(0, 6);
    return d.length > 2 ? d.slice(0, 2) + "/" + d.slice(2) : d;
  });
  mascara($("cCvv"), (v) => soDigitos(v).slice(0, 4));
  mascara($("tCep"), (v) => {
    const d = soDigitos(v).slice(0, 8);
    return d.length > 5 ? d.slice(0, 5) + "-" + d.slice(5) : d;
  });
  mascara($("tCpf"), formatarDoc);
  mascara($("tTelefone"), formatarTelefone);
  for (const id of ["cNome", "tEmail", "tNumero"]) $(id).addEventListener("input", () => $(id).classList.remove("invalido"));

  function formatarDoc(v) {
    const d = soDigitos(v).slice(0, 14);
    if (d.length <= 11) {
      return d.replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d{1,2})$/, "$1-$2");
    }
    return d
      .replace(/(\d{2})(\d)/, "$1.$2")
      .replace(/(\d{3})(\d)/, "$1.$2")
      .replace(/(\d{3})(\d)/, "$1/$2")
      .replace(/(\d{4})(\d{1,2})$/, "$1-$2");
  }
  function formatarTelefone(v) {
    let d = soDigitos(v);
    if (d.length > 11 && d.startsWith("55")) d = d.slice(2);
    d = d.slice(0, 11);
    if (d.length <= 2) return d;
    if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
    return `(${d.slice(0, 2)}) ${d.slice(2, d.length - 4)}-${d.slice(-4)}`;
  }

  // ---------- validação ----------
  function luhn(n) {
    let soma = 0;
    let dobra = false;
    for (let i = n.length - 1; i >= 0; i--) {
      let x = Number(n[i]);
      if (dobra) {
        x *= 2;
        if (x > 9) x -= 9;
      }
      soma += x;
      dobra = !dobra;
    }
    return soma % 10 === 0;
  }

  function validar() {
    const erros = [];
    const marcar = (id, msg) => {
      $(id).classList.add("invalido");
      erros.push([id, msg]);
    };
    const numero = soDigitos($("cNumero").value);
    if (numero.length < 13 || !luhn(numero)) marcar("cNumero", "Confira o número do cartão.");
    if ($("cNome").value.trim().length < 3) marcar("cNome", "Digite o nome como está no cartão.");
    const [mes, ano] = $("cValidade").value.split("/");
    const m = Number(mes);
    const a = Number(ano && ano.length === 2 ? "20" + ano : ano);
    const agora = new Date();
    if (!m || m > 12 || !a || a < agora.getFullYear() || (a === agora.getFullYear() && m < agora.getMonth() + 1)) {
      marcar("cValidade", "Confira a validade do cartão (MM/AA).");
    }
    if (soDigitos($("cCvv").value).length < 3) marcar("cCvv", "Confira o CVV (3 ou 4 números no verso).");
    if (![11, 14].includes(soDigitos($("tCpf").value).length)) marcar("tCpf", "Confira o CPF ou CNPJ do titular.");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test($("tEmail").value.trim())) marcar("tEmail", "Confira o e-mail.");
    if (soDigitos($("tTelefone").value).length < 10) marcar("tTelefone", "Confira o celular com DDD.");
    if (soDigitos($("tCep").value).length !== 8) marcar("tCep", "Confira o CEP.");
    if (!$("tNumero").value.trim()) marcar("tNumero", "Informe o número do endereço.");
    return erros;
  }

  function erro(msg) {
    const el = $("pgErro");
    el.textContent = msg;
    el.hidden = !msg;
  }

  // ---------- pagar ----------
  $("pgForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    erro("");
    const erros = validar();
    if (erros.length) {
      erro(erros[0][1]);
      $(erros[0][0]).focus();
      return;
    }
    const btn = $("pgPagar");
    const texto = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Processando pagamento...";
    $("pgForm").classList.add("pg-pagando");
    const [mes, ano] = $("cValidade").value.split("/");
    try {
      const res = await chamar({
        acao: "pagar",
        cartao: {
          nome: $("cNome").value.trim(),
          numero: soDigitos($("cNumero").value),
          mes,
          ano,
          cvv: soDigitos($("cCvv").value),
        },
        titular: {
          nome: $("cNome").value.trim(),
          cpfCnpj: soDigitos($("tCpf").value),
          email: $("tEmail").value.trim(),
          telefone: soDigitos($("tTelefone").value),
          cep: soDigitos($("tCep").value),
          numeroEndereco: $("tNumero").value.trim(),
        },
      });
      if (res.aprovado || res.ja_pago) {
        mostrar("pgPago");
        return;
      }
      erro("O pagamento não foi aprovado pela operadora do cartão. Confira os dados ou tente outro cartão.");
    } catch (err) {
      erro(err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = texto;
      $("pgForm").classList.remove("pg-pagando");
    }
  });

  // ---------- início ----------
  async function iniciar() {
    if (!/^[0-9a-f-]{36}$/i.test(token)) {
      mostrar("pgInvalido");
      return;
    }
    try {
      const d = await chamar({ acao: "ver" });
      if (d.pago) {
        mostrar("pgPago");
        return;
      }
      $("pgNome").textContent = String(d.nome || "").split(" ")[0];
      const valor = Number(d.valor || 200);
      $("pgValor").textContent = Math.floor(valor).toLocaleString("pt-BR");
      $("pgPagar").textContent = "Pagar " + valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
      $("tCpf").value = formatarDoc(d.cpf_cnpj || "");
      $("tEmail").value = d.email || "";
      $("tTelefone").value = formatarTelefone(d.telefone || "");
      // CEP e número vêm do CRM 2.0 já preenchidos (o cliente pode corrigir)
      const cep = soDigitos(d.cep).slice(0, 8);
      $("tCep").value = cep.length > 5 ? cep.slice(0, 5) + "-" + cep.slice(5) : cep;
      $("tNumero").value = d.numero_endereco || "";
      mostrar("pgConteudo");
    } catch (err) {
      if (err.status === 404) $("pgInvalidoMsg").textContent = err.message;
      else $("pgInvalidoMsg").textContent = "Não foi possível carregar o pagamento agora. Tente de novo em instantes.";
      mostrar("pgInvalido");
    }
  }
  iniciar();
})();
