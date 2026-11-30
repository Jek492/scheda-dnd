# Scheda D&D: web app

## File
- `index.html`: l'app
- `manifest.webmanifest`, `sw.js`: rendono l'app installabile e la fanno funzionare offline
- `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`: icone

## Pubblicare su GitHub Pages (gratis)
1. Su github.com: **New repository** → nome `scheda-dnd` → Public → **Create repository**.
2. **uploading an existing file** → carica tutti i 6 file (non questo LEGGIMI, che è facoltativo) → **Commit changes**.
3. **Settings → Pages** → Source: **Deploy from a branch** → Branch: `main`, cartella `/ (root)` → **Save**.
4. Dopo 1–2 minuti l'app è su `https://TUONOME.github.io/scheda-dnd/`.

## Installare sull'iPad
Safari → apri l'indirizzo → **Condividi → Aggiungi alla schermata Home**. Si apre a schermo intero, con la sua icona, anche offline.

## Sincronizzazione
App → **Impostazioni → Sincronizzazione tra dispositivi**. Serve un token GitHub *fine-grained* con **Gists: Read and write**. Usa lo stesso token su ogni dispositivo.

## Portare i personaggi da claude.ai
Nella vecchia scheda su claude.ai: Impostazioni → **Esporta backup completo**. Nella web app: Impostazioni → **Importa backup**. Il personaggio di esempio sparisce da solo appena arrivano i tuoi.

## Aggiornare l'app
Ricarica `index.html` nel repository. Cambia anche `VERSION` in `sw.js` (es. `v2`) così gli iPad prendono subito la nuova versione.
