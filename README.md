# ChronoBoard

Cronômetro visual e personalizável para provas e apresentações, que mostra o tempo restante em marcos configuráveis.

![Status](https://img.shields.io/badge/status-ideia-lightgrey)
![Licença](https://img.shields.io/badge/licen%C3%A7a-MIT-blue)
![Plataforma](https://img.shields.io/badge/plataforma-web-informational)
<!-- Placeholders do shields.io: ajuste ou remova conforme o repositório evoluir -->

## Sumário

- [Descrição](#descrição)
- [Pré-requisitos](#pré-requisitos)
- [Instalação e início rápido](#instalação-e-início-rápido)
- [Uso](#uso)
- [Arquitetura](#arquitetura)
- [Referência de configuração](#referência-de-configuração)
- [Escopo](#escopo)
- [Roadmap](#roadmap)
- [Riscos](#riscos)
- [Contribuição](#contribuição)
- [Licença](#licença)
- [Lacunas e premissas](#lacunas-e-premissas)

## Descrição

Nos dias de prova, o professor costuma escrever no quadro o horário de início e de término e desenhar um gráfico que vai sendo pintado conforme o tempo passa. Em apresentações de projetos de formatura, a banca precisa de controle semelhante sobre o tempo total e o tempo de fala de cada membro na arguição.

O ChronoBoard substitui esse desenho manual por uma página web. O operador (professor, coordenador ou auxiliar) cria um evento, define início e término, adiciona avisos e blocos internos, e projeta a tela para a sala. A barra de progresso mostra o tempo restante e os avisos disparam no horário configurado, com mensagem e sinal (bip, som ou sinal luminoso na própria tela).

A ferramenta é genérica: os exemplos de prova e de formatura são apenas casos de uso.

## Pré-requisitos

- Computador com Windows e navegador Chrome (ambiente principal previsto).
- Projetor ou monitor conectado ao dispositivo que roda a página.
- Alto-falante no dispositivo para bip e som **[PREMISSA]**.
- Internet não é obrigatória para a versão local.
- Versões mínimas de sistema operacional e navegador: **[A DEFINIR]**.

## Instalação e início rápido

A versão local não exige instalação.

1. Baixe o arquivo `ChronoBoard.html` (nome provisório) e abra-o no Chrome com duplo clique.
2. Crie um evento, com título, início e término.
3. Adicione os avisos, com antecedência, mensagem e sinal.
4. Antes da prova ou apresentação, confira a configuração e exporte um arquivo de backup.
5. No dia, toque em **Play** ou **Iniciar**, ou use o atalho de teclado.

A versão hospedada, em endereço online, depende da escolha de hospedagem: **[A DEFINIR]**.

## Uso

**Exemplo 1: prova**

- Evento: Prova PCS3111
- Início: 10:00, com aviso "Podem começar a prova" e bip
- Avisos: 1 hora, 30 minutos, 15 minutos, 5 minutos e 1 minuto antes do término, cada um com mensagem e bip
- Término: 12:00, com mensagem de encerramento

**Exemplo 2: apresentação de projeto de formatura**

- Evento: Projeto de Formatura
- Início: 8:00, com aviso "Podem começar a apresentação"
- Avisos: 5, 2 e 1 minuto antes do término
- Término: 8:20
- Blocos de arguição, cada um com início, término, mensagem e bip:
  - Participante 1: 8:25 a 8:35
  - Participante 2: 8:40 a 8:50
  - Participante 3: 8:55 a 9:05

A barra de progresso mostra "Início" e "Término" nas extremidades e os avisos nas áreas internas. Ao tocar em Play ou Iniciar, a barra muda de uma cor para outra.

## Arquitetura

O sistema é uma página única (HTML, CSS e JavaScript puros), sem servidor e sem integrações externas. Os dados ficam no navegador e podem ser exportados e importados como arquivo de configuração.

```mermaid
flowchart LR
    Op["Operador<br/>(professor, coordenador ou auxiliar)"] -->|cria eventos e controla o cronômetro| App["ChronoBoard<br/>(página web)"]
    App -->|salva eventos| Store["Armazenamento do navegador"]
    App <-->|exporta e importa arquivo| File["Arquivo de configuração"]
    App -->|saída de vídeo| Proj["Projetor / tela da sala"]
    App -->|bip e som| Spk["Alto-falante do dispositivo"]
    Proj --> Audience["Alunos ou banca (observam)"]
```

Componentes principais:

- **Gerenciador de eventos:** cria, edita e exclui eventos, cada um com seu próprio operador.
- **Motor de tempo:** calcula o tempo restante e dispara os avisos com margem de erro de 1 segundo.
- **Interface de exibição:** barra de progresso, mensagens e sinal visual na tela projetada.
- **Persistência:** salva no navegador e permite exportar e importar o arquivo de configuração.

## Referência de configuração

Não há variáveis de ambiente, pois a aplicação não usa servidor nem credenciais.

Parâmetros de um evento:

| Campo | Descrição |
|---|---|
| Título | Nome do evento exibido na tela |
| Início / Término | Horários de início e fim do evento |
| Aviso | Tempo de antecedência, mensagem e sinal (bip, som ou luminoso) |
| Bloco interno | Início, término, mensagem e sinal de um trecho do evento |
| Atalhos de teclado | Iniciar/pausar e avançar aviso; teclas **[A DEFINIR]** |

Formato do arquivo de exportação: **[A DEFINIR]**.

## Escopo

**Dentro da primeira versão (MVP):**

- Criar eventos com título, início e término.
- Adicionar avisos com antecedência, mensagem e sinal.
- Criar blocos internos com início e término próprios.
- Exibir a barra de progresso e mudar a cor ao iniciar.
- Exportar e importar a configuração do evento.

**Critério de sucesso:** os avisos tocam no horário exato, com margem de erro de 1 segundo.

**Fora do escopo inicial:**

- Integração com sistemas da escola.
- Histórico de eventos, que exigiria contas e senhas por usuário.
- Contas e login de usuário **[PREMISSA]**.
- Controle compartilhado do mesmo evento por mais de uma pessoa (por enquanto, cada usuário controla somente o próprio evento; decisão a confirmar).
- Acompanhamento do cronômetro pelo celular dos alunos.

## Roadmap

1. Protótipo da tela de criação de eventos e da barra de progresso.
2. Sistema de avisos com bip, som e sinal luminoso na tela.
3. Blocos internos, como as arguições da banca.
4. Exportar e importar o arquivo de configuração.
5. Testes com professores em uma sala real e ajustes de legibilidade.

## Riscos

| Risco | Probabilidade | Impacto | Mitigação |
|---|---|---|---|
| Falha de som: o navegador bloqueia o áudio ou o alto-falante não funciona na sala | Média | Alto | Testar antes da prova; manter sinal visual como reserva |
| Perda de dados: o evento some por limpeza de cache ou troca de computador | Média | Médio | Exportar arquivo de backup antes de cada uso |
| Atraso no aviso: o computador está ocupado e o aviso sai com mais de 1 segundo de atraso | Baixa | Alto | Fechar outros programas e testar a configuração |
| Projetor sem legibilidade: cor ou tamanho da barra não aparecem bem à distância | Média | Médio | Teste de legibilidade na sala antes do uso |

## Contribuição

O projeto está aberto a contribuições. O passo a passo está em [CONTRIBUTING.md](CONTRIBUTING.md). Regras de revisão, padrões de código e testes ainda estão **[A DEFINIR]**.

## Licença

Este projeto é distribuído sob a [licença MIT](LICENSE). O nome do titular dos direitos autorais ainda está **[A DEFINIR]** no arquivo `LICENSE`.

## Lacunas e premissas

**Itens [A DEFINIR]:**

- Serviço de hospedagem da versão online.
- Versões mínimas de sistema operacional e navegador.
- Teclas dos atalhos de teclado.
- Formato do arquivo de exportação.
- Regras de contribuição (fluxo de revisão, padrões de código e testes), detalhadas em `CONTRIBUTING.md`.
- Nome do titular dos direitos autorais, no arquivo `LICENSE`.

**Premissas [PREMISSA]:**

- O bip e o som são tocados pelo alto-falante do dispositivo que roda a página.
- Login e contas de usuário ficam fora do escopo inicial.
- Windows com Chrome é o ambiente principal, por ser o padrão da maioria das salas.

**Pontos a confirmar:**

- A exclusão do controle compartilhado do evento foi dita como "a princípio".
- O nome ChronoBoard é provisório até a validação final.
- Os requisitos não funcionais de desempenho, segurança e disponibilidade ainda não foram definidos.
