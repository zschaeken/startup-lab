//! Gedeelde logica van de student hub.
//!
//! Zowel `hub-sync` (achtergrond) als de app (venster) gebruiken deze crate,
//! zodat de regels voor feeds, instellingen en opslag maar op een plek staan.

pub mod feed;
pub mod fetch;
pub mod model;
pub mod settings;
pub mod store;
pub mod sync;
