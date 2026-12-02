// ============================================================
// BARBOZAP — Edge Function: liberar-acesso
//
// Chamada pelo Core (página Ordens de serviço), só pela equipe interna.
//   acao "liberar":  convida o e-mail da ordem (Supabase manda o e-mail
//                    "Seu acesso está liberado") e cria a barbearia + o dono
//                    com os dados da ordem (RPC liberar_acesso_setup).
//   acao "reenviar": manda de novo o e-mail para o cliente criar a senha.
// O link do e-mail abre /app/primeiro-acesso/, onde o cliente cria a senha.
// ============================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const PRIMEIRO_ACESSO_URL = "https://barbozap.com.br/app/primeiro-acesso/";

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
    const { pedido_id, acao = "liberar" } = await req.json();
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

    return json({ ok: true, barbearia_id: res.barbearia_id });
  } catch (err) {
    console.error(err);
    return json({ error: "Erro inesperado" }, 500);
  }
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
