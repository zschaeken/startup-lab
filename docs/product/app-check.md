# Controle van de app en gewicht (job 1)

Datum: 2026-12-08. Stand van de code bij de controle: commit `d4f4945` plus de Fable-prompt (`4b66d14`).
De lijst hieronder is de toestand van toen. Zjef koos daarna om alles te fixen: wat er gedaan is en wat
niet, staat helemaal onderaan in "Stand na de fixes".

## Hoe ik gecontroleerd heb

- **Code gelezen:** alle Svelte-bestanden in `src/app/src`, `theme.css`, `src-tauri/src/lib.rs`, de Tauri-config
  en de delen van `hub-core` die het venster raken (database openen, sync, foto, favicons, taken).
- **Schermen bekeken:** de frontend in de ingebouwde browser van Claude, op de dev-server die al draaide
  (`localhost:1420`), met verzonnen demo-data in plaats van Rust. Venster 1200 x 720 en 900 x 560.
  Scenario's: volle week, veel favorieten, lege app, eerste start, mislukte sync, fout bij bewaren.
- **Gemeten:** frontend-build, bestaande release-build en installer, de map met gegevens, en het geheugen
  van de dev-app die draaide.

Elk punt heeft een label:
- **[gezien]** = bevestigd in de browser met demo-data.
- **[code]** = volgt uit de code, niet zelf zien gebeuren.

Wat ik **niet** kon nakijken: de echte Tauri-app (titelbalk, foto met glas, slepen in de WebView),
een schermlezer, een echte sync zonder internet, en de Mac. De browser is Chromium, net als WebView2,
dus de maten kloppen normaal, maar het blijft een andere omgeving.

## Kort

De app werkt, maar er zijn 16 dingen kapot, meestal in een klein venster of met veel items.
De drie belangrijkste:
1. **Foutmeldingen verdwijnen meteen** (K1). Een mislukte sync toont niets.
2. **Met veel favorieten verdwijnt Instellingen uit de zijbalk** (K4), en op Agenda blijft er bijna
   geen plaats voor deadlines.
3. **De gids wijst de verkeerde knop aan in een klein venster** (K6). Dat is net het scherm voor nieuwe
   gebruikers.

Voor het gewicht is de **achtergrondfoto** veruit het zwaarste: 5,8 MB op schijf, 26,6 MB in het geheugen,
en hij wordt bij elke start volledig doorgestuurd. De code zelf is licht (454 KB frontend, 8,8 MB exe).

---

## Kapot

**K1. Foutmeldingen verdwijnen meteen** [gezien]
- Waar: `routes/+page.svelte`, functie `call()` (regel 139) en `syncNow()`.
- Gezien: `call()` zet `error = null` na elke gelukte aanroep. Na een mislukte sync volgen vijf gelukte
  aanroepen, dus de fout is weg voor je hem ziet. In de test bleef het scherm leeg na een mislukte sync.
  De fout staat ook alleen in `<main>`: in Instellingen en op het welkomstscherm zie je hem nooit.
- Waarom: je denkt dat alles gelukt is. Dit is de enige plek waar onverwachte fouten zichtbaar worden.
- Voorstel: een fout blijft staan tot je hem sluit of tot dezelfde actie lukt. Andere aanroepen wissen
  hem niet. Toon hem boven elke plek, niet alleen in `<main>`.

**K2. Kaart "Vandaag" toont anderhalve les** [gezien]
- Waar: `StartPage.svelte` (kaart `outlook`), `start.ts` (`SIZES.outlook` is 1 rij).
- Gezien: de kaart toont tot 3 lessen, maar er is 44 px plaats en 3 lessen vragen 81 px. De tweede les is
  half afgesneden, de derde zie je niet.
- Waarom: de kaart is er net om te zien wat er nog komt.
- Voorstel: de kaart 2 rijen hoog maken, of 1 les tonen met "en nog 2".

**K3. Kaart "Canvas": de vierde deadline is afgesneden** [gezien]
- Waar: `StartPage.svelte` (kaart `canvas`, `.slice(0, 4)`).
- Gezien: 4 deadlines vragen 166 px, er is 148 px. Van de vierde zie je alleen de titel, half.
- Voorstel: 3 tonen en daaronder een rustige regel "nog 2 deze week".

