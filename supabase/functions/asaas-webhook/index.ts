import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get(
  "SUPABASE_SERVICE_ROLE_KEY",
);
const ASAAS_WEBHOOK_TOKEN = Deno.env.get("ASAAS_WEBHOOK_TOKEN");

if (
  !SUPABASE_URL ||
  !SUPABASE_SERVICE_ROLE_KEY ||
  !ASAAS_WEBHOOK_TOKEN
) {
  throw new Error("Variáveis de ambiente obrigatórias não configuradas.");
}

const supabase = createClient(
  SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY,
);

const jsonResponse = (
  body: Record<string, unknown>,
  status = 200,
) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
    },
  });

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return jsonResponse(
      { error: "Método não permitido" },
      405,
    );
  }

  const receivedToken = req.headers.get("asaas-access-token");

  if (receivedToken !== ASAAS_WEBHOOK_TOKEN) {
    return jsonResponse(
      { error: "Token inválido" },
      401,
    );
  }

  let body: Record<string, any>;

  try {
    body = await req.json();
  } catch {
    return jsonResponse(
      { error: "JSON inválido" },
      400,
    );
  }

  const eventId = body.id ?? null;
  const eventType = body.event ?? null;

  if (!eventType) {
    return jsonResponse(
      { error: "Evento não informado" },
      400,
    );
  }

  try {
    /*
     * Registra o evento recebido.
     * Isso ajuda a identificar erros e eventos duplicados.
     */
    if (eventId) {
      const { error: eventInsertError } = await supabase
        .from("asaas_webhook_events")
        .insert({
          event_id: eventId,
          event_type: eventType,
          asaas_payment_id: body.payment?.id ?? null,
          payload: body,
        });

      if (eventInsertError?.code === "23505") {
        // Já recebido. Só ignora se foi processado com sucesso; se tinha
        // dado erro, o Asaas está reenviando e a gente tenta de novo.
        const { data: anterior } = await supabase
          .from("asaas_webhook_events")
          .select("processado_em")
          .eq("event_id", eventId)
          .maybeSingle();

        if (anterior?.processado_em) {
          return jsonResponse({
            received: true,
            duplicate: true,
            event_id: eventId,
          });
        }
      } else if (eventInsertError) {
        throw eventInsertError;
      }
    }

    /*
     * Eventos relacionados a cobranças.
     */
    // Só cobranças da assinatura mensal (R$ 67) mexem no status da barbearia.
    // Cobranças avulsas (ex.: o setup de R$ 200, feito à mão no Asaas antes de
    // a barbearia existir) são só registradas aqui e respondidas com 200, senão
    // o Asaas reenviaria o evento e poderia pausar a fila de webhooks inteira.
    let ignorado: string | null = null;

    // Cobrança do setup (externalReference "setup:<id>", criada pelo Core
    // antes de a barbearia existir): registra em cobrancas_setup. Enquanto
    // o acesso não foi liberado, não há barbearia para atualizar.
    const cobrancaSetupId = idCobrancaSetup(
      body.payment?.externalReference ?? body.subscription?.externalReference,
    );
    if (cobrancaSetupId) {
      const vinculada = await registrarCobrancaSetup(cobrancaSetupId, body);
      if (!vinculada) {
        ignorado = "cobrança do setup registrada (aguardando liberação do acesso)";
      }
    }

    if (ignorado) {
      // nada a fazer na barbearia
    } else if (body.payment?.id && !body.payment.subscription) {
      ignorado = "cobrança avulsa (fora da assinatura): ignorada";
    } else if (body.payment?.id) {
      await processarCobranca(body);
    }

    /*
     * Eventos relacionados a assinaturas.
     */
    if (body.subscription?.id && !ignorado) {
      await processarAssinatura(body);
    }

    if (eventId) {
      await supabase
        .from("asaas_webhook_events")
        .update({
          processado_em: new Date().toISOString(),
          erro: ignorado,
        })
        .eq("event_id", eventId);
    }

    return jsonResponse({
      received: true,
      event_id: eventId,
      event_type: eventType,
      ...(ignorado ? { ignored: ignorado } : {}),
    });
  } catch (error) {
    const errorMessage =
      error instanceof Error
        ? error.message
        : JSON.stringify(error);

    console.error("Erro ao processar webhook:", errorMessage);

    if (eventId) {
      await supabase
        .from("asaas_webhook_events")
        .update({
          erro: errorMessage,
        })
        .eq("event_id", eventId);
    }

    return jsonResponse(
      {
        received: false,
        error: errorMessage,
      },
      500,
    );
  }
});

