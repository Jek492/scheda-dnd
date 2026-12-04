# Sbrecia su Cloudflare (gratis)

Sbrecia (la v2) gira su **Cloudflare Pages**: il sito e il piccolo server di sincronizzazione stanno nello stesso progetto e si aggiornano da soli a ogni modifica del repo. Le schede stanno in un database **D1**, protette da un codice segreto che scegli tu. La v1 resta su GitHub Pages com'è.

Nel repo:
- `sbrecia/`: l'app (è la cartella pubblicata);
- `functions/api/[[path]].js`: il server di sincronizzazione.

## Configurazione (una volta sola, circa 10 minuti)

Le voci del pannello di Cloudflare a volte cambiano nome: se non trovi qualcosa, cerca la parola tra parentesi.

1. **Account**: registrati gratis su https://dash.cloudflare.com.
2. **Database**: nel menu a sinistra apri **Storage & Databases → D1 SQL Database** → **Create**. Nome: `sbrecia`. Le tabelle le crea l'app da sola.
3. **Sito**: apri **Workers & Pages** → **Create** → scheda **Pages** → **Connect to Git** (o "Import an existing Git repository").
   - Autorizza GitHub e scegli il repo **scheda-dnd**.
   - Project name: `sbrecia` (diventa l'indirizzo `sbrecia.pages.dev`; se è già preso, scegli un altro nome).
   - Framework preset: **None**. Build command: **vuoto**. Build output directory: **`sbrecia`**.
   - **Save and Deploy**.
   - Se Cloudflare propone di creare un *Worker*, cerca il link per usare **Pages** ("Looking to deploy Pages?").
4. **Collega il database**: nel progetto apri **Settings → Bindings** → **Add** → **D1 database**.
   - Variable name: **`DB`** (maiuscolo).
   - Database: `sbrecia`.
5. **Codice segreto**: **Settings → Variables and Secrets** → **Add**.
   - Type: **Secret**. Name: **`ACCESS_CODES`**.
   - Value: un codice lungo che ricordi, per esempio 4 parole a caso (`drago-luna-zaino-ventuno`).
   - Puoi metterne più di uno separati da virgola: ogni codice ha le sue schede separate, utile per gli amici del gruppo.
6. **Rifai il deploy**, così prende database e codice: **Deployments** → sull'ultimo **⋯ → Retry deployment**.
7. **Prova**: apri `https://sbrecia.pages.dev` (o il nome che hai scelto) → ⚙ Impostazioni → Sincronizzazione → scrivi il codice → **Collega**.
   - Se manca qualcosa, l'app ti dice cosa (per esempio "manca il binding DB").

## Portare i personaggi dalla v1

Su un dispositivo, in Sbrecia: ⚙ Impostazioni → Sincronizzazione → **Importa i personaggi dalla v1**. Incolla il token GitHub che usavi nella v1 e tocca **Importa**. Il token serve solo per quella lettura e non viene salvato. I personaggi finiscono sul server e arrivano da soli agli altri dispositivi.

## Sugli altri dispositivi

Apri l'indirizzo `pages.dev`, Condividi → **Aggiungi alla schermata Home**, poi Impostazioni → Sincronizzazione → stesso codice → **Collega**.

## Limiti del piano gratuito

Indicativamente circa 100.000 richieste al giorno e circa 100.000 scritture al giorno sul database: molto sopra l'uso di una scheda personale. L'app controlla le novità ogni 5 secondi mentre la usi, ogni 20 secondi dopo 2 minuti di inattività, ogni 60 secondi dopo 10 minuti. Quando nulla è cambiato il server risponde subito senza rimandare i dati. Il server conserva le ultime 60 versioni salvate: le trovi in "Ripristina da cronologia".

## Sicurezza

- Senza un codice valido il server non legge e non scrive niente.
- Il codice sta solo nelle impostazioni segrete di Cloudflare e in ogni dispositivo che hai collegato. Non è nel repo.
- Per cambiarlo, aggiorna `ACCESS_CODES` e rifai il deploy. Attenzione: un codice nuovo apre uno spazio nuovo e vuoto. Per non perdere le schede, prima esporta un backup (o tieni il vecchio codice nella lista finché non hai importato tutto).

## Pubblicazione come Worker (quella usata ora)

Oggi Sbrecia è pubblicata come **Worker** chiamato `scheda` (indirizzo `scheda.sbrecia.workers.dev`): i file dell'app sono inclusi nel Worker, con lo stesso server `/api/` e lo stesso database D1. Per aggiornarlo dopo una modifica:

1. `python3 deploy/build_worker.py`
2. `CF_ACCOUNT=<id account> CF_DB=<id database> CF_TOKEN=<token API> bash deploy/upload.sh`

Il codice `ACCESS_CODES` è un *secret* del Worker (Workers & Pages → scheda → Settings → Variables and Secrets). Non viene toccato dagli aggiornamenti.

## Profili (nome e password)

Ognuno usa il suo profilo: ⚙ Impostazioni → Profilo e sincronizzazione → **Crea profilo**, con nome, password (almeno 8 caratteri) e **codice invito**. I codici invito sono quelli in `ACCESS_CODES` e servono solo per creare il profilo. Ogni profilo vede e modifica solo le proprie schede.

- Le password sono salvate solo come hash (PBKDF2-SHA256, 100.000 iterazioni, sale casuale).
- Dopo 5 password sbagliate il profilo si blocca per 15 minuti.
- "Esci dal profilo" toglie le schede dal dispositivo, che restano sul server. "Cambia password" chiude le sessioni degli altri dispositivi.
- Se qualcuno dimentica la password: reimpostala dal pannello amministratore (vedi sotto).

## Pannello amministratore

In fondo alle Impostazioni c'è **Amministratore**. Si apre con la password nel secret `ADMIN_CODE` del Worker. Dal pannello puoi:
- vedere i profili;
- **Reimposta password**: genera una password provvisoria e scollega il profilo da tutti i dispositivi;
- **Elimina**: cancella il profilo e tutte le sue schede.

Dopo 5 password da amministratore sbagliate il pannello si blocca per 15 minuti. La password resta solo in memoria finché la pagina è aperta.