**K4. Zijbalk loopt over bij veel favorieten** [gezien]
- Waar: `Sidebar.svelte` (lijst "Favorieten", geen maximum en geen scroll).
- Gezien: met 19 favorieten op 560 px hoog is de zijbalk 887 px in een vak van 528 px. Instellingen en de
  statusregel vallen onder de rand en je kan er niet naartoe scrollen. Het begint rond 10 favorieten.
  Op Agenda duwen favorieten de deadlines weg: met 5 favorieten in een venster van 900 x 560 blijft er
  1 deadline zichtbaar.
- Waarom: je kan niet meer naar Instellingen, en de deadlines zijn het nut van de zijbalk op Agenda.
- Voorstel: zie V2. Favorieten uit de zijbalk halen lost dit helemaal op. Anders: hoogstens 5 tonen en
  de deadlines een minimumhoogte geven.

**K5. Map met meer dan 6 links** [gezien]
- Waar: `StartPage.svelte` (kaart `group`, `.slice(0, 6)`).
- Gezien: een map toont 6 links. De andere zie je nergens, er staat geen "+2". Je vindt ze alleen via
  zoeken. In de bewerkmodus komt er een zevende tegel "Toevoegen" bij en die valt onder de kaart uit.
- Voorstel: de map openen in een popover (staat al bij de ideeen van job 4), of een tegel "+2".

**K6. Gids: gele kaders op de verkeerde plaats in een klein venster** [gezien]
- Waar: `GuideDialog.svelte`, klasse `.shot`.
- Gezien: op 560 px hoog krimpt het vak van de afbeelding van 385 naar 285 px. De afbeelding wordt
  onderaan afgesneden en de kaders (in procent van het vak) schuiven op. Bij Outlook stap 1 staat het
  kader rond "Algemeen" in plaats van "Agenda". Op 720 px hoog is het juist.
- Waarom: een nieuwe gebruiker volgt het kader en klikt verkeerd.
- Voorstel: `flex-shrink: 0` op `.shot`. Dan scrolt het venster in plaats van te krimpen. Een regel.

**K7. Popover en vensters met het toetsenbord** [gezien]
- Waar: `EventPopover.svelte`, alle vensters (`.dialog`, `.sheet`).
- Gezien: open je een blok met Enter, dan blijft de focus op het blok erachter. Tab gaat naar het volgende
  blok, niet naar de popover. In de vensters staat de focus wel op het eerste veld, maar Tab loopt het
  venster uit naar de pagina erachter. Na sluiten staat de focus nergens.
- Waarom: zonder muis kan je de popover niet gebruiken.
- Voorstel: het HTML-element `<dialog>` met `showModal()` voor de vensters. Dat geeft focus vasthouden,
  Escape en de waas gratis, zonder JavaScript en zonder pakket. Eerst testen met de datumkiezer.
  Voor de popover: focus erin bij openen en terug naar het blok bij sluiten.

**K8. Weekkop: vlagjes en "+2" worden afgesneden** [gezien]
- Waar: `WeekGrid.svelte` (`.day-head`, `MAX_FLAGS = 3`).
- Gezien: met weekend erbij op 900 px is een kolom 81 px. Twee vlagjes passen al niet (106 px nodig).
  Bij 5 deadlines zie je 2 vlagjes en "+2" valt weg.
- Voorstel: bij weinig plaats 1 vlagje met het aantal ernaast.

**K9. Maand in een klein venster** [gezien]
- Waar: `MonthGrid.svelte` (`MAX_LINES = 3`).
- Gezien: op 900 x 560 is een vakje 67 px hoog. De derde regel is half afgesneden en "+2 meer" is op
  geen enkele dag zichtbaar (18 van 18). Op 1200 x 720 past het wel.
- Voorstel: het aantal regels afleiden van de hoogte van het vakje, zoals de week dat al doet met `hourPx`.

**K10. Menu's op Start sluiten niet** [gezien]
- Waar: `StartPage.svelte` (menu "Kaart toevoegen", zoekresultaten).
- Gezien: Escape en een klik ernaast sluiten het menu niet. Escape verlaat de bewerkmodus ook niet.
- Voorstel: Escape sluit eerst het menu, dan de bewerkmodus. Een klik ernaast sluit het menu.

