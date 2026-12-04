# Scheda D&D: web app

## 👉 [Apri l'app](https://jek492.github.io/scheda-dnd/)

## ✨ [Apri Scheda DnD Sbrecia](https://scheda.sbrecia.workers.dev/) (nuova interfaccia, su Cloudflare: vedi [CLOUDFLARE.md](CLOUDFLARE.md))

La versione 1 è salvata nel ramo `v1`.

Indirizzo: **https://manicpeach492.github.io/scheda-dnd/**

## File
- `index.html`: l'app
- `manifest.webmanifest`, `sw.js`: rendono l'app installabile e la fanno funzionare offline
- `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`: icone

## Installa su iPad
Safari → apri l'indirizzo → **Condividi → Aggiungi alla schermata Home**. Si apre a schermo intero, con la sua icona, anche offline.

## Sincronizzazione
App → **Impostazioni → Sincronizzazione tra dispositivi**. Serve un token GitHub *fine-grained* con **Gists: Read and write**. Usa lo stesso token su ogni dispositivo.

## Aggiornare l'app
Ricarica `index.html` nel repository. Cambia anche `VERSION` in `sw.js` (es. `v2`) così gli iPad prendono subito la nuova versione.
