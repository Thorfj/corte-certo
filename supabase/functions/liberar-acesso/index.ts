// ============================================================
// BARBOZAP — Edge Function: liberar-acesso
//
// Chamada pelo Core (página Ordens de serviço), só pela equipe interna.
//   acao "liberar":  convida o e-mail da ordem (Supabase manda o e-mail
//                    "Seu acesso está liberado") e cria a barbearia + o dono
//                    com os dados da ordem (RPC liberar_acesso_setup).
//   acao "reenviar": manda de novo o e-mail para o cliente criar a senha.
//   acao "vincular": liga uma cobrança do setup já paga a uma ordem já
//                    liberada (se não deu certo na hora de liberar).
// O link do e-mail abre /app/primeiro-acesso/, onde o cliente cria a senha.
//
// cobranca_id (opcional): a cobrança do setup paga (cobrancas_setup). Ao
// liberar, a assinatura dela no Asaas passa a ser da barbearia criada e a
// 2ª cobrança (R$ 67) vence 30 dias depois da liberação.
// ============================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const PRIMEIRO_ACESSO_URL = "https://barbozap.com.br/app/primeiro-acesso/";
const ASAAS_API_KEY = Deno.env.get("ASAAS_API_KEY");
const ASAAS_API_URL = Deno.env.get("ASAAS_API_URL") ?? "https://api.asaas.com/v3";
const DIAS_INCLUSOS = 30;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
};

const MOTIVOS: Record<string, string> = {
  ordem_nao_encontrada: "Ordem não encontrada.",
  ja_liberado: "O acesso dessa ordem já foi liberado.",
  email_em_uso: "Já existe uma barbearia com esse e-mail.",
  whatsapp_em_uso: "Já existe uma barbearia com esse WhatsApp da barbearia.",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    if (req.method !== "POST") return json({ error: "Método não permitido" }, 405);

    // ---------- 1) só a equipe interna ----------
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "Não autenticado" }, 401);
    const callerClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user: caller } } = await callerClient.auth.getUser();
    if (!caller) return json({ error: "Sessão inválida" }, 401);

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
    const { data: equipe } = await admin
      .from("equipe_interna")
      .select("auth_user_id")
      .eq("auth_user_id", caller.id)
      .maybeSingle();
    if (!equipe) return json({ error: "Acesso restrito à equipe interna" }, 403);

    // ---------- 2) carrega a ordem ----------
    const { pedido_id, acao = "liberar", cobranca_id = null } = await req.json();
    if (!pedido_id) return json({ error: "Informe a ordem" }, 400);

    const { data: ordem } = await admin
      .from("pedidos_setup")
      .select("id, email, responsavel, barbearia, barbearia_id, status")
      .eq("id", pedido_id)
      .maybeSingle();
    if (!ordem) return json({ error: MOTIVOS.ordem_nao_encontrada }, 404);
    const email = String(ordem.email || "").trim().toLowerCase();
    if (!email) return json({ error: "A ordem não tem e-mail" }, 400);

    // ---------- reenviar o e-mail ----------
    if (acao === "reenviar") {
      if (!ordem.barbearia_id) return json({ error: "Libere o acesso primeiro" }, 400);
      // convite de novo (vale enquanto ele não criou a senha); se já aceitou,
      // manda o e-mail de criar/redefinir senha apontando para a mesma página
      const { error: convErr } = await admin.auth.admin.inviteUserByEmail(email, {
        redirectTo: PRIMEIRO_ACESSO_URL,
      });
      if (convErr) {
        const anon = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
        const { error: recErr } = await anon.auth.resetPasswordForEmail(email, {
          redirectTo: PRIMEIRO_ACESSO_URL,
        });
        if (recErr) return json({ error: "Não foi possível reenviar: " + recErr.message }, 500);
      }
      return json({ ok: true, reenviado: true });
    }

    // ---------- cobrança do setup (opcional) ----------
    let cobranca: Record<string, any> | null = null;
    if (cobranca_id) {
      const { data: cob } = await admin
        .from("cobrancas_setup")
        .select("*")
        .eq("id", cobranca_id)
        .maybeSingle();
      if (!cob) return json({ error: "Cobrança do setup não encontrada." }, 404);
      if (cob.status !== "pago" || cob.barbearia_id) {
        return json({ error: "Essa cobrança do setup não está paga ou já foi usada em outra ordem." }, 409);
      }
      cobranca = cob;
    }

    // ---------- vincular depois (ordem já liberada) ----------
    if (acao === "vincular") {
      if (!ordem.barbearia_id) return json({ error: "Libere o acesso primeiro" }, 400);
      if (!cobranca) return json({ error: "Escolha a cobrança do setup" }, 400);
      try {
        await vincularCobranca(admin, cobranca, ordem.barbearia_id, ordem.id);
      } catch (e) {
        console.error("vincular cobrança:", e);
        return json({ error: "Não foi possível ligar a cobrança: " + msgErro(e) }, 500);
      }
      return json({ ok: true, vinculada: true });
    }

    // ---------- 3) liberar: convida o e-mail (cria o login) ----------
    if (ordem.barbearia_id) return json({ error: MOTIVOS.ja_liberado }, 409);

    // confere antes de mandar o e-mail, para não convidar à toa
    const { data: jaExiste } = await admin
      .from("barbearias")
      .select("id")
      .ilike("email", email)
      .limit(1);
    if (jaExiste?.length) return json({ error: MOTIVOS.email_em_uso }, 409);

    const { data: convite, error: conviteErr } = await admin.auth.admin.inviteUserByEmail(email, {
      redirectTo: PRIMEIRO_ACESSO_URL,
      data: { nome: ordem.responsavel, empresa: ordem.barbearia },
    });
    if (conviteErr || !convite?.user) {
      const msg = conviteErr?.message || "";
      if (/already|registered|exists/i.test(msg)) {
        return json({ error: "Esse e-mail já tem um login no Barbozap (de um cadastro antigo). Peça outro e-mail ao cliente ou apague o login antigo antes." }, 409);
      }
      return json({ error: "Não foi possível enviar o convite: " + msg }, 500);
    }

    // ---------- 4) cria a barbearia + o dono ----------
    const { data: res, error: rpcErr } = await admin.rpc("liberar_acesso_setup", {
      p_pedido_id: ordem.id,
      p_auth_user_id: convite.user.id,
    });
    if (rpcErr || !res?.ok) {
      // desfaz o login criado para não deixar conta sem barbearia
      await admin.auth.admin.deleteUser(convite.user.id);
      const motivo = res?.reason ? MOTIVOS[res.reason] || res.reason : rpcErr?.message;
      return json({ error: "Não liberado: " + motivo }, 409);
    }

    // ---------- 5) liga a assinatura do setup à barbearia ----------
    let aviso: string | null = null;
    if (cobranca) {
      try {
        await vincularCobranca(admin, cobranca, res.barbearia_id, ordem.id);
      } catch (e) {
        console.error("vincular cobrança:", e);
        aviso = "Acesso liberado, mas a assinatura não foi ligada à barbearia (" +
          msgErro(e) +
          "). Use \"Ligar cobrança\" no card da ordem para tentar de novo.";
      }
    }

    return json({ ok: true, barbearia_id: res.barbearia_id, vinculada: Boolean(cobranca) && !aviso, aviso });
  } catch (err) {
    console.error(err);
    return json({ error: "Erro inesperado" }, 500);
  }
});

