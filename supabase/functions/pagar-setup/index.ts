/* ============================================================
   BARBOZAP — Edge Function: pagar-setup (pública)
   Usada pela página barbozap.com.br/pagamento/?c=<token>, onde o
   cliente paga o setup (R$ 200) no cartão sem ver a página do Asaas.

   POST { acao: "ver", token }
     -> resumo da cobrança (nome, valor, status) para montar a página
   POST { acao: "pagar", token, cartao: {...}, titular: {...} }
     -> paga a 1ª fatura da assinatura no cartão e deixa o cartão salvo
        na assinatura: os R$ 67 dos meses seguintes saem sozinhos.

   Sem login: quem tem o link (token secreto de cada cobrança) paga.
   Os dados do cartão só passam por aqui a caminho do Asaas: não são
   gravados nem aparecem em log.
   ============================================================ */

import { createClient } from "npm:@supabase/supabase-js@2";

const MAX_TENTATIVAS = 8;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders },
  });

class ErroAsaas extends Error {}

const soDigitos = (v: unknown) => String(v ?? "").replace(/\D/g, "");
const TOKEN_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método não permitido" }, 405);

  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const API_KEY = Deno.env.get("ASAAS_API_KEY");
  const API_URL = Deno.env.get("ASAAS_API_URL") ?? "https://api.asaas.com/v3";
  if (!API_KEY) return json({ error: "Pagamento indisponível no momento." }, 500);

  const asaas = async (caminho: string, opcoes: RequestInit = {}) => {
    const resp = await fetch(`${API_URL}${caminho}`, {
      ...opcoes,
      headers: { "Content-Type": "application/json", access_token: API_KEY, ...(opcoes.headers || {}) },
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new ErroAsaas(data?.errors?.[0]?.description ?? `Erro ${resp.status}`);
    return data;
  };

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

  let body: Record<string, any> = {};
  try {
    body = await req.json();
  } catch {
    return json({ error: "Requisição inválida" }, 400);
  }

  const token = String(body.token ?? "");
  if (!TOKEN_RE.test(token)) return json({ error: "Link de pagamento inválido." }, 404);

  const { data: cob } = await admin
    .from("cobrancas_setup")
    .select("id, nome, email, whatsapp, cpf_cnpj, cep, numero_endereco, valor, status, forma, tentativas, asaas_subscription_id, asaas_payment_id")
    .eq("token", token)
    .maybeSingle();
  if (!cob || cob.status === "cancelado") return json({ error: "Link de pagamento inválido ou cancelado." }, 404);

  const pago = cob.status === "pago" || cob.status === "vinculado";

  if (body.acao === "ver") {
    return json({
      ok: true,
      nome: cob.nome,
      email: cob.email,
      telefone: cob.whatsapp,
      cpf_cnpj: cob.cpf_cnpj,
      // CEP e número informados pela equipe: a página já vem preenchida
      cep: cob.cep ?? "",
      numero_endereco: cob.numero_endereco ?? "",
      valor: Number(cob.valor),
      pago,
    });
  }

  if (body.acao !== "pagar") return json({ error: "Ação inválida" }, 400);
  if (pago) return json({ ok: true, ja_pago: true });
  if (!cob.asaas_payment_id || !cob.asaas_subscription_id) {
    return json({ error: "Cobrança incompleta. Fale com a gente no WhatsApp." }, 409);
  }
  if (cob.tentativas >= MAX_TENTATIVAS) {
    return json({ error: "Muitas tentativas com este link. Fale com a gente no WhatsApp para gerar outro." }, 429);
  }

  const c = body.cartao || {};
  const t = body.titular || {};
  const ano = soDigitos(c.ano);
  const dadosCartao = {
    creditCard: {
      holderName: String(c.nome || "").trim(),
      number: soDigitos(c.numero),
      expiryMonth: soDigitos(c.mes).padStart(2, "0"),
      expiryYear: ano.length === 2 ? "20" + ano : ano,
      ccv: soDigitos(c.cvv),
    },
    creditCardHolderInfo: {
      name: String(t.nome || c.nome || "").trim(),
      email: String(t.email || cob.email || "").trim(),
      cpfCnpj: soDigitos(t.cpfCnpj || cob.cpf_cnpj),
      postalCode: soDigitos(t.cep || cob.cep),
      addressNumber: String(t.numeroEndereco || cob.numero_endereco || "").trim(),
      phone: soDigitos(t.telefone || cob.whatsapp),
    },
  };
  const cc = dadosCartao.creditCard;
  const h = dadosCartao.creditCardHolderInfo;
  if (!cc.holderName || cc.number.length < 13 || cc.ccv.length < 3 || !cc.expiryMonth || cc.expiryYear.length !== 4) {
    return json({ error: "Confira os dados do cartão." }, 400);
  }
  if (![11, 14].includes(h.cpfCnpj.length) || h.postalCode.length !== 8 || !h.addressNumber || h.phone.length < 10) {
    return json({ error: "Confira CPF/CNPJ, CEP, número e telefone do titular." }, 400);
  }

  // conta a tentativa antes de chamar o Asaas (trava abuso do link)
  await admin.from("cobrancas_setup").update({ tentativas: cob.tentativas + 1 }).eq("id", cob.id);

  try {
    const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || undefined;
    const pagamento = await asaas(`/payments/${cob.asaas_payment_id}/payWithCreditCard`, {
      method: "POST",
      body: JSON.stringify({ ...dadosCartao, remoteIp: ip }),
    });

    // cartão salvo na assinatura: as próximas mensalidades saem sozinhas
    let recorrente = false;
    const tokenCartao = pagamento?.creditCard?.creditCardToken;
    if (tokenCartao) {
      try {
        await asaas(`/subscriptions/${cob.asaas_subscription_id}/creditCard`, {
          method: "PUT",
          body: JSON.stringify({ creditCardToken: tokenCartao, remoteIp: ip }),
        });
        recorrente = true;
      } catch (err) {
        console.error("pagar-setup: cartão não salvo na assinatura:", err instanceof Error ? err.message : err);
      }
    }

    const aprovado = ["CONFIRMED", "RECEIVED"].includes(pagamento.status);
    if (aprovado) {
      await admin
        .from("cobrancas_setup")
        .update({
          status: "pago",
          asaas_status: pagamento.status,
          pagamento,
          pago_em: pagamento.confirmedDate ?? pagamento.paymentDate ?? new Date().toISOString(),
          atualizado_em: new Date().toISOString(),
        })
        .eq("id", cob.id)
        .eq("status", "aguardando");
    }

    return json({ ok: true, aprovado, status: pagamento.status, recorrente });
  } catch (err) {
    if (err instanceof ErroAsaas) return json({ error: err.message }, 400);
    console.error("pagar-setup:", err instanceof Error ? err.message : err);
    return json({ error: "Não foi possível falar com o processador de pagamento agora. Tente de novo em instantes." }, 500);
  }
});
