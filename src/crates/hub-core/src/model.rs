//! Basistypes die door de hele app gebruikt worden.

/// Waar een event vandaan komt. Bepaalt hoe het gesynct wordt.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SourceKind {
    /// Canvas kalenderfeed (ICS-link): deadlines en opdrachten.
    Canvas,
    /// Gepubliceerde Outlook-kalender (ICS-link): lessen en eigen afspraken.
    Outlook,
    /// Zelf ingegeven via een activiteit-template (job, training, match).
    Manual,
}

/// Toestand van een bron na de laatste sync, zodat de gebruiker ziet hoe vers de data is.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SyncStatus {
    /// Nog nooit gesynct.
    Never,
    /// Laatste sync gelukt. Tijdstip als ISO-tekst tot we een datum-library toevoegen.
    Ok { at: String },
    /// Laatste sync mislukt. Oude data blijft bewaard, alleen de status verandert.
    Failed { at: String, reason: String },
}

/// Soort activiteit-template. Het soort bepaalt welke velden gevraagd worden.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TemplateKind {
    WorkShift,
    Training,
    Match,
    Free,
}
