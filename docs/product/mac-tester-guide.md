# Onefold testen op een Mac

Bedankt om te testen. Dit duurt ongeveer 20 minuten, plus een uur wachten voor de laatste test.
De app is een testversie. Ze staat niet in de App Store en is niet bij Apple geregistreerd, daarom moet je hem een keer zelf toelaten.

## Wat je nodig hebt
- Een Mac met macOS 13 of nieuwer (Apple silicon of Intel, allebei goed).
- Het bestand `Onefold_0.1.0_universal.dmg`. Dat krijg je van Zjef.
- Je eigen Canvas-link en Outlook-link (zie stap 3). Die links blijven op jouw Mac. Stuur ze nooit door, ook niet naar Zjef: wie de link heeft, kan je agenda lezen.

## 1. Installeren
1. Dubbelklik op het `.dmg`-bestand.
2. Sleep **Onefold** naar de map **Apps** (Applications).
3. Werp de schijf uit (het pijltje naast "Onefold" in de Finder-zijbalk).

## 2. De eerste keer openen
1. Open Onefold vanuit Apps. macOS zegt dat het de app niet kan controleren. Klik op **Gereed** (niet op "Verplaats naar prullenmand").
2. Open **Systeeminstellingen > Privacy en beveiliging** en scroll naar onder.
3. Naast "Onefold werd geblokkeerd" klik je op **Open toch** (Engels: Open Anyway). Bevestig met je wachtwoord of Touch ID.
4. Op macOS 14 of ouder kan het ook zo: rechtsklik op de app, **Open**, en dan nog eens **Open**.

Daarna opent de app gewoon met een dubbelklik.

## 3. Je agenda's koppelen
Bij de eerste start toont de app een welkomstscherm.

1. Vink aan welke agenda's je wil koppelen (Canvas, Outlook of een andere agenda) en klik op **Start met koppelen**.
2. Volg de stappen. Elke stap toont een schermafbeelding met een oranje kader rond waar je moet klikken.
3. Plak op de laatste stap je link en klik op **Koppelen**. De app haalt je agenda meteen op.

Later wijzigen of een agenda toevoegen kan in **Instellingen**, kaart **Agenda's**.

## 4. Wat je test
Kruis aan wat werkt. Noteer wat raar is, liefst met een screenshot (Cmd+Shift+4).

- [ ] Het welkomstscherm en de stappen om je links te vinden zijn duidelijk.
- [ ] De week toont je lessen en deadlines op de juiste uren.
- [ ] Week/Maand wisselen en naar een andere week gaan werkt.
- [ ] Klik op een les: je ziet lokaal en docent, en je kan een kleur kiezen.
- [ ] Bij **Templates** een template maken, daarna met **+** een activiteit toevoegen.
- [ ] Bij **Links** een link toevoegen en openen. Na een paar seconden krijgt het tegeltje het logo van de website.
- [ ] Bij **Instellingen** een eigen foto kiezen: de zijbalk en de agenda worden glas.
- [ ] Bij **Instellingen** "Op de achtergrond bijwerken" aanzetten. Sluit de app, wacht een uur en open hem weer. Onderaan in de zijbalk hoort "Bijgewerkt ... min geleden" te staan met minder dan 60 minuten.
- [ ] Zet de schakelaar daarna weer uit als je wil stoppen met testen.
- [ ] Bij **Instellingen** "Onefold openen als je je aanmeldt" aanzetten, afmelden en weer aanmelden: Onefold opent vanzelf. Daarna weer uitzetten als je dat niet wil.

Voor wie het wil nakijken in Terminal: `launchctl list | grep studenthub` toont de taak zolang de schakelaar aan staat.

## 5. Terugsturen naar Zjef
- Je macOS-versie (Apple-menu > Over deze Mac) en of het een Apple silicon- of Intel-Mac is.
- De lijst hierboven met je opmerkingen en screenshots.
- Stuur geen screenshots met echte namen van klasgenoten of je links erop.

## Stoppen met testen
1. Zet in Instellingen "Op de achtergrond bijwerken" uit.
2. Sleep Onefold uit Apps naar de prullenmand.
3. Wil je ook je gegevens weg: verwijder de map `~/Library/Application Support/be.zschaeken.studenthub/`.
