# Pesquisa JIRA: extensão para a Linx Automotivo

**Português** | [English](#english)

Extensão para o Chrome que abre issues do projeto AUTO no Jira por número ou por texto, direto do popup.

<img src="docs/popup.png" alt="Popup da extensão com os campos Número da AUTO e Pesquisar Descrição" width="320">

> **Aviso:** esta é uma ferramenta interna, feita para uma equipe específica da Linx Automotivo. Não é um produto oficial da Linx nem da TOTVS, e as marcas pertencem aos seus donos. Fora desse ambiente, o projeto serve como referência de código.

## Problema

Para achar uma issue, era preciso abrir um chamado no Salesforce, seguir o link do Jira e, já no Jira, navegar até a issue desejada.

## Solução

O popup tem dois campos, usados um de cada vez:

- **Número da AUTO:** abre a issue informada.
- **Pesquisar Descrição:** pesquisa o texto nas issues do projeto AUTO e abre o primeiro resultado da lista.

Se não houver sessão no Jira, a extensão percorre o caminho pelo Salesforce e depois segue para a pesquisa.

## Como funciona

```mermaid
flowchart TD
    A[Pesquisa no popup] --> B{Há sessão no Jira?}
    B -- Sim --> C[Abre a pesquisa em uma nova aba]
    B -- Não --> D[Abre o chamado configurado em segundo plano]
    D --> E[Localiza o link do Jira e clica uma vez]
    E --> F[Aguarda o Jira e confirma a sessão]
    F --> G[Abre a pesquisa e fecha as abas auxiliares]
    D -. falha .-> H[Mostra o motivo e o botão Tentar de novo]
    E -. falha .-> H
    F -. falha .-> H
```

**Com sessão no Jira:** o popup confere a sessão com uma chamada à API do Jira e abre a pesquisa.

**Sem sessão no Jira:**

1. A página `login.html` abre em segundo plano e assume o processo, que continua mesmo com o popup fechado.
2. Ela abre o chamado configurado, também em segundo plano, e procura o link do Jira.
3. Depois do clique, espera o Jira terminar de carregar e confirma a sessão.
4. A aba do Jira vai para a pesquisa e as abas auxiliares são fechadas.

Esse caminho exige que a pessoa já esteja logada no Salesforce no mesmo navegador.

## Decisões técnicas

- **Sessão do navegador:** a extensão reutiliza as sessões do Jira e do Salesforce que já existem no navegador. Não pede nem guarda credenciais.
- **Um login por vez:** `navigator.locks` impede dois logins simultâneos. O navegador solta o bloqueio se a página for fechada.
- **Um único clique por tentativa:** o link precisa aparecer em duas buscas seguidas antes do clique. Se algo falhar, nada é repetido automaticamente; a pessoa decide se tenta de novo.
- **Devolução do foco:** quando o chamado abre o Jira na frente, a extensão volta para a aba em que a pessoa estava. Isso ocorre no máximo uma vez por aba e dentro de 3 segundos, para não disputar o foco com ela.
- **Frames e shadow DOM:** a busca do link percorre os frames acessíveis do chamado e também o shadow DOM, aberto ou fechado, com `chrome.dom.openOrClosedShadowRoot`.
- **Mensagens de falha:** os erros previstos, como falta de rede, Salesforce sem login, link não encontrado ou pop-up bloqueado, dizem o que fazer em seguida.

### Permissões

| Permissão | Motivo |
|---|---|
| `scripting` | Procurar o link do Jira no chamado e clicar nele |
| `jira.linx.com.br` | Conferir a sessão, acompanhar a aba do Jira e abrir o primeiro resultado da pesquisa por texto |
| `suportelinx.lightning.force.com` | Acompanhar a aba do chamado e procurar o link |
| `suportelinx--c.vf.force.com` | Procurar o link nos frames do Visualforce dentro do chamado |

A extensão não pede a permissão `tabs`: só enxerga o endereço das abas nos domínios acima.

## Limitações

- A aba do Jira pode aparecer por um instante durante o login.
- O login depende do layout do chamado e do texto do link.
- A pesquisa por texto com aspas não é tratada.
- Os endereços, o projeto AUTO e o filtro do Jira estão fixos no código.

## Estrutura

```text
manifest.json    Configuração da extensão (Manifest V3)
popup.html/.js   Interface e início da pesquisa
login.html/.js   Início da sessão pelo chamado
content.js       Abre o primeiro resultado da pesquisa por texto
config.js        Configuração do chamado e verificação da sessão
styles.css       Estilos do popup e da página de login
icons/           Ícones da extensão
docs/            Imagens deste README
```

## Configuração

A extensão já vem configurada. Se o chamado ou o texto do link mudar, ajuste `LOGIN_CONFIG` em `config.js` e recarregue a extensão em `chrome://extensions`:

| Campo | Conteúdo |
|---|---|
| `caseUrl` | Endereço de um chamado que tenha o link do Jira, no formato `https://suportelinx.lightning.force.com/lightning/r/Case/ID/view` |
| `linkText` | Texto do link do Jira, como aparece no chamado |

O endereço do chamado não dá acesso a nada sozinho: só abre para quem já tem login no Salesforce da Linx.

## Instalação

Requer Chrome 103 ou mais recente.

1. Baixe ou clone este repositório.
2. Abra `chrome://extensions` e ative o **Modo do desenvolvedor**.
3. Clique em **Carregar sem compactação** e selecione a pasta do projeto.
4. Entre no Salesforce da Linx no mesmo navegador e pesquise pelo ícone da extensão.

## Tecnologias

JavaScript, HTML e CSS puros, com as APIs de extensão do Chrome (Manifest V3). Sem dependências e sem etapa de build.

## Autor

Samuel Zanatta: [LinkedIn](https://www.linkedin.com/in/samuelzanatta/)

Não há licença de uso definida para este projeto.

---

<a id="english"></a>

# Pesquisa JIRA: an extension for Linx Automotivo

[Português](#pesquisa-jira-extensão-para-a-linx-automotivo) | **English**

A Chrome extension that opens Jira issues from the AUTO project by number or by text, straight from the popup.

<img src="docs/popup-error.png" alt="Extension popup showing the validation message for an empty search" width="320">

*The interface is in Portuguese. The image shows the validation message for an empty search.*

> **Notice:** this is an internal tool, built for a specific team at Linx Automotivo. It is not an official Linx or TOTVS product, and all trademarks belong to their owners. Outside that environment, the project serves as a code reference.

## Problem

Finding an issue meant opening a support case in Salesforce, following its Jira link and then navigating within Jira to the right issue.

## Solution

The popup has two fields, used one at a time:

- **Número da AUTO (issue number):** opens that issue.
- **Pesquisar Descrição (text search):** searches the AUTO project for the text and opens the first result in the list.

If there is no Jira session, the extension goes through Salesforce first and then continues to the search.

## How it works

```mermaid
flowchart TD
    A[Search from the popup] --> B{Is there a Jira session?}
    B -- Yes --> C[Open the search in a new tab]
    B -- No --> D[Open the configured case in the background]
    D --> E[Find the Jira link and click it once]
    E --> F[Wait for Jira and confirm the session]
    F --> G[Open the search and close the helper tabs]
    D -. failure .-> H[Show the reason and a retry button]
    E -. failure .-> H
    F -. failure .-> H
```

**With a Jira session:** the popup checks the session with one Jira API call and opens the search.

**Without a Jira session:**

1. `login.html` opens in the background and takes over, so the process continues even if the popup closes.
2. It opens the configured case, also in the background, and looks for the Jira link.
3. After the click, it waits for Jira to finish loading and confirms the session.
4. The Jira tab moves on to the search and the helper tabs are closed.

This path requires the person to be already logged in to Salesforce in the same browser.

## Technical decisions

- **Browser session:** the extension reuses the Jira and Salesforce sessions already in the browser. It neither asks for nor stores credentials.
- **One login at a time:** `navigator.locks` prevents simultaneous logins. The browser releases the lock if the page is closed.
- **A single click per attempt:** the link must be found in two consecutive searches before the click. If something fails, nothing is repeated automatically; the person decides whether to retry.
- **Returning focus:** when the case opens Jira in the foreground, the extension goes back to the tab the person was using. It does this at most once per tab and within 3 seconds, to avoid competing with them for focus.
- **Frames and shadow DOM:** the link search covers the accessible frames of the case and both open and closed shadow DOM, through `chrome.dom.openOrClosedShadowRoot`.
- **Failure messages:** expected errors, such as no network, no Salesforce login, a missing link or a blocked pop-up, say what to do next.

### Permissions

| Permission | Reason |
|---|---|
| `scripting` | Find the Jira link in the case and click it |
| `jira.linx.com.br` | Check the session, follow the Jira tab and open the first text search result |
| `suportelinx.lightning.force.com` | Follow the case tab and look for the link |
| `suportelinx--c.vf.force.com` | Look for the link in Visualforce frames inside the case |

The extension does not request the `tabs` permission: it can only see tab addresses on the domains above.

## Limitations

- The Jira tab may appear for a moment during login.
- Login depends on the case layout and on the link text.
- Text searches containing quotation marks are not handled.
- The addresses, the AUTO project and the Jira filter are hardcoded.

## Structure

```text
manifest.json    Extension configuration (Manifest V3)
popup.html/.js   Interface and search entry point
login.html/.js   Starts the session through the case
content.js       Opens the first text search result
config.js        Case configuration and session check
styles.css       Styles for the popup and the login page
icons/           Extension icons
docs/            Images used in this README
```

## Configuration

The extension comes already configured. If the case or the link text changes, update `LOGIN_CONFIG` in `config.js` and reload the extension in `chrome://extensions`:

| Field | Content |
|---|---|
| `caseUrl` | Address of a case that contains the Jira link, in the format `https://suportelinx.lightning.force.com/lightning/r/Case/ID/view` |
| `linkText` | Text of the Jira link, as shown in the case |

The case address grants no access by itself: it only opens for people who already have a login to Linx's Salesforce.

## Installation

Requires Chrome 103 or later.

1. Download or clone this repository.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the project folder.
4. Log in to Linx's Salesforce in the same browser and search from the extension icon.

## Technologies

Plain JavaScript, HTML and CSS with the Chrome extension APIs (Manifest V3). No dependencies and no build step.

## Author

Samuel Zanatta: [LinkedIn](https://www.linkedin.com/in/samuelzanatta/)

No usage license has been defined for this project.
