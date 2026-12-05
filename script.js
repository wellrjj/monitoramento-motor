// ===== Configuracao =====
const BANCO = "https://senai-esp32-2023-default-rtdb.firebaseio.com";
const URL_ATUAL = BANCO + "/motores/motor01/atual.json";
// pega as ultimas 40 leituras do historico
const URL_HISTORICO =
  BANCO + '/motores/motor01/historico.json?orderBy="$key"&limitToLast=40';

const INTERVALO_MS = 5000;     // atualiza a cada 5 segundos
const LIMITE_SEM_DADOS_S = 30; // acima disso, avisa que nao ha leituras novas

// ===== Elementos da pagina =====
const el = {
  status: document.getElementById("statusTexto"),
  cartaoStatus: document.getElementById("cartaoStatus"),
  tempAtual: document.getElementById("tempAtual"),
  tempIdeal: document.getElementById("tempIdeal"),
  delta: document.getElementById("delta"),
  limiteMin: document.getElementById("limiteMin"),
  limiteMax: document.getElementById("limiteMax"),
  ultimaMedicao: document.getElementById("ultimaMedicao"),
  alerta: document.getElementById("alerta"),
  conexaoPonto: document.getElementById("conexaoPonto"),
  conexaoTexto: document.getElementById("conexaoTexto"),
};

// ===== Grafico =====
const grafico = new Chart(document.getElementById("grafico"), {
  type: "line",
  data: {
    labels: [],
    datasets: [
      {
        label: "Temperatura",
        data: [],
        borderColor: "#ff9f43",
        backgroundColor: "rgba(255, 159, 67, 0.15)",
        borderWidth: 2,
        tension: 0.3,
        pointRadius: 2,
        fill: true,
      },
      {
        label: "Limite máximo",
        data: [],
        borderColor: "#ff4d4f",
        borderDash: [6, 6],
        borderWidth: 1.5,
        pointRadius: 0,
      },
      {
        label: "Temperatura ideal",
        data: [],
        borderColor: "#2ecc71",
        borderDash: [6, 6],
        borderWidth: 1.5,
        pointRadius: 0,
      },
      {
        label: "Limite mínimo",
        data: [],
        borderColor: "#3b9eff",
        borderDash: [6, 6],
        borderWidth: 1.5,
        pointRadius: 0,
      },
    ],
  },
  options: {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    scales: {
      x: {
        ticks: { color: "#8b9bb0", maxTicksLimit: 8 },
        grid: { color: "#263444" },
      },
      y: {
        title: { display: true, text: "°C", color: "#8b9bb0" },
        ticks: { color: "#8b9bb0" },
        grid: { color: "#263444" },
      },
    },
    plugins: {
      legend: { labels: { color: "#e6edf3" } },
    },
  },
});

// ===== Funcoes auxiliares =====
function formatarHora(timestamp) {
  if (!timestamp || timestamp < 100000) return "--";
  return new Date(timestamp * 1000).toLocaleTimeString("pt-BR");
}

function formatarDataHora(timestamp) {
  if (!timestamp || timestamp < 100000) return "Horário indisponível";
  return new Date(timestamp * 1000).toLocaleString("pt-BR");
}

function definirConexao(estado, texto) {
  el.conexaoPonto.className = "ponto " + estado;
  el.conexaoTexto.textContent = texto;
}

// ===== Atualiza os cartoes =====
function mostrarAtual(d) {
  const temp = Number(d.temperatura);
  const ideal = Number(d.temperaturaIdeal);
  const delta = Number(d.delta);
  const status = d.status;

  el.tempAtual.textContent = temp.toFixed(1);
  el.tempIdeal.textContent = ideal.toFixed(1);
  el.delta.textContent = delta.toFixed(1);
  el.limiteMin.textContent = (ideal - delta).toFixed(1);
  el.limiteMax.textContent = (ideal + delta).toFixed(1);
  el.ultimaMedicao.textContent = formatarDataHora(d.timestamp);

  // cor e texto do status
  el.status.textContent = status;
  el.cartaoStatus.className = "cartao destaque " + String(status).toLowerCase();

  // alerta
  el.alerta.className = "alerta oculto";
  if (status === "ACIMA") {
    el.alerta.className = "alerta acima";
    el.alerta.textContent =
      "⚠ ALERTA: temperatura acima do limite máximo (" +
      temp.toFixed(1) + " °C).";
  } else if (status === "ABAIXO") {
    el.alerta.className = "alerta abaixo";
    el.alerta.textContent =
      "⚠ ALERTA: temperatura abaixo do limite mínimo (" +
      temp.toFixed(1) + " °C).";
  }

  // indicador de conexao: ha leituras novas?
  const agora = Math.floor(Date.now() / 1000);
  if (d.timestamp > 100000 && agora - d.timestamp > LIMITE_SEM_DADOS_S) {
    definirConexao("offline", "Sem novas leituras");
  } else {
    definirConexao("online", "Online");
  }
}

// ===== Atualiza o grafico =====
function mostrarHistorico(dados) {
  if (!dados) return;

  // as chaves do Firebase ja seguem a ordem cronologica
  const leituras = Object.keys(dados)
    .sort()
    .map((chave) => dados[chave]);

  grafico.data.labels = leituras.map((l) => formatarHora(l.timestamp));
  grafico.data.datasets[0].data = leituras.map((l) => Number(l.temperatura));
  grafico.data.datasets[1].data = leituras.map(
    (l) => Number(l.temperaturaIdeal) + Number(l.delta)
  );
  grafico.data.datasets[2].data = leituras.map((l) => Number(l.temperaturaIdeal));
  grafico.data.datasets[3].data = leituras.map(
    (l) => Number(l.temperaturaIdeal) - Number(l.delta)
  );
  grafico.update();
}

// ===== Historico (grafico) =====
async function atualizarHistorico() {
  try {
    const resp = await fetch(URL_HISTORICO);
    if (!resp.ok) throw new Error("Erro ao buscar historico");
    mostrarHistorico(await resp.json());
  } catch (erro) {
    console.error("Erro no historico:", erro);
  }
}

// ===== Tempo real: o Firebase avisa quando ha leitura nova =====
let dadosAtuais = {};

function receberEvento(evento) {
  const msg = JSON.parse(evento.data);
  if (!msg) return;

  if (msg.path === "/") {
    // chegou o objeto completo (e o que o ESP32 envia)
    if (msg.data) {
      dadosAtuais = Object.assign({}, dadosAtuais, msg.data);
    }
  } else {
    // chegou so um campo, ex.: "/temperatura"
    const campo = msg.path.replace("/", "");
    dadosAtuais[campo] = msg.data;
  }

  if (dadosAtuais.temperatura !== undefined) {
    mostrarAtual(dadosAtuais);
    atualizarHistorico();
  }
}

function iniciarTempoReal() {
  const fonte = new EventSource(URL_ATUAL);
  fonte.addEventListener("put", receberEvento);
  fonte.addEventListener("patch", receberEvento);
  fonte.onerror = () => definirConexao("offline", "Reconectando...");
}

// inicio
atualizarHistorico();
iniciarTempoReal();

// confere a cada 5 segundos se as leituras pararam de chegar
setInterval(() => {
  if (dadosAtuais.temperatura !== undefined) {
    mostrarAtual(dadosAtuais);
  }
}, INTERVALO_MS);