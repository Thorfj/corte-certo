/* ============================================================
   BARBOZAP — PASSO-A-PASSO.JS
   Onboarding fictício das funções que ainda estão chegando.
   O dono percorre a configuração com dados de exemplo, mexe nos
   campos e vê a prévia mudando, mas nada é salvo.
   Uso: PassoAPasso.iniciar("wifi", document.getElementById("pp"))
   ============================================================ */
const PassoAPasso = (() => {
  const BARBEARIA = "Sua Barbearia";
  const CLIENTE = "João";

  function esc(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function trocar(txt, extra) {
    const vars = Object.assign({ nome: CLIENTE, barbearia: BARBEARIA }, extra || {});
    return esc(txt).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? esc(vars[k]) : m));
  }
  const ic = (n) => `<i data-lucide="${n}"></i>`;

  const CORES = {
    "Verde escuro": "linear-gradient(150deg, #1d2a25 0%, #0f1a17 100%)",
    "Preto": "linear-gradient(150deg, #2a2a2a 0%, #0b0b0b 100%)",
    "Azul marinho": "linear-gradient(150deg, #1f3354 0%, #0d1a30 100%)",
    "Vinho": "linear-gradient(150deg, #5a1f2b 0%, #2e0c14 100%)",
  };

  // QR code ilustrativo (desenho fixo, não é um código real)
  const QR = "1111101100100110111011010111010101011101100000111101111101010101111100101001010101011101011100110001101010111011101";
  function qr(extraClasse) {
    let s = "";
    for (let i = 0; i < 49; i++) s += QR[i] === "1" ? "<span></span>" : '<span class="v"></span>';
    return `<div class="eb-wallet-qr ${extraClasse || ""}" aria-hidden="true">${s}</div>`;
  }

  function celular(conteudo, rotulo) {
    return `<div class="pp-celular-bloco"><div class="eb-celular"><div class="eb-celular-tela">${conteudo}</div></div>${rotulo ? `<p class="eb-celular-rotulo">${rotulo}</p>` : ""}</div>`;
  }
  function zap(texto, botao) {
    return `<div class="pp-zap" aria-label="Exemplo de mensagem no WhatsApp">
      <div class="pp-zap-topo"><span class="eb-wallet-logo">${ic("scissors")}</span><div><strong>${BARBEARIA}</strong><small>WhatsApp</small></div></div>
      <div class="pp-zap-corpo"><div class="pp-zap-balao">${texto}${botao ? `<span class="pp-zap-botao">${botao}</span>` : ""}<small>10:42</small></div></div>
    </div>`;
  }

  /* ---------------- Conteúdo de cada função ---------------- */
  const FUNCOES = {
    assinaturas: {
      nome: "Assinaturas",
      aviso: "https://wa.me/554137952535?text=Oi!%20Vi%20o%20passo%20a%20passo%20das%20Assinaturas%20do%20Barbozap.%20Me%20avisa%20quando%20liberar%3F",
      estado: {
        titular: "João Silva", documento: "12.345.678/0001-90", pix: "contato@suabarbearia.com.br",
        plano: "Clube do corte", preco: "149,00", cortes: "4 cortes no mês", barba: true, dias: "Segunda a sexta",
        nomeCartao: BARBEARIA, cor: "Verde escuro",
        mensagem: "Oi {nome}! Agora a {barbearia} tem o {plano}: {cortes} por R$ {preco} ao mês, cobrado no cartão. Para assinar é só tocar no link.",
        naPagina: true,
      },
      passos: [
        {
          titulo: "Conta de recebimento",
          texto: "Primeiro você informa para onde vai o dinheiro das mensalidades. A cobrança cai no cartão do cliente e o valor vai direto para a sua conta.",
          campos: [
            { k: "titular", rotulo: "Nome do titular", tipo: "texto" },
            { k: "documento", rotulo: "CPF ou CNPJ", tipo: "texto" },
            { k: "pix", rotulo: "Chave Pix para receber", tipo: "texto" },
          ],
          dica: "Essa verificação é feita uma vez só, no começo.",
          previa: (e) => `<div class="pp-info">
            <span class="pp-info-icone">${ic("landmark")}</span>
            <strong>Recebimentos ativos</strong>
            <dl>
              <dt>Titular</dt><dd>${esc(e.titular)}</dd>
              <dt>Documento</dt><dd>${esc(e.documento)}</dd>
              <dt>Pix</dt><dd>${esc(e.pix)}</dd>
            </dl>
            <span class="pp-ok">${ic("check")} Conta verificada</span>
          </div>`,
        },
        {
          titulo: "Monte o plano",
          texto: "Escolha o nome, o preço e o que entra no plano. Você pode criar mais de um plano depois.",
          campos: [
            { k: "plano", rotulo: "Nome do plano", tipo: "texto" },
            { k: "preco", rotulo: "Preço por mês (R$)", tipo: "texto" },
            { k: "cortes", rotulo: "Cortes incluídos", tipo: "select", opcoes: ["2 cortes no mês", "4 cortes no mês", "Cortes sem limite no mês"] },
            { k: "barba", rotulo: "Barba incluída", tipo: "chave" },
            { k: "dias", rotulo: "Dias em que vale", tipo: "select", opcoes: ["Todos os dias", "Segunda a sexta", "Segunda a quinta"] },
          ],
          dica: "Planos que valem só em dias mais calmos ajudam a encher a agenda no começo da semana.",
          previa: (e) => `<div class="card eb-plano destaque pp-plano">
            <span class="eb-plano-nome">${esc(e.plano)}</span>
            <span class="eb-plano-preco">R$ ${esc(e.preco)} <small>/mês</small></span>
            <ul>
              <li>${ic("check")} ${esc(e.cortes)}</li>
              ${e.barba ? `<li>${ic("check")} Barba em todos os cortes</li>` : ""}
              <li>${ic("check")} Vale ${esc(e.dias.toLowerCase())}</li>
              <li>${ic("check")} Carteirinha digital no celular</li>
            </ul>
          </div>`,
        },
        {
          titulo: "Carteirinha do assinante",
          texto: "Cada assinante recebe uma carteirinha na Wallet do celular. Ela mostra o plano, os cortes que restam e a data de renovação.",
          campos: [
            { k: "nomeCartao", rotulo: "Nome na carteirinha", tipo: "texto" },
            { k: "cor", rotulo: "Cor", tipo: "select", opcoes: Object.keys(CORES) },
          ],
          dica: "A carteirinha se atualiza sozinha a cada corte. O cliente não precisa abrir nenhum aplicativo.",
          previa: (e) => `<div class="eb-wallet" style="background:${CORES[e.cor]}">
            <div class="eb-wallet-topo">
              <div class="eb-wallet-marca"><span class="eb-wallet-logo">${ic("scissors")}</span>${esc(e.nomeCartao)}</div>
              <span class="eb-wallet-status">Ativo</span>
            </div>
            <div class="eb-wallet-linha">
              <div><div class="eb-wallet-rotulo">Assinante</div><div class="eb-wallet-valor">João Silva</div></div>
              <div style="text-align:right"><div class="eb-wallet-rotulo">Plano</div><div class="eb-wallet-valor">${esc(e.plano)}</div></div>
            </div>
            <div class="eb-wallet-linha">
              <div><div class="eb-wallet-rotulo">Cortes restantes</div><div class="eb-wallet-valor grande">${e.cortes.startsWith("Cortes sem") ? "Sem limite" : esc(e.cortes.split(" ")[0]) + " de " + esc(e.cortes.split(" ")[0])}</div></div>
              <div style="text-align:right"><div class="eb-wallet-rotulo">Renova em</div><div class="eb-wallet-valor">10/01</div></div>
            </div>
            ${qr()}
          </div>`,
        },
        {
          titulo: "Divulgue o plano",
          texto: "O plano ganha um link próprio. Você manda para os clientes no WhatsApp e ele também pode aparecer na sua página.",
          campos: [
            { k: "mensagem", rotulo: "Mensagem de divulgação", tipo: "area", dica: "Use {nome}, {plano}, {cortes} e {preco}." },
            { k: "naPagina", rotulo: "Mostrar o plano na minha landing page", tipo: "chave" },
          ],
          dica: "O cliente assina sozinho pelo link, com o cartão de crédito. Você não precisa cobrar ninguém.",
          previa: (e) => `<div class="pp-previa-par">
            ${zap(trocar(e.mensagem, { plano: e.plano, cortes: e.cortes.toLowerCase(), preco: e.preco }), `${ic("link")} Assinar o ${esc(e.plano)}`)}
            ${celular(`<span class="eb-wallet-logo">${ic("crown")}</span>
              <div class="eb-celular-nome">${esc(e.plano)}</div>
              <div class="eb-celular-sub">R$ ${esc(e.preco)} por mês</div>
              <div class="eb-celular-campo">Cartão<span>•••• 4242</span></div>
              <div class="eb-celular-botao principal">${ic("credit-card")} Assinar</div>`, "Página de assinatura")}
          </div>`,
        },
      ],
      pratica: [
        { icone: "credit-card", quando: "Dia 1", titulo: "O cliente assina", texto: "Ele toca no link, coloca o cartão e paga a primeira mensalidade. A carteirinha vai para a Wallet do celular na hora." },
        { icone: "calendar-check", quando: "Quando quer cortar", titulo: "Agenda como sempre", texto: "Pelo WhatsApp ou pela sua página. O Barbozap reconhece que ele é assinante e o corte não é cobrado na hora." },
        { icone: "scissors", quando: "Depois do corte", titulo: "O saldo atualiza sozinho", texto: "Quando você conclui o atendimento, o corte é descontado e a carteirinha passa a mostrar \"3 de 4\"." },
        { icone: "repeat", quando: "Todo mês", titulo: "Cobrança automática", texto: "A mensalidade é cobrada no cartão no mesmo dia e os cortes do mês renovam." },
        { icone: "alert-triangle", quando: "Se o cartão falhar", titulo: "Aviso no WhatsApp", texto: "O cliente recebe um link para trocar o cartão e a carteirinha fica como \"Pendente\". Você vê tudo no painel." },
        { icone: "bar-chart-3", quando: "No painel", titulo: "Você acompanha", texto: "Quantos assinantes você tem, quanto entra por mês e quem está com o pagamento pendente." },
      ],
    },

    fidelidade: {
      nome: "Cartão fidelidade",
      aviso: "https://wa.me/554137952535?text=Oi!%20Vi%20o%20passo%20a%20passo%20do%20Cart%C3%A3o%20fidelidade%20do%20Barbozap.%20Me%20avisa%20quando%20liberar%3F",
      estado: {
        selos: "10", conta: "Cada corte concluído", premio: "1 corte grátis", validade: "Sem validade",
        nomeCartao: BARBEARIA, cor: "Verde escuro",
        perto: true, msgPerto: "Passando por aqui? Faltam {faltam} selos para o seu {premio}.",
        entrega: "Mensagem no WhatsApp depois do 1º corte",
        msgEntrega: "Oi {nome}! Obrigado pela visita. Seu cartão fidelidade da {barbearia} já tem o primeiro selo. Toque abaixo para guardar no celular.",
      },
      passos: [
        {
          titulo: "Regra do cartão",
          texto: "Defina quantos selos completam o cartão, o que vale um selo e qual é o prêmio.",
          campos: [
            { k: "selos", rotulo: "Selos para completar", tipo: "select", opcoes: ["5", "8", "10", "12"] },
            { k: "conta", rotulo: "O que vale um selo", tipo: "select", opcoes: ["Cada corte concluído", "Cada atendimento concluído", "Só cortes de cabelo"] },
            { k: "premio", rotulo: "Prêmio", tipo: "texto" },
            { k: "validade", rotulo: "Validade dos selos", tipo: "select", opcoes: ["Sem validade", "6 meses", "12 meses"] },
          ],
          dica: "Os selos entram sozinhos quando você conclui o atendimento na agenda. Ninguém precisa carimbar nada.",
          previa: (e) => cartaoFidelidade(e, 3),
        },
        {
          titulo: "Visual do cartão",
          texto: "Coloque o nome da barbearia e escolha a cor. É assim que o cartão aparece na Wallet do cliente.",
          campos: [
            { k: "nomeCartao", rotulo: "Nome no cartão", tipo: "texto" },
            { k: "cor", rotulo: "Cor", tipo: "select", opcoes: Object.keys(CORES) },
          ],
          previa: (e) => cartaoFidelidade(e, 3),
        },
        {
          titulo: "Lembrete ao passar perto",
          texto: "Quando o cliente passa perto da barbearia, o celular mostra um aviso na tela de bloqueio.",
          campos: [
            { k: "perto", rotulo: "Avisar quando o cliente passar perto", tipo: "chave" },
            { k: "msgPerto", rotulo: "Texto do aviso", tipo: "area", dica: "Use {faltam} e {premio}.", se: "perto" },
          ],
          dica: "Quem decide a hora de mostrar o aviso é o próprio celular, pelo endereço da barbearia. O cliente não instala nenhum aplicativo.",
          previa: (e) => `<div class="pp-bloqueio" aria-label="Exemplo da tela de bloqueio do cliente">
            <div class="pp-bloqueio-hora">14:32</div>
            <div class="pp-bloqueio-data">Sábado, 20 de dezembro</div>
            ${e.perto
              ? `<div class="eb-notificacao"><span class="eb-notificacao-icone">${ic("map-pin")}</span><div><strong>${esc(e.nomeCartao)}</strong>${trocar(e.msgPerto, { faltam: Number(e.selos) - 3, premio: e.premio })}</div></div>`
              : `<p class="pp-bloqueio-vazio">Sem aviso: o lembrete está desligado.</p>`}
          </div>`,
        },
        {
          titulo: "Como o cliente recebe",
          texto: "Escolha como o cartão chega no celular do cliente. Ele toca uma vez e o cartão fica guardado na Wallet.",
          campos: [
            { k: "entrega", rotulo: "Forma de entrega", tipo: "select", opcoes: ["Mensagem no WhatsApp depois do 1º corte", "QR code no balcão", "Os dois"] },
            { k: "msgEntrega", rotulo: "Mensagem no WhatsApp", tipo: "area", dica: "Use {nome} e {barbearia}." },
          ],
          previa: (e) => e.entrega === "QR code no balcão"
            ? `<div class="eb-placa-cena"><div class="eb-placa"><div class="eb-placa-face"><span class="eb-wallet-logo">${ic("stamp")}</span><div class="eb-placa-titulo">Cartão fidelidade<br>Aponte a câmera</div>${qr()}<div class="eb-placa-rodape">${esc(e.nomeCartao)}</div></div><div class="eb-placa-base"></div></div></div>`
            : zap(trocar(e.msgEntrega), `${ic("wallet")} Adicionar à Wallet`),
        },
      ],
      pratica: [
        { icone: "scissors", quando: "Primeiro corte", titulo: "O cartão chega", texto: "Você conclui o atendimento e o cliente recebe o cartão no WhatsApp, já com o primeiro selo. Ele toca e guarda na Wallet." },
        { icone: "stamp", quando: "A cada corte", titulo: "O selo entra sozinho", texto: "Concluiu o atendimento na agenda, o selo aparece no cartão do celular. Sem papel e sem carimbo." },
        { icone: "map-pin", quando: "Passou perto", titulo: "Lembrete na tela", texto: "O celular avisa quantos selos faltam. Um empurrãozinho para marcar o próximo corte." },
        { icone: "gift", quando: "Cartão completo", titulo: "Prêmio liberado", texto: "No último selo o cliente vê que ganhou o prêmio. No próximo atendimento você marca o resgate e o cartão recomeça." },
        { icone: "users", quando: "No painel", titulo: "Você acompanha", texto: "Quem está perto de completar o cartão e quantos prêmios foram resgatados no mês." },
      ],
    },

    placa: {
      nome: "Placa",
      aviso: "https://wa.me/554137952535?text=Oi!%20Vi%20o%20passo%20a%20passo%20da%20Placa%20do%20Barbozap.%20Me%20avisa%20quando%20liberar%3F",
      estado: {
        google: true, gLink: "g.page/r/suabarbearia/review",
        insta: true, iLink: "@suabarbearia",
        titulo: "Gostou do corte?", sub: "Obrigado pela visita!",
        receptor: "João Silva", endereco: "Rua das Flores, 123 - Centro", cidade: "Curitiba/PR", cep: "80000-000",
        teste: [],
      },
      passos: [
        {
          titulo: "Para onde a placa leva",
          texto: "Escolha os botões que aparecem quando o cliente encosta o celular ou aponta a câmera para a placa.",
          campos: [
            { k: "google", rotulo: "Avaliar no Google", tipo: "chave" },
            { k: "gLink", rotulo: "Link de avaliação do Google", tipo: "texto", se: "google", dica: "Fica no seu Perfil da Empresa no Google, em \"Pedir avaliações\"." },
            { k: "insta", rotulo: "Seguir no Instagram", tipo: "chave" },
            { k: "iLink", rotulo: "Seu Instagram", tipo: "texto", se: "insta" },
          ],
          previa: (e) => paginaPlaca(e),
        },
        {
          titulo: "Textos da página",
          texto: "É a primeira coisa que o cliente lê. Curto e direto funciona melhor.",
          campos: [
            { k: "titulo", rotulo: "Frase da placa", tipo: "texto" },
            { k: "sub", rotulo: "Frase da página", tipo: "texto" },
          ],
          previa: (e) => `<div class="eb-placa-cena">
            <div class="eb-placa"><div class="eb-placa-face"><span class="eb-wallet-logo">${ic("scissors")}</span><div class="eb-placa-titulo">${esc(e.titulo)}<br>Aproxime ou aponte a câmera</div>${qr()}<div class="eb-placa-rodape">${ic("nfc")} NFC · ${BARBEARIA}</div></div><div class="eb-placa-base"></div></div>
            ${paginaPlaca(e, true)}
          </div>`,
        },
        {
          titulo: "Endereço de entrega",
          texto: "A gente imprime o QR code, grava o NFC, monta a placa e manda para a sua barbearia.",
          campos: [
            { k: "receptor", rotulo: "Quem vai receber", tipo: "texto" },
            { k: "endereco", rotulo: "Endereço", tipo: "texto" },
            { k: "cidade", rotulo: "Cidade", tipo: "texto" },
            { k: "cep", rotulo: "CEP", tipo: "texto" },
          ],
          dica: "Você acompanha o pedido por aqui: em produção, enviado (com o código de rastreio) e entregue.",
          previa: (e) => `<div class="pp-info">
            <span class="pp-info-icone">${ic("package")}</span>
            <strong>Pedido da placa</strong>
            <dl>
              <dt>Para</dt><dd>${esc(e.receptor)}</dd>
              <dt>Endereço</dt><dd>${esc(e.endereco)}<br>${esc(e.cidade)} · ${esc(e.cep)}</dd>
            </dl>
            <ol class="pp-status">
              <li class="feito">${ic("check")} Pedido recebido</li>
              <li class="atual">${ic("printer")} Em produção</li>
              <li>${ic("truck")} Enviado</li>
              <li>${ic("home")} Entregue</li>
            </ol>
          </div>`,
        },
        {
          titulo: "Instale e teste",
          texto: "A placa chegou. Coloque no lugar certo e faça um teste rápido antes do primeiro cliente.",
          campos: [
            { k: "teste", rotulo: "Lista de conferência", tipo: "lista", opcoes: [
              "Coloquei a placa no balcão, perto de onde o cliente paga",
              "Apontei a câmera para o QR code e a página abriu",
              "Encostei o celular na placa (NFC) e a página abriu",
              "Combinei com a equipe de lembrar o cliente da placa",
            ] },
          ],
          dica: "O NFC fica na parte de cima do celular, perto da câmera, no iPhone. No Android costuma ficar no meio das costas.",
          previa: (e) => {
            const n = e.teste.length;
            return `<div class="pp-info">
              <span class="pp-info-icone">${ic(n === 4 ? "badge-check" : "list-checks")}</span>
              <strong>${n === 4 ? "Tudo pronto!" : `${n} de 4 conferidos`}</strong>
              <div class="pp-progresso" role="progressbar" aria-valuemin="0" aria-valuemax="4" aria-valuenow="${n}"><span style="width:${n * 25}%"></span></div>
              <p>${n === 4 ? "A placa está funcionando. Os acessos começam a aparecer no Relatório." : "Marque os itens à esquerda conforme for testando."}</p>
            </div>`;
          },
        },
      ],
      pratica: [
        { icone: "scissors", quando: "Fim do corte", titulo: "O cliente está satisfeito", texto: "Na hora de pagar, ele vê a placa no balcão. Você ou a equipe podem lembrar: \"se gostou, avalia a gente\"." },
        { icone: "nfc", quando: "Na hora", titulo: "Encosta ou aponta", texto: "Ele encosta o celular na placa ou aponta a câmera. A página da barbearia abre sem instalar nada." },
        { icone: "star", quando: "Um toque", titulo: "Avalia no Google", texto: "O botão abre direto a tela de avaliação da barbearia. Também dá para seguir o Instagram." },
        { icone: "bar-chart-3", quando: "No painel", titulo: "Você acompanha", texto: "No Relatório você vê quantas pessoas usaram a placa e quantas foram avaliar. No Mapa de calor, onde elas tocam." },
      ],
    },

    wifi: {
      nome: "Wi-Fi",
      aviso: "https://wa.me/554137952535?text=Oi!%20Vi%20o%20passo%20a%20passo%20do%20Wi-Fi%20com%20cadastro%20do%20Barbozap.%20Me%20avisa%20quando%20liberar%3F",
      estado: {
        rede: "Barbearia_WiFi", senha: "corte2026",
        aniversario: false, aceite: "Aceito receber mensagens da {barbearia} no WhatsApp", lembrar: true,
        boas: true, msg: "Oi {nome}! Que bom ter você na {barbearia}. A senha do Wi-Fi é {senha}. Quando quiser agendar o próximo corte, é só chamar aqui.",
        etiqueta: "Placa de balcão com QR e NFC", local: "Na parede da área de espera",
      },
      passos: [
        {
          titulo: "Dados da rede",
          texto: "Informe o nome da rede e a senha do Wi-Fi dos clientes. É isso que aparece depois do cadastro.",
          campos: [
            { k: "rede", rotulo: "Nome da rede (Wi-Fi)", tipo: "texto" },
            { k: "senha", rotulo: "Senha do Wi-Fi", tipo: "texto" },
          ],
          dica: "Funciona com o roteador que você já tem. Se trocar a senha, é só atualizar aqui.",
          previa: (e) => celular(`<span class="eb-wallet-logo">${ic("check")}</span>
            <div class="eb-celular-nome">Pronto, ${CLIENTE}!</div>
            <div class="eb-celular-sub">Conecte na rede abaixo</div>
            <div class="eb-celular-senha">Rede<strong>${esc(e.rede)}</strong></div>
            <div class="eb-celular-senha">Senha<strong>${esc(e.senha)}</strong></div>
            <div class="eb-celular-botao principal" style="margin-top:8px">${ic("copy")} Copiar senha</div>`, "Tela depois do cadastro"),
        },
        {
          titulo: "Cadastro do cliente",
          texto: "Antes de ver a senha, o cliente informa nome e WhatsApp. Você decide o que mais pedir.",
          campos: [
            { k: "aniversario", rotulo: "Pedir data de aniversário", tipo: "chave" },
            { k: "aceite", rotulo: "Texto do aceite", tipo: "texto", dica: "É o consentimento para mandar mensagens (LGPD)." },
            { k: "lembrar", rotulo: "Quem já se cadastrou vê a senha direto", tipo: "chave" },
          ],
          previa: (e) => celular(`<span class="eb-wallet-logo">${ic("wifi")}</span>
            <div class="eb-celular-nome">Wi-Fi grátis</div>
            <div class="eb-celular-sub">${BARBEARIA}</div>
            <div class="eb-celular-campo">Seu nome<span>João Silva</span></div>
            <div class="eb-celular-campo">WhatsApp<span>(41) 99999-0000</span></div>
            ${e.aniversario ? `<div class="eb-celular-campo">Aniversário<span>15/08</span></div>` : ""}
            <div class="eb-celular-aceite"><i></i> ${trocar(e.aceite)}</div>
            <div class="eb-celular-botao principal">${ic("wifi")} Liberar Wi-Fi</div>`, "Tela de cadastro"),
        },
        {
          titulo: "Boas-vindas no WhatsApp",
          texto: "Quem aceitou receber mensagens ganha um oi no WhatsApp logo depois do cadastro.",
          campos: [
            { k: "boas", rotulo: "Mandar boas-vindas no WhatsApp", tipo: "chave" },
            { k: "msg", rotulo: "Mensagem", tipo: "area", dica: "Use {nome}, {barbearia} e {senha}.", se: "boas" },
          ],
          previa: (e) => e.boas
            ? zap(trocar(e.msg, { senha: e.senha }))
            : `<div class="pp-info"><span class="pp-info-icone">${ic("message-circle-off")}</span><strong>Sem mensagem</strong><p>O cliente entra nos Contatos, mas não recebe a boas-vindas.</p></div>`,
        },
        {
          titulo: "Placa e onde colocar",
          texto: "O acesso ao cadastro fica numa placa ou adesivo com QR code e NFC. Você pode pedir pronto ou só imprimir o QR code.",
          campos: [
            { k: "etiqueta", rotulo: "O que você quer usar", tipo: "select", opcoes: ["Placa de balcão com QR e NFC", "Adesivo com QR e NFC", "Só o QR code (eu imprimo)"], dica: "A placa e o adesivo a gente envia prontos." },
            { k: "local", rotulo: "Onde vai ficar", tipo: "select", opcoes: ["Na parede da área de espera", "No balcão", "No espelho de cada cadeira"] },
          ],
          dica: "O melhor lugar é onde o cliente espera. É ali que ele pega o celular.",
          previa: (e) => e.etiqueta.startsWith("Placa") ? `<div class="pp-previa-par"><div class="eb-placa-cena"><div class="eb-placa"><div class="eb-placa-face"><span class="eb-wallet-logo">${ic("wifi")}</span><div class="eb-placa-titulo">Wi-Fi grátis<br>Aproxime ou aponte a câmera</div>${qr()}<div class="eb-placa-rodape">${ic("nfc")} NFC · ${BARBEARIA}</div></div><div class="eb-placa-base"></div></div></div>
            <div class="pp-info"><span class="pp-info-icone">${ic("package")}</span><strong>Placa pronta</strong><p>A gente imprime o QR code, grava o NFC, monta a placa e envia para a barbearia.</p><p class="pp-etiqueta-local-claro">${ic("map-pin")} ${esc(e.local)}</p><button type="button" class="btn btn-secondary pp-pedir" disabled title="Em breve">${ic("lock")} Pedir a placa</button></div></div>`
            : `<div class="eb-wallet pp-etiqueta" aria-label="Exemplo da etiqueta do Wi-Fi">
            <span class="eb-wallet-logo">${ic("wifi")}</span>
            <div class="eb-placa-titulo">Wi-Fi grátis</div>
            <div class="pp-etiqueta-sub">${e.etiqueta.startsWith("Só") ? "Aponte a câmera" : "Aproxime ou aponte a câmera"}</div>
            ${qr()}
            ${e.etiqueta.startsWith("Só") ? "" : `<div class="eb-placa-rodape">${ic("nfc")} NFC</div>`}
            <p class="pp-etiqueta-local">${ic("map-pin")} ${esc(e.local)}</p>
          </div>`,
        },
      ],
      pratica: [
        { icone: "armchair", quando: "Na espera", titulo: "O cliente pega o celular", texto: "Enquanto espera, vê a placa \"Wi-Fi grátis\" e aponta a câmera ou encosta o celular." },
        { icone: "user-plus", quando: "Em 10 segundos", titulo: "Faz o cadastro", texto: "Informa nome e WhatsApp e marca o aceite. Quem já é cliente é reconhecido pelo número, sem duplicar." },
        { icone: "wifi", quando: "Na hora", titulo: "Recebe a senha", texto: "A rede e a senha aparecem com o botão \"Copiar\". É só colar nos ajustes de Wi-Fi." },
        { icone: "message-circle", quando: "Logo depois", titulo: "Boas-vindas no WhatsApp", texto: "Se aceitou, recebe a sua mensagem. A conversa já fica aberta para agendar o próximo corte." },
        { icone: "contact", quando: "No painel", titulo: "Mais um nos Contatos", texto: "O cliente entra nos Contatos e passa a receber os lembretes e o pedido de avaliação, como os outros." },
      ],
    },
  };

  function cartaoFidelidade(e, cheios) {
    const total = Number(e.selos) || 10;
    let selos = "";
    for (let i = 1; i <= total; i++) {
      if (i === total) selos += `<span class="premio">${ic("gift")}</span>`;
      else if (i <= cheios) selos += `<span class="cheio">${ic("check")}</span>`;
      else selos += "<span></span>";
    }
    return `<div class="eb-wallet" style="background:${CORES[e.cor]}">
      <div class="eb-wallet-topo">
        <div class="eb-wallet-marca"><span class="eb-wallet-logo">${ic("scissors")}</span>${esc(e.nomeCartao)}</div>
        <span class="eb-wallet-rotulo">Fidelidade</span>
      </div>
      <div class="eb-wallet-linha">
        <div><div class="eb-wallet-rotulo">Cliente</div><div class="eb-wallet-valor">João Silva</div></div>
        <div style="text-align:right"><div class="eb-wallet-rotulo">Selos</div><div class="eb-wallet-valor grande">${cheios} de ${total}</div></div>
      </div>
      <div class="eb-selos" aria-hidden="true">${selos}</div>
      <div class="eb-wallet-linha">
        <div><div class="eb-wallet-rotulo">Prêmio</div><div class="eb-wallet-valor">${esc(e.premio)}</div></div>
        <div style="text-align:right"><div class="eb-wallet-rotulo">Validade</div><div class="eb-wallet-valor">${esc(e.validade)}</div></div>
      </div>
    </div>`;
  }

  function paginaPlaca(e, semRotulo) {
    const botoes = [];
    if (e.google) botoes.push(`<div class="eb-celular-botao principal">${ic("star")} Avaliar no Google</div>`);
    if (e.insta) botoes.push(`<div class="eb-celular-botao">${ic("camera")} Seguir ${esc(e.iLink)}</div>`);
    if (!botoes.length) botoes.push(`<p class="pp-celular-vazio">Ligue pelo menos um botão.</p>`);
    return celular(`<span class="eb-wallet-logo">${ic("scissors")}</span>
      <div class="eb-celular-nome">${BARBEARIA}</div>
      <div class="eb-celular-sub">${esc(e.sub)}</div>
      ${botoes.join("")}`, semRotulo ? "" : "O que abre no celular do cliente");
  }

  /* ---------------- Tela ---------------- */
  function campoHTML(c, e) {
    const id = "pp-" + c.k;
    const oculto = c.se && !e[c.se] ? " hidden" : "";
    const dica = c.dica ? `<span class="field-hint">${esc(c.dica)}</span>` : "";
    if (c.tipo === "chave") {
      return `<label class="pp-chave"${oculto}><input type="checkbox" data-k="${c.k}" ${e[c.k] ? "checked" : ""}><span class="pp-chave-trilho" aria-hidden="true"></span>${esc(c.rotulo)}</label>`;
    }
    if (c.tipo === "lista") {
      return `<fieldset class="pp-lista"${oculto}><legend>${esc(c.rotulo)}</legend>${c.opcoes.map((o, i) =>
        `<label><input type="checkbox" data-k="${c.k}" data-i="${i}" ${e[c.k].includes(i) ? "checked" : ""}> ${esc(o)}</label>`).join("")}</fieldset>`;
    }
    let ctrl;
    if (c.tipo === "select") {
      ctrl = `<select id="${id}" data-k="${c.k}">${c.opcoes.map((o) => `<option${o === e[c.k] ? " selected" : ""}>${esc(o)}</option>`).join("")}</select>`;
    } else if (c.tipo === "area") {
      ctrl = `<textarea id="${id}" data-k="${c.k}" rows="4">${esc(e[c.k])}</textarea>`;
    } else {
      ctrl = `<input type="text" id="${id}" data-k="${c.k}" value="${esc(e[c.k])}">`;
    }
    return `<div class="field" data-campo="${c.k}"${oculto}><label for="${id}">${esc(c.rotulo)}</label>${ctrl}${dica}</div>`;
  }

  function iniciar(chave, raiz) {
    const f = FUNCOES[chave];
    if (!f || !raiz) return;
    const inicial = JSON.parse(JSON.stringify(f.estado));
    let e = JSON.parse(JSON.stringify(inicial));
    let atual = 0;
    const total = f.passos.length + 1; // + "Na prática"

    raiz.innerHTML = `
      <p class="pp-aviso">${ic("info")} Simulação com dados de exemplo: você pode mexer à vontade, nada é salvo.</p>
      <div class="card pp-corpo">
        <ol class="pp-etapas" aria-label="Etapas">
          ${f.passos.map((p, i) => `<li><button type="button" data-ir="${i}"><span class="pp-num">${i + 1}</span><span class="pp-etapa-nome">${esc(p.titulo)}</span></button></li>`).join("")}
          <li><button type="button" data-ir="${f.passos.length}"><span class="pp-num">${ic("play")}</span><span class="pp-etapa-nome">Na prática</span></button></li>
        </ol>
        <div class="pp-painel" aria-live="polite"></div>
      </div>`;
    const painel = raiz.querySelector(".pp-painel");
    const icones = () => { if (window.lucide) lucide.createIcons(); };

    function desenharPrevia() {
      const alvo = painel.querySelector(".pp-previa");
      if (alvo) { alvo.innerHTML = f.passos[atual].previa(e); icones(); }
    }

    function desenhar(foco) {
      raiz.querySelectorAll("[data-ir]").forEach((b, i) => {
        b.classList.toggle("ativa", i === atual);
        b.classList.toggle("feita", i < atual);
        if (i === atual) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current");
      });
      const cab = `<div class="pp-cab"><span class="pp-contador">${atual < f.passos.length ? `Passo ${atual + 1} de ${f.passos.length}` : "Depois de configurar"}</span>`;
      if (atual < f.passos.length) {
        const p = f.passos[atual];
        painel.innerHTML = `${cab}<h2>${esc(p.titulo)}</h2><p>${esc(p.texto)}</p></div>
          <div class="pp-conteudo">
            <form class="pp-form" onsubmit="return false">${p.campos.map((c) => campoHTML(c, e)).join("")}</form>
            <div class="pp-previa"></div>
          </div>
          ${p.dica ? `<p class="pp-dica">${ic("lightbulb")} ${esc(p.dica)}</p>` : ""}
          <div class="pp-nav">
            <button type="button" class="btn btn-secondary" data-nav="-1" ${atual === 0 ? "disabled" : ""}>${ic("arrow-left")} Voltar</button>
            <button type="button" class="btn btn-primary" data-nav="1">${atual === f.passos.length - 1 ? "Concluir configuração" : "Próximo"} ${ic("arrow-right")}</button>
          </div>`;
        desenharPrevia();
      } else {
        painel.innerHTML = `${cab}<h2>Pronto! É assim que roda no dia a dia</h2><p>Com tudo configurado, funciona sozinho. Veja o caminho do cliente:</p></div>
          <ol class="pp-linha">${f.pratica.map((m) => `<li>
            <span class="pp-linha-icone">${ic(m.icone)}</span>
            <div><span class="pp-linha-quando">${esc(m.quando)}</span><h3>${esc(m.titulo)}</h3><p>${esc(m.texto)}</p></div>
          </li>`).join("")}</ol>
          <div class="pp-fim">
            <span class="eb-selo">${ic("lock")} Em breve</span>
            <p>Essa função ainda não foi liberada. Quer ser um dos primeiros a usar?</p>
            <div class="pp-nav">
              <button type="button" class="btn btn-secondary" data-recomecar>${ic("rotate-ccw")} Rever do começo</button>
              <a class="btn btn-primary" target="_blank" rel="noopener" href="${f.aviso}">${ic("bell")} Quero ser avisado</a>
            </div>
          </div>`;
        icones();
      }
      const lista = raiz.querySelector(".pp-etapas");
      const ativo = lista.querySelector(".ativa");
      if (ativo && lista.scrollWidth > lista.clientWidth) {
        lista.scrollLeft = ativo.parentElement.offsetLeft - (lista.clientWidth - ativo.parentElement.offsetWidth) / 2;
      }
      if (foco) {
        const h = painel.querySelector("h2");
        h.setAttribute("tabindex", "-1");
        h.focus({ preventScroll: true });
        if (raiz.getBoundingClientRect().top < 0) raiz.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }

    function ir(i) {
      atual = Math.max(0, Math.min(total - 1, i));
      desenhar(true);
    }

    raiz.addEventListener("click", (ev) => {
      const passo = ev.target.closest("[data-ir]");
      if (passo) return ir(Number(passo.dataset.ir));
      const nav = ev.target.closest("[data-nav]");
      if (nav) return ir(atual + Number(nav.dataset.nav));
      if (ev.target.closest("[data-recomecar]")) {
        e = JSON.parse(JSON.stringify(inicial));
        ir(0);
      }
    });

    function aoMudar(ev) {
      const el = ev.target;
      const k = el.dataset && el.dataset.k;
      if (!k) return;
      if (el.dataset.i != null) {
        const i = Number(el.dataset.i);
        e[k] = el.checked ? e[k].concat(i) : e[k].filter((x) => x !== i);
      } else {
        e[k] = el.type === "checkbox" ? el.checked : el.value;
      }
      // campos que dependem de uma chave
      painel.querySelectorAll("[data-campo]").forEach((c) => {
        const def = f.passos[atual].campos.find((x) => x.k === c.dataset.campo);
        if (def && def.se) c.hidden = !e[def.se];
      });
      desenharPrevia();
    }
    raiz.addEventListener("input", aoMudar);
    raiz.addEventListener("change", aoMudar);

    desenhar(false);
  }

  return { iniciar };
})();