**K11. Minknopjes links half afgesneden** [gezien]
- Waar: `StartPage.svelte` (`.remove` staat op -6 px, `.start` knipt met `overflow-y: auto`).
- Gezien: bij de kaarten in de eerste kolom is het knopje half weg.
- Voorstel: het knopje binnen de kaart zetten, of 6 px ruimte in het raster.

**K12. "Start is leeg" flitst bij het opstarten** [code]
- Waar: `+page.svelte` (`startCards` begint leeg), `StartPage.svelte` (tekst bij `visible.length === 0`).
- Wat: de indeling wordt pas geladen na de links en de foto. Tot dan toont Start de tekst
  "Start is leeg. Klik op het potloodje". Met een foto van 5,8 MB duurt dat het langst.
- Voorstel: de tekst pas tonen als de indeling geladen is.

**K13. Datumveld "tot en met"** [gezien]
- Waar: `ActivityDialog.svelte` (`.date` is 120 px), `DateField.svelte`.
- Gezien: "Kies een datum" breekt over twee regels en loopt uit het veld. In een klein venster opent de
  kalender bovenaan over de titel van het venster heen.
- Voorstel: `white-space: nowrap` en de korte tekst "Kies datum".

**K14. Spatie ontbreekt in een weekblok** [gezien]
- Waar: `WeekGrid.svelte` regel 164.
- Gezien: "08:30· B204" in plaats van "08:30 · B204".

**K15. Link openen in de popover faalt stil** [code]
- Waar: `EventPopover.svelte` regel 179 (`openUrl` zonder `catch`).
- Voorstel: de fout tonen zoals bij de links op Start.

**K16. De klok loopt tot 59 seconden achter** [code]
- Waar: `+page.svelte` (`setInterval(refresh, 60_000)` start op het moment van openen).
- Wat: open je de app om 20:35:50, dan toont de klok tot 20:36:50 "20:35". Zelfde voor de rode nu-lijn.
- Voorstel: de eerste tik op de minuutgrens leggen. Kost niets extra.

## Verwarrend

**V1. Lege kaarten zeggen iets dat niet klopt** [gezien]
- Waar: `StartPage.svelte`.
- Gezien: zonder gekoppelde agenda staat er "Niets in te leveren" en "Geen lessen meer vandaag".
- Voorstel: zonder agenda in de kaart een knop "Canvas koppelen" of "Outlook koppelen".

**V2. Favorieten staan dubbel en breken de regel van de zijbalk** [gezien]
- Waar: `Sidebar.svelte`, `LinkDialog.svelte` ("Ook in de zijbalk tonen").
- Gezien: Canvas, Outlook, Loonbrieven en Planning staan in de zijbalk en ook als kaart op Start.
  De regel zegt: de zijbalk heeft alleen plekken (Start, Agenda, Instellingen).
- Keuze voor Zjef: favorieten weg uit de zijbalk (lost K4 op), of houden met een maximum.

**V3. "Vandaag" toont alleen Outlook** [code]
- Waar: `StartPage.svelte` (`item.kind === "outlook"`).
- Wat: je shift, training of een andere agenda van vandaag staan niet in de kaart. De kaart heet "Vandaag",
  maar in "Kaart toevoegen" heet hij "Outlook".
- Voorstel: alles van vandaag tonen en de kaart overal "Vandaag" noemen. Hoort bij job 4.

**V4. Twee woorden voor hetzelfde** [code]
- "Sync nu", "Bezig met syncen", "Klik om nu te syncen" naast "Op de achtergrond bijwerken" en
  "Bijgewerkt 5 min geleden". Voorstel: overal "bijwerken".
- "Aanpassen" (activiteit, link, Start) naast "Wijzigen" (agenda, sjabloon). Voorstel: een van de twee.
- "Weghalen" (kaart, foto) naast "Verwijderen" is wel goed: weghalen wist geen gegevens.

**V5. Standaardkleur gebruikt het icoon van bijwerken** [gezien]
- Waar: `EventPopover.svelte` (knop naast de kleurbolletjes, icoon `refresh`).
- Voorstel: een eigen icoon "terugzetten" in de nieuwe set (job 3).

**V6. Twee soorten vensters** [gezien]
- Waar: `FeedDialog.svelte`, `GuideDialog.svelte`, `WelcomeScreen.svelte` tegenover `theme.css`.
- Gezien: deze drie hebben eigen knoppen en velden (hoek 8 px, grijze velden, label boven, titel 17 px).
  De nieuwe vensters gebruiken `.dialog`, `.btn`, `.input` (hoek 7 px, witte velden, label links, titel
  15 px). De werkbalk van de agenda heeft een eigen `.segmented` naast de gedeelde `.seg`.
