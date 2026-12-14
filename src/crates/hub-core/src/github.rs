//! Kaart "GitHub": de laatste commit, open issues en pull requests van een publiek project.
//!
//! Zonder sleutel. GitHub laat dan 60 vragen per uur toe per IP-adres, en 10 per minuut voor
//! zoeken (zo gemeld in de headers X-RateLimit-Limit, nagekeken op 2026-12-14). Een ronde kost
//! drie vragen. Het venster vraagt hoogstens om het half uur, en lib.rs onthoudt het antwoord.
//! Een privé-project kan niet: daar is een sleutel voor nodig, en die bouwen we (nog) niet.

use std::time::Duration;

use crate::fetch;

const API: &str = "https://api.github.com";
const TIMEOUT: Duration = Duration::from_secs(10);
const MAX_BYTES: u64 = 2 * 1024 * 1024;
const HEADERS: [(&str, &str); 2] = [("Accept", "application/vnd.github+json"), ("X-GitHub-Api-Version", "2022-11-28")];

/// Maakt van "eigenaar/naam" of een link naar het project ("https://github.com/a/b") "a/b".
pub fn check_repo(input: &str) -> Result<String, String> {
    let text = input.trim().trim_end_matches('/');
    let path = text
        .strip_prefix("https://github.com/")
        .or_else(|| text.strip_prefix("http://github.com/"))
        .or_else(|| text.strip_prefix("github.com/"))
        .unwrap_or(text);
    let mut parts = path.split('/');
    let (Some(owner), Some(name)) = (parts.next(), parts.next()) else {
        return Err("typ het project als eigenaar/naam, bv. tauri-apps/tauri".to_string());
    };
    let name = name.strip_suffix(".git").unwrap_or(name);
    let allowed = |part: &str, max: usize| {
        !part.is_empty()
            && part.len() <= max
            && part != "."
            && part != ".."
            && part.bytes().all(|byte| byte.is_ascii_alphanumeric() || b"-_.".contains(&byte))
    };
    if !allowed(owner, 39) || !allowed(name, 100) {
        return Err("typ het project als eigenaar/naam, bv. tauri-apps/tauri".to_string());
    }
    Ok(format!("{owner}/{name}"))
}

/// Haalt het project, de laatste commit en het aantal open pull requests op. Geeft een JSON-object
/// terug met de drie antwoorden van GitHub: {"repo": ..., "commits": ..., "pulls": ...}.
/// Lukt de commit of het tellen niet, dan staat daar null: het project zelf is genoeg voor de kaart.
pub fn fetch_repo(input: &str) -> Result<String, String> {
    let repo = check_repo(input)?;
    let agent = fetch::new_agent(TIMEOUT);
    let get = |path: &str| fetch::fetch_api(&agent, &format!("{API}{path}"), &HEADERS, MAX_BYTES);
    let info = get(&format!("/repos/{repo}")).map_err(|status| describe(status).to_string())?;
    let commits = get(&format!("/repos/{repo}/commits?per_page=1")).ok();
    let pulls = get(&format!("/search/issues?q=repo:{repo}+is:pr+is:open&per_page=1")).ok();
    Ok(format!(
        "{{\"repo\":{info},\"commits\":{},\"pulls\":{}}}",
        commits.as_deref().unwrap_or("null"),
        pulls.as_deref().unwrap_or("null")
    ))
}

fn describe(status: Option<u16>) -> &'static str {
    match status {
        Some(404) => "dat project bestaat niet of is privé",
        Some(403 | 429) => "GitHub laat even geen vragen meer toe (60 per uur). Probeer het later opnieuw",
        Some(_) => "GitHub geeft nu geen antwoord. Probeer het later opnieuw",
        None => "GitHub ophalen lukte niet. Is er internet?",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_repo_can_be_typed_or_pasted_as_a_link() {
        assert_eq!(check_repo("tauri-apps/tauri").unwrap(), "tauri-apps/tauri");
        assert_eq!(check_repo(" https://github.com/zschaeken/startup-lab/ ").unwrap(), "zschaeken/startup-lab");
        assert_eq!(check_repo("github.com/a/b.git").unwrap(), "a/b");
        assert_eq!(check_repo("https://github.com/a/b/issues/3").unwrap(), "a/b");
    }

    #[test]
    fn strange_names_never_reach_the_url() {
        for bad in ["", "tauri", "a/", "/b", "a/..", "a b/c", "a/b?x=1", "a/b#c", "https://gitlab.com/a/b"] {
            assert!(check_repo(bad).is_err(), "{bad} zou geweigerd moeten worden");
        }
    }

    #[test]
    fn errors_are_sentences() {
        assert!(describe(Some(404)).contains("privé"));
        assert!(describe(Some(403)).contains("60 per uur"));
    }

    /// Vraagt GitHub echt: `cargo test -p hub-core real_github -- --ignored`.
    #[test]
    #[ignore]
    fn real_github_answers() {
        let body = fetch_repo("tauri-apps/tauri").unwrap();
        assert!(body.starts_with("{\"repo\":{"));
    }
}
