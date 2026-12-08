//! Kleur per vak. De gebruiker kiest zelf, anders krijgt elk vak een vaste standaardkleur.

use std::collections::HashMap;

/// De 8 kleuren die de gebruiker kan kiezen. De UI kent per naam een kleur voor licht en donker.
pub const COURSE_COLORS: [&str; 8] = ["blue", "green", "indigo", "purple", "pink", "orange", "teal", "brown"];

pub fn is_course_color(name: &str) -> bool {
    COURSE_COLORS.contains(&name)
}

/// Sleutel waaraan een gekozen kleur hangt.
///
/// Voorlopig is dat de titel van het event, zodat alle lessen "Web Development"
/// dezelfde kleur krijgen. Een Canvas-deadline aan het juiste vak koppelen kan pas
/// als we de beschrijvingen lezen (MVP stap 6).
pub fn course_key(title: &str) -> String {
    title.trim().to_string()
}

/// Vaste standaardkleur voor een sleutel.
///
/// We rekenen zelf een hash (FNV-1a) in plaats van Rust's `DefaultHasher`, want die
/// mag tussen Rust-versies veranderen. Dan zouden alle kleuren na een update verspringen.
pub fn default_color(key: &str) -> &'static str {
    let mut hash: u32 = 0x811c_9dc5;
    for byte in key.bytes() {
        hash ^= u32::from(byte);
        hash = hash.wrapping_mul(0x0100_0193);
    }
    COURSE_COLORS[(hash % COURSE_COLORS.len() as u32) as usize]
}

/// De gekozen kleur, of de standaardkleur als er niets (geldigs) gekozen is.
pub fn color_for(key: &str, chosen: &HashMap<String, String>) -> String {
    match chosen.get(key) {
        Some(color) if is_course_color(color) => color.clone(),
        _ => default_color(key).to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_color_is_stable_and_valid() {
        assert_eq!(default_color("Web Development"), default_color("Web Development"));
        assert!(is_course_color(default_color("Web Development")));
        assert!(is_course_color(default_color("")));
    }

    #[test]
    fn different_courses_get_different_colors() {
        let names = ["Web Development", "Data Science", "Security Basics", "Project AI", "Randstad", "Training", "Wiskunde", "Engels"];
        let mut used: Vec<&str> = names.iter().map(|name| default_color(name)).collect();
        used.sort();
        used.dedup();
        assert!(used.len() >= 4, "de standaardkleuren moeten gespreid zijn: {used:?}");
    }

    #[test]
    fn chosen_color_wins_unless_it_is_unknown() {
        let mut chosen = HashMap::new();
        chosen.insert("Data Science".to_string(), "pink".to_string());
        chosen.insert("Oud vak".to_string(), "magenta".to_string());
        assert_eq!(color_for("Data Science", &chosen), "pink");
        assert_eq!(color_for("Oud vak", &chosen), default_color("Oud vak"));
        assert_eq!(color_for("Ander vak", &chosen), default_color("Ander vak"));
    }

    #[test]
    fn course_key_ignores_spaces_around_the_title() {
        assert_eq!(course_key("  Web Development "), "Web Development");
    }
}