- Voorstel: alles op de gedeelde klassen. Dat haalt ook CSS weg. Best voor de animaties (job 5),
  anders moet de schuivende pil twee keer gemaakt worden.

**V7. Foutteksten** [code]
- `store.rs` regel 1161: "databasefout: database is locked" (half Engels).
- `fetch.rs`: "netwerkfout (TimedOut)".
- Fouten in het hoofdvenster komen zonder hoofdletter en punt. Elders doet `sentence()` dat, en die
  functie staat vijf keer gekopieerd.
- Voorstel: `sentence()` een keer in `format.ts`, en de twee vaakste databasefouten in het Nederlands.

**V8. Zin in "Agenda wijzigen"** [code]
- "De link wordt verborgen getoond". Voorstel: "De link is verborgen, zodat hij niet op een screenshot belandt."

**V9. Klik naast het venster gooit je invoer weg** [gezien]
- Waar: alle vensters (klik op de waas roept `onclose` aan).
- Voorstel: de waas sluit alleen als er nog niets getypt is.

**V10. Gaten in het raster van Start** [gezien]
- Kaarten van 3 en van 4 kolommen door elkaar geven lege plekken rechts. De standaardindeling scrolt al
  op 1200 x 720. Hoort bij job 4.

**V11. Welkomstscherm en foto flitsen bij de start** [code]
- Bij de eerste start zie je kort Start en dan pas het welkomstscherm (`load_onboarding` komt later).
  Met een foto start de app effen en springt dan naar glas.
- Voorstel: niets tekenen tot onboarding en achtergrond bekend zijn (twee korte aanroepen).

**V12. Emoji als icoon** [code]
- `GuideDialog.svelte` regel 174 gebruikt een slotje als emoji. Meenemen in de iconenset (job 3).

**V13. Sneltoetsen zijn onzichtbaar** [code]
- N, T, W, M en de pijltjes werken alleen op Agenda en staan nergens, behalve "(N)" in een tooltip.
  Hoort bij job 4 (Ctrl K en sneltoetsen).

## Kan beter

**B1. Toegankelijkheid** [code]
- De zoekvelden op Start en in Instellingen hebben `outline: none`: geen focusrand met het toetsenbord.
- Vensters zijn een `<form>` met `aria-label`, zonder `role="dialog"` en `aria-modal`.
- Menu's hebben `role="menu"` maar geen pijltjestoetsen.
- `--label-3` (contrast ongeveer 2,2 op 1) wordt gebruikt voor de bron in de popover en voor placeholders.
  Blauwe tekstknoppen van 12 px op wit halen ongeveer 4,0 op 1 (de norm voor kleine tekst is 4,5).

**B2. Lezen van de database blokkeert het venster** [code]
- Waar: `src-tauri/src/lib.rs`. Commando's zonder `async` draaien in Tauri op de hoofdthread.
  `load_background_photo` leest zo 5,8 MB, en alle `load_*` lezen de database daar.
- Voorstel: `#[tauri::command(async)]` op de commando's die lezen.

**B3. Elke aanroep opent de database opnieuw** [code]
- Waar: `open_store()` in `lib.rs`, `Store::open` in `store.rs`.
- Wat: openen, twee PRAGMA's en de versiecontrole bij elk commando. `load_overview` en `load_feeds` lezen
  daarbij elk `settings.toml` en proberen oude links te importeren. Dat gebeurt elke minuut.
- Voorstel: een `Store` in de Tauri-state achter een `Mutex`, en `settings.toml` alleen lezen bij de start.

**B4. Dezelfde week wordt meermaals geladen** [gezien]
- Bij de start vier keer `load_week` (agenda, deadlines en twee voor Start), waarvan drie keer deze week.
  Na elke wijziging opnieuw vier keer.
- Voorstel: een kleine cache per week in `+page.svelte`.

**B5. De timer loopt door als het venster verborgen is** [code]
- Elke minuut twee aanroepen en opnieuw tekenen, ook geminimaliseerd. Elke 15 minuten een volledige sync.
- Voorstel: pauzeren bij `document.hidden` en een keer verversen als het venster terugkomt.

