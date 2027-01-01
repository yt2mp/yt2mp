<div align="center">

<img src=".github/assets/icon.png" alt="yt2mp" width="112" height="112">

# yt2mp

**Cole um link, fique com o arquivo.**
Um app gratuito para desktop que baixa do YouTube, Spotify, Deezer, TikTok, Instagram, X e Twitch,
converte para 34 formatos e tem um navegador embutido. Sem conta, sem servidor, sem anúncios.

[![versão](https://img.shields.io/github/v/release/yt2mp/yt2mp?style=flat-square&labelColor=15131a&color=2b2830)](https://github.com/yt2mp/yt2mp/releases/latest)
[![licença](https://img.shields.io/badge/licença-GPL--3.0-2b2830?style=flat-square&labelColor=15131a)](LICENSE)
[![CI](https://img.shields.io/github/actions/workflow/status/yt2mp/yt2mp/ci.yml?style=flat-square&labelColor=15131a&label=CI)](https://github.com/yt2mp/yt2mp/actions/workflows/ci.yml)

[English](README.md) | [Türkçe](README.tr.md) | [Español](README.es.md) | **Português** | [Русский](README.ru.md)

[Site](https://yt2mp.albis.dev) | [Baixar](https://github.com/yt2mp/yt2mp/releases/latest) | [Relatar um erro](https://github.com/yt2mp/yt2mp/issues)

<img src=".github/assets/app-video.webp" alt="yt2mp buscando um vídeo do YouTube, com as opções de MP3 e qualidade de vídeo" width="100%">

</div>

## Download

| Plataforma | Arquivo |
|---|---|
| Windows | `yt2mp_x.y.z_x64-setup.exe` (por usuário, atualiza sozinho) ou `yt2mp_x.y.z_x64_en-US.msi` (para todo o computador) |
| Linux | `yt2mp_x.y.z_amd64.deb` (Debian, Ubuntu, Mint), `yt2mp-x.y.z-1.x86_64.rpm` (Fedora) or `yt2mp_x.y.z_amd64.AppImage` |
| Android | [`yt2mp_0.8.3_android.apk`](https://github.com/yt2mp/yt2mp/releases/tag/v0.8.3) |

Tudo está na **[versão mais recente](https://github.com/yt2mp/yt2mp/releases/latest)**.

## O que faz

- **Baixa.** Um vídeo, uma playlist, uma música, álbum ou playlist do Spotify ou Deezer (buscada no
  YouTube Music), um TikTok, um reel, uma publicação ou uma gravação de live da Twitch.
  Escolha MP3 (128, 192 ou 320 kbps) ou uma qualidade de vídeo e pronto. Cada qualidade mostra o tamanho real do
  arquivo que você vai receber.
- **H.264 ou AV1.** O H.264 toca em qualquer lugar. O AV1 dá a mesma imagem com até metade
  dos bytes, mas PCs antigos engasgam. Uma chave escolhe e os tamanhos acompanham.
- **Converte.** Solte qualquer vídeo, música ou imagem e converta para um de 34 formatos.
  Corte, redimensione, troque o codec, silencie, normalize o volume. Tudo local, com o
  ffmpeg incluído.
- **Achar na página.** Dê um artigo ou uma listagem que não seja vídeo e ele extrai o que
  for baixável.
- **Busca com IA.** Descreva a música ou o vídeo que procura e ele encontra no YouTube.
- **Navegador embutido.** Abas dentro do app, com um botão Baixar que envia a página atual
  ao downloader (Windows).
- **Histórico.** Tudo o que você baixou, a um clique de baixar de novo.
- **E mais.** Legendas e capas separadas, todas as imagens de uma página, um QR code de qualquer link.

<table>
  <tr>
    <td width="50%"><img src=".github/assets/app-list.webp" alt="Listas: escolha as músicas e baixe todas de uma vez"><br><sub>Listas: escolha as músicas e baixe todas de uma vez</sub></td>
    <td width="50%"><img src=".github/assets/app-post.webp" alt="Posts: todas as fotos e vídeos de uma só vez"><br><sub>Posts: todas as fotos e vídeos de uma só vez</sub></td>
  </tr>
  <tr>
    <td><img src=".github/assets/app-ai.webp" alt="IA: descreva e ela encontra o vídeo"><br><sub>IA: descreva e ela encontra o vídeo</sub></td>
    <td><img src=".github/assets/app-convert.webp" alt="Converter: 34 formatos, no seu computador"><br><sub>Converter: 34 formatos, no seu computador</sub></td>
  </tr>
</table>

<sub>Imagens feitas com listas e posts de exemplo. Filme: [Spring](https://studio.blender.org/films/spring/) © Blender Foundation, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).</sub>

## Outros repositórios

| Parte | Onde |
|---|---|
| Página web (Next.js) | [yt2mp/yt2mp-web](https://github.com/yt2mp/yt2mp-web) |
| App Android (Kotlin, Compose) | [yt2mp/yt2mp-APK](https://github.com/yt2mp/yt2mp-APK) |

## Software incluído

O instalador traz três ferramentas junto com o app. Nenhuma é proprietária.

| Ferramenta | Licença | Para quê |
|---|---|---|
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | Unlicense | extração e download |
| [FFmpeg](https://ffmpeg.org/) | GPL | juntar, codificar MP3, converter |
| [QuickJS-ng](https://github.com/quickjs-ng/quickjs) | MIT | o ambiente JavaScript que o yt-dlp precisa para o YouTube |
| [Deno](https://github.com/denoland/deno) | MIT | opcional: faz o mesmo trabalho mais rápido (só no Windows) |

Fontes e oferta do código-fonte do FFmpeg: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Privacidade

Não há conta, nem análise de uso, nem rastreamento, e nada é enviado aos mantenedores. O app
só fala com outros serviços quando você pede, e só com o que o pedido precisa:

- O link que você cola vai para o site a que pertence, para buscar o arquivo.
- A **busca com IA** envia as palavras que você digitou, e a checagem do Spotify e Deezer o título,
  artista e duração da música, para o servidor deste projeto, que repassa ao
  [Groq](https://groq.com) e não guarda cópia. Nada, se você não usar nenhuma das duas. Com
  sua própria chave do Groq (Ajustes, IA) o app fala direto com o Groq.
- A verificação de atualização pergunta ao GitHub se existe uma versão nova.
- Se você deixar o app usar a sessão de um navegador (Instagram e TikTok exigem para a
  maioria dos posts), os cookies ficam no seu computador e vão só para o site a que pertencem.

Downloads, histórico e ajustes ficam só no seu computador. Os recursos de IA têm uma cota
diária pequena nas chaves compartilhadas (5 buscas e 5 checagens de músicas a cada 24
horas); sua própria chave gratuita do Groq remove o limite.

## Política de assinatura de código

O instalador do Windows **ainda não está assinado**. Pedimos a assinatura gratuita para
projetos de código aberto da [SignPath Foundation](https://signpath.org/), que pediu mais
adoção pública antes, então pediremos de novo quando o projeto crescer. Quando houver um
certificado, esta seção dirá isso e cada versão será assinada após uma aprovação manual.

- **Papéis:** [Albis0](https://github.com/Albis0) é o autor, committer, revisor e aprovador
  de cada versão.
- **Builds:** as versões são compiladas pelo GitHub Actions a partir do código público deste
  repositório, e somente dele ([`release.yml`](.github/workflows/release.yml)).
- **As atualizações dentro do app** já são assinadas criptograficamente, e o app recusa
  qualquer coisa que não seja.
- **Privacidade:** este programa não transferirá informações a outros sistemas em rede, a
  menos que o usuário ou a pessoa que o instala ou opera peça especificamente. Veja
  [Privacidade](#privacidade).

Até lá, o Windows SmartScreen avisa na primeira execução. É um certificado que falta, não
uma ameaça detectada.

## Alertas de antivírus

O instalador inclui yt-dlp e ffmpeg e, por ser um `.exe` sem assinatura que executa esses
programas, alguns antivírus o marcam por heurística. É comum em wrappers do yt-dlp e é um
falso positivo. Compare o SHA-256 da página da versão com o arquivo que você baixou e, se
quiser, informe a detecção ao fabricante como falso positivo.

## Aviso legal

Este é um software livre oferecido **"como está", sem nenhuma garantia** (veja a
[licença](#licença)). Você é o único responsável pelo uso que faz dele e pelo que baixa.
Baixar do YouTube pode violar [os termos de serviço dele](https://www.youtube.com/t/terms);
baixe apenas o que você tem direito de guardar (seus próprios envios, domínio público,
Creative Commons ou conteúdo permitido) e respeite a lei de direitos autorais do seu país.
Os autores não respondem por mau uso, perda de dados, ações contra contas ou outros danos.
É para uso pessoal, não para violar direitos autorais.

## Licença

[GNU General Public License v3.0 ou posterior](LICENSE). Use, estude, modifique e
redistribua; todo derivado distribuído deve continuar aberto sob a GPL.

## Desenvolver, contribuir, relatar

Os passos de compilação estão em [app/README.md](app/README.md#develop). Pull requests são
bem-vindos; leia antes o [CONTRIBUTING](.github/CONTRIBUTING.md). A participação segue o
[Código de Conduta](.github/CODE_OF_CONDUCT.md). Achou um problema de segurança? Não abra um
issue público; veja [SECURITY](.github/SECURITY.md).