async function asaas(caminho: string, opcoes: RequestInit = {}) {
  if (!ASAAS_API_KEY) throw new Error("ASAAS_API_KEY não configurada");
  const resp = await fetch(`${ASAAS_API_URL}${caminho}`, {
    ...opcoes,
    headers: { "Content-Type": "application/json", access_token: ASAAS_API_KEY, ...(opcoes.headers || {}) },
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error("Asaas: " + (data?.errors?.[0]?.description ?? `erro ${resp.status}`));
  return data;
}

function dataSP(maisDias = 0) {
  return new Date(Date.now() + maisDias * 86400000).toLocaleDateString("en-CA", {
    timeZone: "America/Sao_Paulo",
  });
}

// A assinatura criada pela cobrança do setup passa a ser da barbearia:
// a 2ª cobrança (R$ 67) vence 30 dias depois de hoje (a liberação), e a
// fatura de R$ 200 já paga entra no histórico de pagamentos da barbearia.
async function vincularCobranca(
  admin: ReturnType<typeof createClient>,
  cob: Record<string, any>,
  barbeariaId: number,
  pedidoId: number,
) {
  const sub = cob.asaas_subscription_id;
  if (!sub) throw new Error("cobrança sem assinatura no Asaas");
  const proximoVencimento = dataSP(DIAS_INCLUSOS);

  // faturas que o Asaas já gerou para o mês seguinte saem (a data muda)
  const pendentes = await asaas(`/subscriptions/${sub}/payments?status=PENDING&limit=20`);
  for (const p of pendentes?.data ?? []) {
    if (p.id !== cob.asaas_payment_id) await asaas(`/payments/${p.id}`, { method: "DELETE" });
  }
  await asaas(`/subscriptions/${sub}`, {
    method: "PUT",
    body: JSON.stringify({ nextDueDate: proximoVencimento, externalReference: String(barbeariaId) }),
  });

  const { error: bErr } = await admin
    .from("barbearias")
    .update({
      asaas_customer_id: cob.asaas_customer_id,
      asaas_subscription_id: sub,
      subscription_status: "ACTIVE",
      proximo_vencimento: proximoVencimento,
    })
    .eq("id", barbeariaId);
  if (bErr) throw bErr;

  const p = cob.pagamento;
  if (p?.id) {
    const { error: aErr } = await admin.from("asaas").upsert(
      {
        barbearia_id: barbeariaId,
        asaas_customer_id: p.customer ?? cob.asaas_customer_id,
        asaas_payment_id: p.id,
        asaas_status: p.status ?? "RECEIVED",
        status: "pagante",
        descricao: p.description ?? null,
        valor: p.value ?? null,
        valor_liquido: p.netValue ?? null,
        data_vencimento: p.dueDate ?? null,
        data_pagamento: p.paymentDate ?? p.clientPaymentDate ?? p.confirmedDate ?? cob.pago_em,
        billing_type: p.billingType ?? null,
        fatura_url: p.invoiceUrl ?? cob.fatura_url,
        external_reference: p.externalReference ?? null,
        payload: { payment: p },
        atualizado_em: new Date().toISOString(),
      },
      { onConflict: "asaas_payment_id" },
    );
    if (aErr) throw aErr;
    const { error: sErr } = await admin.rpc("atualizar_status_pagantes");
    if (sErr) throw sErr;
  }

  const { error: cErr } = await admin
    .from("cobrancas_setup")
    .update({
      status: "vinculado",
      barbearia_id: barbeariaId,
      pedido_id: pedidoId,
      vinculado_em: new Date().toISOString(),
      atualizado_em: new Date().toISOString(),
    })
    .eq("id", cob.id);
  if (cErr) throw cErr;
}

function msgErro(e: unknown) {
  return (e as { message?: string })?.message || String(e);
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
