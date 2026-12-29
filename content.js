//Confere se a página é a pesquisa por texto aberta pela extensão, para não clicar em outras telas do Jira
function isTextSearchPage() {
  const params = new URLSearchParams(globalThis.location.search);
  return (
    globalThis.location.pathname === "/browse/AUTO-99999" &&
    params.get("filter") === "19917" &&
    (params.get("jql") || "").startsWith('project = AUTO AND text ~ "')
  );
}

//Ao voltar do chamado para a lista, o usuário quer ver a lista, e não ser levado de novo ao primeiro resultado
function isBackNavigation() {
  const [navigation] = performance.getEntriesByType("navigation");
  return navigation?.type === "back_forward";
}

function clicarPrimeiroResultadoPesquisa() {
  if (!globalThis.location.pathname.startsWith("/browse/")) {
    return false;
  }

  const resultado =
    document.querySelector(".issue-list .splitview-issue-link") ||
    document.querySelector(".issue-list li a") ||
    document.querySelector("a.splitview-issue-link");

  if (!resultado) {
    return false;
  }

  if (globalThis.__jiraLinxPrimeiroResultadoClicado) {
    return true;
  }

  globalThis.__jiraLinxPrimeiroResultadoClicado = true;

  setTimeout(() => {
    resultado.click();
  }, 800);

  return true;
}

function aguardarPrimeiroResultado() {
  const observer = new MutationObserver(() => {
    if (clicarPrimeiroResultadoPesquisa()) {
      observer.disconnect();
    }
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
  });

  setTimeout(() => {
    if (clicarPrimeiroResultadoPesquisa()) {
      observer.disconnect();
    }
  }, 2000);
}

//O endereço é conferido já no início (document_start), antes de o Jira poder reescrevê-lo.
//O clique espera o carregamento completo, quando os eventos da lista já estão ativos.
if (isTextSearchPage() && !isBackNavigation()) {
  globalThis.addEventListener("load", aguardarPrimeiroResultado, {
    once: true,
  });
}
