# Onefold op je gsm: plan en ontwerp

Datum: 2026-12-14. Status: plan, er is nog niets gebouwd. Beslissing: `docs/decisions/0019-phone-app.md`.

Dit is ronde 5 uit `ideas-prompt.md`, maar groter dan daar stond. Daar was het een agenda die je gsm
alleen kan lezen. Nu wordt het een kleine web-app op je gsm waarin je typt of dicteert, en die via
onze Cloudflare Worker met Onefold op je pc praat.

## 0. In het kort

Je zet Onefold op het beginscherm van je gsm en koppelt hem één keer met een QR-code uit Onefold op
je pc. Daarna typ of dicteer je iets als "wednesday doomsdag movie 16h". De gsm toont wat hij begreep
("Doomsdag movie, woensdag 16 december, 16:00 tot 17:00"). Je tikt één keer op Toevoegen. De opdracht
gaat versleuteld naar de Worker en je pc haalt ze daar op.

Drie regels gelden overal in dit plan:

1. **Niets wordt bewaard zonder tik.** De gsm toont altijd eerst wat hij begreep. Er komt geen
   instelling om dat over te slaan.
2. **De server kan niets lezen.** Alles wat de Worker bewaart is versleuteld met een sleutel die
   alleen op je pc en je gsm staat. Eén uitzondering, en alleen als je ze zelf aanzet: een zin die
   naar het AI-model gaat (stap 3).
3. **De pc blijft de baas.** De echte agenda staat op de pc. De gsm heeft een kopie om in te kijken
   en stuurt opdrachten. De pc controleert elke opdracht voor hij ze uitvoert.

**Keuzes van Zjef (2026-12-14):**

| Vraag | Keuze | Omdat |
|---|---|---|
| Mogen agendagegevens naar de server? | Ja, van begin tot einde versleuteld | Vragen werken dan ook als de pc uit staat, en een lek van de database toont niets leesbaars |
| Regels of AI? | Eerst regels, AI pas in stap 3 en alleen als de gebruiker ze aanzet | Regels zijn gratis, werken zonder internet en sturen niets naar buiten |
| Mag het geld kosten? | Nee, alles moet gratis blijven | Dus geen betaalde API: het AI-model wordt een klein gratis model van Cloudflare zelf (zie 4.4) |
| Hoe snel pakt de pc een opdracht op? | Elke minuut terwijl het venster open is, plus de taak van elk uur | Dat rijdt mee op de minuuttik die er al is, dus geen nieuwe timer |

## 1. Architectuur

Er zijn drie delen. Ze praten alleen via de Worker met elkaar, nooit rechtstreeks.

```
 gsm (web-app)                 Worker "onefold"                  pc (Onefold)
 onefold.zschaeken.com/gsm/    /api/gsm/...  +  D1               hub-core/src/phone.rs
 ------------------------      --------------------------        ----------------------
 typen, begrijpen, tonen  -->  bewaart versleutelde blobs  <--   haalt opdrachten op
 kopie van de agenda      <--  kan ze niet lezen           <--   stuurt agendakopie op
```

### 1.1 De web-app op de gsm

- Adres: `https://onefold.zschaeken.com/gsm/`. De bestanden staan in `site/gsm/` en Cloudflare
  serveert ze als gewone bestanden, net als de downloadpagina. Dat kost geen Worker-aanvragen.
- Gebouwd met Svelte en Vite, die al in `src/app` zitten. De bron staat in `src/app/src/phone/`,
  een eigen Vite-config (`vite.phone.config.js`) schrijft het resultaat naar `site/gsm/`. Er komt
  geen nieuw pakket bij. Het resultaat wordt mee gecommit, zodat deployen één commando blijft.
- Waarom Svelte en geen losse HTML met JavaScript: de gsm moet `quickadd.ts`, `format.ts` en de
  kleuren uit `theme.css` hergebruiken. Die zijn TypeScript en CSS uit de app. Met dezelfde bouwtools
  is er één parser, geen kopie. Het alternatief (alles met de hand in gewone JavaScript herschrijven)
  geeft twee parsers die uit elkaar groeien.
- PWA: een `manifest.webmanifest` (naam, icoon, `display: standalone`), iconen uit het bestaande
  logo, en een kleine service worker (`sw.js`) die de bestanden bewaart. Zo opent de app ook zonder
  internet: je ziet je laatste kopie en je opdrachten wachten in een postvak op de gsm.
- Uiterlijk: dezelfde tokens als de app (`--accent`, `--bg-card`, ...), licht en donker. Voorstel:
  de gsm volgt de instelling van het toestel, met een schakelaar in het eigen blad Instellingen.
  Dat is anders dan op de pc (daar volgt de app Windows nooit). Zjef beslist, zie punt 10.
- Schermen (eerst gewoon werkend, daarna een Figma-ronde, zoals bij de app):
  1. **Koppelen.** Uitleg in drie stappen, en een veld "Plak je koppellink".
  2. **Vandaag.** Bovenaan de datum en wat er nu komt. Daaronder vandaag, en de antwoorden op je
     vragen als kaarten. Onderaan één invoerveld met een verzendknop.
  3. **Bevestigen.** Een blad dat van onder komt: wat de gsm begreep, met Toevoegen en Aanpassen.
  4. **Status van een opdracht.** "Wacht op je pc", daarna "Staat in je agenda" of de fout.
  5. **Instellingen.** Thema, AI aan of uit (stap 3), "Ontkoppel dit toestel", en van wanneer de
     kopie is.

### 1.2 De Worker

`worker/index.js` stuurt `/api/reis/...` naar de bestaande code en `/api/gsm/...` naar een nieuw
bestand `worker/gsm.js`. Alle antwoorden zijn JSON met `Cache-Control: no-store`. Elke aanvraag
behalve `koppel` heeft een token nodig in `Authorization: Bearer ...`. De Worker houdt geen logboek
bij.

| Aanvraag | Wie | Wat |
|---|---|---|
| `POST /api/gsm/koppel` | pc | Nieuwe koppeling: het id en de hash van het pc-token en van het gsm-token |
| `POST /api/gsm/claim` | gsm | Eerste keer openen vanaf het beginscherm: de gsm meldt zich met een eigen toestelgeheim. De eerste wint |
| `GET /api/gsm/pc?na=<nummer>` | pc | Nieuwe opdrachten sinds dat nummer, en of de gsm al geclaimd heeft. Dit is de vraag van elke minuut |
| `POST /api/gsm/pc` | pc | In één keer: ontvangstbewijzen, opdrachten die weg mogen, en een nieuwe agendakopie als die veranderd is |
| `GET /api/gsm/toestel?versie=<n>&na=<nummer>` | gsm | De agendakopie als er een nieuwere is, en nieuwe ontvangstbewijzen |
| `POST /api/gsm/opdracht` | gsm | Eén versleutelde opdracht. Twee keer hetzelfde id geeft één rij |
| `POST /api/gsm/ai` | gsm | Alleen stap 3: één zin naar het AI-model in de Worker zelf, zie 4.4 |
| `DELETE /api/gsm/koppeling` | pc of gsm | Wist de koppeling en alles wat erbij hoort |

Grenzen die de Worker zelf bewaakt: een opdracht is hoogstens 4 kB, een agendakopie hoogstens
300 kB, hoogstens 50 wachtende opdrachten per koppeling, hoogstens 1.500 koppelingen in totaal.

### 1.3 D1-tabellen

Eén database `onefold-gsm` met binding `DB`. Ze wordt in deze sessie niet gemaakt. Het schema komt
in `worker/schema.sql`.

