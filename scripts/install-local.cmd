@echo off
rem Zet de laatste release-build van Onefold op deze computer, zonder vragen.
rem Eerst bouwen: in src\app  "npm run tauri build".
rem
rem Starten vanuit de Verkenner (dubbelklik) of met:  explorer.exe scripts\install-local.cmd
rem Niet rechtstreeks vanuit de Claude-app: die draait in een MSIX-doos en zou de
rem installatie in een verborgen map zetten.
rem
rem De gegevens (%LOCALAPPDATA% en %APPDATA%\be.zschaeken.studenthub) krijgen eerst een kopie
rem in Documenten en blijven staan. Het logboek komt in src\target\install-log.txt.
setlocal
set ROOT=%~dp0..
set LOG=%ROOT%\src\target\install-log.txt
rem Het versienummer staat ook in src\Cargo.toml, tauri.conf.json en package.json: samen aanpassen.
set VERSION=0.2.0
set SETUP=%ROOT%\src\target\release\bundle\nsis\Onefold_%VERSION%_x64-setup.exe
set ID=be.zschaeken.studenthub
set BACKUP=%USERPROFILE%\Documents\Onefold-backup

echo start %date% %time% > "%LOG%"
if not exist "%SETUP%" (
  echo Geen setup gevonden: eerst bouwen >> "%LOG%"
  exit /b 1
)

rem Eerst netjes vragen om te sluiten, daarna pas afdwingen.
taskkill /im hub-app.exe >> "%LOG%" 2>&1
timeout /t 3 /nobreak > nul
taskkill /f /im hub-app.exe >> "%LOG%" 2>&1
rem Na afdwingen blijft het programma nog even bezet. Te vroeg installeren slaat het dan stil over.
timeout /t 3 /nobreak > nul

echo backup >> "%LOG%"
robocopy "%APPDATA%\%ID%" "%BACKUP%\Roaming" /E /R:1 /W:1 /XD EBWebView /NFL /NDL /NP /NJH >> "%LOG%" 2>&1
robocopy "%LOCALAPPDATA%\%ID%" "%BACKUP%\Local" /E /R:1 /W:1 /XD EBWebView /NFL /NDL /NP /NJH >> "%LOG%" 2>&1

echo install >> "%LOG%"
start "" /wait "%SETUP%" /S
echo setup exit code %errorlevel% >> "%LOG%"
dir "%LOCALAPPDATA%\Onefold" >> "%LOG%" 2>&1

rem De setup meldt geen fout als het programma bezet was: zelf nakijken of het vervangen is.
rem Op grootte, niet op tijd: de bundelaar stempelt het programma in de setup net voor het inpakken,
rem dus de tijd kan een minuut verschillen van het bestand in target (vals alarm op 2026-12-09).
for %%F in ("%ROOT%\src\target\release\hub-app.exe") do set BUILT=%%~zF
for %%F in ("%LOCALAPPDATA%\Onefold\hub-app.exe") do set INSTALLED=%%~zF
if not "%BUILT%"=="%INSTALLED%" echo LET OP: het programma is niet vervangen. Voer dit script opnieuw uit. >> "%LOG%"

start "" "%LOCALAPPDATA%\Onefold\hub-app.exe"
echo klaar %date% %time% >> "%LOG%"
