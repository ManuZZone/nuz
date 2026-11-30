# NuZ — guida all'installazione e all'uso

[Torna al README](../README.md) · [Tour completo con tutte le schermate](../README.md#product-tour)

NuZ riunisce workspace di sviluppo, anteprime, terminali e agenti in un'app desktop. I **Bots** sono specialisti con una conversazione persistente; le **Integrations** descrivono come preparare un progetto; i **Workspaces** sono gli ambienti di lavoro creati da queste integrazioni.

## Installazione su macOS

Per installare dai sorgenti serve inizialmente Git. Apri un terminale e lancia:

```sh
git clone https://github.com/ManuZZone/nuz.git
cd nuz
bash scripts/install-desktop.sh
```

Lo script installa Homebrew se manca e le dipendenze della toolchain, prepara Python e costruisce l'app. Non eseguirlo con `sudo`: l'installer di Homebrew può chiedere autonomamente la password. L'app viene copiata in `~/Applications/NuZ.app`. Se esiste già, la sostituzione richiede una conferma esplicita. Prima di aggiornare, chiudi l'app e arresta i suoi servizi workspace.

Questo percorso richiede rete e strumenti di compilazione; non è un'installazione istantanea. Docker con Compose serve per l'infrastruttura condivisa, non per aprire semplicemente l'interfaccia. Installa separatamente i comandi richiesti dai tuoi progetti.

Se disponi di un DMG costruito per il tuo Mac, puoi invece trascinare NuZ.app in Applications. Le build locali non sono notarizzate. Questa guida non implica che sia disponibile una release binaria pubblicata.

## Configurare l'agente

Le conversazioni gestite dall'app usano **Pi SDK**. NuZ non fornisce credenziali o abbonamenti ai modelli: usa la configurazione Pi esistente. Configura provider e autenticazione in Pi, poi apri **Agent profiles** per scegliere il profilo predefinito e i suoi argomenti. Modello e livello di ragionamento si selezionano nella conversazione.

Le conversazioni storiche Codex non vengono convertite o eliminate. La chat generale separata è stata sostituita da Bots. Il terminale autonomo di NuZ Dev rimane un programma interattivo esterno, distinto dalle sessioni SDK.

In **Settings**, **Simple responses** richiede risposte semplici e dirette. Non disabilita gli errori, le domande necessarie o le autorizzazioni.

## Creare e usare un bot

1. Apri **Bots → Create bot**.
2. Scegli avatar, nome e specialità.
3. Scrivi nelle istruzioni cosa deve fare e come presentare i risultati.
4. Salva e assegna un incarico nella conversazione.

![Modulo di creazione di un bot](images/create-bot.png)

Per esempio: «Leggi le fonti che ti fornisco e riassumi le novità, distinguendo fatti e ipotesi». Il bot compare anche sotto Bots nella sidebar: clicca il nome per aprirlo. L'indicatore animato segnala il lavoro in corso; gli stati di attenzione richiedono di aprire la conversazione.

**I bot non sono una sandbox.** Possono usare gli strumenti, i file e i comandi consentiti dalla tua configurazione. Usa incarichi precisi e verifica i risultati prima di operazioni importanti.

### Task e pianificazioni

Chiedi direttamente al bot di creare una pianificazione: per esempio «Ogni giorno alle 09:00 riassumi le fonti indicate». L'agente può creare, aggiornare, sospendere ed eliminare pianificazioni. Sono supportate esecuzioni singole, giornaliere, settimanali e intervalli in ore o secondi interi positivi.

Nella sezione **Schedules**:

- **Play** accoda un'esecuzione immediata, anche per una pianificazione già conclusa, senza cambiarne la ricorrenza.
- **Info** mostra istruzioni e prossima esecuzione.
- **Pausa** sospende la pianificazione; il comando di ripresa riabilita le occorrenze future.
- **Cestino** elimina la pianificazione dopo conferma e annulla le sue esecuzioni in attesa; un lavoro già in corso continua.

La sezione **Tasks** mostra lavoro attivo e coda. Puoi fermare il lavoro in esecuzione, riprendere task sospesi e rimuovere quelli in attesa. La pausa di una pianificazione trattiene anche i task accodati: riprendili separatamente quando necessario.

Il runtime NuZ deve restare attivo. Le occorrenze scadute mentre era offline vengono saltate. Un intervallo breve non garantisce una risposta entro quel tempo: se l'agente è occupato, i task possono accumularsi. Una richiesta ogni 10 secondi può generare molte chiamate al provider e relativi costi.

### File

**Files** mostra gli output salvati dal bot nel proprio spazio file. Cerca per nome nella cartella aperta, apri un file per l'anteprima o scaricalo. Il cestino elimina un file regolare dopo conferma: l'operazione non è annullabile. La ricerca non è ricorsiva. Le cartelle restano navigabili; i collegamenti simbolici non vengono aperti.

## Preparare un workspace

1. Apri **Integrations → Create integration** e indica i repository locali e l'obiettivo.
2. Discuti la configurazione con l'agente e approva la proposta. L'authoring ispeziona i repository: non è l'avvio dell'applicazione.
3. Apri **Workspaces → New workspace**.
4. Seleziona l'integrazione, scegli un nome e, se disponibili, aggiungi le istruzioni iniziali.
5. Attendi la preparazione e i controlli reali di disponibilità. Apri il workspace per usare anteprima, conversazione e terminale.

Un'integrazione deve avere almeno un repository per poter creare un workspace. Uno stato di preparazione fallita non significa che l'app sia pronta: leggi l'errore prima di riprovare.

NuZ gestisce servizi condivisi PostgreSQL, Redis, SMTP e nginx tramite Docker. La preparazione mantiene dipendenze e build fuori dai repository applicativi e non deve modificare il codice per far passare i controlli. Vedi [authoring delle integrazioni](integration-authoring.md) e [API workspace](workspace-skill-api.md).

## Sviluppare NuZ

Servono Node/npm e Python 3 disponibili sul sistema:

```sh
git clone https://github.com/ManuZZone/nuz.git
cd nuz
npm ci --prefix web
npm ci --prefix desktop
npm --prefix desktop run dev
```

NuZ Dev usa `http://development.workspace.localhost:18082` e un profilo separato. La porta deve essere libera. Le modifiche UI vengono ricaricate a caldo; backend, Electron e processi SDK già aperti possono richiedere un riavvio o una riconnessione.

Per riavviare NuZ Dev dal checkout:

```sh
node scripts/restart-dev.mjs
```

Il comando affida il riavvio a un processo separato e può chiudere il terminale corrente. Il primo messaggio conferma soltanto il passaggio di controllo. L'esito è in `~/Library/Application Support/workspace-desktop/development/restart-status.json`; gli errori in `development/logs/restart.log`.

## Dati, aggiornamenti e privacy

- Profilo installato: `~/Library/Application Support/workspace-desktop/`.
- Profilo Dev: sottocartella `development/`, inclusi i dati del browser.
- Il codice Git e i dati dell'app sono separati. Fare push non salva chat, file, credenziali o database.
- Aggiornare il checkout non aggiorna automaticamente NuZ.app installata.
- Prima di rimuovere un vecchio checkout, controlla eventuali cartelle runtime e metadati Git condivisi.
- Non allegare credenziali, `.env`, database o conversazioni personali nelle segnalazioni GitHub.

## Problemi comuni

| Sintomo | Cosa controllare |
| --- | --- |
| Il bot continua a citare un vecchio limite | La sessione SDK potrebbe aver caricato la versione precedente dello strumento. Ferma il lavoro, svuota la coda e riconnetti il runtime del bot. |
| Modello non disponibile | Credenziali, provider e accesso al modello nella configurazione Pi. NuZ non assegna un abbonamento. |
| Non arrivano esecuzioni pianificate | Runtime acceso, pianificazione attiva, orario e coda del bot. |
| Create workspace è disabilitato | L'integrazione deve contenere almeno un repository. |
| NuZ Dev non parte | Dipendenze installate, Node/Python disponibili e porta 18082 libera. |

## Provenienza delle immagini

Le immagini mostrano l'interfaccia reale di NuZ Dev con nomi, descrizioni e riferimenti identificativi sostituiti nel browser per la documentazione. La conversazione del bot è un estratto; quella del workspace è nascosta per privacy. Gli stati vuoti e di errore sono quelli effettivamente presenti: il workspace catturato non ha un'anteprima disponibile. Non sono dati iniziali forniti all'installazione, né prove di esecuzione dei task. Nessun bot, workspace o servizio è stato creato per realizzare queste schermate.
