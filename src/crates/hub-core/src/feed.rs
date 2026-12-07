//! Hulpfuncties om ICS-feeds (Canvas, Outlook) te lezen.
//!
//! Het echte parsen komt later. Hier staan al de twee eigenaardigheden
//! die we in de echte feeds zagen, met tests op verzonnen data.

/// Plakt "gevouwen" ICS-regels terug aan elkaar.
///
/// ICS breekt lange regels af na ongeveer 75 tekens. Een vervolgregel begint
/// met een spatie of tab. Zonder deze stap zou een beschrijving in stukken vallen.
pub fn unfold_lines(raw: &str) -> Vec<String> {
    let mut lines: Vec<String> = Vec::new();
    for line in raw.lines() {
        let is_continuation = line.starts_with(' ') || line.starts_with('\t');
        match lines.last_mut() {
            Some(previous) if is_continuation => previous.push_str(&line[1..]),
            _ => lines.push(line.to_string()),
        }
    }
    lines
}

/// Zet een Windows-tijdzonenaam om naar een IANA-naam.
///
/// Outlook schrijft "Romance Standard Time" in plaats van "Europe/Brussels".
/// Voorlopig alleen de zones die we nodig hebben. Onbekend geeft `None`,
/// zodat de sync een duidelijke fout kan tonen in plaats van fout te rekenen.
pub fn windows_tz_to_iana(windows_name: &str) -> Option<&'static str> {
    match windows_name {
        "Romance Standard Time" => Some("Europe/Brussels"),
        "W. Europe Standard Time" => Some("Europe/Amsterdam"),
        "GMT Standard Time" => Some("Europe/London"),
        "UTC" => Some("UTC"),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unfold_joins_continuation_lines() {
        let raw = "SUMMARY:Test opdracht voor\n  een verzonnen vak\nUID:abc";
        let lines = unfold_lines(raw);
        assert_eq!(lines, vec!["SUMMARY:Test opdracht voor een verzonnen vak", "UID:abc"]);
    }

    #[test]
    fn unfold_handles_crlf_and_tabs() {
        let raw = "DESCRIPTION:deel een\r\n\tdeel twee\r\nEND:VEVENT\r\n";
        let lines = unfold_lines(raw);
        assert_eq!(lines, vec!["DESCRIPTION:deel eendeel twee", "END:VEVENT"]);
    }

    #[test]
    fn unfold_empty_input_gives_no_lines() {
        assert!(unfold_lines("").is_empty());
    }

    #[test]
    fn maps_outlook_brussels_zone() {
        assert_eq!(windows_tz_to_iana("Romance Standard Time"), Some("Europe/Brussels"));
    }

    #[test]
    fn unknown_zone_gives_none() {
        assert_eq!(windows_tz_to_iana("Mars Standard Time"), None);
    }
}
