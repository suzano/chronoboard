# Como contribuir com o ChronoBoard

Obrigado por considerar contribuir com o ChronoBoard. Este guia descreve o processo básico. As regras marcadas como [A DEFINIR] ainda serão decididas.

## Antes de começar

- Leia o [README.md](README.md), principalmente as seções de Escopo e Riscos.
- Verifique se a sua ideia está dentro do escopo da primeira versão. Funcionalidades fora do escopo inicial (como integração com sistemas da escola e contas de usuário) devem ser discutidas antes de implementadas.
- Abra uma issue para descrever o problema ou a melhoria antes de enviar código.

## Fluxo de contribuição

1. Faça um fork do repositório.
2. Crie uma branch com nome descritivo, por exemplo `feature/avisos-sonoros`.
3. Faça as alterações e teste-as no Chrome, no Windows, conforme o ambiente principal previsto.
4. Envie um pull request com descrição clara do problema e da solução.

Fluxo de revisão, número de aprovações necessárias e política de merge: [A DEFINIR].

## Padrões de código

- Linguagem: HTML, CSS e JavaScript puros, em um único arquivo, sem frameworks (decisão registrada na Etapa 3).
- Padrões de nomenclatura, formatação e comentários: [A DEFINIR].
- Testes automatizados e cobertura mínima: [A DEFINIR].

## Precisão dos avisos

Qualquer alteração que afete o disparo dos avisos deve manter a margem de erro de 1 segundo definida como critério de sucesso. Descreva no pull request como essa margem foi verificada.

## Segurança e dados

Não inclua senhas, tokens ou dados pessoais em commits, issues ou exemplos. Use placeholders quando necessário.

## Licença

Ao contribuir, você concorda que sua contribuição será distribuída sob a [licença MIT](LICENSE).
