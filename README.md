# B-Side

[![CI](https://github.com/ruimendes29/B-Side/actions/workflows/ci.yml/badge.svg)](https://github.com/ruimendes29/B-Side/actions/workflows/ci.yml)

Um jogo de música no browser: adivinha o ano de músicas aleatórias. Toca um excerto (10 s por defeito). Quando carregas em **Revelar**, a carta vira e mostra o artista, o ano e o título.

As músicas e os excertos de 30 s vêm da **Deezer**. Não é preciso conta nem configuração.

**Jogar online:** https://b-side-game.vercel.app

## Como abrir

```sh
./start.sh
```

Depois abre **http://127.0.0.1:8888/**. Na primeira vez, o script instala as dependências (`npm install`). O site é feito em React + TypeScript com Vite: `npm run build` gera o site estático em `dist/`, que pode ser alojado em qualquer servidor estático. O Vercel faz o build sozinho a cada push (ver `vercel.json`). `npm test` corre os testes.

## Desenvolvimento

Precisa de Node.js LTS.

```sh
npm ci          # instala as dependências do package-lock.json
npm run dev     # servidor de desenvolvimento em http://127.0.0.1:8888/
npm test        # testes (Vitest)
npm run build   # verificação de tipos (tsc) e build de produção em dist/
```

Cada push e pull request para `main` corre `npm ci`, `npm run build` e `npm test` no GitHub Actions ([.github/workflows/ci.yml](.github/workflows/ci.yml)).

## Categorias

Antes de cada música é sorteada uma categoria. Escolhe o lado no início (ou nas definições):

| Cor | Lado A · Iniciante | Lado B · Experiente |
|---|---|---|
| Rosa | Quem canta? (3 opções) | Escreve quem canta |
| Amarelo | O mais perto ganha (o ano mais próximo, até 10 anos) | Ano exato |
| Azul | Cápsula do tempo: o que aconteceu nesse ano? (3 opções, anos afastados) | Cápsula do tempo (4 opções, anos próximos) |
| Laranja | Qual é o título? (4 opções) | Título da música |
| Roxo | Completar a letra | Completar a letra |
| Vermelho | Duelo de êxitos: mais ou menos ouvida do que outra música? | Pódio: em que lugar fica entre três músicas? |
| Turquesa | Ao contrário ou Dois segundos: quem canta? (3 opções) | Ao contrário ou Dois segundos: escreve o título |

Cada cor é a mesma pergunta nos dois lados, mais apertada no lado B. A letra sai mais vezes, a última categoria não se repete e as que não saem há mais rondas têm mais hipóteses. No Duelo e no Pódio, as outras músicas são escolhidas ao acaso entre as que ainda não tocaram: da mesma playlist (língua e década) ou, no modo por artista, das 50 mais ouvidas dele. Em "Ao contrário" o excerto toca de trás para a frente e em "Dois segundos" só se ouve isso; ao revelar, toca normalmente. Os acontecimentos da Cápsula do tempo estão em `src/categories/events.ts`. No Duelo e no Pódio, a pergunta diz a fonte: o **total de sempre no Spotify** (do [kworb.net](https://kworb.net/spotify/), que o atualiza todos os dias; a API do Spotify não dá esse número) ou, se faltar o total de alguma das músicas, o *rank* da **Deezer**, que mede audições recentes. O kworb não tem muitos artistas portugueses antigos. Ao revelar, a carta mostra a resposta certa dessa categoria.

## Jogar na TV

Abre `/tv` na TV e entra com o telemóvel pelo código. Há sempre um só anfitrião, que comanda o jogo.

- **Fechar o browser não tira ninguém do jogo.** O jogador fica como "Desligado", com uma roda a girar no lugar do nome, e volta ao mesmo lugar e aos mesmos pontos quando reabrir. Sai de vez ao fim de 10 minutos, ou logo se carregar em "Sair do jogo".
- **Escolher a categoria:** no telemóvel, em "Próxima categoria", o anfitrião pode escolher a da ronda seguinte. Vale uma vez; depois volta ao sorteio. Se nenhuma música der para ela, a categoria é sorteada e a TV avisa. Não existe no modo Party.
- **Passar o anfitrião:** em "Jogadores", o anfitrião carrega em "Tornar anfitrião". Se o anfitrião ficar desligado 30 segundos, passa para o jogador ligado que entrou primeiro.
- As regras da base de dados estão em `database.rules.json` e publicam-se à mão na consola do Firebase. Publica-as antes de uma versão que as altere.

### Sem TV

Abre `/host` ("Só telemóveis" no topo do site) no telemóvel do anfitrião, escreve o nome e carrega em "Criar jogo". Esse telemóvel faz de TV: mostra o QR, toca a música e mostra as respostas de todos, e o anfitrião também joga nele. Os outros entram em `/j/CODIGO`, como no modo TV.

- As respostas de todos, os votos e o tabuleiro do Party aparecem em todos os telemóveis.
- O ecrã fica ligado sozinho, quando o browser deixa. Se o anfitrião sair ou recarregar a página, o jogo acaba para todos.

### Modo Party

O anfitrião escolhe **Party** em "Músicas", nas definições do jogo no telemóvel. **Todos** respondem a todas as perguntas, com a categoria e o artista sorteados, depois de um "3, 2, 1" e com tempo limitado. Todos os que acertam lançam o dado, ao mesmo tempo, e andam com o peão no tabuleiro: um anel de 30 casas com seis alcovas, cada uma com duas entradas e um queijinho. O centro serve apenas de partida. Depois de sair, ninguém pode voltar ao centro ou atravessá-lo. O primeiro passo é para um dos seis queijinhos à escolha. Ganha quem juntar os 6 queijinhos primeiro.

| Queijinho | Pergunta |
|---|---|
| Rosa | O álbum mais famoso: o mais ouvido no Spotify, somando todas as músicas · **rapidez** |
| Amarelo | Em que ano saiu? Ganha quem ficar mais perto |
| Azul | Ao contrário: que música é? |
| Laranja | Dois segundos: que música é? · **rapidez** |
| Laranja | Boca fechada: em equipa, um cantarola e os colegas adivinham a música · **rapidez** |
| Roxo | Completar a letra: escreve-se o fim de um verso que não se ouve no excerto |
| Vermelho | O maior êxito: qual destas quatro é a mais ouvida no Spotify? · **rapidez** |

- **Lançar o dado:** quem acerta lança o dado com um gesto rápido no telemóvel. Anda o número exato de casas, em qualquer sentido, sem repetir casas no mesmo lançamento. Podes circular pelas oito casas de uma alcova para ficares perto do mesmo queijinho. Após 15 segundos de inatividade, o jogo decide por ti.
- **Casa de queijinho:** quem lá parar escolhe o artista e a pergunta é da cor da casa. Todos respondem, mas ele só ganha o queijinho se acertar e pelo menos um dos outros falhar (não responder é falhar). Um queijinho já conquistado funciona como uma casa normal.
- **Vários em queijinhos:** jogam à vez, pela ordem de quem acertou primeiro.
- **Artistas:** um artista já escolhido num queijinho não se repete no mesmo jogo, seja por quem for.
- **Letra:** conta logo quem escrever as palavras certas, sem ligar a acentos nem pontuação. As outras respostas decidem-nas os votos, antes de o anfitrião continuar.
- **Casas especiais:** dado (lança-se outra vez, 6 casas), ajuda (3) e +2 pontos (3). A ajuda fica guardada até à próxima pergunta em que sirva: nas opções tira metade das erradas e na letra dá a primeira letra de cada palavra. Só se guarda uma.
- **Definições:** as décadas, as línguas e a fama escolhem as músicas das rondas normais. Nos queijinhos conta só a fama, dentro do artista escolhido.
- **Sair do queijinho:** quem conquista um queijinho lança o dado e tem de sair da casa, salvo se já tiver os seis. Se não o conquistar, fica na casa até voltar a ter direito a lançar o dado. Para tentar de novo tem de sair e voltar a entrar.
- **Pontos:** 1 por acertar; na rapidez, 3 para o primeiro, 2 para o segundo e 1 para os outros. Conta a hora do servidor. Só desempatam.
- **Equipas:** com 4 ou mais jogadores ligados, de 4 em 4 rondas joga-se Lado A contra Lado B. O lado com maior parte a acertar ganha 2 pontos para cada um (num empate, os dois), e lançam o dado os que acertaram desse lado.
- **Boca fechada:** só nas rondas de equipa. Um jogador cantarola a música sem abrir a boca e só a equipa dele responde. Se alguém adivinhar, a equipa ganha 2 pontos e quem cantarolou lança o dado. Se não conhecer a música, pode trocá-la até 3 vezes. Têm 45 segundos.
- Se quem ia jogar se desligar, o jogo segue sozinho ao fim de 15 segundos; o anfitrião também pode seguir sem esperar.

As regras estão em `src/multiplayer/party.ts` e os dados das perguntas em `src/services/PartyService.ts`.

## Escolher as músicas

**Décadas** (modo por defeito, por língua e década)
- **Décadas:** escolhe uma ou mais.
- **Línguas:** cada língua tem um peso. A percentagem ao lado é a probabilidade de a próxima música ser dessa língua. Por exemplo, Inglês 90 e Português 10 dão 90% / 10%. Com "+ Adicionar língua" podes juntar Português (Brasil), Espanhol, Francês, Italiano ou Alemão. Por defeito é 50% Inglês e 50% Português (Portugal). Portugal e Brasil são grupos separados: cada um tem a sua percentagem, as suas playlists e a sua própria fama relativa.
- Como funciona: para cada língua e década, o site pesquisa playlists públicas da Deezer (ex.: "portugal anos 80", "mpb anos 80", "80s hits"). Só usa as que têm no título sinais dessa língua. Antes de tocar, cada música é confirmada pelo título e pelo país do artista, segundo o MusicBrainz. Assim, Rosalía (Espanha) não entra como música portuguesa, e um artista brasileiro não entra em Portugal (nem o contrário). Quando o MusicBrainz não sabe o país do artista ou demora mais de 3 segundos, o site pergunta à **Wikidata** (país de origem, nacionalidade ou, em último caso, a descrição, ex.: "São-Toméan musical duo"). Em Portugal e no Brasil, um artista sem país conhecido fica de fora, porque só o país os distingue. No inglês são aceites artistas de países sem língua na lista, como ABBA ou Kygo. Em contrapartida, uma música em inglês de um artista espanhol ou português (ex.: Shakira) fica de fora do inglês.

**Playlist:** cola o link de uma playlist da Deezer.

**Fama:** filtra as músicas pouco conhecidas. A Deezer dá a cada faixa um *rank* conforme é ouvida, mas uma música portuguesa conhecida tem muito menos ouvintes do que um êxito americano. Por isso cada música é comparada só com as outras da mesma língua e década (ou da mesma playlist): **Conhecidas** aceita as 50% mais ouvidas desse grupo, **Só êxitos** as 20%, **Todas** não filtra. Os ranks vistos ficam guardados no browser e a comparação fica mais certa à medida que se joga.

### Adicionar outra língua

Junta uma entrada a `LANGUAGE_DEFINITIONS` em [src/languages/definitions.ts](src/languages/definitions.ts):

```ts
nl: {
  name: 'Neerlandês',
  code: 'NL',
  queries: (d) => [`nederlandstalige hits jaren ${String(d).slice(2)}`],
  must: /nederland|hollands|🇳🇱/i,
  words: 'de het een en ik je jij mijn liefde niet met voor zijn',
  countries: 'NL',
},
```

## Modo por artista

Em "Músicas", escolhe **Artistas**, pesquisa um ou mais artistas e adiciona-os (até 10). Só tocam músicas deles, e as categorias passam a ser sobre o artista, com as mesmas cores:

| Cor | Lado A · Iniciante | Lado B · Experiente |
|---|---|---|
| Rosa | Qual é o álbum? | Nome do álbum |
| Amarelo | O mais perto ganha | Ano exato |
| Azul | Cápsula do tempo (3 opções) | Cápsula do tempo (4 opções) |
| Laranja | Idade do artista (5 anos de margem) | Idade do artista (2 anos de margem) |
| Roxo | Completar a letra | Completar a letra |
| Vermelho | Mais ou menos ouvida do que outra música do artista? | Pódio |
| Turquesa | Ao contrário ou Dois segundos: que música é? (4 opções) | Ao contrário ou Dois segundos: escreve o título |

- As músicas, os excertos e a fama vêm da Deezer (as mais ouvidas de cada artista). Os **álbuns de estúdio**, a sua ordem, o ano original e o número da faixa vêm do **MusicBrainz**, porque a Deezer mistura álbuns de estúdio com edições de aniversário, ao vivo e compilações, e dá muitas vezes o ano da reedição. Se o MusicBrainz estiver em baixo, joga-se na mesma: o ano vem do iTunes e da Deezer e não saem as perguntas do álbum e da idade.
- Só entram músicas que saíram num álbum de estúdio. O ano é o do álbum.
- "Completar o refrão" mostra o verso que mais se repete na letra (do LRCLIB) com as últimas 2 ou 3 palavras em branco. A letra é lida no momento e não é guardada.
- Se uma categoria não tiver dados para aquela música (ex.: sem refrão claro ou menos de 3 álbuns), o site sorteia outra.
- A primeira música de cada artista demora uns segundos (o MusicBrainz aceita um pedido por segundo); as seguintes preparam-se enquanto se joga.

## Artistas bloqueados

Para que as músicas de um artista não voltem a aparecer, bloqueia-o de três maneiras:
- nas definições, em **Artistas bloqueados** (escreve o nome e carrega em Bloquear);
- na carta revelada, no botão **Bloquear <artista>**;
- no histórico, no botão ao lado do ano.

Também ficam de fora os duetos e as participações ("feat.") desse artista. A comparação ignora maiúsculas, acentos e palavras de ligação ("Xutos e Pontapés" = "Xutos & Pontapés"). Para desbloquear, carrega no × ao lado do nome nas definições.

## O ano

A Deezer dá muitas vezes o ano de uma compilação ou reedição. Por isso, o site procura também o ano original no **iTunes** (pesquisa pública da Apple, loja portuguesa) e mostra o ano mais antigo que encontrar. Se o iTunes não conhecer a música, pergunta ao **MusicBrainz**, que é mais lento e às vezes não responde. Nas músicas internacionais quase sempre acerta. Nas portuguesas mais antigas os dados são mais pobres e às vezes aparece o ano de uma compilação.

## Atalhos

| Tecla | Ação |
|---|---|
| Espaço | Tocar / parar |
| R | Ouvir outra vez |
| Enter | Revelar / próxima |
| N ou → | Próxima música |

## Ficheiros

- `index.html`, `src/main.tsx`, `src/App.tsx`, `src/style.css`: página e interface
- `src/components/`: componentes React (carta, controlos, histórico, barra de progresso) e `settings/` com um painel por secção das definições
- `src/hooks/useGame.ts`: lógica do jogo (escolher, tocar e revelar músicas, sorteio das categorias)
- `src/hooks/useSettings.ts`: definições guardadas e a sua migração
- `src/categories/`: categorias como classes (`Category.ts`) e os lados A/B (`sides.ts`), normais e do modo por artista
- `src/languages/`: classe `Language`, as línguas (`definitions.ts`) e o `LanguageService` (detetor de língua, país do artista, sorteio)
- `api/hear.ts`: ouve o excerto para a letra. Com a variável `GROQ_API_KEY` no Vercel usa o Whisper da Groq, para todos os aparelhos. Sem ela, ou se falhar, cada aparelho corre o Whisper no browser, menos o iPhone e o iPad (o iOS fecha a página por memória), que usam o processador da função (11 a 50 s). Em desenvolvimento (`npm run dev`) não existe.
- `src/services/`: Deezer (JSONP), iTunes (ano original), MusicBrainz, Wikidata, LRCLIB (refrão), modo por artista, artistas bloqueados, leitor de áudio e `TrackPicker` (escolha da próxima música) e `TrackPool` (reserva de 3 músicas já escolhidas, guardada no browser)
- `src/lib/`: funções auxiliares, percentagens das línguas e fila de pedidos com pausa

As definições e o histórico ficam guardados no `localStorage` do browser.
