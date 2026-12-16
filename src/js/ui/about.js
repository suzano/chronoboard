import { h } from './form-controls.js';

// Dados fixos do aplicativo, usados na seção Sobre e no rodapé. A versão precisa acompanhar o package.json.
export const APP_INFO = Object.freeze({
  name: 'ChronoBoard', // nome do aplicativo
  version: '0.1.0', // versão, igual à do package.json
  author: 'Suzano Bitencourt', // desenvolvedor responsável pelo código e titular dos direitos
  license: 'MIT', // nome da licença de distribuição
  description: 'Cronômetro visual e personalizável para provas e apresentações.', // finalidade do aplicativo
  platform: 'Navegador web (HTML, CSS e JavaScript)', // tecnologia em que roda
  storage: 'localStorage e IndexedDB, no próprio navegador', // onde os dados ficam guardados
});

// Arte ASCII exibida na primeira coluna da seção Sobre, com um relógio.
const ASCII_CLOCK = [
'                @@@@@@@@@@@              ',
'                @@@@@@@@@@@              ',
'                   @@@@@           @@    ',
'              @@@@@@@@@@@@@@@    @@@@@@  ',
'           @@@@@@@@@@@@@@@@@@@@@  @@@@@@ ',
'           @@@@@@@@     @@@@@@@@@@@  @@  ',
'           @@@       @@@@    @@@@@@@     ',
'                     @@@@@@@@  @@@@@@    ',
'    @@@@             @@@@@@@@@@ @@@@@@   ',
'    @@@@@            @@@@@@@@@@@ @@@@@@  ',
'  @@@@@@@@           @@@@@@@@@@@  @@@@@  ',
' @@@@@@@@@@          @@@@@@@@@@@@ @@@@@  ',
' @@@@@@@@@@@                      @@@@@  ',
'    @@@@@                         @@@@@  ',
'    @@@@@@                       @@@@@@  ',
'     @@@@@@                     @@@@@@   ',
'      @@@@@@                   @@@@@@    ',
'       @@@@@@@               @@@@@@@     ',
'         @@@@@@@@@@     @@@@@@@@@@       ',
'           @@@@@@@@@@@@@@@@@@@@@         ',
'               @@@@@@@@@@@@@             '
].join('\n'); // juntadas em um único texto com quebras de linha, para uma única área pré-formatada

// Ano atual, usado no texto de copyright.
export function currentYear() {
  return new Date().getFullYear(); // ano do sistema, atualizado automaticamente
}

// Texto de copyright exibido no rodapé global, sem link.
export function copyrightText(year = currentYear()) {
  return `Copyright © ${year} ${APP_INFO.author}. Distribuído sob a Licença ${APP_INFO.license}.`; // texto exato pedido pelo cliente
}

// Rodapé global, exibido em todas as abas e sempre no fim da página.
export function createFooterNode() {
  return h('footer', { class: 'app-footer', text: copyrightText() }); // texto simples, sem link, centralizado pelo CSS
}

// Seção Sobre: arte ASCII à esquerda e informações do aplicativo à direita, no estilo do neofetch.
// O copyright não aparece aqui, pois já consta no rodapé global.
export function createAboutPanel() {
  const rows = [
    ['Aplicativo', APP_INFO.name],
    ['Versão', APP_INFO.version],
    ['Desenvolvedor', APP_INFO.author],
    ['Licença', APP_INFO.license],
    ['Plataforma', APP_INFO.platform],
    ['Armazenamento', APP_INFO.storage],
    ['Finalidade', APP_INFO.description],
  ]; // pares de rótulo e valor exibidos na coluna de informações

  const headerText = `${APP_INFO.author} @ ${APP_INFO.name}`; // linha de título, no estilo "usuário @ máquina" do neofetch
  const separator = '-'.repeat(headerText.length); // linha separadora com o mesmo comprimento do título

  return h(
    'section',
    { class: 'panel about' }, // painel padrão, ocupando toda a largura disponível
    h('h2', { text: 'Sobre' }),
    h(
      'div',
      { class: 'about-body' }, // duas colunas: arte à esquerda, informações à direita
      h('pre', { class: 'ascii-art', 'aria-hidden': 'true', text: ASCII_CLOCK }), // arte decorativa, ocultada de leitores de tela
      h(
        'div',
        { class: 'about-info' }, // coluna das informações
        h('p', { class: 'about-header', text: headerText }), // título da coluna
        h('p', { class: 'about-separator', 'aria-hidden': 'true', text: separator }), // separador decorativo
        h(
          'dl',
          { class: 'about-list' }, // lista de definição: rótulo à esquerda, valor à direita
          ...rows.flatMap(([term, value]) => [h('dt', { text: term }), h('dd', { text: value })]),
        ),
      ),
    ),
  );
}