**B6. Geen Content Security Policy** [code]
- `tauri.conf.json` heeft `"csp": null`. De app toont titels en logo's die van internet komen.
- Voorstel: een strikte CSP (`default-src 'self'`, afbeeldingen ook `data:` en `blob:`). Kost geen gewicht.

**B7. Dode code** [code]
- Iconen `star`, `globe` en `repeat` worden niet gebruikt. `hostname()` in `format.ts` ook niet.
  `break_minutes` is overal 0.

**B8. `+page.svelte` is 850 regels** [code]
- Alle toestand van de app zit in een bestand. Voor job 4 en 5 wordt dat lastig.
- Voorstel: alleen opsplitsen als job 4 er veel bij zet. Nu niet.

**B9. Schermen nakijken zonder zware build** [gezien]
- De manier van deze controle (frontend in de browser met demo-data) werkt goed en vraagt geen Rust-build.
- Voorstel: de demo-data bewaren als een klein bestand dat alleen in `npm run dev` laadt
  (`import.meta.env.DEV`), zodat het niet in de app belandt. Geen pakket nodig. Handig voor job 3, 4 en 5.

**B10. Oude namen** [code]
- `package.json` heet nog "student-hub", het artifact van de Mac-build "student-hub-mac". Voor job 2.

---

## Gewicht

### Baseline (2026-12-08)

| Wat | Waarde | Hoe gemeten |
|---|---|---|
| Frontend, `src/app/build` | 454 KB, 21 bestanden | `npm run build`, nu |
| waarvan JavaScript | 204 KB (ongeveer 72 KB gzip) | idem |
| waarvan CSS | 42 KB (8 KB gzip) | idem |
| waarvan gids-afbeeldingen | 205 KB (6 jpg) | idem |
| `hub-app.exe` (release) | 8,80 MB | bestaande build van 18:20, van voor de Start-pagina |
| NSIS-setup | 2,89 MB | idem |
| Mac .dmg (zip van GitHub) | 7,41 MB | artifact van de run op `d4f4945` |
| `hub.db` | 0,53 MB (386 events) | map met gegevens |
| Achtergrondfoto | 5,78 MB, 2894 x 2412 px | idem |
| Foto in het geheugen | ongeveer 26,6 MB (uitgepakt) | berekend: breedte x hoogte x 4 |
| Geheugen dev-app, totaal | 401 MB (working set), 528 MB (private) | dev-build, 22 min na start |
| waarvan `hub-app.exe` | 105 MB (private 11,7 MB) | idem |
| waarvan WebView2, 6 processen | 296 MB | idem |
| waarvan het GPU-proces | 73 MB (private 400 MB) | idem |
| CPU in rust | 0,56 s in 60 s, ongeveer 0,9 % van een kern | idem |
| Geheugen release na start | niet gemeten | vraagt de geinstalleerde app met de nieuwe build |
| Geheugen release na 10 min | niet gemeten | idem |
| Starttijd tot de week zichtbaar is | niet gemeten | idem |
| Duur van `hub-app --sync` | niet gemeten | idem |
| exe en setup na de Start-pagina | niet gemeten | vraagt een release-build (zwaar, eerst vragen) |

Kanttekeningen:
- Het geheugen is van de **dev-build** met Vite ernaast. Een release-build gebruikt minder. Ik weet niet
  of het venster zichtbaar of geminimaliseerd was. De foto stond aan, stijl "Duidelijk".
- De grootste bestanden van de frontend: het schermen-bestand (110 KB), `outlook-1` (74 KB),
  `canvas-1` (56 KB), Svelte zelf (48 KB), de CSS (42 KB).
- De exe is van voor de Start-pagina. De frontend zit er gecomprimeerd in, dus het verschil is klein.

### Wat op een timer loopt

| Wat | Hoe vaak | Wat het doet |
|---|---|---|
| `refresh()` in `+page.svelte` | elke 60 s, ook verborgen | `load_overview` en `load_feeds` (2 keer database openen, 2 keer `settings.toml` lezen), en `now` verandert: klok, nu-lijn en de kaarten op Start tekenen opnieuw |
| Sync in het open venster | als de laatste poging 15 min oud is | alle agenda's downloaden, lezen en bewaren, dan 5 keer laden |
| Taak "Blok bijwerken" | elk uur (staat aan, volgende run 21:00) | start `hub-app.exe --sync` zonder venster |
| Bij de start (release) | een keer | 2 tot 3 aanroepen van `schtasks` op een aparte thread |
| Draaiend icoon | alleen tijdens een sync | CSS-animatie |

