const searchButton = document.getElementById("btnPesquisar");
const statusElement = document.getElementById("status");
const formError = document.getElementById("formError");
const inputs = [
  document.getElementById("autoInput"),
  document.getElementById("textoInput"),
];

//Mesmo nome usado no login.js, que segura este bloqueio enquanto o login está em andamento
const LOGIN_LOCK = "jira-login";

let isSearching = false;

function showFormError(message) {
  statusElement.textContent = "";
  formError.textContent = message;
  formError.hidden = false;
  inputs.forEach((input) => {
    input.setAttribute("aria-invalid", "true");
    input.setAttribute("aria-describedby", formError.id);
  });
  inputs[0].focus();
}

function clearFormError() {
  formError.hidden = true;
  formError.textContent = "";
  inputs.forEach((input) => {
    input.removeAttribute("aria-invalid");
    input.removeAttribute("aria-describedby");
  });
}

function realizarPesquisa() {
  //O Enter não passa pelo botão, então desabilitá-lo não basta para evitar envio duplo
  if (isSearching) return;

  var urlFinal = "";
  const hasText = document.getElementById("textoInput").value.trim() !== "";

  //Valida se algum campo está preenchido ou se os dois estão ao mesmo tempo
  if (document.getElementById("autoInput").value && hasText) {
    showFormError("Preencha apenas um dos campos.");
  } else if (document.getElementById("autoInput").value) {
    urlFinal = `https://jira.linx.com.br/browse/AUTO-${document.getElementById("autoInput").value}`;

    openSearch(urlFinal);
  } else if (hasText) {
    urlFinal = `https://jira.linx.com.br/browse/AUTO-99999?filter=19917&jql=project%20%3D%20AUTO%20AND%20text%20~%20%22${encodeURIComponent(document.getElementById("textoInput").value)}%22%20ORDER%20BY%20key%20DESC%2C%20Rank%20DESC`;
    openSearch(urlFinal);
  } else {
    showFormError("Informe o número da AUTO ou um texto para pesquisar.");
  }
}

//Adiciona o listener para o click do botão
searchButton.addEventListener("click", realizarPesquisa);

//Valida se o Enter foi pressionado e realiza a pesquisa
inputs.forEach((input) => {
  input.addEventListener("input", clearFormError);
  input.addEventListener("keypress", function (e) {
    if (e.key === "Enter") {
      realizarPesquisa();
    }
  });
});

async function isLoginRunning() {
  const { held } = await navigator.locks.query();
  return held.some((lock) => lock.name === LOGIN_LOCK);
}

//Abre a pesquisa direto quando há sessão no Jira; sem sessão, a página de login
//assume em uma aba de segundo plano e continua mesmo que este popup seja fechado
async function openSearch(url) {
  isSearching = true;
  searchButton.disabled = true;
  statusElement.textContent = "Verificando sessão...";

  try {
    const session = await checkJiraSession();

    if (session === "active" || session === "rateLimited") {
      await chrome.tabs.create({ url });
      statusElement.textContent = "";
    } else if (session === "none" && (await isLoginRunning())) {
      statusElement.textContent =
        "Já estamos entrando no Jira. Aguarde a pesquisa abrir.";
    } else if (session === "none") {
      await chrome.tabs.create({
        url: `login.html?destination=${encodeURIComponent(url)}`,
        active: false,
      });
      statusElement.textContent =
        "Entrando no Jira. A pesquisa abre sozinha quando terminar.";
    } else if (session === "network") {
      statusElement.textContent =
        "Não foi possível falar com o Jira. Confira a rede ou a VPN e pesquise de novo.";
    } else {
      statusElement.textContent =
        "O Jira respondeu com um erro inesperado. Aguarde um pouco e pesquise de novo.";
    }
  } catch {
    statusElement.textContent =
      "Não foi possível abrir a pesquisa. Tente de novo.";
  } finally {
    isSearching = false;
    searchButton.disabled = false;
  }
}
