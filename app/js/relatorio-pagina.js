/* ============================================================
   BARBOZAP — RELATORIO-PAGINA.JS
   Subpasta "Relatório" das páginas públicas da barbearia.
     - Landing page (/app/landing-page/relatorio/): números reais,
       lidos pela função relatorio_pagina (visitas e cliques que a
       página /b/<link> grava de forma anônima).
     - Placa (/app/placa/relatorio/): ainda bloqueada, mostra um
       exemplo com números fictícios.
   ============================================================ */
window.RelatorioPagina = (function () {
  const SITE = "https://barbozap.com.br";

  const BOTOES = {
    google: "Avaliar no Google",
    agendar: "Agendar horário",
    whatsapp: "WhatsApp",
    instagram: "Instagram",
    mapa: "Abrir no mapa",
    servico: "Escolheu serviço",
    horario: "Escolheu horário",
  };
  const ORIGENS = {
    bio: "Link da bio",
    instagram: "Instagram",
    google: "Google",
    whatsapp: "WhatsApp",
    placa_qr: "QR code",
    placa_nfc: "NFC da placa",
    direto: "Acesso direto",
    outro: "Outros sites",
  };

  const esc = (v) =>
    String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const num = (n) => Number(n || 0).toLocaleString("pt-BR");
  const dataCurta = (iso) => {
    const [a, m, d] = String(iso).split("-");
    return `${d}/${m}`;
  };
  const dataLonga = (iso) =>
    new Date(`${iso}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" });

  let raiz = null;
  let modo = "real";
  let dias = 30;
  let slug = null;

  // ---------- montagem ----------
  function barras(mapa, rotulos, vazio) {
    const linhas = Object.keys(rotulos)
      .map((k) => ({ k, nome: rotulos[k], n: Number(mapa?.[k] || 0) }))
      .filter((l) => l.n > 0)
      .sort((a, b) => b.n - a.n);
    if (!linhas.length) return `<p class="rp-vazio-lista">${vazio}</p>`;
    const max = Math.max(...linhas.map((l) => l.n));
    return `<ul class="rp-barras">${linhas
      .map(
        (l) => `
        <li class="rp-barra-linha" title="${esc(l.nome)}: ${num(l.n)}">
          <span class="rp-barra-nome">${esc(l.nome)}</span>
          <span class="rp-barra-trilho"><span class="rp-barra-preench" style="width:${Math.max((l.n / max) * 100, 1)}%"></span></span>
          <span class="rp-barra-valor">${num(l.n)}</span>
        </li>`,
      )
      .join("")}</ul>`;
  }

  function graficoDias(porDia) {
    const max = Math.max(1, ...porDia.map((d) => d.visitas));
    const meio = porDia[Math.floor((porDia.length - 1) / 2)];
    return `
      <div class="rp-dias" role="img" aria-label="Visitas por dia">
        ${porDia
          .map(
            (d) => `<span class="rp-dia${d.visitas ? "" : " zero"}" tabindex="0" data-dia="${esc(d.dia)}" data-n="${d.visitas}">
              <span class="rp-dia-barra" style="height:${d.visitas ? Math.max((d.visitas / max) * 100, 2) : 1}%"></span></span>`,
          )
          .join("")}
      </div>
      <div class="rp-eixo" aria-hidden="true">
        <span>${porDia.length ? dataCurta(porDia[0].dia) : ""}</span>
        <span>${porDia.length > 2 ? dataCurta(meio.dia) : ""}</span>
        <span>${porDia.length > 1 ? dataCurta(porDia[porDia.length - 1].dia) : ""}</span>
      </div>
      <details class="rp-tabela-toggle">
        <summary>Ver em tabela</summary>
        <table class="rp-tabela">
          <thead><tr><th>Dia</th><th>Visitas</th></tr></thead>
          <tbody>${porDia
            .slice()
            .reverse()
            .map((d) => `<tr><td>${esc(dataLonga(d.dia))}</td><td>${num(d.visitas)}</td></tr>`)
            .join("")}</tbody>
        </table>
      </details>`;
  }

  function linksDeOrigem() {
    if (!slug) return "";
    const base = `${SITE}/b/${slug}`;
    const links = [
      ["Bio do Instagram", `${base}?o=bio`],
      ["Perfil do Google", `${base}?o=google`],
      ["Mensagens no WhatsApp", `${base}?o=whatsapp`],
    ];
    return `
      <section class="card rp-card">
        <p class="rp-card-titulo">Links para saber de onde vêm as visitas</p>
        <p class="rp-card-desc">Use o link certo em cada lugar e o relatório separa as visitas por origem. O QR code da aba Configurar já vem marcado.</p>
        <div class="rp-links">
          ${links
            .map(
              ([nome, url]) => `
            <div class="rp-link">
              <span>${esc(nome)}</span>
              <code>${esc(url.replace(/^https:\/\//, ""))}</code>
              <button type="button" class="btn btn-sm" data-copiar="${esc(url)}"><i data-lucide="copy"></i> Copiar</button>
            </div>`,
            )
            .join("")}
        </div>
      </section>`;
  }

  function renderizar(d, aviso) {
    const visitantes = Number(d.visitantes || 0);
    const conversao = visitantes ? Math.round((Number(d.agendamentos || 0) / visitantes) * 1000) / 10 : 0;
    raiz.innerHTML = `
      <div class="rp-topo">
        <p>${modo === "exemplo" ? "Exemplo com números fictícios" : `Últimos ${d.dias} dias`}</p>
        <div class="rp-periodo" role="group" aria-label="Período">
          ${[7, 30, 90].map((n) => `<button type="button" data-dias="${n}" aria-pressed="${n === dias}">${n} dias</button>`).join("")}
        </div>
      </div>
      ${aviso || ""}
      <div class="${modo === "exemplo" ? "rp-exemplo" : ""}">
        <div class="rp-numeros">
          <div class="card rp-numero">
            <p class="rp-numero-rotulo">Visitas</p>
            <p class="rp-numero-valor">${num(d.visitas)}</p>
            <p class="rp-numero-extra">vezes que a página foi aberta</p>
          </div>
          <div class="card rp-numero">
            <p class="rp-numero-rotulo">Pessoas diferentes</p>
            <p class="rp-numero-valor">${num(visitantes)}</p>
            <p class="rp-numero-extra">celulares ou computadores</p>
          </div>
          ${
            modo === "exemplo"
              ? `<div class="card rp-numero">
            <p class="rp-numero-rotulo">Foram avaliar no Google</p>
            <p class="rp-numero-valor">${num(d.por_botao?.google)}</p>
            <p class="rp-numero-extra">tocaram em "Avaliar no Google"</p>
          </div>
          <div class="card rp-numero">
            <p class="rp-numero-rotulo">Foram ao Instagram</p>
            <p class="rp-numero-valor">${num(d.por_botao?.instagram)}</p>
            <p class="rp-numero-extra">tocaram em "Seguir no Instagram"</p>
          </div>`
              : `<div class="card rp-numero">
            <p class="rp-numero-rotulo">Cliques em "Agendar"</p>
            <p class="rp-numero-valor">${num(d.cliques_agendar)}</p>
            <p class="rp-numero-extra">quiseram marcar horário</p>
          </div>
          <div class="card rp-numero">
            <p class="rp-numero-rotulo">Agendamentos pela página</p>
            <p class="rp-numero-valor">${num(d.agendamentos)}</p>
            <p class="rp-numero-extra">${visitantes ? `${conversao.toLocaleString("pt-BR")}% de quem visitou` : "horários marcados na página"}</p>
          </div>`
          }
        </div>

        <section class="card rp-card">
          <p class="rp-card-titulo">Visitas por dia</p>
          <p class="rp-card-desc">Passe o mouse (ou toque) numa coluna para ver o dia.</p>
          ${graficoDias(d.por_dia || [])}
        </section>

        <div class="rp-duas">
          <section class="card rp-card">
            <p class="rp-card-titulo">Cliques por botão</p>
            <p class="rp-card-desc">O que as pessoas tocaram na página.</p>
            ${barras(d.por_botao, BOTOES, "Nenhum clique no período.")}
          </section>
          <section class="card rp-card">
            <p class="rp-card-titulo">De onde vieram as visitas</p>
            <p class="rp-card-desc">Por onde a pessoa chegou até a página.</p>
            ${barras(d.por_origem, ORIGENS, "Nenhuma visita no período.")}
          </section>
        </div>
      </div>
      ${modo === "real" ? linksDeOrigem() : ""}`;
    if (typeof lucide !== "undefined") lucide.createIcons();
  }

  // ---------- dica ao passar o mouse nas colunas ----------
  function ligarDica() {
    let dica = null;
    const mostrar = (el) => {
      const grafico = el.closest(".rp-dias");
      if (!dica || dica.parentNode !== grafico) {
        dica = document.createElement("div");
        dica.className = "rp-dica";
        grafico.appendChild(dica);
      }
      const n = Number(el.dataset.n);
      dica.textContent = `${dataLonga(el.dataset.dia)}: ${num(n)} ${n === 1 ? "visita" : "visitas"}`;
      const g = grafico.getBoundingClientRect();
      const b = el.getBoundingClientRect();
      const x = Math.min(Math.max(b.left - g.left + b.width / 2, 70), g.width - 70);
      const barra = el.firstElementChild.getBoundingClientRect();
      dica.style.left = `${x}px`;
      dica.style.top = `${Math.max(barra.top - g.top - 6, 0)}px`;
      dica.hidden = false;
    };
    const esconder = () => dica && (dica.hidden = true);
    raiz.addEventListener("pointerover", (e) => {
      const el = e.target.closest(".rp-dia");
      if (el) mostrar(el);
    });
    raiz.addEventListener("pointerleave", esconder);
    raiz.addEventListener("focusin", (e) => {
      const el = e.target.closest(".rp-dia");
      if (el) mostrar(el);
    });
    raiz.addEventListener("focusout", esconder);
    raiz.addEventListener("pointerout", (e) => {
      if (e.target.closest(".rp-dia") && !e.relatedTarget?.closest?.(".rp-dia")) esconder();
    });
  }

  // ---------- dados ----------
  function exemplo(n) {
    const hoje = new Date();
    const porDia = [];
    for (let i = n - 1; i >= 0; i--) {
      const d = new Date(hoje);
      d.setDate(hoje.getDate() - i);
      const semana = d.getDay();
      const base = semana === 5 || semana === 6 ? 14 : semana === 0 ? 3 : 8;
      porDia.push({ dia: d.toISOString().slice(0, 10), visitas: base + ((i * 7) % 5) });
    }
    const visitas = porDia.reduce((t, d) => t + d.visitas, 0);
    return {
      dias: n,
      visitas,
      visitantes: Math.round(visitas * 0.8),
      cliques_agendar: Math.round(visitas * 0.22),
      agendamentos: Math.round(visitas * 0.07),
      por_dia: porDia,
      por_botao: {
        google: Math.round(visitas * 0.34),
        instagram: Math.round(visitas * 0.27),
      },
      por_origem: { placa_nfc: Math.round(visitas * 0.55), placa_qr: Math.round(visitas * 0.45) },
    };
  }

  async function carregar() {
    if (modo === "exemplo") {
      return renderizar(
        exemplo(dias),
        `<div class="rp-aviso"><i data-lucide="lock"></i><div><strong>Exemplo do relatório da Placa.</strong> Quando a sua placa estiver no balcão, aqui vão aparecer quantas pessoas encostaram o celular (NFC) ou leram o QR code, e quantas foram avaliar no Google ou seguir o Instagram depois do corte.</div></div>`,
      );
    }
    raiz.setAttribute("aria-busy", "true");
    const { data, error } = await supabaseClient.rpc("relatorio_pagina", { p_dias: dias });
    raiz.removeAttribute("aria-busy");
    if (error) {
      console.error(error);
      raiz.innerHTML = `<div class="rp-aviso"><i data-lucide="circle-alert"></i><div><strong>Não foi possível carregar o relatório.</strong> ${
        error.message?.includes("dono") ? "Só o dono da barbearia pode ver estes números." : "Tente de novo em instantes."
      }</div></div>`;
      if (typeof lucide !== "undefined") lucide.createIcons();
      return;
    }
    let aviso = "";
    if (!slug) {
      aviso = `<div class="rp-aviso"><i data-lucide="info"></i><div><strong>A sua página ainda não está publicada.</strong> Escolha o endereço e publique na aba <a href="/app/landing-page/">Configurar</a>. As visitas começam a contar a partir daí.</div></div>`;
    } else if (!Number(data.visitas)) {
      aviso = `<div class="rp-aviso"><i data-lucide="info"></i><div><strong>Ainda não há visitas neste período.</strong> Coloque o link na bio do Instagram e no Google (os links estão no fim desta página) para começar a ver os números.</div></div>`;
    }
    renderizar(data, aviso);
  }

  async function lerSlug() {
    try {
      const prof = await obterMeuProfissional();
      const { data } = await supabaseClient
        .from("barbearias")
        .select("slug, landing_publicada")
        .eq("id", prof.barbearia_id)
        .maybeSingle();
      slug = data?.landing_publicada && data?.slug ? data.slug : null;
    } catch (err) {
      console.error(err);
    }
  }

  async function iniciar(opcoes) {
    modo = opcoes?.modo === "exemplo" ? "exemplo" : "real";
    raiz = document.getElementById("rp");
    raiz.addEventListener("click", async (e) => {
      const periodo = e.target.closest("[data-dias]");
      if (periodo) {
        dias = Number(periodo.dataset.dias);
        carregar();
        return;
      }
      const copiar = e.target.closest("[data-copiar]");
      if (copiar) {
        try {
          await navigator.clipboard.writeText(copiar.dataset.copiar);
          copiar.innerHTML = '<i data-lucide="check"></i> Copiado!';
        } catch {
          window.prompt("Copie o link:", copiar.dataset.copiar);
          return;
        }
        if (typeof lucide !== "undefined") lucide.createIcons();
        setTimeout(() => {
          copiar.innerHTML = '<i data-lucide="copy"></i> Copiar';
          if (typeof lucide !== "undefined") lucide.createIcons();
        }, 1500);
      }
    });
    ligarDica();
    if (modo === "real") await lerSlug();
    await carregar();
  }

  return { iniciar };
})();