Er zijn geen `requestAnimationFrame`-lussen. De klok heeft geen eigen timer.
De taken "Blok openen bij aanmelden" en "Student Hub bijwerken" bestaan niet op deze laptop.

### Voorstellen om te besparen

| Nr | Wat | Winst | Kost |
|---|---|---|---|
| G1 | **Foto verkleinen bij het kiezen**, in de WebView met een canvas: hoogstens 1920 px breed, als JPEG of WebP | 5,8 MB wordt naar schatting 0,2 tot 0,4 MB. In het geheugen 26,6 MB wordt ongeveer 12 MB. Snellere start (K12, V11) | Een functie in `SettingsPage.svelte`. De huidige foto een keer omzetten. Geen pakket |
| G2 | **Foto een keer vooraf wazig maken** en bewaren, in plaats van `backdrop-filter` over het hele venster | Het zwaarste effect voor de GPU valt weg. Een wazige foto mag klein zijn (480 px, enkele tientallen KB). De valkuil met `position: fixed` verdwijnt | Meer werk en Zjef moet het beeld vergelijken. Wijzigt beslissing 0004, dus alleen met een ja |
| G3 | Timer pauzeren als het venster verborgen is (B5) | Geen CPU en geen schijf als je de app niet ziet | Ongeveer 10 regels |
| G4 | Week-cache (B4) | 4 aanroepen worden 2 bij de start en na elke wijziging | Kleine wijziging in `+page.svelte` |
| G5 | Een databaseverbinding en `settings.toml` een keer lezen (B3) | Minder werk per minuut en per klik | `lib.rs` ombouwen, tests draaien (vraagt Zjefs OK) |
| G6 | Commando's die lezen `async` maken (B2) | Het venster hapert niet tijdens het lezen | Een woord per commando |
| G7 | Gids-afbeeldingen als WebP | 205 KB wordt naar schatting 100 tot 120 KB. Alleen de installer wordt kleiner, ze laden al pas als de gids opent | Zes bestanden omzetten |
| G8 | `"targets": ["nsis"]` op Windows in plaats van `"all"` | Geen gewicht, wel een kortere zware build (geen MSI) | Een regel, de Mac-build nakijken |
| G9 | `opt-level = "s"` proberen | Kleinere exe, naar schatting 10 tot 20 % | Een extra zware build om te meten. Doen bij de build die voor de nieuwe naam toch nodig is |
| G10 | `chrono-tz` beperken tot de tijdzones die nodig zijn | Enkele honderden KB in de exe (schatting) | Build-instelling, en de Mac-gebruiker in een andere tijdzone moet blijven werken |

Wat ik **niet** aanraad:
- Vensters lui laden (`import()`): de hele JavaScript is 204 KB van de eigen schijf. De winst is klein en
  je krijgt een flits bij het openen.
- Het release-profiel staat al goed (`lto`, `codegen-units = 1`, `strip`, `panic = "abort"`).
  Door `panic = "abort"` stopt de app bij een panic in plaats van de melding "onverwacht gestopt" te tonen.
  Dat is aanvaardbaar, maar goed om te weten.
- Tauri gebruikt al geen extra features, en alleen de plugin `opener`.

### Opnieuw meten

Na elke groep: `npm run build` (frontend). Na G1 of G2: de grootte van de foto en het geheugen.
Voor de vier "niet gemeten" regels is een release-build en de geinstalleerde app nodig.
Dat kan samen met de build voor de nieuwe naam (job 2).

---

## Voorstel: groepen

Zjef kiest welke groepen. Ik doe ze een voor een, met een commit per groep.