```sql
-- Eén rij per gekoppelde gsm. Het id is afgeleid van het geheim en zegt niets over de gebruiker.
CREATE TABLE pairs (
  id          TEXT PRIMARY KEY,
  pc_hash     TEXT NOT NULL,     -- SHA-256 van het pc-token
  phone_hash  TEXT NOT NULL,     -- SHA-256 van het gsm-token
  device_hash TEXT,              -- gezet bij de claim van de gsm
  created     INTEGER NOT NULL,
  pc_day      TEXT,              -- laatste dag dat de pc langskwam (alleen de dag)
  phone_day   TEXT,              -- idem voor de gsm
  ai_day      TEXT,              -- voor het dagmaximum van AI
  ai_count    INTEGER NOT NULL DEFAULT 0
);

-- De agendakopie: één blob per koppeling, telkens overschreven.
CREATE TABLE snapshots (
  pair    TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  blob    BLOB NOT NULL
);

-- Opdrachten van de gsm, en later het ontvangstbewijs van de pc.
CREATE TABLE commands (
  seq         INTEGER PRIMARY KEY AUTOINCREMENT,
  pair        TEXT NOT NULL,
  id          TEXT NOT NULL,     -- door de gsm gemaakt
  created     INTEGER NOT NULL,
  blob        BLOB NOT NULL,
  receipt     BLOB,
  receipt_seq INTEGER,
  UNIQUE (pair, id)
);
```

De Worker ziet dus: een willekeurig id, hashes, hoe groot een blob is en wanneer hij kwam. Niet wat
erin staat. `pc_day` en `phone_day` worden alleen geschreven als de dag verandert. Anders kost elke
minuutvraag een geschreven rij, en dan zijn de gratis schrijfrijen het eerst op.

Opruimen gebeurt één keer per dag met een Cron Trigger (gratis: 5 per account): koppelingen die na
een uur niet geclaimd zijn, opdrachten ouder dan 30 dagen, en koppelingen waar pc en gsm 90 dagen
niet langskwamen.

### 1.4 De pc

- Nieuwe module `hub-core/src/phone.rs`: koppelen, opdrachten ophalen, controleren, uitvoeren,
  ontvangstbewijs maken, agendakopie bouwen en opsturen. `hub-core/src/crypto.rs` doet het
  versleutelen. HTTP gaat met `ureq`, dat er al is.
- Schemaversie 14: tabel `phones` (id, naam, geheim, pc-token, gekoppeld op, laatste nummer, hash en
  versie van de laatste kopie) en tabel `phone_commands` (id, gsm, wanneer, resultaat). Die tweede
  zorgt dat een opdracht nooit twee keer wordt uitgevoerd, ook niet als de Worker ze twee keer geeft.
- Het venster krijgt het geheim nooit te zien, behalve één keer als QR-code bij het koppelen. Daarna
  alleen de naam, de datum en "laatst gezien". Dat is dezelfde regel als bij agendalinks (`url_hint`).
- **Wanneer praat de pc met de Worker?**
  - Elke minuut, in `refresh` van `+page.svelte`, via `everyMinute` uit `ticker.ts`. Die tikt alleen
    zolang het venster te zien is. Er komt dus geen nieuwe timer. Commando `phone_sync`
    (`#[tauri::command(async)]`).
  - Eén keer bij het openen van de app.
  - In `hub-app --sync` (de taak van elk uur), na het bijwerken van de agenda's. Een fout bij de gsm
    laat het bijwerken van de agenda's niet mislukken.
  - Nooit als er geen gsm gekoppeld is. Dan gaat er niets naar de Worker.
- Eén ronde is hoogstens twee aanvragen per gsm: ophalen, en alleen als er iets te melden is
  opsturen (ontvangstbewijzen en de kopie samen).
- Kwam er een opdracht binnen terwijl het venster open is, dan roept de pagina `agendaChanged()` aan
  en toont ze de bestaande balk van zes seconden: "Van je gsm: Doomsdag movie, wo 16 dec 16:00" met
  Ongedaan maken. Kwam ze binnen via de taak van elk uur, dan staat ze gewoon in de agenda als je de
  app opent. Het venster "Onefold op je gsm" toont de laatste vijf opdrachten.

### 1.5 De agendakopie

De pc bouwt de kopie in Rust rechtstreeks uit de database en stuurt ze alleen op als ze veranderd
is (hij vergelijkt een hash met de vorige).

| Stap | Wat zit erin |
|---|---|
| 1 | Alleen de sjablonen (naam, soort, uren) en wat deze versie van de pc kan (`kinds`) |
| 2 | Ook alle blokken en deadlines van deze week en de zeven weken erna, en één week terug |

Per blok: sleutel, titel, datum, begin, einde, soort, bron (eigen of agenda), plaats, "gaat niet
door". Per deadline: sleutel, titel, moment, vak, klaar.

**Nooit in de kopie:** de links van je agenda's, notities bij activiteiten, namen van docenten, je
links, je nieuws, je foto's, je loon en je spaardoel.

De gsm-app is altijd de nieuwste versie (ze komt van het web), maar Onefold op de pc kan ouder zijn.
Daarom zegt de pc in de kopie wat hij kan. De gsm biedt alleen dat aan. Kent de pc "verplaatsen" nog
niet, dan zegt de gsm: "Werk Onefold op je pc bij om te verplaatsen."

## 2. Koppelen, sleutels, ontkoppelen, gsm kwijt

### 2.1 Geheimen

Er zijn drie geheimen. Geen ervan staat leesbaar op de server.

| Geheim | Gemaakt door | Staat op | Dient voor |
|---|---|---|---|
| Koppelgeheim (32 willekeurige bytes) | pc | pc en gsm, en één keer in de QR-code | Hieruit komen het id, het gsm-token en de sleutel |
| Pc-token (32 willekeurige bytes) | pc | alleen de pc | De pc bewijst ermee wie hij is. Zit niet in de QR-code |
| Toestelgeheim (32 willekeurige bytes) | gsm, bij de claim | alleen de gsm | Na de claim is de QR-code alleen niet meer genoeg |

Uit het koppelgeheim leiden pc en gsm met HKDF-SHA256 drie dingen af, elk met een eigen label:

- het **id** van de koppeling (16 bytes): staat in elke aanvraag, is niet geheim;
- het **gsm-token**: de Worker bewaart alleen de SHA-256 ervan;
- de **sleutel** (AES-256-GCM): verlaat pc en gsm nooit.

Elke blob is `versie (1 byte) | nonce (12 willekeurige bytes) | versleutelde tekst met controlecode`.
In de controle zit ook mee: het id van de koppeling, de soort blob (opdracht, bewijs of kopie) en het
id van de opdracht of de versie van de kopie. Zo kan de server een blob niet op een andere plaats
leggen of een oude kopie als nieuw aanbieden zonder dat het ontsleutelen mislukt. De gsm weigert een
kopie met een lagere versie dan die hij al heeft.

Op de gsm doet de browser dit zelf (`crypto.subtle`: HKDF, AES-GCM, SHA-256), zonder pakket. De
sleutel wordt bewaard als een sleutel die het script niet meer kan uitlezen (`extractable: false`) in
IndexedDB.

Op de pc heeft de app vandaag geen AES. `ureq` gebruikt de TLS van Windows, dus er zit geen
crypto-bibliotheek in. Nodig, met Zjefs ja:

- crate `aes-gcm` (RustCrypto, zuivere Rust, versie 0.11.1 op crates.io op 2026-12-14). Trekt `aes`,
  `ghash`, `ctr`, `cipher` en `aead` mee. Hoeveel groter de exe wordt is niet gemeten: dat meten we in
  stap 1 (nu 6,2 MB).
- `sha2` en `getrandom` staan al in `Cargo.lock` (via Tauri) en worden rechtstreeks gebruikt.
- HKDF: ofwel de crates `hkdf` en `hmac` (klein, van hetzelfde project), ofwel een dertigtal eigen
  regels. In beide gevallen met de officiële testwaarden van RFC 5869, en met dezelfde testwaarden in
  `npm test`, zodat pc en gsm bewezen hetzelfde uitrekenen.

Waarom AES-GCM en niets anders: het is de enige versleuteling met controlecode die elke browser
ingebouwd heeft. Iets anders zou op de gsm een pakket vragen.

**Eerlijk over de grens:** dit beschermt wat op de server staat en wat onderweg is. Het beschermt
niet tegen iemand die de code van de site kan veranderen (ik, of wie in mijn Cloudflare- of
GitHub-account raakt). Die kan een gsm-app serveren die de sleutel doorstuurt. Dat geldt voor elke
web-app die in de browser versleutelt.

### 2.2 Koppelen, stap voor stap

1. Pc: Instellingen > Algemeen > rij "Onefold op je gsm" > Koppelen. Ook via Ctrl K ("Gsm koppelen").
   Geen nieuw tabblad en geen nieuwe categorie: het is iets wat je één keer instelt.
2. Het venster (`PhoneDialog.svelte`) zegt in twee regels wat er naar de server gaat en toont na een
   klik de QR-code. Rust maakt het geheim en het pc-token, meldt de koppeling bij de Worker en bewaart
   ze in tabel `phones`.
3. In de QR-code staat `https://onefold.zschaeken.com/gsm/#k=<43 tekens>`. Alles na `#` stuurt een
   browser nooit naar een server. Het geheim komt dus niet bij Cloudflare langs.
4. Gsm: de camera opent de link in de browser. De pagina ziet dat ze niet vanaf het beginscherm
   draait en toont alleen hoe je dat doet (iPhone: Deel > Zet op beginscherm. Android: menu > App
   installeren), plus een knop "Kopieer koppellink".
5. Gsm, geopend vanaf het beginscherm: staat het geheim nog in het adres, dan claimt de app meteen.
   Anders plak je de koppellink in het veld. De app maakt een toestelgeheim, stuurt de claim, bewaart
   de sleutel en haalt het geheim uit het adres.
6. Pc: het venster vraagt om de drie seconden of de gsm geclaimd heeft, alleen zolang het open staat
   en hoogstens tien minuten. Dan staat er "Gekoppeld" en geef je de gsm een naam.

Een QR-code is tien minuten geldig voor de claim. Hoogstens drie gsm's per pc, elk met een eigen
geheim en een eigen kopie.

Voor de QR-code zelf is er vandaag niets in de app. Twee wegen, Zjef kiest (punt 10): de crate
`qrcodegen` (versie 1.8.0, geen enkele afhankelijkheid, nagekeken op crates.io), of een eigen
`lib/qr.ts` van een paar honderd regels. Mijn voorstel is de crate, omdat een fout in eigen
foutcorrectie een code geeft die sommige camera's wel en andere niet lezen.

**Waarom de claim op het beginscherm gebeurt en niet in de browser:** op iPhone heeft een web-app op
het beginscherm een eigen opslag, los van Safari (WebKit-bug 181849, oud). Wat je in Safari bewaart,
ziet de app op het beginscherm niet. **Te testen op een echte iPhone in stap 1:** of het adres met
`#k=...` bewaard blijft als je de pagina op het beginscherm zet. Lukt dat niet, dan werkt het
plakveld altijd.

### 2.3 Wie mag wat

| Met | Mag |
|---|---|
| Pc-token | Opdrachten lezen, bewijzen en kopie schrijven, koppeling wissen |
| Gsm-token plus toestelgeheim | Opdrachten schrijven, bewijzen en kopie lezen, koppeling wissen, AI vragen |
| Alleen de QR-code, na de claim | Niets |

Maakt iemand een foto van je QR-code en claimt hij voor jou, dan zegt jouw gsm "al gekoppeld met een
ander toestel" terwijl je pc "Gekoppeld" toont. Dan ontkoppel je op de pc en begin je opnieuw. Die
persoon heeft dan hoogstens je sjablonen of je kopie van dat moment gezien.

### 2.4 Ontkoppelen

- **Op de pc:** Instellingen > Onefold op je gsm > Ontkoppel. De Worker wist de rij, de kopie en alle
  opdrachten. De pc wist het geheim. De gsm krijgt bij zijn volgende vraag "niet meer gekoppeld" en
  wist dan zelf zijn sleutel en zijn kopie.
- **Op de gsm:** Instellingen > Ontkoppel dit toestel. Zelfde gevolg, de pc toont de gsm niet meer.
- **Vanzelf:** na 90 dagen zonder gebruik wist de Worker de koppeling.
- **Na een back-up terugzetten:** de app wist tabel `phones` en vraagt om opnieuw te koppelen.
  Anders zouden twee pc's met dezelfde koppeling elke opdracht elk één keer uitvoeren.

### 2.5 Gsm kwijt

Ontkoppel op de pc. Vanaf dan kan de gsm niets meer ophalen en niets meer sturen, en op de server
staat niets meer.