function idCobrancaSetup(externalReference: unknown): number | null {
  const m = /^setup:(\d+)$/.exec(String(externalReference ?? ""));
  return m ? Number(m[1]) : null;
}

/*
 * Atualiza a cobrança do setup. Devolve true se ela já está ligada a uma
 * barbearia (aí o evento segue o fluxo normal da assinatura).
 */
async function registrarCobrancaSetup(
  id: number,
  body: Record<string, any>,
): Promise<boolean> {
  const { data: cob, error } = await supabase
    .from("cobrancas_setup")
    .select("id, status, barbearia_id, asaas_payment_id")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  if (!cob) return false;

  const payment = body.payment;
  // só a 1ª fatura (a de R$ 200) interessa aqui
  if (payment?.id && (!cob.asaas_payment_id || cob.asaas_payment_id === payment.id)) {
    const dados: Record<string, unknown> = {
      asaas_payment_id: payment.id,
      asaas_status: payment.status ?? null,
      atualizado_em: new Date().toISOString(),
    };
    if (payment.invoiceUrl) dados.fatura_url = payment.invoiceUrl;
    if (["RECEIVED", "CONFIRMED"].includes(payment.status)) {
      dados.pagamento = payment;
      dados.pago_em =
        payment.paymentDate ?? payment.clientPaymentDate ?? payment.confirmedDate ??
        new Date().toISOString();
      if (cob.status === "aguardando") dados.status = "pago";
    }
    const { error: updErr } = await supabase
      .from("cobrancas_setup")
      .update(dados)
      .eq("id", id);
    if (updErr) throw updErr;
  }

  return Boolean(cob.barbearia_id);
}

async function localizarBarbearia(
  externalReference: unknown,
  customerId: unknown,
): Promise<number> {
  const setupId = idCobrancaSetup(externalReference);
  if (setupId) {
    const { data } = await supabase
      .from("cobrancas_setup")
      .select("barbearia_id")
      .eq("id", setupId)
      .maybeSingle();
    if (data?.barbearia_id) return data.barbearia_id;
  }

  if (externalReference) {
    const parsedId = Number(externalReference);

    if (Number.isInteger(parsedId) && parsedId > 0) {
      const { data } = await supabase
        .from("barbearias")
        .select("id")
        .eq("id", parsedId)
        .maybeSingle();

      if (data?.id) {
        return data.id;
      }
    }
  }

  if (typeof customerId === "string" && customerId) {
    const { data, error } = await supabase
      .from("barbearias")
      .select("id")
      .eq("asaas_customer_id", customerId)
      .maybeSingle();

    if (error) {
      throw error;
    }

    if (data?.id) {
      return data.id;
    }
  }

  throw new Error(
    "Barbearia não localizada pelo externalReference ou customer ID.",
  );
}

