/* ============================================================
   BARBOZAP — Edge Function: cobranca-setup
   Chamada pelo Core (CRM 2.0 › Operacional), só pela equipe interna.

   POST { acao: "criar", nome, cpf_cnpj, email, cep, numero_endereco, whatsapp?, lead_id?, forma? }
     Cria (ou reaproveita) o cliente no Asaas e uma assinatura própria
     de R$ 67/mês. A 1ª fatura dessa assinatura vira R$ 200
     (R$ 133 de setup + R$ 67 do 1º mês). Pagando no cartão, o Asaas
     guarda o cartão e cobra os R$ 67 sozinho nos meses seguintes.
     forma "cartao" (padrão): só cartão. "cartao_pix": cartão ou Pix
     (no Pix não há recorrência automática).
   POST { acao: "atualizar", id }  -> confere no Asaas se já foi paga
   POST { acao: "cancelar", id }   -> apaga a assinatura (só se não paga)

   Até o "Liberar acesso", a assinatura fica com externalReference
   "setup:<id>" e o webhook só registra o pagamento aqui. O
   liberar-acesso liga a assinatura à barbearia criada e joga a 2ª
   cobrança para 30 dias depois da liberação.
   ============================================================ */

import { createClient } from "npm:@supabase/supabase-js@2";

const VALOR_PLANO = 67;
const VALOR_SETUP = 133;
const DIAS_PARA_PAGAR = 3;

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