Wat overblijft: de kopie die al op de gsm stond (hoogstens negen weken agenda, geen links van
agenda's). Wie de gsm ontgrendeld in handen heeft, kan die lezen tot de app één keer met internet
opent en zichzelf wist. Daartegen helpt alleen de schermvergrendeling van de gsm. Dat staat ook zo in
het venster bij het koppelen.

Pc kwijt of stuk: ontkoppel op de gsm. Dan is de server leeg.

## 3. Opdrachten

### 3.1 Wat de parser teruggeeft

De parser maakt van een zin een **bedoeling**. Er zijn vijf soorten:

| Soort | Voorbeeld | Gaat naar de pc? |
|---|---|---|
| `add` | "wednesday doomsdag movie 16h" | ja, na een tik |
| `move` | "move the movie to 18h" | ja, na een tik (stap 3) |
| `delete` en `cancel` | "cancel friday training" | ja, na een tik (stap 3) |
| `question` | "what's planned on thursday?" | nee, de gsm antwoordt zelf uit zijn kopie (stap 2) |
| `unclear` | "movie" | nee, de gsm vraagt wat ontbreekt |

### 3.2 De opdracht zelf

Een opdracht is JSON, versleuteld voor ze de gsm verlaat. Datums en uren zijn de tekst die je
bedoelt ("2026-12-16", "16:00"), zonder omrekenen van tijdzones. De pc leest ze zoals de app dat
altijd doet (Brussel).

Toevoegen. Dezelfde velden als `quickInput` in `quickadd.ts`, dus de pc kan de bestaande weg van
`add_activities` gebruiken:

```json
{
  "v": 1,
  "id": "0f6c1c1e-7c0a-4b7e-9a51-2f6d3b0e8a11",
  "made": "2026-12-14T15:02:11",
  "kind": "add",
  "text": "wednesday doomsdag movie 16h",
  "by": "rules",
  "add": {
    "template_id": null, "title": "doomsdag movie",
    "date": "2026-12-16", "start_time": "16:00", "end_time": "17:00", "opponent": ""
  }
}
```

Verplaatsen. `target` zegt welk blok, en wat de gsm ervan zag:

```json
{
  "v": 1, "id": "...", "made": "...", "kind": "move", "text": "move the movie to 18h", "by": "rules",
  "target": { "key": "<sleutel uit de kopie>", "title": "doomsdag movie", "date": "2026-12-16", "start_time": "16:00" },
  "move":   { "date": "2026-12-16", "start_time": "18:00", "end_time": "19:00" }
}
```

Verwijderen en "gaat niet door" hebben alleen een `target`. Ongedaan maken verwijst naar een eerdere
opdracht: `{"kind": "undo", "of": "<id>"}`.

| Soort | Wat de pc doet | Terug te draaien |
|---|---|---|
| `add` | Zelfde weg als `add_activities` | ja: de activiteit gaat naar de prullenmand |
| `move` | Zelfde weg als `move_item` (ook voor lessen uit Canvas en Outlook) | ja: `reset_move` of terugzetten |
| `delete` | Zelfde weg als `trash_item`, 30 dagen in de prullenmand | ja: `restore_items` |
| `cancel` | Zelfde weg als `set_cancelled`: de les blijft staan, doorstreept | ja |
| `undo` | Draait de genoemde opdracht terug | nee |

"Cancel" en "annuleer" bij een les uit een agenda wordt `cancel`. Bij een eigen activiteit wordt het
`delete`. "Delete", "verwijder" en "schrap" worden altijd `delete`. Het bevestigingsblad zegt telkens
welke van de twee: "Training vrijdag 18 december 19:00 gaat naar de prullenmand. Je kan ze 30 dagen
terughalen."

### 3.3 Wat de pc controleert

Kan de pc de blob ontsleutelen, dan komt hij van iemand met de sleutel. Toch controleert de pc alles
opnieuw, want de gsm-app kan een fout hebben:

- `v` en `kind` zijn gekend, het id is nieuw (tabel `phone_commands`), de opdracht is jonger dan 30 dagen;
- datum en uren bestaan, het einde ligt na het begin, de titel is hoogstens 120 tekens, het sjabloon bestaat;
- bij `move`, `delete` en `cancel`: het blok met die sleutel bestaat nog en heeft nog dezelfde datum
  en hetzelfde beginuur als de gsm zag.

Het ontvangstbewijs gaat versleuteld terug:

```json
{ "v": 1, "of": "<id>", "ok": true,  "keys": ["<sleutel van de nieuwe activiteit>"] }
{ "v": 1, "of": "<id>", "ok": false, "why": "changed" }
```

| `why` | Wat de gsm toont |
|---|---|
| `changed` | "Dat is intussen veranderd op je pc. Kijk even en probeer opnieuw." |
| `gone` | "Dat staat niet meer in je agenda." |
| `invalid` | "Dat kon je pc niet lezen." (met een knop om het te melden) |
| `version` | "Werk Onefold op je pc bij." |
| `old` | "Deze opdracht bleef te lang liggen en is vervallen." |

### 3.4 Als iets onduidelijk is

De gsm raadt nooit. Hij toont wat hij las en biedt hoogstens één andere lezing aan als knop.

| Geval | Wat er gebeurt |
|---|---|
| Geen dag en geen uur ("movie") | Geen opdracht. "Wanneer?" met knoppen Vandaag, Morgen, Kies een dag |
| Alleen een uur, en dat is vandaag al voorbij | Blad toont "vandaag 16:00 (al voorbij)" met knop Morgen |
| Een los getal van 1 tot 7 als uur ("movie wo 4") | Blad toont 04:00 met knop "16:00?" |
| Een datum die dit jaar al voorbij is ("14/12" op 20/12) | Volgend jaar, en het jaar staat erbij |
| Overlapt met iets in de kopie | Blad zegt "Overlapt met Werk, 14:00 tot 18:00". Toevoegen kan nog |
| Twee blokken passen bij "the movie" | Lijst om uit te kiezen, niets wordt verstuurd voor je kiest |
| Geen blok past | "Ik vind geen 'movie' in de komende acht weken." |
| De kopie is oud (pc dagen uit) | Bovenaan: "Je agenda op de gsm is van maandag 14:02". De pc controleert toch |
| De regels begrijpen de zin niet | "Dat begrijp ik niet", met een voorbeeld. Vanaf stap 3 en met AI aan: knop "Vraag het AI-model" |
| Geen internet | "Bewaard op je gsm. Ik verstuur het zodra je internet hebt." |

## 4. De parser

### 4.1 Eén parser voor pc en gsm

`src/app/src/lib/quickadd.ts` blijft de enige parser. De gsm-app importeert hetzelfde bestand. De
functie `parseQuickAdd(tekst, vandaag, sjablonen)` houdt haar vorm, zodat Ctrl K op de pc blijft
werken en alle bestaande tests moeten blijven slagen. De woordenlijsten verhuizen naar
`lib/quickwords.ts`, met Nederlands en Engels naast elkaar.

Wat erbij komt:

| Wat | Voorbeelden |
|---|---|
| Engelse dagen | monday tot sunday, mon, tue, wed, thu, fri, sat, sun |
| Engelse woorden voor een dag | today, tomorrow, day after tomorrow |
| Engelse maanden | 14 dec, 3 march, 2 january (alleen na een getal, zoals nu) |
| Uren met am en pm | 4pm, 4:30pm, 9am. "16h" en "16h30" kan de parser al |
| Volgende week | "next week friday", "volgende week vrijdag" |
| Tussenwoorden | at, from, to, until, on |
| Soorten | work, shift, practice, game |
| Gedicteerde tekst | hoofdletters, een punt of komma achter een woord, "4 PM" en "16 uur" als twee woorden |

Drie valkuilen die een eigen regel en eigen tests krijgen:

1. **Tussenwoorden in een titel.** Vandaag haalt de parser "van", "op", "om" en "tot" overal weg.
   Met Engels erbij zou "back to the future" de titel "back the future" geven. Nieuwe regel: een
   tussenwoord valt alleen weg als het vlak voor een dag of een uur staat. Dat verbetert ook de pc
   ("Van Gogh museum za 14u" houdt zijn naam).
2. **Korte dagen die ook een woord zijn.** "do" is donderdag, maar ook Engels ("do laundry tomorrow").
   Nieuwe regel: een volledige dagnaam of een woord als "tomorrow" wint altijd van een afkorting van
   twee letters, waar ze ook staan.
3. **"to" en "tot" als einde.** "from 9 to 17" werkt zoals "van 9 tot 17".

De voorbeeldregel blijft Nederlands, ook als je Engels typt: de app is Nederlands.

### 4.2 Vragen en wijzigingen

Nieuw bestand `lib/intent.ts` (zonder DOM, met tests). Het kijkt eerst wat voor zin het is:

- een **vraag**: eindigt op een vraagteken of begint met "wat", "what", "wanneer", "when", "heb ik",
  "do I have", "ben ik vrij", "am I free";
- een **wijziging**: begint met of bevat "verplaats", "move", "zet", "annuleer", "cancel",
  "verwijder", "delete", "schrap", "gaat niet door";
- anders: **toevoegen**, via `parseQuickAdd`.

Een vraag wordt een periode (een dag, deze week, volgende week) of een zoekwoord ("wanneer is de
film?"). `lib/phone/answer.ts` zoekt het antwoord in de kopie. Een wijziging zoekt eerst het blok in
de kopie (woorden uit de titel, plus een dag als die genoemd is) en leest dan de nieuwe dag of het
nieuwe uur met dezelfde functies als bij toevoegen.

### 4.3 Tests

Een lijst `scripts/sentences.json` met minstens 60 zinnen en wat eruit moet komen: elk voorbeeld uit
dit plan, Nederlands en Engels, de woorden in een andere volgorde, en zinnen zoals dicteren ze
schrijft. `npm test` loopt ze allemaal af. In stap 1 dicteert Zjef twintig zinnen op een echte gsm
en komen die er letterlijk bij: hoe dicteren uren en getallen schrijft, weet ik niet zeker en ga ik
niet raden.

Dezelfde lijst dient in stap 3 om het AI-model te meten.

### 4.4 Waar AI komt (stap 3, uit tot je het aanzet)

Alleen voor zinnen die de regels niet begrijpen, en alleen als de schakelaar "AI gebruiken" op die
gsm aan staat. Standaard staat ze uit.

**Gebouwd op 2026-12-17** (cijfers in REPORT.md). Wat anders is dan de tekst hieronder:

- **Het model rekent niet, het wijst aan.** In de meting rekenden de kleine modellen te vaak fout
  ("overmorgen" werd de dag erna, "half vier" werd 16:30). Het model zegt nu alleen welke woorden
  van de zin de naam, de dag en het uur zijn ("overmorgen", "half vier"). De gsm rekent daar zelf de
  datum en het uur mee uit (`lib/phone/ai.ts`, `lib/phone/hours.ts`), met code die we kunnen testen.
- **Wat niet in de zin staat, weigert de gsm.** Een dag, een uur of de naam van een blok die het
  model aanwijst, moet in de zin staan (een tikfout verbeteren mag). Anders zegt de gsm "begrijp ik
  niet". Liever geen blad dan een blad met iets wat je niet typte.
- **Alleen de zin gaat naar de server.** De datum, de weekdag en de taal gaan niet meer mee: het
  model heeft ze niet nodig.
- **Het model:** `@cf/meta/llama-3.1-8b-instruct-fp8-fast`, 5,9 Neurons per zin (gemeten: 1.108
  tokens erin, 39 eruit), ongeveer een halve seconde. Het haalde op de laatste toetslijst 15 van de
  18 opdrachten (83%, lat 80%) met 1 fout blad, en 2 van de 2 zinnen waar niets mee moet. De twee
  kleinere modellen haalden de lat niet (61% en 72%).
- **Altijd na een tik.** De gsm stuurt een zin alleen na een tik op "Vraag het AI-model", nooit
  vanzelf. Die knop staat er als de regels de zin niet begrijpen, en als "Niet wat je bedoelt?" op
  het blad als de regels iets anders lazen dan je bedoelde.
- **Meten** doet `scripts/eval-ai.mjs` met een lokale Worker (`worker/eval-dev.js`, wrangler 3), dus
  zonder deploy en zonder token in `.env`. De zinnen staan in `scripts/ai-sentences.json`, niet in
  `sentences.json`.

**Zjefs regel (2026-12-14): alles moet gratis blijven.** De Claude API valt daardoor af. Die heeft
geen gratis laag en de kleinste aankoop is 5 dollar tegoed. In de plaats komt **Workers AI**: kleine
open modellen die Cloudflare zelf draait, in dezelfde Worker die we al hebben. Daar is geen sleutel
en geen secret voor nodig, alleen een binding `AI` in `wrangler.jsonc`. Er komt ook geen ander
bedrijf bij.

Hoe het loopt:

- De gsm stuurt naar `POST /api/gsm/ai`: alleen de zin (`{ zin }`).
- De Worker vraagt het aan het model en vraagt een antwoord als JSON: soort, naam, en de woorden voor
  de dag en de uren (ook voor de nieuwe dag en uren bij verplaatsen), of "zoveel minuten later".
- De Worker en de gsm kijken dat antwoord altijd na met dezelfde regels als een opdracht
  (`lib/phone/command.ts`). Klopt het niet, dan zegt de gsm "Dat begrijp ik niet". Een klein model
  maakt meer fouten dan een groot, dus dit nakijken is geen detail.
- De gsm behandelt een goed antwoord precies zoals dat van de regels: hij zoekt zelf het blok in zijn
  kopie, toont het bevestigingsblad (met de vermelding "begrepen door AI") en wacht op je tik.

**Wat naar het model gaat:** de zin die je typte, verder niets. **Wat niet gaat:** je agenda, je
sjablonen, de datum, het id van je koppeling. Let op: in een zin kan een naam staan ("koffie met
Emma vrijdag"). Die gaat dan mee.

Dit is de ene plaats waar de Worker iets leesbaars ziet. Hij bewaart het niet en logt het niet.
Cloudflare zegt op zijn pagina over Workers AI (gelezen op 2026-12-14) dat het niet traint op wat
klanten sturen en dat het invoer en uitvoer van een gewone aanvraag niet bewaart nadat het antwoord
gegeven is. We zetten geen AI Gateway en geen logboek aan, want die bewaren wel.

**Wat gratis is** (prijspagina van Workers AI, gelezen op 2026-12-14): 10.000 Neurons per dag, ook op
de gratis laag van Workers, per account. Is dat op, dan geeft Cloudflare een fout tot 00:00 UTC.
Een rekening kan niet: betalen bestaat alleen op het betaalde plan.

Wat een zin kost hangt af van het model. De tabel is de schatting van voor de bouw (800 tokens erin
en 100 eruit). Gemeten op 2026-12-17: 1.108 tokens erin en 39 eruit, dat is 2,1 Neurons voor
granite, 6,3 voor het 3B-model en 5,9 voor `llama-3.1-8b-instruct-fp8-fast` (4.119 en 34.868 Neurons
per miljoen tokens). Het maximum van 300 zinnen per dag is dus hoogstens 1.770 Neurons. De modellen
`llama-3.1-8b-instruct-awq`, `llama-3.2-1b` en `qwen3-30b` zijn bij Cloudflare uit dienst (fout 5028).

| Model | Neurons per miljoen tokens (erin, eruit) | Per zin (schatting) | Zinnen per dag, gratis |
|---|---|---|---|
| `@cf/ibm-granite/granite-4.0-h-micro` | 1.542 en 10.158 | ongeveer 2 | ongeveer 4.000 |
| `@cf/meta/llama-3.2-3b-instruct` | 4.625 en 30.475 | ongeveer 7 | ongeveer 1.500 |
| `@cf/meta/llama-3.1-8b-instruct-awq` | 11.161 en 24.215 | ongeveer 11 | ongeveer 900 |
| `@cf/meta/llama-3.1-8b-instruct` | 25.608 en 75.147 | ongeveer 28 | ongeveer 350 |

Die 10.000 Neurons zijn voor alle gebruikers samen.

**JSON.** Workers AI heeft een JSON-stand (`response_format` met een `json_schema`). Van de vier
modellen hierboven staat alleen `llama-3.1-8b-instruct` op de lijst van modellen die ze kennen.
Cloudflare zegt er zelf bij dat het niet kan beloven dat het model het schema volgt: dan komt de fout
"JSON Mode couldn't be met" en die moeten we opvangen. Bij de andere modellen vragen we JSON in de
opdracht zelf. In beide gevallen kijken we het antwoord na.

**Welk model:** dat meten we in stap 3 op de zinnen uit `sentences.json` die de regels niet halen,
met `scripts/eval-ai.mjs`. Het kleinste model dat de lijst haalt, wint. De meting zelf is ook
gratis, zolang ze binnen de Neurons van die dag blijft. **Niet nagekeken:** hoe goed zulke kleine
modellen Nederlandse zinnen begrijpen. Haalt geen enkel de lijst, dan komt er geen AI en blijven het
de regels. Dat is dan geen ramp: de regels doen het gewone werk.

**Rem:** hoogstens 20 AI-zinnen per gsm per dag en 300 per dag in totaal, geteld in D1. Dat past ook
bij het grootste model uit de tabel. Daarboven zegt de gsm "AI is op voor vandaag" en werken de
regels gewoon verder.

**Andere manieren om "zelf een AI te maken", en waarom niet:**

- *Een eigen model trainen.* Dat vraagt duizenden voorbeeldzinnen en rekentijd op een grafische
  kaart, en het resultaat zou slechter zijn dan een bestaand klein model. De regels in `quickadd.ts`
  zijn eigenlijk al ons eigen kleine "model", en dat is gratis en te testen.
- *Een model in de browser van de gsm.* Dan gaat er echt niets naar buiten. Maar het is een download
  van honderden MB, het vraagt een nieuw pakket, en of het op een iPhone draait heb ik niet nagekeken.
- *Een model op de pc.* Zwaar voor een app die licht moet blijven, en de gsm zou dan pas weten wat hij
  begreep als de pc aan staat.

**Betaald alternatief voor later, alleen als Zjef dat ooit wil:** Claude Haiku 5.5 via de Claude API
kost ongeveer $0,20 per 1.000 zinnen (schatting, prijzen van 2026-12-14). Nu niet, want het is niet
gratis.

## 5. Spraak

**Vanaf dag één: de microfoontoets van het toetsenbord.** Op iPhone en Android zit die op het
toetsenbord zelf en werkt ze in elk tekstveld. Voor ons is dat nul code en geen vraag om toestemming
van onze site. De spraak wordt verwerkt door het toetsenbord van de gsm (Apple of Google), niet door
ons. Ons werk is een groot tekstveld met een verzendtoets, en een parser die gedicteerde tekst
verdraagt (zie 4.1).

**Een eigen microfoonknop via de Web Speech API: niet doen.** De feiten:

- MDN noemt `SpeechRecognition` "limited availability": het werkt niet in alle veelgebruikte
  browsers. Op sommige browsers gaat de opname naar een server van de browsermaker.
- iPhone: in Safari zelf bestaat de API (met voorvoegsel `webkit`). Maar in een web-app op het
  beginscherm is ze niet beschikbaar. Dat zei een WebKit-ontwikkelaar op 2021-05-04 in WebKit-bug
  225298. De bug staat op "RESOLVED LATER" (dus niet opgelost), laatst aangeraakt op 2025-03-01,
  zonder antwoord op de vragen van ontwikkelaars sindsdien.
- Onze app is net een web-app op het beginscherm. De knop zou dus op iPhone net daar niet werken.
- Niet nagekeken: het gedrag op de allernieuwste iOS. Dat kan ik hier niet testen.

Besluit: geen microfoonknop in stap 1 tot 3. In stap 1 doen we één test van twee minuten op een
echte iPhone (een testpagina vanaf het beginscherm die de API aanroept). Werkt het daar toch, dan
bekijken we het opnieuw. Maar de toets op het toetsenbord doet hetzelfde in één tik.

## 6. Gratis limieten van Cloudflare

De cijfers uit `ideas-prompt.md`, vandaag opnieuw gelezen op de officiële pagina's. Ze gelden per
account, niet per domein.

| Wat | Gratis per dag |
|---|---|
| Worker-aanvragen | 100.000, en 10 ms rekentijd per aanvraag |
| D1 rijen lezen | 5 miljoen |
| D1 rijen schrijven | 100.000 |
| D1 opslag | 500 MB per database, 5 GB in totaal, een rij hoogstens 2 MB |
| Cron Triggers | 5 per account |
| Workers AI (alleen stap 3) | 10.000 Neurons, daarna een fout tot 00:00 UTC |

De bestanden van de gsm-app zelf zijn gewone bestanden en kosten geen aanvragen.

Schatting per gekoppelde gebruiker per dag (niet gemeten):

| Wat | Aanvragen |
|---|---|
| Pc, elke minuut, venster 4 uur te zien | 240 |
| Pc, taak van elk uur en opsturen | 20 |
| Gsm: openen, opdrachten, status | 40 |
| Samen | ongeveer 300 |

De aanvragen zijn dus het eerst op, bij ongeveer 330 gebruikers. (In mijn vraag aan Zjef stond 400:
daar telde ik alleen de pc.) De kaart Openbaar vervoer gebruikt dezelfde 100.000. Schrijfrijen:
ongeveer 40 per gebruiker per dag, dus pas op bij ongeveer 2.500 gebruikers.

Worden het er meer, dan is er één knop: de pc vraagt om de vijf minuten in plaats van elke minuut
(`PHONE_EVERY_MS`). Dat geeft ongeveer drie keer zoveel plaats. Zolang er een opdracht onderweg is,
kan hij toch elke minuut blijven vragen.

**Als een limiet op is.** Er komt nooit een rekening op de gratis laag. Cloudflare geeft fout 1027
tot middernacht UTC (01:00 bij ons in de winter).

- Gsm: de app opent nog (de service worker heeft de bestanden), je ziet je kopie en vragen werken,
  want die gaan niet naar de server. Nieuwe opdrachten wachten in het postvak op de gsm met de
  melding "Onefold op je gsm is vandaag even vol. Ik verstuur dit later." Of Cloudflare de gewone
  bestanden nog serveert als de limiet op is, staat niet op hun limietenpagina: niet nagekeken.
- Pc: zegt niets, wacht een kwartier na een fout en probeert dan opnieuw. De agenda zelf werkt zoals
  altijd, want die staat op de pc.
- De kaart Openbaar vervoer valt die dag ook uit (zelfde Worker).
- Zit de database vol of zijn er 1.500 koppelingen: nieuwe koppelingen krijgen "Er is nu geen plaats
  voor nieuwe koppelingen". Bestaande blijven werken.

De betaalde laag begint bij 5 dollar per maand. Zjefs regel is dat alles gratis blijft, dus die laag
is geen deel van dit plan. Raken de limieten echt op, dan is de eerste stap de pc om de vijf minuten
laten vragen, en de tweede een maximum op het aantal koppelingen.

## 7. Privacytekst voor de downloadpagina

De pagina zegt vandaag onder "Bestaat niet": "Een server van Onefold". Dat klopt dan niet meer voor
wie een gsm koppelt (en eigenlijk nu al niet helemaal, door de kaart Openbaar vervoer). Voorstel voor
de drie kaarten in `site/index.html`, plus één nieuwe:

**Blijft op je computer** (ongewijzigd)
- Je agenda, je shiften en je notities
- De links van je agenda's (die zijn geheim)
- Je foto's en je indeling

**Gaat naar buiten** (één regel erbij)
- De app haalt je agenda op bij Canvas en Outlook, met de link die jij plakt
- Voor het logo van een link vraagt ze alleen de voorpagina van die site op
- Zet je de nieuwskaart aan, dan zien die nieuwssites je IP-adres, zoals bij een gewoon bezoek
- Zet je de kaart Openbaar vervoer aan, dan gaan je vertrek en je bestemming via onze server naar de
  routeplanner

**Alleen als je je gsm koppelt** (nieuw)
- Wat je op je gsm typt en een kopie van je agenda van de komende acht weken gaan versleuteld naar
  onze server bij Cloudflare. De sleutel staat alleen op je pc en je gsm. Wij kunnen het niet lezen
- De links van je agenda's en je notities gaan nooit mee
- Ontkoppel je, dan is alles op de server meteen weg. Na 90 dagen zonder gebruik gebeurt dat vanzelf
- Raak je je gsm kwijt: ontkoppel op je pc. Wat al op de gsm stond, blijft daar tot de app zich wist
- Zet je op je gsm "AI gebruiken" aan, dan leest een AI-model op onze server bij Cloudflare een zin
  die de app niet goed begrijpt, na een tik van jou. Alleen die zin, nooit je agenda. De zin wordt
  niet bewaard en er wordt niet op getraind. Dat staat standaard uit

**Bestaat niet** (aangepast)
- Een account of een wachtwoord
- Een server die je agenda kan lezen
- Meten wat je in de app doet

De regel over AI staat sinds stap 3, deel 2 in `site/index.html`. Niet nagekeken door een jurist: of versleutelde gegevens
zonder account onder de AVG vallen en wat dat van mij vraagt. Navragen voor er echte gebruikers
buiten de testers zijn.

## 8. Drie bouwstappen

Elke stap werkt zoals `ideas-prompt.md` voorschrijft: eerst een kort plan, in de demo bouwen, een
commit per onderdeel, `REPORT.md` en `CLAUDE.md` bijwerken, schermfoto's naar Zjef. Rust wordt
gecompileerd door de Mac-build op GitHub, niet op de laptop, tenzij Zjef ja zegt.

### Stap 1: koppelen en toevoegen met tekst

**Bestanden**

| Deel | Bestanden |
|---|---|
| Worker | `worker/index.js` (verdeelt), `worker/gsm.js` (nieuw), `worker/schema.sql` (nieuw), `wrangler.jsonc` (binding `DB`, cron), `worker/test.mjs` (nieuw) |
| Rust | `hub-core/src/phone.rs` en `crypto.rs` (nieuw), `store.rs` (schema 14), `backup.rs` (wist `phones` na herstellen), `lib.rs` van `hub-core`, `src-tauri/src/lib.rs` (commando's `load_phones`, `pair_phone`, `phone_status`, `rename_phone`, `unpair_phone`, `phone_sync`, en `--sync`), `Cargo.toml` |
| Venster | `lib/PhoneDialog.svelte` (nieuw), `lib/SettingsPage.svelte` (rij in Algemeen), `routes/+page.svelte` (minuuttik, balk), `lib/start.ts` (actie in Ctrl K), `lib/types.ts`, `lib/dev/mock.ts` |
| Gedeeld | `lib/quickwords.ts` (nieuw), `lib/quickadd.ts`, `lib/phone/crypto.ts`, `lib/phone/command.ts` (nieuw) |
| Gsm-app | `src/app/src/phone/` (`index.html`, `main.ts`, `App.svelte`, `Pair.svelte`, `Compose.svelte`, `Confirm.svelte`, `store.ts`, `api.ts`), `vite.phone.config.js`, `package.json` (scripts `dev:phone`, `build:phone`, `check:phone`), resultaat in `site/gsm/` |
| Tests | `scripts/test-grid.mjs`, `scripts/sentences.json`, `scripts/check-demo.mjs`, `scripts/check-phone.mjs` (nieuw) |
| Pagina | `site/index.html` (privacytekst, een blok "Op je gsm") |

**Controles**

- `npm test`: de zinnenlijst, de testwaarden van de versleuteling (dezelfde als in Rust), het nakijken
  van opdrachten, en de Worker-tests. Die laatste draaien `worker/gsm.js` in gewone Node met de echte
  `schema.sql` in de ingebouwde SQLite van Node 24 (`node:sqlite`, nog experimenteel, werkt op deze
  laptop). Zo is er geen nieuw pakket nodig. Het alternatief is het testpakket van Cloudflare zelf
  (`@cloudflare/vitest-pool-workers`): beter, maar nieuwe pakketten.
- `npm run check`: 0 fouten, ook voor de bron van de gsm-app.
- `npm run check:demo`: nieuwe stappen. Venster openen, QR-code zien, een nagebootste claim, een
  nagebootste opdracht die in de agenda verschijnt met de balk, ontkoppelen.
- `npm run check:phone` (nieuw): een Edge zonder venster met het scherm van een gsm, tegen een
  nagebootste Worker. Koppelen met een link, typen, bevestigen, status zien, zonder internet, licht
  en donker. Met schermfoto's.
- Rust: tests en clippy via de Mac-build (`gh run view`).
- Na het deployen: een rooktest tegen de echte Worker met een wegwerpkoppeling (maken, sturen,
  ophalen, wissen).
- Met de hand, door Zjef: een echte iPhone en een echte Android. Op het beginscherm zetten, koppelen,
  twintig zinnen dicteren, vliegtuigmodus, de spraaktest uit punt 5.

**Klaar betekent**

- Je koppelt een gsm met de QR-code en ziet op de pc "Gekoppeld".
- "wednesday doomsdag movie 16h" en "werk za 9-17" tonen het juiste blad. Na één tik staat de
  activiteit binnen twee minuten in de agenda op de pc, als het venster open is.
- Met de app dicht en "Op de achtergrond bijwerken" aan, staat ze er binnen het uur.
- Zonder tik gaat er niets de gsm uit (geteld in `check:phone`).
- In D1 staat geen leesbare titel (nagekeken in de rooktest).
- Ontkoppelen op pc of gsm wist alles op de server.
- Zonder gekoppelde gsm stuurt de pc geen enkele aanvraag naar `/api/gsm/`.
- De exe is gemeten voor en na, en het verschil staat in `REPORT.md`.

**Zjefs ja nodig in deze stap:** de crates, de D1-database maken, deployen, de zware build en de
installatie (zie punt 10).

### Stap 2: vragen

**Gebouwd op 2026-12-15** (zie REPORT.md). Anders dan hieronder: geen apart `lib/intent.ts`, de
vraag herkennen zit al in `isQuestion` van `quickadd.ts`. De gsm toont altijd van wanneer de kopie
is, niet pas na een uur.

**Bestanden:** `hub-core/src/phone.rs` (de kopie krijgt blokken en deadlines), `lib/intent.ts` en
`lib/phone/answer.ts` (nieuw), `src/phone/Answer.svelte` (nieuw), `Compose.svelte`,
`scripts/sentences.json` (vragen erbij), `scripts/check-phone.mjs`, `lib/dev/mock.ts`,
`site/index.html`.

**Controles:** dezelfde vijf als in stap 1. Nieuw in `npm test`: vragen tegen een verzonnen kopie.
Nieuw in `check:phone`: een vraag stellen en tellen dat er geen aanvraag naar de server gaat.

**Klaar betekent**

- "what's planned on thursday?", "wat heb ik deze week?", "wat moet ik morgen doen?" en "wanneer is
  de film?" geven het juiste antwoord, ook in vliegtuigmodus.
- Het antwoord zegt van wanneer de kopie is als ze ouder is dan een uur.
- Een vraag voorbij de acht weken zegt tot wanneer de gsm kijkt.
- Bij toevoegen waarschuwt het blad voor een overlapping.
- De kopie bevat geen link van een agenda, geen notitie en geen docent (een test in Rust bewaakt dat).
- De kopie wordt alleen opgestuurd als ze veranderd is (geteld in een test).

### Stap 3: wijzigingen en AI

**Deel 1 gebouwd op 2026-12-17** (zie REPORT.md): verplaatsen, verwijderen, "gaat niet door" en
ongedaan maken, vanaf de gsm en vanaf de pc. Anders dan hieronder: geen `lib/intent.ts` maar
`lib/phone/change.ts`, en het doel is een blok uit de kopie (sleutel, dag en beginuur). Grenzen: een
deadline of een blok van een hele dag verplaats je niet vanaf de gsm, een verplaatsing vraagt "naar"
of "to", en verwijderen neemt alleen dat ene blok (nooit de rest van een reeks).

**Deel 2 (AI) gebouwd op 2026-12-17** (zie 4.4 en REPORT.md): de schakelaar "AI gebruiken" in
Instellingen (standaard uit), de knop "Vraag het AI-model", het blad met "Begrepen door het
AI-model. Kijk het goed na.", het pad `POST /api/gsm/ai` met het dagmaximum (tabel `ai_days` en twee
kolommen in `pairs`). Een opdracht die zo ontstaat, is voor de pc een gewone opdracht: de pc hoeft
er niets voor te kunnen en er is geen nieuwe pc-versie nodig.

**Bestanden:** `lib/intent.ts` (verplaatsen, verwijderen, gaat niet door), `hub-core/src/phone.rs`
(uitvoeren met controle van het doel, ongedaan maken), `worker/ai.js` (nieuw) en `worker/gsm.js`,
`worker/test.mjs`, `wrangler.jsonc` (binding `AI`, geen secret), `src/phone/Settings.svelte`
(schakelaar AI met de uitleg), `Confirm.svelte`,
`scripts/eval-ai.mjs` (nieuw), `scripts/sentences.json`, `site/index.html` (de regel over AI).

**Controles:** dezelfde vijf. Nieuw in de Worker-tests: het dagmaximum, een antwoord van het model dat
niet in het schema past, de fout "JSON Mode couldn't be met", een dag waarop de Neurons op zijn. Het
model wordt in de tests nagebootst. De echte meting met `eval-ai.mjs` is gratis binnen de Neurons
van die dag. Ze heeft wel een gedeployde Worker nodig of een Cloudflare-token in `.env` (niet in de
repo): dat kiezen we in stap 3.

**Klaar betekent**

- "move the movie to 18h", "verplaats training naar donderdag" en "cancel friday training" tonen het
  juiste blok en doen na één tik wat het blad zei. Ongedaan maken werkt vanaf de gsm en vanaf de pc.
- Is het blok op de pc intussen veranderd, dan gebeurt er niets en zegt de gsm waarom.
- Met AI uit gaat er nooit een zin naar `/api/gsm/ai` (geteld).
- Met AI aan gaat alleen de zin mee (de test kijkt naar wat de Worker doorstuurt).
- Het gekozen model haalt de afgesproken lijst, en de cijfers en de Neurons per zin staan in
  `REPORT.md`. Haalt geen model de lijst, dan is "klaar" dat AI er niet in zit en dat dat zo in het
  plan staat.
- Er is niets betaald en er is geen betaald plan aangezet.
- Het dagmaximum houdt een gsm tegen, en de regels werken dan verder.

## 9. Wat verboden blijft

- De links van agenda's (Canvas, Outlook, Google, iCloud) verlaten de laptop nooit. Niet in een
  opdracht, niet in de kopie, niet in een foutmelding.
- Geen geheimen in de repo: geen API-sleutel, geen koppelgeheim, geen token. Testwaarden zijn verzonnen.
- Niets wat geld kost (Zjef, 2026-12-14): geen betaald plan bij Cloudflare, geen betaalde API, geen
  tegoed kopen. Is een gratis limiet op, dan valt dat deel uit tot de volgende dag.
- De identifier `be.zschaeken.studenthub` verandert nooit.
- Geen account, geen e-mailadres, geen naam van de gebruiker op de server.
- Niets naar de Worker zolang er geen gsm gekoppeld is. Geen zin naar het AI-model zolang AI op die
  gsm niet aan staat.
- Niets wordt bewaard op de pc zonder tik op de gsm. Geen instelling om dat over te slaan.
- De Worker logt niets en bewaart nooit iets leesbaars van een gebruiker.
- Het venster van de app krijgt het koppelgeheim alleen bij het koppelen, als QR-code.
- Echte gegevens van Zjef komen niet in tests, schermfoto's of Figma.
- Geen nieuw npm-pakket en geen nieuwe crate zonder Zjefs ja. Geen timer die blijft lopen.
- Geen deploy, geen D1-database en geen release zonder dat Zjef het zegt.

## 10. Open punten

**Beantwoord door Zjef (2026-12-14)**

| Punt | Antwoord |
|---|---|
| Crate `aes-gcm` op de pc | ja |
| HKDF | de crates `hkdf` en `hmac` |
| QR-code | de crate `qrcodegen` |
| Thema van de gsm-app | volgt het toestel, met een schakelaar |
| Het gebouwde resultaat in `site/gsm/` | wordt meegecommit |
| Mag het geld kosten? | nee, alles blijft gratis |

De versies van de crates en hoeveel groter de exe wordt, kijken we na bij het bouwen van stap 1.

**Nog te vragen op het moment zelf**

1. De D1-database `onefold-gsm` maken (gratis, maar het is de eerste database met gegevens van
   gebruikers).
2. Elke deploy van de Worker.
3. De zware build en de installatie op de laptop.

**Niet nagekeken, dus niet als feit gebruiken**

- Of een iPhone het stuk `#k=...` bewaart als je de pagina op het beginscherm zet.
- Of de opslag van een web-app op het beginscherm van iPhone nooit vanzelf gewist wordt. De bronnen
  spreken elkaar tegen. Gebeurt het toch, dan moet je opnieuw koppelen: vervelend, niet gevaarlijk.
- Hoe dicteren uren en getallen schrijft in het Nederlands.
- Spraakherkenning in een web-app op het beginscherm op de nieuwste iOS.
- Of Cloudflare op de gratis laag een limiet per IP-adres kan zetten op `/api/gsm/koppel`. Zonder
  kan iemand veel lege koppelingen maken. Het maximum van 1.500 en het opruimen na een uur houden
  dat klein.
- Of gewone bestanden nog geserveerd worden als de 100.000 aanvragen op zijn.
- Gemeten op 2026-12-17 (was een open punt): de Neurons per AI-zin en hoe goed de kleine modellen
  Nederlandse zinnen begrijpen, zie 4.4. Nog open: hoe goed het gaat met echte zinnen van gebruikers.
  De meetzinnen zijn verzonnen, door dezelfde die de code schreef.
- De rekentijd van de Worker per aanvraag (grens 10 ms). Verwacht ruim genoeg, te meten in stap 1.
- Wat de AVG van mij vraagt.

## 11. Bronnen (gelezen op 2026-12-14)

- Cloudflare Workers, limieten: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare D1, limieten: https://developers.cloudflare.com/d1/platform/limits/
- Workers AI, prijzen en gratis Neurons: https://developers.cloudflare.com/workers-ai/platform/pricing/
- Workers AI, JSON-stand: https://developers.cloudflare.com/workers-ai/features/json-mode/
- Workers AI, wat er met gegevens gebeurt: https://developers.cloudflare.com/workers-ai/platform/data-usage/
- Claude API, prijzen (alleen voor het betaalde alternatief): https://platform.claude.com/docs/en/about-claude/pricing
- WebKit-bug 225298, spraakherkenning in web-apps op het beginscherm: https://bugs.webkit.org/show_bug.cgi?id=225298
- WebKit-bug 181849, eigen opslag van web-apps op het beginscherm: https://bugs.webkit.org/show_bug.cgi?id=181849
- MDN, SpeechRecognition: https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition
- crates.io: https://crates.io/crates/aes-gcm en https://crates.io/crates/qrcodegen
