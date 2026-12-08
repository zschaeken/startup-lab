# Blok testen op een Mac

Bedankt om te testen. Dit duurt ongeveer 20 minuten, plus een uur wachten voor de laatste test.
De app is een testversie. Ze staat niet in de App Store en is niet bij Apple geregistreerd, daarom moet je hem een keer zelf toelaten.

## Wat je nodig hebt
- Een Mac met macOS 13 of nieuwer (Apple silicon of Intel, allebei goed).
- Het bestand `Blok_0.1.0_universal.dmg`. Dat krijg je van Zjef.
- Je eigen Canvas-link en Outlook-link (zie stap 3). Die links blijven op jouw Mac. Stuur ze nooit door, ook niet naar Zjef: wie de link heeft, kan je agenda lezen.

## 1. Installeren
1. Dubbelklik op het `.dmg`-bestand.
2. Sleep **Blok** naar de map **Apps** (Applications).
3. Werp de schijf uit (het pijltje naast "Blok" in de Finder-zijbalk).

## 2. De eerste keer openen
1. Open Blok vanuit Apps. macOS zegt dat het de app niet kan controleren. Klik op **Gereed** (niet op "Verplaats naar prullenmand").
2. Open **Systeeminstellingen > Privacy en beveiliging** en scroll naar onder.
3. Naast "Blok werd geblokkeerd" klik je op **Open toch** (Engels: Open Anyway). Bevestig met je wachtwoord of Touch ID.
4. Op macOS 14 of ouder kan het ook zo: rechtsklik op de app, **Open**, en dan nog eens **Open**.

Daarna opent de app gewoon met een dubbelklik.

## 3. Je agenda's koppelen
De app heeft nog geen scherm voor links. Je plakt ze in een tekstbestand.

1. Haal je links op:
   - **Canvas:** Calendar, rechtsonder **Calendar Feed**, kopieer de link.
   - **Outlook op het web:** Instellingen, Agenda, Gedeelde agenda's, **Een agenda publiceren**. Kies je agenda en "Kan alle details zien". Kopieer de **ICS**-link (eindigt op `calendar.ics`), niet de HTML-link.
2. In Finder: **Ga > Ga naar map** en typ `~/Library/Application Support/be.zschaeken.studenthub/`
3. Open `settings.toml` met TextEdit (rechtsklik, Open met).
4. Plak elke link tussen de twee aanhalingstekens achter `url = `. Typ zelf geen aanhalingstekens: TextEdit maakt er soms krulletjes van, en dan werkt het bestand niet meer.
5. Bewaar, ga terug naar de app en klik op de knop met de ronde pijl (rechtsboven) om bij te werken.

## 4. Wat je test
Kruis aan wat werkt. Noteer wat raar is, liefst met een screenshot (Cmd+Shift+4).

- [ ] De week toont je lessen en deadlines op de juiste uren.
- [ ] Week/Maand wisselen en naar een andere week gaan werkt.
- [ ] Klik op een les: je ziet lokaal en docent, en je kan een kleur kiezen.
- [ ] Bij **Templates** een template maken, daarna met **+** een activiteit toevoegen.
- [ ] Bij **Links** een link toevoegen en openen. Na een paar seconden krijgt het tegeltje het logo van de website.
- [ ] Bij **Instellingen** een eigen foto kiezen: de zijbalk en de agenda worden glas.
- [ ] Bij **Instellingen** "Op de achtergrond bijwerken" aanzetten. Sluit de app, wacht een uur en open hem weer. Onderaan in de zijbalk hoort "Bijgewerkt ... min geleden" te staan met minder dan 60 minuten.
- [ ] Zet de schakelaar daarna weer uit als je wil stoppen met testen.

Voor wie het wil nakijken in Terminal: `launchctl list | grep studenthub` toont de taak zolang de schakelaar aan staat.

## 5. Terugsturen naar Zjef
- Je macOS-versie (Apple-menu > Over deze Mac) en of het een Apple silicon- of Intel-Mac is.
- De lijst hierboven met je opmerkingen en screenshots.
- Stuur geen screenshots met echte namen van klasgenoten of je links erop.

## Stoppen met testen
1. Zet in Instellingen "Op de achtergrond bijwerken" uit.
2. Sleep Blok uit Apps naar de prullenmand.
3. Wil je ook je gegevens weg: verwijder de map `~/Library/Application Support/be.zschaeken.studenthub/`.
