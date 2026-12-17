-- D1-database "onefold-gsm" (binding DB) voor Onefold op je gsm. Plan: docs/product/phone-plan.md, punt 1.3.
-- De Worker ziet hier alleen een willekeurig id, hashes van tokens, hoe groot een blob is en wanneer
-- hij kwam. Wat in een blob staat, kan hij niet lezen: dat is versleuteld op de pc of de gsm.
-- Ook gebruikt door worker/test.mjs (in de SQLite van Node), zodat de tests het echte schema proberen.

-- Eén rij per gekoppelde gsm. Het id is afgeleid van het geheim en zegt niets over de gebruiker.
CREATE TABLE IF NOT EXISTS pairs (
  id          TEXT PRIMARY KEY,
  pc_hash     TEXT NOT NULL,     -- SHA-256 van het pc-token
  phone_hash  TEXT NOT NULL,     -- SHA-256 van het gsm-token
  device_hash TEXT,              -- gezet bij de claim van de gsm
  created     INTEGER NOT NULL,  -- seconden sinds 1970
  pc_day      TEXT,              -- laatste dag dat de pc langskwam (alleen de dag)
  phone_day   TEXT,              -- idem voor de gsm
  ai_day      TEXT,              -- voor het dagmaximum van AI (stap 3)
  ai_count    INTEGER NOT NULL DEFAULT 0
);

-- De agendakopie: één blob per koppeling, telkens overschreven.
CREATE TABLE IF NOT EXISTS snapshots (
  pair    TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  blob    BLOB NOT NULL
);

-- Opdrachten van de gsm, en later het ontvangstbewijs van de pc.
CREATE TABLE IF NOT EXISTS commands (
  seq         INTEGER PRIMARY KEY AUTOINCREMENT,
  pair        TEXT NOT NULL,
  id          TEXT NOT NULL,     -- door de gsm gemaakt
  created     INTEGER NOT NULL,
  blob        BLOB NOT NULL,
  receipt     BLOB,
  receipt_seq INTEGER,
  UNIQUE (pair, id)
);

-- Hoeveel zinnen er op een dag naar het AI-model gingen, voor iedereen samen (stap 3). Alleen een
-- dag en een getal: de zinnen zelf worden nergens bewaard.
CREATE TABLE IF NOT EXISTS ai_days (
  day   TEXT PRIMARY KEY,
  count INTEGER NOT NULL
);

-- De pc vraagt elke minuut "nieuw sinds nummer X": zonder deze index leest dat elke rij.
CREATE INDEX IF NOT EXISTS commands_pair_seq ON commands (pair, seq);