| Groep | Punten | Grootte |
|---|---|---|
| A. Kleine zekere fixes | K6, K10, K11, K12, K13, K14, K15, K16, V8, V11 | klein, geen keuzes |
| B. Fouten zichtbaar | K1, V7 | klein |
| C. Zijbalk en favorieten | K4, V2 | klein, **Zjef kiest: favorieten weg of maximum** |
| D. Agenda in een klein venster | K8, K9 | middel |
| E. Kaarten op Start passen | K2, K3, K5, V1, V3 | middel, of wachten op job 4 |
| F. Toetsenbord en toegankelijkheid | K7, B1, V9 | middel, `<dialog>` eerst testen |
| G. Gewicht | G1, G3, G4, G6, daarna G5 en G7 | middel. G2 alleen met een ja |
| H. Een stijl en een woord | V4, V6, B7 | middel, best voor job 5 |
| I. Veiligheid | B6 | klein, testen in de echte app |

Mijn advies: A, B, C en G1 eerst. Dat zijn de dingen die je elke dag merkt.
E en V10 schuif ik door naar job 4, want daar wordt Start toch hertekend.
V5 en V12 gaan mee met de iconen (job 3), B10 met de naam (job 2).

---

## Stand na de fixes (2026-12-08)

Zjef koos: alles fixen, favorieten in de zijbalk blijven met een maximum van 5, G2 niet.
Een commit per groep. Nagekeken in de browser met demo-data (`?demo=...`), niet in de echte app.

| Punt | Stand | Opmerking |
|---|---|---|
| K1 | gedaan (B) | Melding blijft tot het weer lukt of tot je ze sluit, onderaan het venster, ook in Instellingen |
| K2, K3 | gedaan (E) | Twee lessen of een les en "en nog N". Drie deadlines en "en nog N" |
| K4, V2 | gedaan (C) | Hoogstens 5 favorieten, Instellingen en status blijven altijd in beeld |
| K5 | gedaan (E) | Een map met meer dan 6 links scrolt in haar kaart |
| K6 | gedaan (A) | Het plaatje van de gids krimpt niet meer |
| K7 | gedaan (F) | `use:modal`: focus in het venster, Tab blijft binnen, Escape, focus keert terug |
| K8, K9 | gedaan (D) | Vlagjes zakken naar een tweede regel. De maand telt hoeveel regels passen |
| K10 tot K16 | gedaan (A) | |
| V1 | gedaan (E) | Knop "Canvas koppelen" of "Outlook koppelen" zonder gekoppelde agenda |
| V3, V10 | gedaan (job 4) | De kaart "Vandaag" toont alles van vandaag. Een linkkaart is 2 kolommen breed, zodat het raster geen gaten laat |
| V4, V6 | gedaan (H) | "bijwerken" en "aanpassen" overal, een vensterstijl |
| V5, V12 | gedaan (job 3) | De standaardkleur heeft het icoon "terug" in plaats van "bijwerken". Het slotje in de koppelgids is een eigen icoon, geen emoji meer |
| V7 | gedaan (B en Rust) | Een `sentence()`. Databasefouten en netwerkfouten in het Nederlands |
| V8, V11 | gedaan (A) | |
| V9 | gedaan (F) | Een klik naast het venster sluit het niet meer als je al typte |
| V13 | gedaan (job 4) | De zoekbalk op Start (Ctrl K) toont de acties met hun sneltoets |
| B1 | gedaan (F) | Focusrand op zoekvelden, `role="dialog"`, donkerder blauw en placeholder. De buitenmaandse dagen in de datumkiezer blijven licht (die zijn niet actief) |
| B2 | gedaan (Rust) | Alle commando's behalve de foto bewaren lopen op een werkthread |
| B3 | deels (Rust) | De database kreeg bij elk openen een schrijfactie (`user_version`): die is weg. Een verbinding delen is niet gedaan: de winst is klein en ik kan het niet nakijken zonder de echte app. `settings.toml` wordt nog elke minuut gelezen (een bestandje van enkele regels) |
| B4, B5 | gedaan (G) | Week-cache, timer pauzeert als het venster verborgen is |
| B6 | gedaan en gezien | CSP staat in `tauri.conf.json`. Nagekeken in de geinstalleerde app (2026-12-08): geen wit venster, de foto, de logo's van links en de vensters laden |
| B7 | gedaan (H) | |
| B8 | niet gedaan | `+page.svelte` splitsen is geen fix. Ze is nu rond de 980 regels |
| B9 | gedaan | Demo-data in `lib/dev/mock.ts` |
| B10 | niet gedaan | Oude namen in `package.json` en de workflow gaan mee met de nieuwe naam (job 2) |
| G1, G3, G4, G7, G8 | gedaan (G) | |
| G5, G6 | zie B3 en B2 | |
| G2 | niet gedaan | Wijzigt beslissing 0004 |
| G9, G10 | gedaan (2026-12-08) | `opt-level = "s"` en alleen de tijdzones van Europa en UTC in de exe. Samen gemeten met twee release-builds: zie de tabel hieronder. G10 vraagt vier hulp-crates tijdens het bouwen (`chrono-tz-build`, `parse-zoneinfo`, `phf_codegen`, `phf_generator`): die komen niet in de app. Gevolg van G10: een afspraak met een tijdzone van buiten Europa (als IANA-naam in een feed) wordt overgeslagen. Canvas (UTC) en Outlook (Windows-namen, alleen Europese gekend) merken er niets van |

