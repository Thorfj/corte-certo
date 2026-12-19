/* ============================================================
   BARBOZAP — MAPA-CALOR.JS
   Subpasta "Mapa de calor" da Landing page (/app/landing-page/mapa/).
   Abre a página real da barbearia (/b/?s=<link>&mapa=1, que não
   conta visita) num iframe do mesmo site, desenha por cima os toques
   gravados (bloco + posição relativa) e mostra até onde as pessoas
   rolam. Dados: função relatorio_mapa.
   ============================================================ */
window.MapaCalor = (function () {
  const LARGURA = { celular: 390, computador: 1200 };
  const MINIMO_TOQUES = 50;
  const BLOCOS = {
    topo: "Topo (nome, foto, Instagram)",
    servicos: "Serviços",
    agenda: "Agenda (dia, horário, dados)",
    horarios: "Horário de funcionamento",
    endereco: "Endereço e mapa",
    barra: "Barra fixa (Agendar / WhatsApp)",
    rodape: "Rodapé",
  };
  // escala sequencial de um tom só (laranja claro -> vermelho escuro)
  const RAMPA = [
    [253, 186, 116],
    [249, 115, 22],
    [220, 38, 38],
    [153, 27, 27],
  ];

  const $ = (id) => document.getElementById(id);
  const num = (n) => Number(n || 0).toLocaleString("pt-BR");
  const esc = (v) =>
    String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  let slug = null;
  let dias = 30;
  let aparelho = "celular";
  let dados = null;
  let doc = null; // documento da página dentro do iframe

  // ---------- painel lateral ----------
  function barras(linhas, vazio) {
    if (!linhas.length) return `<p class="rp-vazio-lista">${vazio}</p>`;
    const max = Math.max(...linhas.map((l) => l.n), 1);
    return `<ul class="rp-barras">${linhas
      .map(
        (l) => `
        <li class="rp-barra-linha mc-linha" title="${esc(l.nome)}: ${esc(l.texto)}">
          <span class="rp-barra-nome">${esc(l.nome)}</span>
          <span class="rp-barra-trilho"><span class="rp-barra-preench" style="width:${Math.max((l.n / max) * 100, 1)}%"></span></span>
          <span class="rp-barra-valor">${esc(l.texto)}</span>
        </li>`,
      )
      .join("")}</ul>`;
  }

  function renderizarLateral() {
    const d = dados;
    const rol = (d.rolagem || []).filter((r) => [20, 40, 60, 80, 100].includes(Number(r.faixa)));
    const porBloco = {};
    (d.toques || []).forEach((t) => (porBloco[t.b] = (porBloco[t.b] || 0) + Number(t.n)));
    const blocos = Object.entries(porBloco)
      .map(([b, n]) => ({ nome: BLOCOS[b] || b, n, texto: num(n) }))
      .sort((a, b) => b.n - a.n);

    $("mc-resumo").textContent =
      `${num(d.sessoes)} ${Number(d.sessoes) === 1 ? "visita medida" : "visitas medidas"} · ` +
      `${num(d.toques_total)} ${Number(d.toques_total) === 1 ? "toque" : "toques"} no ${aparelho} · últimos ${d.dias} dias`;

    const poucos = Number(d.toques_total) < MINIMO_TOQUES;
    $("mc-aviso").innerHTML = !slug
      ? `<div class="rp-aviso"><i data-lucide="info"></i><div><strong>A sua página ainda não está publicada.</strong> Publique na aba <a href="/app/landing-page/">Configurar</a> para começar a medir.</div></div>`
      : poucos
        ? `<div class="rp-aviso"><i data-lucide="info"></i><div><strong>Ainda há poucos dados no ${aparelho}.</strong> Com menos de ${MINIMO_TOQUES} toques o mapa mostra manchas soltas: olhe como tendência, não como regra. Ele fica mais confiável conforme a página recebe visitas.</div></div>`
        : "";

    $("mc-lateral").innerHTML = `
      <section class="card rp-card">
        <p class="rp-card-titulo">Até onde as pessoas rolam</p>
        <p class="rp-card-desc">De quem abriu a página no ${aparelho}, quantos chegaram a cada parte.</p>
        ${
          Number(d.sessoes)
            ? barras(
                rol.map((r) => ({ nome: Number(r.faixa) === 100 ? "Até o fim" : `${r.faixa}% da página`, n: Number(r.pct), texto: `${r.pct}%` })),
                "",
              )
            : `<p class="rp-vazio-lista">Nenhuma visita medida no período.</p>`
        }
      </section>
      <section class="card rp-card">
        <p class="rp-card-titulo">Toques por parte da página</p>
        <p class="rp-card-desc">Onde as pessoas mais tocaram.</p>
        ${barras(blocos, "Nenhum toque no período.")}
      </section>
      <section class="card rp-card mc-legenda-card">
        <p class="rp-card-titulo">Como ler o mapa</p>
        <div class="mc-legenda"><span>menos toques</span><span class="mc-legenda-barra" aria-hidden="true"></span><span>mais toques</span></div>
        <p class="rp-card-desc" style="margin:8px 0 0">As etiquetas na lateral da página mostram quantos % das pessoas chegaram até aquela altura. A barra fixa de Agendar aparece no fim da prévia.</p>
      </section>`;
    if (typeof lucide !== "undefined") lucide.createIcons();
  }

  // ---------- prévia (iframe) ----------
  function cor(a) {
    const t = Math.min(1, Math.max(0, a)) * (RAMPA.length - 1);
    const i = Math.min(RAMPA.length - 2, Math.floor(t));
    const f = t - i;
    return RAMPA[i].map((c, k) => Math.round(c + (RAMPA[i + 1][k] - c) * f));
  }

  function desenharMapa() {
    if (!doc || !dados) return;
    doc.getElementById("mc-camada")?.remove();
    const largura = doc.documentElement.scrollWidth;
    const altura = doc.documentElement.scrollHeight;
    const canvas = doc.createElement("canvas");
    canvas.id = "mc-camada";
    canvas.width = largura;
    canvas.height = altura;
    canvas.style.cssText = `position:absolute;left:0;top:0;width:${largura}px;height:${altura}px;pointer-events:none;z-index:2147483646`;
    doc.body.appendChild(canvas);
    const ctx = canvas.getContext("2d");

    const pontos = (dados.toques || [])
      .map((t) => {
        const el = doc.querySelector(`[data-mapa="${t.b}"]`);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) return null;
        const sx = doc.defaultView.scrollX;
        const sy = doc.defaultView.scrollY;
        return { x: r.left + sx + t.x * r.width, y: r.top + sy + t.y * r.height, n: Number(t.n) };
      })
      .filter(Boolean);
    if (pontos.length) {
      // 1) intensidade em tons de alfa; 2) pinta pela rampa
      const max = Math.max(...pontos.map((p) => p.n));
      const raio = aparelho === "celular" ? 26 : 34;
      ctx.globalCompositeOperation = "source-over";
      pontos.forEach((p) => {
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, raio);
        const peso = 0.4 + 0.6 * (p.n / max);
        g.addColorStop(0, `rgba(0,0,0,${peso})`);
        g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = g;
        ctx.fillRect(p.x - raio, p.y - raio, raio * 2, raio * 2);
      });
      const img = ctx.getImageData(0, 0, largura, altura);
      const px = img.data;
      for (let i = 0; i < px.length; i += 4) {
        const a = px[i + 3] / 255;
        if (a < 0.02) continue;
        const [r, g, b] = cor(a);
        px[i] = r;
        px[i + 1] = g;
        px[i + 2] = b;
        px[i + 3] = Math.round(Math.min(0.85, 0.25 + a * 0.7) * 255);
      }
      ctx.putImageData(img, 0, 0);
    }

    // etiquetas de rolagem: "% chegaram aqui" em 20/40/60/80/100% da página
    if (Number(dados.sessoes)) {
      const etiquetas = (dados.rolagem || []).filter((r) => [20, 40, 60, 80, 100].includes(Number(r.faixa)));
      etiquetas.forEach((r) => {
        const y = Math.min(altura - 14, Math.max(14, (Number(r.faixa) / 100) * altura));
        ctx.globalCompositeOperation = "source-over";
        ctx.strokeStyle = "rgba(15,26,23,0.35)";
        ctx.setLineDash([6, 5]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(largura, y);
        ctx.stroke();
        ctx.setLineDash([]);
        const texto = `${r.pct}% chegaram aqui`;
        ctx.font = "600 12px Inter, system-ui, sans-serif";
        const w = ctx.measureText(texto).width + 16;
        ctx.fillStyle = "rgba(15,26,23,0.88)";
        const x = largura - w - 8;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(x, y - 11, w, 22, 11);
        else ctx.rect(x, y - 11, w, 22);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.fillText(texto, x + 8, y + 4);
      });
    }
  }

  function ajustarMoldura() {
    const iframe = $("mc-iframe");
    const moldura = $("mc-moldura");
    if (!doc) return;
    // altura total da página, sem rolagem interna (quem rola é o painel)
    const altura = doc.documentElement.scrollHeight;
    iframe.style.height = `${altura}px`;
    const disponivel = moldura.parentElement.clientWidth - 48; // padding do card + borda da moldura
    const escala = Math.min(1, disponivel / LARGURA[aparelho]);
    iframe.style.transform = `scale(${escala})`;
    moldura.style.width = `${LARGURA[aparelho] * escala}px`;
    moldura.style.height = `${altura * escala}px`;
  }

  function carregarPrevia() {
    const iframe = $("mc-iframe");
    doc = null;
    $("mc-moldura").classList.toggle("computador", aparelho === "computador");
    $("mc-carregando").hidden = false;
    if (!slug) {
      $("mc-carregando").textContent = "Publique a sua página para ver a prévia.";
      return;
    }
    $("mc-carregando").textContent = "Abrindo a sua página...";
    iframe.style.width = `${LARGURA[aparelho]}px`;
    iframe.style.height = "800px";
    iframe.onload = () => {
      let tentativas = 0;
      const esperar = () => {
        const d = iframe.contentDocument;
        const pronta = d && d.getElementById("lp-conteudo") && !d.getElementById("lp-conteudo").classList.contains("hidden");
        if (!pronta && tentativas++ < 50) return setTimeout(esperar, 100);
        doc = d;
        if (!doc) return;
        // a prévia é só para olhar: sem cliques e com a barra fixa no fim
        const estilo = doc.createElement("style");
        estilo.textContent = "html,body{overflow:hidden!important} body *{pointer-events:none!important} .lp-cta{position:absolute!important}";
        doc.head.appendChild(estilo);
        setTimeout(() => {
          ajustarMoldura();
          desenharMapa();
          $("mc-carregando").hidden = true;
        }, 250);
      };
      esperar();
    };
    iframe.src = `/b/?s=${encodeURIComponent(slug)}&mapa=1`;
  }

  // ---------- dados ----------
  async function carregarDados() {
    $("mc-resumo").textContent = "Carregando...";
    const { data, error } = await supabaseClient.rpc("relatorio_mapa", { p_dias: dias, p_aparelho: aparelho });
    if (error) {
      console.error(error);
      $("mc-aviso").innerHTML = `<div class="rp-aviso"><i data-lucide="circle-alert"></i><div><strong>Não foi possível carregar o mapa.</strong> ${
        error.message?.includes("dono") ? "Só o dono da barbearia pode ver estes dados." : "Tente de novo em instantes."
      }</div></div>`;
      $("mc-resumo").textContent = "";
      if (typeof lucide !== "undefined") lucide.createIcons();
      return;
    }
    dados = data;
    renderizarLateral();
    desenharMapa();
  }

  function marcarBotoes() {
    document.querySelectorAll("[data-aparelho]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.aparelho === aparelho)));
    document.querySelectorAll("[data-dias]").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.dias) === dias)));
  }

  async function iniciar() {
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
    document.querySelector(".mc-controles").addEventListener("click", (e) => {
      const ap = e.target.closest("[data-aparelho]");
      const di = e.target.closest("[data-dias]");
      if (ap && ap.dataset.aparelho !== aparelho) {
        aparelho = ap.dataset.aparelho;
        marcarBotoes();
        carregarPrevia();
        carregarDados();
      } else if (di && Number(di.dataset.dias) !== dias) {
        dias = Number(di.dataset.dias);
        marcarBotoes();
        carregarDados();
      }
    });
    let espera = null;
    window.addEventListener("resize", () => {
      clearTimeout(espera);
      espera = setTimeout(() => {
        ajustarMoldura();
        desenharMapa();
      }, 200);
    });
    marcarBotoes();
    carregarPrevia();
    await carregarDados();
  }

  return { iniciar };
})();
