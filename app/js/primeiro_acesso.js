// Página aberta pelo e-mail "Seu acesso ao Barbozap está liberado".
// A equipe libera o acesso no Core (Ordens de serviço); o Supabase manda o
// convite e o supabase-js lê o token do link e cria a sessão. Aqui o cliente
// só cria a senha e entra no painel.
const form = document.getElementById("pa-form");
const aguarde = document.getElementById("pa-aguarde");
const invalido = document.getElementById("pa-invalido");

function mostrarFormulario(session) {
  if (!form.hidden) return;
  aguarde.hidden = true;
  invalido.hidden = true;
  form.hidden = false;
  const user = session && session.user;
  if (user) {
    document.getElementById("pa-email").value = user.email || "";
    const nome = user.user_metadata && user.user_metadata.nome;
    if (nome) {
      document.getElementById("pa-ola").textContent =
        `Bem-vindo ao Barbozap, ${String(nome).trim().split(" ")[0]}!`;
    }
  }
  document.getElementById("senha").focus();
}

function mostrarInvalido() {
  aguarde.hidden = true;
  form.hidden = true;
  invalido.hidden = false;
}

// link com erro (expirado, já usado)
if (/error/.test(window.location.hash + window.location.search)) {
  mostrarInvalido();
}

supabaseClient.auth.onAuthStateChange((evento, session) => {
  if (session && ["SIGNED_IN", "PASSWORD_RECOVERY", "INITIAL_SESSION"].includes(evento)) {
    mostrarFormulario(session);
  }
});

setTimeout(async () => {
  if (!form.hidden || !invalido.hidden) return;
  const {
    data: { session },
  } = await supabaseClient.auth.getSession();
  if (session) mostrarFormulario(session);
  else mostrarInvalido();
}, 2500);

form.addEventListener("submit", async (e) => {
  e.preventDefault();

  const senha = document.getElementById("senha").value;
  const confirma = document.getElementById("senha-confirma").value;
  const btn = document.getElementById("pa-btn");
  const errorEl = document.getElementById("pa-error");
  const okEl = document.getElementById("pa-ok");
  errorEl.style.display = "none";

  if (senha.length < 6) {
    errorEl.textContent = "A senha precisa ter pelo menos 6 caracteres.";
    errorEl.style.display = "block";
    return;
  }
  if (senha !== confirma) {
    errorEl.textContent = "As duas senhas não são iguais.";
    errorEl.style.display = "block";
    return;
  }

  btn.disabled = true;
  btn.textContent = "Salvando...";

  const { error } = await supabaseClient.auth.updateUser({ password: senha });

  if (error) {
    btn.disabled = false;
    btn.textContent = "Criar senha e entrar";
    errorEl.textContent = error.message.includes("different from the old")
      ? "Essa já é a sua senha. É só entrar no Barbozap."
      : error.message.includes("at least")
        ? "A senha precisa ter pelo menos 6 caracteres."
        : "Não foi possível salvar a senha. Peça um link novo e tente de novo.";
    errorEl.style.display = "block";
    return;
  }

  okEl.textContent = "Senha criada! Entrando no painel...";
  okEl.style.display = "block";
  setTimeout(() => {
    window.location.href = "/app/atendimentos/";
  }, 1200);
});