function hojeSP(maisDias = 0) {
  const d = new Date(Date.now() + maisDias * 86400000);
  return d.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método não permitido" }, 405);

  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const API_KEY = Deno.env.get("ASAAS_API_KEY");
  const API_URL = Deno.env.get("ASAAS_API_URL") ?? "https://api.asaas.com/v3";
  if (!API_KEY) return json({ error: "ASAAS_API_KEY não configurada." }, 500);

  const asaas = async (caminho: string, opcoes: RequestInit = {}) => {
    const resp = await fetch(`${API_URL}${caminho}`, {
      ...opcoes,
      headers: { "Content-Type": "application/json", access_token: API_KEY, ...(opcoes.headers || {}) },
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new ErroAsaas(data?.errors?.[0]?.description ?? `Erro ${resp.status} no Asaas`);
    return data;
  };

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

  // ---------- só a equipe interna ----------
  const token = (req.headers.get("Authorization") || "").replace("Bearer ", "");
  const { data: { user } } = await admin.auth.getUser(token);
  if (!user) return json({ error: "Não autenticado" }, 401);
  const { data: equipe } = await admin
    .from("equipe_interna")
    .select("auth_user_id")
    .eq("auth_user_id", user.id)
    .maybeSingle();
  if (!equipe) return json({ error: "Acesso restrito à equipe interna" }, 403);

  let body: Record<string, any>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "JSON inválido" }, 400);
  }
  const acao = body.acao ?? "criar";

  try {
    // ======================== criar ========================
    if (acao === "criar") {
      const nome = String(body.nome ?? "").trim();
      const cpfCnpj = soDigitos(body.cpf_cnpj);
      const email = String(body.email ?? "").trim().toLowerCase();
      const whatsapp = soDigitos(body.whatsapp);
      const forma = body.forma === "cartao_pix" ? "cartao_pix" : "cartao";
      const leadId = Number(body.lead_id) > 0 ? Number(body.lead_id) : null;
      const cep = soDigitos(body.cep);
      const numeroEndereco = String(body.numero_endereco ?? "").trim().slice(0, 20);

      if (!nome) return json({ error: "Informe o nome do cliente." }, 400);
      if (![11, 14].includes(cpfCnpj.length)) return json({ error: "CPF ou CNPJ inválido." }, 400);
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: "E-mail inválido." }, 400);
      if (cep.length !== 8) return json({ error: "CEP inválido (8 números)." }, 400);
      if (!numeroEndereco) return json({ error: "Informe o número do endereço." }, 400);

      const { data: linha, error: insErr } = await admin
        .from("cobrancas_setup")
        .insert({
          nome,
          cpf_cnpj: cpfCnpj,
          email,
          whatsapp: whatsapp || null,
          cep,
          numero_endereco: numeroEndereco,
          forma,
          lead_id: leadId,
          criado_por: user.id,
          valor: VALOR_SETUP + VALOR_PLANO,
        })
        .select("id")
        .single();
      if (insErr) throw insErr;
      const ref = `setup:${linha.id}`;

      let subscriptionId: string | null = null;
      try {
        // 1) cliente no Asaas: reaproveita pelo CPF/CNPJ (o link antigo do setup
        //    já pode ter criado um), senão cria
        const busca = await asaas(`/customers?cpfCnpj=${cpfCnpj}&limit=1`);
        let customerId: string | undefined = busca?.data?.[0]?.id;
        if (!customerId) {
          const novo = await asaas("/customers", {
            method: "POST",
            body: JSON.stringify({
              name: nome,
              cpfCnpj,
              email,
              mobilePhone: whatsapp || undefined,
              postalCode: cep,
              addressNumber: numeroEndereco,
              // o cliente paga pela página do Barbozap: sem e-mails/SMS do
              // Asaas com o link da fatura deles
              notificationDisabled: true,
            }),
          });
          customerId = novo.id;
        }

        // 2) assinatura de R$ 67/mês, própria deste cliente
        const assinatura = await asaas("/subscriptions", {
          method: "POST",
          body: JSON.stringify({
            customer: customerId,
            billingType: forma === "cartao" ? "CREDIT_CARD" : "UNDEFINED",
            value: VALOR_PLANO,
            cycle: "MONTHLY",
            nextDueDate: hojeSP(DIAS_PARA_PAGAR),
            description: "Mensalidade Barbozap",
            externalReference: ref,
          }),
        });
        subscriptionId = assinatura.id;

        // 3) a 1ª fatura vira R$ 200 (setup + 1º mês)
        const lista = await asaas(`/subscriptions/${subscriptionId}/payments?limit=10`);
        const primeira = (lista?.data ?? []).sort((a: any, b: any) =>
          String(a.dueDate).localeCompare(String(b.dueDate))
        )[0];
        if (!primeira) throw new ErroAsaas("O Asaas não gerou a 1ª fatura da assinatura.");
        const fatura = await asaas(`/payments/${primeira.id}`, {
          method: "PUT",
          body: JSON.stringify({
            billingType: forma === "cartao" ? "CREDIT_CARD" : "UNDEFINED",
            value: VALOR_SETUP + VALOR_PLANO,
            dueDate: primeira.dueDate,
            // o que o cliente vê na página de pagamento
            description: "Setup Barbozap",
          }),
        });

        const { error: updErr } = await admin
          .from("cobrancas_setup")
          .update({
            asaas_customer_id: customerId,
            asaas_subscription_id: subscriptionId,
            asaas_payment_id: fatura.id ?? primeira.id,
            asaas_status: fatura.status ?? primeira.status ?? null,
            fatura_url: fatura.invoiceUrl ?? primeira.invoiceUrl ?? null,
            atualizado_em: new Date().toISOString(),
          })
          .eq("id", linha.id);
        if (updErr) throw updErr;

        return json({ ok: true, id: linha.id, fatura_url: fatura.invoiceUrl ?? primeira.invoiceUrl });
      } catch (err) {
        // desfaz: não deixa assinatura solta no Asaas nem linha pela metade
        if (subscriptionId) {
          await asaas(`/subscriptions/${subscriptionId}`, { method: "DELETE" }).catch(() => {});
        }
        await admin.from("cobrancas_setup").delete().eq("id", linha.id);
        throw err;
      }
    }

    // ======================== atualizar / cancelar ========================
    const id = Number(body.id);
    if (!id) return json({ error: "Informe a cobrança." }, 400);
    const { data: cob } = await admin.from("cobrancas_setup").select("*").eq("id", id).maybeSingle();
    if (!cob) return json({ error: "Cobrança não encontrada." }, 404);

    if (acao === "atualizar") {
      if (!cob.asaas_payment_id) return json({ ok: true, status: cob.status });
      const p = await asaas(`/payments/${cob.asaas_payment_id}`);
      const pago = ["RECEIVED", "CONFIRMED"].includes(p.status);
      const dados: Record<string, unknown> = {
        asaas_status: p.status ?? null,
        fatura_url: p.invoiceUrl ?? cob.fatura_url,
        atualizado_em: new Date().toISOString(),
      };
      if (pago) {
        dados.pagamento = p;
        dados.pago_em = p.paymentDate ?? p.clientPaymentDate ?? p.confirmedDate ?? new Date().toISOString();
        if (cob.status === "aguardando") dados.status = "pago";
      }
      await admin.from("cobrancas_setup").update(dados).eq("id", id);
      return json({ ok: true, status: dados.status ?? cob.status, asaas_status: p.status });
    }

    if (acao === "cancelar") {
      if (cob.status !== "aguardando") {
        return json({ error: "Só dá para cancelar uma cobrança que ainda não foi paga." }, 409);
      }
      if (cob.asaas_subscription_id) {
        await asaas(`/subscriptions/${cob.asaas_subscription_id}`, { method: "DELETE" });
      }
      await admin
        .from("cobrancas_setup")
        .update({ status: "cancelado", atualizado_em: new Date().toISOString() })
        .eq("id", id);
      return json({ ok: true });
    }

    return json({ error: "Ação inválida" }, 400);
  } catch (err) {
    const msg = err instanceof Error ? err.message : JSON.stringify(err);
    console.error("cobranca-setup:", msg);
    return json({ error: err instanceof ErroAsaas ? "Asaas: " + msg : msg }, 500);
  }
});
