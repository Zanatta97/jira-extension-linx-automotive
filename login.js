"use strict";

const SALESFORCE_HOST = "suportelinx.lightning.force.com";
const CASE_PATH = /^\/lightning\/r\/Case\/[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?\/view\/?$/;

const SEARCH_LIMIT_MS = 60000;
const SEARCH_INTERVAL_MS = 1000;
// Tempo parado fora dos endereços autorizados até concluir que o Salesforce
// pediu login; os redirecionamentos normais passam por lá mais rápido.
const UNAUTHORIZED_LIMIT_MS = 10000;
const JIRA_LIMIT_MS = 30000;
const JIRA_INTERVAL_MS = 500;
// Tempo sem navegar para considerar que os redirecionamentos do Jira acabaram.
const JIRA_SETTLED_MS = 2000;
const INJECTION_LIMIT_MS = 10000;
// Prazo, desde a criação da aba do Jira, para devolver o analista à aba dele.
const FOCUS_RETURN_LIMIT_MS = 3000;

// Mesmo nome usado no popup.js. O navegador solta o bloqueio sozinho quando a
// página fecha ou trava, então ele nunca fica preso.
const LOGIN_LOCK = "jira-login";

const statusElement = document.getElementById("status");
const retryButton = document.getElementById("retryButton");

// Aba de chamado da tentativa mais recente, para a próxima poder fechá-la.
let caseTabId = null;

// Só a página dona do login em andamento pode mexer no aviso do ícone.
let isLoginOwner = false;

/** Falha prevista, cuja mensagem pode ir para a tela. */
class LoginError extends Error {}

function showStatus(message) {
  statusElement.textContent = message;
}

/** O login roda em abas de segundo plano; o aviso no ícone mostra o andamento. */
async function setBadge(text) {
  try {
    await chrome.action.setBadgeText({ text });
  } catch {
    // O aviso é só informativo e não pode interromper o login.
  }
}

/** Traz para a frente a janela de uma aba. */
async function focusWindow(windowId) {
  try {
    const { state } = await chrome.windows.get(windowId);
    await chrome.windows.update(
      windowId,
      state === "minimized"
        ? { state: "normal", focused: true }
        : { focused: true },
    );
  } catch {
    // Ficar sem o foco não é falha: a aba já está pronta.
  }
}

async function revealLoginPage() {
  try {
    const { id, windowId } = await chrome.tabs.getCurrent();
    await chrome.tabs.update(id, { active: true });
    await focusWindow(windowId);
  } catch {
    // A mensagem continua na página, mesmo sem conseguir ativá-la.
  }
}

async function showFailure(message) {
  showStatus(message);
  await revealLoginPage();
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("timeout")), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function parseUrl(value) {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function isSafeUrl(url, host) {
  return (
    url !== null &&
    url.protocol === "https:" &&
    url.host === host &&
    !url.username &&
    !url.password
  );
}

function parseDestination(value) {
  const url = parseUrl(value);
  const isValid =
    isSafeUrl(url, JIRA_HOST) && url.pathname.startsWith("/browse/");
  return isValid ? url.href : null;
}

function parseCaseUrl(value) {
  const url = parseUrl(value.trim());
  const isValid =
    isSafeUrl(url, SALESFORCE_HOST) && CASE_PATH.test(url.pathname);
  return isValid ? url.origin + url.pathname : null;
}

/**
 * Executada dentro da página: não pode usar nada de fora do próprio corpo.
 * Só clica quando shouldClick é true, e em no máximo um elemento.
 */
function findLinkInFrame(expectedText, shouldClick) {
  const clickableSelector =
    'a, button, [role="button"], input[type="button"], input[type="submit"]';
  const normalize = (value) =>
    (value || "").replace(/\s+/g, " ").trim().toLowerCase();
  const expected = normalize(expectedText);
  const matches = [];

  const matchesText = (element) => {
    const labels = [
      element.textContent,
      element.getAttribute("title"),
      element.getAttribute("aria-label"),
    ];
    if (element.localName === "input") labels.push(element.value);
    return labels.some((label) => normalize(label) === expected);
  };

  const visit = (root) => {
    for (const element of root.querySelectorAll("*")) {
      if (element.matches(clickableSelector) && matchesText(element)) {
        matches.push(element);
      }
      const shadowRoot =
        element instanceof HTMLElement
          ? chrome.dom.openOrClosedShadowRoot(element)
          : null;
      if (shadowRoot) visit(shadowRoot);
    }
  };
  visit(document);

  // Em clicáveis aninhados, conta só o mais interno: é um link só para o usuário.
  const usable = matches.filter(
    (element) =>
      !matches.some((other) => other !== element && element.contains(other)) &&
      element.getClientRects().length > 0 &&
      !element.disabled,
  );

  const clicked = shouldClick && usable.length > 0;
  if (clicked) usable[0].click();

  return { usableCount: usable.length, clicked };
}

function runInCase(target, linkText, shouldClick) {
  return withTimeout(
    chrome.scripting.executeScript({
      target,
      func: findLinkInFrame,
      args: [linkText, shouldClick],
      // Sem isso, um frame que nunca termina de carregar seguraria a busca.
      injectImmediately: true,
    }),
    INJECTION_LIMIT_MS,
  );
}

/**
 * O chamado abre o Jira sempre na frente; isto devolve o analista à aba dele.
 * Age no máximo uma vez por aba criada e só dentro do prazo, para não disputar
 * com o analista se ele mesmo for depois à aba do Jira.
 */
function createFocusKeeper(caseId) {
  // Por janela, a aba ativa e a anterior a ela.
  const activeTabs = new Map();
  const pendingTabs = new Map();

  function isLoginAddress(tab) {
    return [tab.pendingUrl, tab.url].some((value) => {
      const host = parseUrl(value)?.host;
      return host === JIRA_HOST || host === SALESFORCE_HOST;
    });
  }

  function returnFocus(tabId) {
    const pending = pendingTabs.get(tabId);
    if (!pending) return;
    if (performance.now() > pending.deadline) {
      pendingTabs.delete(tabId);
      return;
    }
    const active = activeTabs.get(pending.windowId);
    if (!pending.isFromClick || active?.current !== tabId) return;

    pendingTabs.delete(tabId);
    if (active.previous === undefined) return;
    chrome.tabs.update(active.previous, { active: true }).catch(() => {
      // A aba anterior foi fechada; o analista fica na do Jira.
    });
  }

  return {
    async start() {
      for (const tab of await chrome.tabs.query({ active: true })) {
        // Um evento recebido durante a consulta é mais recente que ela.
        if (!activeTabs.has(tab.windowId)) {
          activeTabs.set(tab.windowId, { current: tab.id });
        }
      }
    },
    handleCreated(tab) {
      // A ativação pode ser avisada antes ou depois da criação.
      const active = activeTabs.get(tab.windowId);
      const analystTabId =
        active?.current === tab.id ? active.previous : active?.current;

      // Com o chamado em segundo plano, o Chrome informa como origem a aba ativa.
      const isFromCase = tab.openerTabId === caseId;
      if (
        tab.openerTabId === undefined ||
        (!isFromCase && tab.openerTabId !== analystTabId)
      ) {
        return;
      }
      pendingTabs.set(tab.id, {
        windowId: tab.windowId,
        deadline: performance.now() + FOCUS_RETURN_LIMIT_MS,
        // Uma guia aberta pelo analista também tem a aba ativa como origem.
        // Nesse caso, só o endereço confirma que ela veio do clique.
        isFromClick: isFromCase && analystTabId !== caseId,
      });
      this.handleUpdated(tab);
    },
    handleUpdated(tab) {
      const pending = pendingTabs.get(tab.id);
      if (!pending) return;
      if (isLoginAddress(tab)) pending.isFromClick = true;
      returnFocus(tab.id);
    },
    handleActivated({ tabId, windowId }) {
      const previous = activeTabs.get(windowId)?.current;
      if (previous === tabId) return;
      // O analista já saiu dessa aba por conta própria.
      pendingTabs.delete(previous);
      activeTabs.set(windowId, { current: tabId, previous });
      returnFocus(tabId);
    },
    handleRemoved(tabId) {
      pendingTabs.delete(tabId);
    },
  };
}

/** Acompanha a aba do chamado e toda aba criada depois do clique. */
function createJiraWatcher(caseId) {
  const focusKeeper = createFocusKeeper(caseId);
  const trackedTabIds = new Set();
  const jiraTabs = new Map();
  let isArmed = false;

  function recordTab(tab) {
    if (!isArmed || !trackedTabIds.has(tab.id)) return;
    const url = parseUrl(tab.url);
    if (!url || url.host !== JIRA_HOST) {
      jiraTabs.delete(tab.id);
      return;
    }
    jiraTabs.set(tab.id, {
      id: tab.id,
      isLogin: url.pathname.startsWith("/login"),
      isComplete: tab.status === "complete",
      changedAt: performance.now(),
    });
  }

  // A origem não é conferida: ela é a aba ativa no momento do clique, e o
  // analista pode ter trocado de aba enquanto espera.
  function handleCreated(tab) {
    if (!isArmed) return;
    trackedTabIds.add(tab.id);
    recordTab(tab);
    focusKeeper.handleCreated(tab);
  }

  function handleUpdated(_tabId, _changes, tab) {
    recordTab(tab);
    focusKeeper.handleUpdated(tab);
  }

  function handleRemoved(tabId) {
    trackedTabIds.delete(tabId);
    jiraTabs.delete(tabId);
    focusKeeper.handleRemoved(tabId);
  }

  chrome.tabs.onCreated.addListener(handleCreated);
  chrome.tabs.onUpdated.addListener(handleUpdated);
  chrome.tabs.onRemoved.addListener(handleRemoved);
  chrome.tabs.onActivated.addListener(focusKeeper.handleActivated);

  return {
    // Só a partir daqui as abas contam, o que exclui as que já existiam.
    async arm() {
      await focusKeeper.start();
      trackedTabIds.add(caseId);
      isArmed = true;
    },
    getSettledTab() {
      const now = performance.now();
      return [...jiraTabs.values()].find(
        (tab) =>
          !tab.isLogin &&
          tab.isComplete &&
          now - tab.changedAt >= JIRA_SETTLED_MS,
      );
    },
    getAnyTab() {
      const tabs = [...jiraTabs.values()];
      return tabs.find((tab) => !tab.isLogin) ?? tabs.at(-1);
    },
    dispose() {
      chrome.tabs.onCreated.removeListener(handleCreated);
      chrome.tabs.onUpdated.removeListener(handleUpdated);
      chrome.tabs.onRemoved.removeListener(handleRemoved);
      chrome.tabs.onActivated.removeListener(focusKeeper.handleActivated);
    },
  };
}

async function getCaseTab(tabId) {
  try {
    return await chrome.tabs.get(tabId);
  } catch {
    throw new LoginError(
      "A aba do chamado foi fechada antes da hora. Tente de novo e deixe-a aberta até o Jira abrir.",
    );
  }
}

/** Devolve o frame escolhido para o clique. */
async function waitForLink(tabId, linkText) {
  const deadline = performance.now() + SEARCH_LIMIT_MS;
  let wasFound = false;
  let unauthorizedSince = null;

  while (performance.now() < deadline) {
    const tab = await getCaseTab(tabId);

    // Sem permissão para o endereço, o Chrome não informa a URL da aba.
    if (tab.status === "complete" && !tab.url) {
      unauthorizedSince ??= performance.now();
      if (performance.now() - unauthorizedSince >= UNAUTHORIZED_LIMIT_MS) break;
    } else {
      unauthorizedSince = null;
    }

    let frames = [];
    try {
      frames = await runInCase({ tabId, allFrames: true }, linkText, false);
    } catch {
      // Esperado enquanto a página navega; a próxima volta tenta de novo.
    }

    // Exige duas buscas seguidas para não clicar com a página ainda montando.
    const candidate = frames.find((frame) => frame.result?.usableCount > 0);
    if (candidate && wasFound) return candidate.frameId;
    wasFound = Boolean(candidate);
    await delay(SEARCH_INTERVAL_MS);
  }

  const url = parseUrl((await getCaseTab(tabId)).url);
  if (url?.host !== SALESFORCE_HOST) {
    throw new LoginError(
      "O chamado não abriu: o Salesforce provavelmente está pedindo login. Entre no Salesforce pela aba do chamado e depois tente de novo.",
    );
  }
  throw new LoginError(
    "O link do Jira não foi encontrado no chamado. Confira na aba do chamado se ele carregou e se o link aparece. Se aparecer, avise o responsável pela extensão.",
  );
}

/** Devolve false quando não dá para saber se o clique aconteceu. */
async function clickOnce(tabId, frameId, linkText) {
  let result;
  try {
    const [frame] = await runInCase(
      { tabId, frameIds: [frameId] },
      linkText,
      true,
    );
    result = frame?.result;
  } catch {
    // O próprio clique pode ter trocado a página antes da resposta.
  }

  if (!result) return false;
  if (!result.clicked) {
    throw new LoginError(
      "O link do Jira sumiu do chamado antes do clique. Tente de novo.",
    );
  }
  return true;
}

async function waitForJira(watcher) {
  const deadline = performance.now() + JIRA_LIMIT_MS;
  while (performance.now() < deadline) {
    const tab = watcher.getSettledTab();
    if (tab) return tab;
    await delay(JIRA_INTERVAL_MS);
  }
  return watcher.getAnyTab();
}

async function confirmSession() {
  const session = await checkJiraSession();
  // Com o Jira já fora da tela de login, o limite de requisições não impede seguir.
  if (session === "active" || session === "rateLimited") return;

  if (session === "none") {
    throw new LoginError(
      "O Jira abriu, mas sem iniciar a sessão. Tente de novo em alguns instantes.",
    );
  }
  if (session === "network") {
    throw new LoginError(
      "Não foi possível falar com o Jira. Confira a rede ou a VPN e tente de novo.",
    );
  }
  throw new LoginError(
    "O Jira respondeu com um erro inesperado. Aguarde um pouco e tente de novo.",
  );
}

async function closeTab(tabId) {
  try {
    await chrome.tabs.remove(tabId);
  } catch {
    // A aba já tinha sido fechada pelo usuário.
  }
}

async function openDestination(jiraTabId, destination) {
  let tab;
  try {
    tab = await chrome.tabs.update(jiraTabId, {
      url: destination,
      active: true,
    });
  } catch {
    // A aba do Jira foi fechada nesse meio tempo, mas a sessão continua valendo.
    tab = await chrome.tabs.create({ url: destination, active: true });
  }
  await focusWindow(tab.windowId);
}

async function closeLoginTabs(jiraTabId) {
  // O chamado pode ter virado a própria aba do Jira, que fica com a pesquisa.
  if (caseTabId !== jiraTabId) await closeTab(caseTabId);
  const loginTab = await chrome.tabs.getCurrent();
  if (loginTab) await closeTab(loginTab.id);
}

async function startSession(caseUrl, linkText) {
  showStatus("Abrindo o chamado no Salesforce...");
  const { windowId } = await chrome.tabs.getCurrent();
  const caseTab = await chrome.tabs.create({
    url: caseUrl,
    active: false,
    windowId,
  });
  caseTabId = caseTab.id;

  const watcher = createJiraWatcher(caseTabId);
  try {
    showStatus("Procurando o link do Jira no chamado...");
    const frameId = await waitForLink(caseTabId, linkText);

    await watcher.arm();
    const isClickConfirmed = await clickOnce(caseTabId, frameId, linkText);

    showStatus("Aguardando o Jira abrir...");
    const jiraTab = await waitForJira(watcher);
    if (!jiraTab) {
      throw new LoginError(
        isClickConfirmed
          ? "O Jira não abriu. O Chrome pode ter bloqueado o pop-up: na aba do chamado, clique no ícone de bloqueio na barra de endereço, permita pop-ups e tente de novo."
          : "O Jira não abriu e não foi possível confirmar o clique no link. Confira a aba do chamado e tente de novo.",
      );
    }
    if (jiraTab.isLogin) {
      throw new LoginError(
        "O Jira abriu, mas ficou parado na tela de login. Tente de novo em alguns instantes.",
      );
    }

    showStatus("Confirmando a sessão...");
    await confirmSession();
    return jiraTab.id;
  } finally {
    watcher.dispose();
  }
}

async function runLogin({ destination, caseUrl, linkText }) {
  retryButton.hidden = true;
  await setBadge("...");
  try {
    const jiraTabId = await startSession(caseUrl, linkText);
    showStatus("Sessão iniciada. Abrindo a pesquisa...");
    await openDestination(jiraTabId, destination);
    await setBadge("");
    await closeLoginTabs(jiraTabId);
  } catch (error) {
    retryButton.hidden = false;
    await setBadge("");
    // Erros do Chrome podem trazer a URL completa, então não vão para a tela.
    await showFailure(
      error instanceof LoginError
        ? error.message
        : "Ocorreu um erro inesperado. Tente de novo.",
    );
  }
}

/** Executa o login se não houver outro em andamento; devolve false se houver. */
function runExclusively(login) {
  return navigator.locks.request(
    LOGIN_LOCK,
    { ifAvailable: true },
    async (lock) => {
      if (!lock) return false;
      isLoginOwner = true;
      try {
        await login();
      } finally {
        isLoginOwner = false;
      }
      return true;
    },
  );
}

async function startLogin(options) {
  if (await runExclusively(() => runLogin(options))) return;
  // Duas pesquisas seguidas podem abrir esta página antes de o popup ver o
  // bloqueio. A que chega depois sai sem atrapalhar a primeira.
  const loginTab = await chrome.tabs.getCurrent();
  if (loginTab) await closeTab(loginTab.id);
}

async function retryLogin(options) {
  // Escondido já aqui para um clique duplo não iniciar duas tentativas.
  retryButton.hidden = true;
  const hasRun = await runExclusively(async () => {
    if (caseTabId !== null) {
      await closeTab(caseTabId);
      caseTabId = null;
    }
    await runLogin(options);
  });
  if (!hasRun) {
    showStatus(
      "Já estamos entrando no Jira por outra pesquisa. Aguarde ela abrir antes de tentar de novo.",
    );
    retryButton.hidden = false;
  }
}

function initialize() {
  const destination = parseDestination(
    new URLSearchParams(location.search).get("destination") ?? "",
  );
  if (!destination) {
    showFailure(
      "Endereço de pesquisa inválido. Feche esta aba e pesquise de novo pela extensão.",
    );
    return;
  }

  const caseUrl = parseCaseUrl(LOGIN_CONFIG.caseUrl);
  const linkText = LOGIN_CONFIG.linkText.trim();
  if (!caseUrl || !linkText) {
    showFailure(
      "A extensão não está configurada: falta o endereço do chamado ou o texto do link, ou o endereço é inválido. O responsável pela extensão deve ajustar o arquivo config.js e recarregá-la.",
    );
    return;
  }

  const options = { destination, caseUrl, linkText };
  retryButton.addEventListener("click", () => retryLogin(options));
  // Melhor esforço para o aviso não ficar preso se a página for fechada no meio.
  addEventListener("pagehide", () => {
    if (isLoginOwner) setBadge("");
  });
  startLogin(options);
}

initialize();
