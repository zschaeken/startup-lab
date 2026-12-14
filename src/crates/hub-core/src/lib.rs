//! Gedeelde logica van Onefold (heette eerst "Student Hub", daarna "Blok").
//!
//! Zowel `hub-sync` (achtergrond) als de app (venster) gebruiken deze crate,
//! zodat de regels voor feeds, instellingen en opslag maar op een plek staan.

pub mod activities;
pub mod appearance;
pub mod backup;
pub mod cardfeed;
pub mod cards;
pub mod colors;
pub mod crypto;
pub mod favicon;
pub mod feed;
pub mod export;
pub mod feeds;
pub mod fetch;
pub mod links;
pub mod login;
pub mod model;
pub mod news;
pub mod paths;
pub mod phone;
pub mod schedule;
pub mod settings;
pub mod status;
pub mod store;
pub mod sync;
pub mod tasks;
pub mod titles;
pub mod travel;
pub mod trash;
pub mod week;
