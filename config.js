"use strict";

// Chamado usado para iniciar a sessão. Se ele ou o texto do link mudar, ajuste
// aqui e recarregue a extensão em chrome://extensions.
const LOGIN_CONFIG = {
  // Endereço de um chamado que tenha o link do Jira, no formato
  // https://suportelinx.lightning.force.com/lightning/r/Case/ID/view
  caseUrl:
    "https://suportelinx.lightning.force.com/lightning/r/Case/500TT00001qMNZ3YAO/view",
  // Texto do link do Jira, como aparece no chamado.
  linkText: "AUTO-95241",
};

const JIRA_HOST = "jira.linx.com.br";

/**
 * Consulta a sessão com uma única chamada, sem nova tentativa, para não
 * consumir o limite de requisições do Jira.
 * Devolve "active", "none", "rateLimited", "network" ou "unexpected".
 */
async function checkJiraSession() {
  let response;
  try {
    response = await fetch(`https://${JIRA_HOST}/rest/api/2/myself`, {
      credentials: "include",
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    return "network";
  }

  if (response.status === 200) {
    try {
      const user = await response.json();
      return user?.name || user?.displayName ? "active" : "none";
    } catch {
      // Página HTML com status 200: é a tela de login, não os dados do usuário.
      return "none";
    }
  }
  if (response.status === 401 || response.status === 403) return "none";
  if (response.status === 429) return "rateLimited";
  return "unexpected";
}
