//! Gedeelde logica van de student hub.
//!
//! Zowel `hub-sync` (achtergrond) als de app (venster) gebruiken deze crate,
//! zodat de regels voor feeds, instellingen en templates maar op een plek staan.

pub mod feed;
pub mod model;
pub mod settings;
pub mod sync;
