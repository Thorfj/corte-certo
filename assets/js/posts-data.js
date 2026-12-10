/* ============================================================
   BARBOZAP — POSTS-DATA.JS
   Fonte única dos posts do blog.
   Pra publicar um post novo:
     1) adicione uma entrada aqui
     2) crie o arquivo HTML correspondente em /blog/<slug>/index.html
     3) coloque a foto da capa em /assets/img/blog/<slug>-1280.jpg e
        <slug>-640.jpg, e aponte "image" pra elas (sem o -1280/-640)
   O blog.js lê esta lista e gera a listagem sozinho — não precisa
   editar blog.html na mão.
   ============================================================ */

const BLOG_POSTS = [
  {
    slug: "balanco-do-ano-barbearia",
    image: "/assets/img/blog/balanco-do-ano-barbearia",
    title: "Balanço do ano: os números da barbearia pra olhar antes de planejar 2027",
    excerpt:
      "Uma hora com os números de 2026 vale mais que qualquer promessa de Ano-Novo. Veja o que olhar e como transformar isso em três metas pro ano que vem.",
    category: "gestao",
    categoryLabel: "Gestão",
    date: "10 dez 2026",
    readTime: "3 min",
    featured: false,
  },
  {
    slug: "contratar-barbeiro",
    image: "/assets/img/blog/contratar-barbeiro",
    title: "Contratar barbeiro: o que olhar antes de colocar alguém na sua cadeira",
    excerpt:
      "Instagram bonito não basta. Veja como testar o trabalho, o que combinar antes de começar e como acompanhar os primeiros meses de um barbeiro novo.",
    category: "gestao",
    categoryLabel: "Gestão",
    date: "08 dez 2026",
    readTime: "3 min",
    featured: false,
  },
  {
    slug: "barbearia-no-google",
    image: "/assets/img/blog/barbearia-no-google",
    title: "Barbearia no Google: como aparecer quando alguém procura “barbearia perto de mim”",
    excerpt:
      "Quem ainda não te conhece decide pelo perfil do Google em poucos segundos. Veja o que deixar em dia: fotos, horário, avaliações e um link pra agendar.",
    category: "materiais",
    categoryLabel: "Materiais",
    date: "04 dez 2026",
    readTime: "3 min",
    featured: false,
  },
  {
    slug: "agenda-janeiro-barbearia",
    image: "/assets/img/blog/agenda-janeiro-barbearia",
    title: "Janeiro chegou: como encher a agenda no mês mais fraco do ano",
    excerpt:
      "Depois da correria de dezembro, a agenda esvazia. Veja por que janeiro cai e o que fazer ainda em dezembro pra não passar o mês olhando pra cadeira vazia.",
    category: "agendamento",
    categoryLabel: "Agendamento",
    date: "03 dez 2026",
    readTime: "3 min",
    featured: false,
  },
  {
    slug: "reajuste-preco-corte",
    image: "/assets/img/blog/reajuste-preco-corte",
    title: "Reajuste de preço: quando e como aumentar o corte sem perder cliente",
    excerpt:
      "O aluguel subiu, a pomada subiu, e o corte segue no mesmo preço. Veja como fazer a conta, escolher a hora e avisar o cliente sem drama.",
    category: "gestao",
    categoryLabel: "Gestão",
    date: "02 dez 2026",
    readTime: "3 min",
    featured: false,
  },
  {
    slug: "mensagens-whatsapp-cliente-responde",
    image: "/assets/img/blog/mensagens-whatsapp-cliente-responde",
    title: "Mensagens de WhatsApp que o cliente responde: exemplos prontos pra barbearia",
    excerpt:
      "Confirmação, lembrete, remarcação depois da falta e pedido de avaliação. Modelos curtos, no tom de conversa, pra copiar e adaptar.",
    category: "atendimento",
    categoryLabel: "Atendimento",
    date: "30 nov 2026",
    readTime: "3 min",
    featured: false,
  },
  {
    slug: "tempo-de-voltar-cada-servico",
    image: "/assets/img/blog/tempo-de-voltar-cada-servico",
    title: "Cada serviço tem seu tempo: quando chamar o cliente de volta",
    excerpt:
      "Degradê, corte social e barba não voltam no mesmo ritmo. Veja como descobrir o tempo de cada serviço e mandar a mensagem certa na hora certa.",
    category: "atendimento",
    categoryLabel: "Atendimento",
    date: "26 nov 2026",
    readTime: "3 min",
    featured: false,
  },
  {
    slug: "falar-com-humano",
    image: "/assets/img/blog/falar-com-humano",
    title: "“Falar com humano”: quando o bot deve passar a conversa pra você",
    excerpt:
      "O bot resolve o agendamento, mas reclamação, pedido especial e cliente confuso pedem gente. Veja quando passar a conversa e como fazer bem.",
    category: "atendimento",
    categoryLabel: "Atendimento",
    date: "23 nov 2026",
    readTime: "3 min",
    featured: false,
  },
  {
    slug: "indicacao-cliente-traz-amigo",
    image: "/assets/img/blog/indicacao-cliente-traz-amigo",
    title: "Indicação: como fazer o cliente satisfeito trazer o amigo",
    excerpt:
      "O cliente que chega indicado já vem confiando e costuma ficar. Veja pra quem pedir, a hora certa e como facilitar pro amigo marcar.",
    category: "atendimento",
    categoryLabel: "Atendimento",
    date: "20 nov 2026",
    readTime: "3 min",
    featured: false,
  },
  {
    slug: "cliente-que-pendura",
    image: "/assets/img/blog/cliente-que-pendura",
    title: "Cliente que pendura: como cobrar sem perder a amizade",
    excerpt:
      "“Depois eu te passo o Pix.” Um corte aqui, outro ali, e no fim do mês tem dinheiro seu na rua. Veja como combinar, anotar e cobrar sem constrangimento.",
    category: "gestao",
    categoryLabel: "Gestão",
    date: "19 nov 2026",
    readTime: "3 min",
    featured: false,
  },
  {
    slug: "ferias-barbeiro-sem-perder-cliente",
    image: "/assets/img/blog/ferias-barbeiro-sem-perder-cliente",
    title: "Férias do barbeiro sem perder cliente",
    excerpt:
      "O barbeiro mais procurado vai tirar 15 dias. Se ninguém se organizar, os clientes dele descobrem outra cadeira. Veja como planejar a saída e a volta.",
    category: "gestao",
    categoryLabel: "Gestão",
    date: "16 nov 2026",
    readTime: "3 min",
    featured: false,
  },
  {
    slug: "ordem-de-chegada-ou-horario-marcado",
    image: "/assets/img/blog/ordem-de-chegada-ou-horario-marcado",
    title: "Ordem de chegada ou horário marcado? Dá pra ter os dois",
    excerpt:
      "A fila na porta parece sinal de movimento, mas esconde cliente que vai embora sem você ver. Veja como misturar fila e horário marcado sem bagunça.",
    category: "agendamento",
    categoryLabel: "Agendamento",
    date: "12 nov 2026",
    readTime: "3 min",
    featured: false,
  },
  {
    slug: "perguntas-dono-barbearia",
    image: "/assets/img/blog/perguntas-dono-barbearia",
    title: "5 perguntas que todo dono de barbearia devia saber responder toda segunda",
    excerpt:
      "Faturamento, agenda, quem não pagou, quem sumiu e quem está sobrecarregado. Cinco números que cabem em dez minutos e mudam como você toca a semana.",
    category: "gestao",
    categoryLabel: "Gestão",
    date: "11 nov 2026",
    readTime: "3 min",
    featured: false,
  },
  {
    slug: "agenda-dezembro-barbearia",
    image: "/assets/img/blog/agenda-dezembro-barbearia",
    title: "Dezembro tá chegando: como preparar a agenda pro mês mais cheio do ano",
    excerpt:
      "Todo mundo quer cortar na mesma semana, e quem deixa pra organizar em cima da hora perde cliente e paciência. Veja o que fazer ainda em novembro.",
    category: "agendamento",
    categoryLabel: "Agendamento",
    date: "06 nov 2026",
    readTime: "3 min",
    featured: false,
  },
  {
    slug: "link-na-bio-barbearia",
    image: "/assets/img/blog/link-na-bio-barbearia",
    title: "Link na bio que agenda: como montar a página da sua barbearia",
    excerpt:
      "O cliente viu seu corte no Instagram e quis marcar. Se ele não achar como em dez segundos, desiste. Veja o que colocar na sua página e onde divulgar o link.",
    category: "materiais",
    categoryLabel: "Materiais",
    date: "28 out 2026",
    readTime: "3 min",
    featured: false,
  },
  {
    slug: "horario-vazio-agenda",
    image: "/assets/img/blog/horario-vazio-agenda",
    title: "Quanto custa um horário vazio na sua agenda",
    excerpt:
      "Cadeira parada não aparece no caixa, mas pesa no fim do mês. Faça a conta da sua barbearia e veja onde estão os buracos e como preencher.",
    category: "gestao",
    categoryLabel: "Gestão",
    date: "22 out 2026",
    readTime: "3 min",
    featured: false,
  },
  {
    slug: "cliente-que-sumiu",
    image: "/assets/img/blog/cliente-que-sumiu",
    title: "O cliente que sumiu: como trazer de volta quem não voltou mais",
    excerpt:
      "Ele cortava todo mês e, de repente, parou. Na maioria das vezes não foi briga, foi esquecimento. Veja como chamar esse cliente de volta sem parecer chato.",
    category: "atendimento",
    categoryLabel: "Atendimento",
    date: "18 out 2026",
    readTime: "3 min",
    featured: false,
  },
  {
    slug: "reduzir-faltas-barbearia",
    image: "/assets/img/blog/reduzir-faltas-barbearia",
    title: "5 jeitos simples de reduzir as faltas na sua barbearia",
    excerpt:
      "Lembrete automático é só o começo. Veja outras táticas que diminuem o “esqueci que tinha marcado” sem precisar cobrar multa.",
    category: "agendamento",
    categoryLabel: "Agendamento",
    date: "22 jul 2026",
    readTime: "4 min",
    featured: false,
  },
  {
    slug: "nps-o-que-conta",
    image: "/assets/img/blog/nps-o-que-conta",
    title:
      "NPS de 1 a 5: o que esse número realmente conta sobre sua barbearia",
    excerpt:
      "Não é só uma nota bonita pra colocar em post do Instagram. Veja como usar o NPS pra decidir onde investir tempo e treinamento.",
    category: "gestao",
    categoryLabel: "Gestão",
    date: "15 jul 2026",
    readTime: "5 min",
    featured: false,
  },
  {
    slug: "tempo-perdido-respondendo-horario",
    image: "/assets/img/blog/tempo-perdido-respondendo-horario",
    title: "Quanto tempo você perde respondendo “qual horário você tem?”",
    excerpt:
      "Fizemos as contas: em uma barbearia de porte médio, essa pergunta sozinha pode consumir mais de uma hora por dia do profissional.",
    category: "atendimento",
    categoryLabel: "Atendimento",
    date: "08 jul 2026",
    readTime: "3 min",
    featured: false,
  },
  {
    slug: "agenda-varios-profissionais",
    image: "/assets/img/blog/agenda-varios-profissionais",
    title: "Como organizar a agenda de mais de um profissional sem bagunça",
    excerpt:
      "Quando a barbearia cresce e ganha um segundo ou terceiro profissional, a agenda no papel começa a rachar. Veja o que muda.",
    category: "gestao",
    categoryLabel: "Gestão",
    date: "30 jun 2026",
    readTime: "4 min",
    featured: false,
  },
  {
    slug: "veja-o-bot-funcionando",
    image: "/assets/img/blog/veja-o-bot-funcionando",
    title:
      "Você não precisa confiar na nossa palavra — teste o bot com as próprias mãos",
    excerpt:
      "Montamos a simulação abaixo: é o mesmo fluxo que o Barbozap roda de verdade, etapa por etapa.",
    category: "materiais",
    categoryLabel: "Materiais",
    date: "30 jun 2026",
    readTime: "4 min",
    featured: true,
  },
];