async function processarCobranca(
  body: Record<string, any>,
): Promise<void> {
  const payment = body.payment;

  // Cobrança apagada no Asaas (ex.: o "Liberar acesso" apaga a fatura do mês
  // seguinte para mudar a data): sai do histórico, senão viraria "não pagante"
  // 7 dias depois do vencimento antigo.
  if (body.event === "PAYMENT_DELETED" || payment.deleted === true) {
    const { error: delError } = await supabase
      .from("asaas")
      .delete()
      .eq("asaas_payment_id", payment.id);
    if (delError) throw delError;
    const { error: stError } = await supabase.rpc("atualizar_status_pagantes");
    if (stError) throw stError;
    return;
  }

  const barbeariaId = await localizarBarbearia(
    payment.externalReference,
    payment.customer,
  );

  const dadosCobranca: Record<string, unknown> = {
    barbearia_id: barbeariaId,
    asaas_customer_id: payment.customer ?? null,
    asaas_payment_id: payment.id,
    asaas_status: payment.status ?? null,
    descricao: payment.description ?? null,
    valor: payment.value ?? null,
    valor_liquido: payment.netValue ?? null,
    data_vencimento: payment.dueDate ?? null,
    data_pagamento:
      payment.paymentDate ??
      payment.clientPaymentDate ??
      payment.confirmedDate ??
      null,
    billing_type: payment.billingType ?? null,
    fatura_url:
      payment.invoiceUrl ??
      payment.bankSlipUrl ??
      payment.transactionReceiptUrl ??
      null,
    external_reference: payment.externalReference ?? null,
    payload: body,
    atualizado_em: new Date().toISOString(),
  };

  /*
   * Pagamento recebido volta imediatamente para pagante.
   * O bloqueio após sete dias continua sendo feito pela função SQL.
   */
  if (
    ["RECEIVED", "CONFIRMED"].includes(payment.status)
  ) {
    dadosCobranca.status = "pagante";
  }

  const { error } = await supabase
    .from("asaas")
    .upsert(dadosCobranca, {
      onConflict: "asaas_payment_id",
    });

  if (error) {
    throw error;
  }

  if (payment.customer) {
    const { error: customerError } = await supabase
      .from("barbearias")
      .update({
        asaas_customer_id: payment.customer,
      })
      .eq("id", barbeariaId)
      .is("asaas_customer_id", null);

    if (customerError) {
      throw customerError;
    }
  }

  const { error: statusError } = await supabase.rpc(
    "atualizar_status_pagantes",
  );

  if (statusError) {
    throw statusError;
  }
}

async function processarAssinatura(
  body: Record<string, any>,
): Promise<void> {
  const subscription = body.subscription;

  const barbeariaId = await localizarBarbearia(
    subscription.externalReference,
    subscription.customer,
  );

  const eventType: string = body.event ?? "";

  const subscriptionStatus =
    subscription.status ??
    inferirStatusAssinatura(eventType);

  /*
   * status_assinatura (e cliente) só são tocados aqui em dois casos:
   *   - assinatura cancelada/inativada na Asaas -> força "cancelada"
   *     imediatamente, mesmo que a última cobrança tivesse sido paga.
   *   - assinatura recém-criada -> "pendente", até a primeira cobrança
   *     ser confirmada.
   * Fora isso (ex: SUBSCRIPTION_UPDATED), quem decide pagante/não
   * pagante continua sendo atualizar_status_pagantes(), a partir das
   * cobranças — não mexemos nesse campo aqui pra não conflitar.
   */
  let statusAssinatura: string | null = null;

  if (
    eventType.includes("DELETED") ||
    eventType.includes("INACTIVATED") ||
    eventType.includes("EXPIRED")
  ) {
    // Só mexe se for a assinatura atual da barbearia (ou se ela já foi
    // limpa pelo cancelar-assinatura). Se a barbearia já assinou de novo,
    // o aviso da assinatura antiga não pode cancelar a nova.
    const { error: cancelError } = await supabase
      .from("barbearias")
      .update({
        status_assinatura: "cancelada",
        subscription_status: "INACTIVE",
        asaas_subscription_id: null,
        cliente: false,
      })
      .eq("id", barbeariaId)
      .or(`asaas_subscription_id.eq.${subscription.id},asaas_subscription_id.is.null`);

    if (cancelError) {
      throw cancelError;
    }
    return;
  } else if (eventType === "SUBSCRIPTION_CREATED") {
    statusAssinatura = "pendente";
  }

  const dadosBarbearia: Record<string, unknown> = {
    asaas_customer_id: subscription.customer ?? null,
    asaas_subscription_id: subscription.id,
    subscription_status: subscriptionStatus,
  };

  if (statusAssinatura) {
    dadosBarbearia.status_assinatura = statusAssinatura;
    dadosBarbearia.cliente = statusAssinatura === "pagante";
  }

  const { error } = await supabase
    .from("barbearias")
    .update(dadosBarbearia)
    .eq("id", barbeariaId);

  if (error) {
    throw error;
  }
}

function inferirStatusAssinatura(
  eventType: string,
): string {
  if (
    eventType.includes("DELETED") ||
    eventType.includes("INACTIVATED")
  ) {
    return "INACTIVE";
  }

  if (
    eventType.includes("CREATED") ||
    eventType.includes("UPDATED")
  ) {
    return "ACTIVE";
  }

  return "UNKNOWN";
}