### Gewicht na de fixes

| Wat | Voor | Na | Hoe gemeten |
|---|---|---|---|
| Frontend, `src/app/build` | 454 KB | 365 KB | `npm run build` |
| Frontend na job 3, 4 en 5 | 365 KB | 393 KB (JS 231 KB, CSS 47 KB) | idem. Erbij: eigen iconen (3 KB), zoeken en "wat is het volgende" op Start, animaties. Geen pakket erbij |
| waarvan JavaScript | 204 KB | 213 KB | idem. Erbij: venstergedrag, foto verkleinen, week-cache |
| waarvan CSS | 42 KB | 39 KB | idem |
| waarvan gids-afbeeldingen | 205 KB (jpg) | 110 KB (WebP) | idem |
| `load_week` bij de start | 4 | 2 | volgt uit de code (deze week en volgende week), niet geteld |
| `load_week` bij een week verder | 4 | 1, of 0 voor een week die je al zag | geteld in de browser met demo-data |
| Timer met verborgen venster | elke 60 s | staat stil | code. In de echte app nog na te kijken |
| Achtergrondfoto op schijf | 5,78 MB | niet gemeten | wordt bij de eerste start van de nieuwe build een keer verkleind tot hoogstens 1920 px |
| `hub-app.exe` (release) | 8,80 MB (build van 18:20, nog Blok) | 8,93 MB | eerste Onefold-build, 22:12, nog met `opt-level = 3` en alle tijdzones. Bestandsgrootte in bytes gedeeld door 1 000 000 |
| `hub-app.exe` met G9 en G10 | 8,93 MB | 5,83 MB (35 % kleiner) | tweede build, 22:27. G9 en G10 zijn samen gemeten: hoeveel elk apart oplevert weet ik niet |
| NSIS-setup | 2,89 MB (Blok) | 2,85 MB, met G9 en G10 2,30 MB (19 % kleiner) | dezelfde twee builds |
| Duur van een volledige release-build | niet gemeten | 434 s en 527 s | `CARGO_BUILD_JOBS=2`, laptop aan de stroom. De tweede is trager: of dat door `opt-level = "s"`, het tijdzonefilter of de laptop komt, weet ik niet |
| `hub-app.exe`, eindbuild met job 3, 4 en 5 | 5,83 MB | 5,84 MB (5 838 848 bytes) | derde build, 23:22. De iconen, Start v6 en de animaties samen kosten 5,6 KB in de exe |
| NSIS-setup, eindbuild | 2,30 MB | 2,31 MB | idem |
| Duur van de eindbuild | | 317 s | alleen `hub-app` zelf moest opnieuw (de crates stonden er al), `CARGO_BUILD_JOBS=2`, aan de stroom |
| geheugen, starttijd, duur van `--sync` | zie baseline | niet gemeten | Een losse blik: het hoofdproces van de geinstalleerde eindbuild stond kort na de start op 30 MB werkgeheugen (zonder de WebView2-processen). Dat is geen meting zoals de baseline |

### Wat Zjef nog moet nakijken in de echte app

- De eerste start met de nieuwe build: de foto wordt een keer verkleind (kijk in de map met gegevens of
  `background.jpg` nu rond 0,3 tot 0,8 MB is) en de achtergrond blijft zoals gekozen.
- Geen flits van het gewone scherm of van "Start is leeg" bij het openen.
- Vensters met het toetsenbord: Tab, Escape, en de focus die terugkeert.
- Minimaliseren en terugkomen: de klok en de status zijn meteen juist.
- Op de Mac: de gids-plaatjes zijn WebP. Dat werkt vanaf macOS 11.
