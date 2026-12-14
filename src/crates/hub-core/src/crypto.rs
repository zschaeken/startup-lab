//! Versleuteling tussen de pc en de gsm (decision 0019, plan punt 2.1).
//!
//! Precies dezelfde rekensom als `src/app/src/lib/phone/crypto.ts` op de gsm. De test hieronder
//! leest `src/app/scripts/crypto-vectors.json`, dat ook `npm test` gebruikt: zo is bewezen dat
//! beide kanten dezelfde bytes uitrekenen.
//!
//! Uit het koppelgeheim (32 willekeurige bytes) komen met HKDF-SHA256 drie dingen, elk met een
//! eigen label: het id van de koppeling, het gsm-token en de sleutel voor AES-256-GCM.
//! Een blob is: versie (1 byte) | nonce (12 bytes) | versleutelde tekst met controlecode. In de
//! controle zit ook waar de blob hoort (koppeling, soort, opdracht of versie).

use aes_gcm::Aes256Gcm;
use aes_gcm::aead::{Aead, KeyInit, Nonce, Payload};
use hkdf::Hkdf;
use sha2::{Digest, Sha256};

pub const SECRET_BYTES: usize = 32;
pub const BLOB_VERSION: u8 = 1;
const NONCE_BYTES: usize = 12;
const TAG_BYTES: usize = 16;

const LABEL_ID: &str = "onefold-gsm id v1";
const LABEL_TOKEN: &str = "onefold-gsm token v1";
const LABEL_KEY: &str = "onefold-gsm key v1";

/// Opdracht, ontvangstbewijs of agendakopie.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BlobKind {
    Command,
    Receipt,
    Snapshot,
}

impl BlobKind {
    fn as_str(self) -> &'static str {
        match self {
            BlobKind::Command => "cmd",
            BlobKind::Receipt => "rcp",
            BlobKind::Snapshot => "snap",
        }
    }
}

/// Wat uit het koppelgeheim komt. De sleutel verlaat deze struct nooit.
pub struct Pairing {
    /// Id van de koppeling (16 bytes, base64url). Niet geheim.
    pub id: String,
    /// Het gsm-token (32 bytes, base64url). De Worker kent alleen de SHA-256 ervan.
    pub phone_token: String,
    key: [u8; 32],
}

/// HKDF-SHA256 (RFC 5869).
pub fn hkdf(ikm: &[u8], salt: &[u8], info: &[u8], length: usize) -> Result<Vec<u8>, String> {
    let mut okm = vec![0; length];
    Hkdf::<Sha256>::new(Some(salt), ikm)
        .expand(info, &mut okm)
        .map_err(|_| "sleutel afleiden mislukt".to_string())?;
    Ok(okm)
}

/// Id, gsm-token en sleutel uit het koppelgeheim. Pc en gsm rekenen hetzelfde uit.
pub fn derive(secret: &[u8]) -> Result<Pairing, String> {
    if secret.len() != SECRET_BYTES {
        return Err("het koppelgeheim heeft niet de juiste lengte".to_string());
    }
    let id = b64url_encode(&hkdf(secret, &[], LABEL_ID.as_bytes(), 16)?);
    let phone_token = b64url_encode(&hkdf(secret, &[], LABEL_TOKEN.as_bytes(), 32)?);
    let mut key = [0; 32];
    key.copy_from_slice(&hkdf(secret, &[], LABEL_KEY.as_bytes(), 32)?);
    Ok(Pairing { id, phone_token, key })
}

impl Pairing {
    /// Versleutelt `plain` met een nieuwe, willekeurige nonce.
    pub fn seal(&self, kind: BlobKind, reference: &str, plain: &[u8]) -> Result<Vec<u8>, String> {
        let mut nonce = [0; NONCE_BYTES];
        getrandom::fill(&mut nonce).map_err(|_| "geen willekeurige getallen beschikbaar".to_string())?;
        self.seal_with(kind, reference, plain, nonce)
    }

    /// Met een vaste nonce: alleen voor de testwaarden. Een nonce mag nooit twee keer dienen.
    fn seal_with(&self, kind: BlobKind, reference: &str, plain: &[u8], nonce: [u8; NONCE_BYTES]) -> Result<Vec<u8>, String> {
        let cipher = Aes256Gcm::new_from_slice(&self.key).map_err(|_| "ongeldige sleutel".to_string())?;
        let aad = context(&self.id, kind, reference);
        let sealed = cipher
            .encrypt(&Nonce::<Aes256Gcm>::from(nonce), Payload { msg: plain, aad: &aad })
            .map_err(|_| "versleutelen mislukt".to_string())?;
        let mut blob = Vec::with_capacity(1 + NONCE_BYTES + sealed.len());
        blob.push(BLOB_VERSION);
        blob.extend_from_slice(&nonce);
        blob.extend_from_slice(&sealed);
        Ok(blob)
    }

    /// Ontsleutelt een blob. Een fout als hij veranderd is of niet op deze plaats hoort.
    pub fn open(&self, kind: BlobKind, reference: &str, blob: &[u8]) -> Result<Vec<u8>, String> {
        if blob.len() < 1 + NONCE_BYTES + TAG_BYTES || blob[0] != BLOB_VERSION {
            return Err("onbekende blob".to_string());
        }
        let mut nonce = [0; NONCE_BYTES];
        nonce.copy_from_slice(&blob[1..=NONCE_BYTES]);
        let cipher = Aes256Gcm::new_from_slice(&self.key).map_err(|_| "ongeldige sleutel".to_string())?;
        let aad = context(&self.id, kind, reference);
        cipher
            .decrypt(&Nonce::<Aes256Gcm>::from(nonce), Payload { msg: &blob[1 + NONCE_BYTES..], aad: &aad })
            .map_err(|_| "de blob gaat niet open".to_string())
    }
}

/// Wat mee in de controle zit: waar deze blob hoort.
fn context(pair_id: &str, kind: BlobKind, reference: &str) -> Vec<u8> {
    format!("onefold-gsm|{pair_id}|{}|{reference}", kind.as_str()).into_bytes()
}

/// Willekeurige bytes van het besturingssysteem.
pub fn random_bytes<const N: usize>() -> Result<[u8; N], String> {
    let mut bytes = [0; N];
    getrandom::fill(&mut bytes).map_err(|_| "geen willekeurige getallen beschikbaar".to_string())?;
    Ok(bytes)
}

/// SHA-256 van een token, als hex. Zo bewaart de Worker een token zonder het te kennen.
pub fn sha256_hex(text: &str) -> String {
    hex(&Sha256::digest(text.as_bytes()))
}

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

const B64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/// Base64url zonder "=": past in een adres en in JSON. Eigen code, geen crate nodig.
pub fn b64url_encode(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let triple = chunk.iter().enumerate().fold(0u32, |acc, (index, &byte)| acc | (u32::from(byte) << (16 - 8 * index)));
        // Een stuk van n bytes geeft n + 1 tekens.
        for position in 0..=chunk.len() {
            let index = (triple >> (18 - 6 * position)) & 0x3F;
            out.push(char::from(B64[index as usize]));
        }
    }
    out
}

/// Omgekeerd. Een fout bij een teken dat niet in base64url hoort.
pub fn b64url_decode(text: &str) -> Result<Vec<u8>, String> {
    let value = |byte: u8| B64.iter().position(|&known| known == byte).map(|index| index as u32);
    let bytes = text.as_bytes();
    if bytes.len() % 4 == 1 {
        return Err("geen base64url".to_string());
    }
    let mut out = Vec::with_capacity(bytes.len() * 3 / 4);
    for chunk in bytes.chunks(4) {
        let mut triple = 0u32;
        for (position, &byte) in chunk.iter().enumerate() {
            triple |= value(byte).ok_or("geen base64url")? << (18 - 6 * position);
        }
        for index in 0..chunk.len() - 1 {
            out.push((triple >> (16 - 8 * index)) as u8);
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    fn vectors() -> Value {
        serde_json::from_str(include_str!("../../../app/scripts/crypto-vectors.json")).unwrap()
    }

    fn from_hex(text: &str) -> Vec<u8> {
        (0..text.len()).step_by(2).map(|index| u8::from_str_radix(&text[index..index + 2], 16).unwrap()).collect()
    }

    fn text(value: &Value) -> &str {
        value.as_str().unwrap()
    }

    #[test]
    fn hkdf_gives_the_official_rfc_5869_values() {
        for case in vectors()["rfc5869"].as_array().unwrap() {
            let length = case["length"].as_u64().unwrap() as usize;
            let okm = hkdf(&from_hex(text(&case["ikm"])), &from_hex(text(&case["salt"])), &from_hex(text(&case["info"])), length).unwrap();
            assert_eq!(hex(&okm), text(&case["okm"]));
        }
    }

    #[test]
    fn pairing_gives_the_same_id_token_hash_and_key_as_the_phone() {
        let v = vectors();
        let pairing = derive(&b64url_decode(text(&v["pairing"]["secret"])).unwrap()).unwrap();
        assert_eq!(pairing.id, text(&v["pairing"]["id"]));
        assert_eq!(pairing.phone_token, text(&v["pairing"]["phone_token"]));
        assert_eq!(sha256_hex(&pairing.phone_token), text(&v["pairing"]["phone_token_hash"]));
        assert_eq!(hex(&pairing.key), text(&v["pairing"]["key"]));
    }

    #[test]
    fn sealing_with_a_fixed_nonce_gives_the_blob_of_the_phone_and_opens_again() {
        let v = vectors();
        let pairing = derive(&b64url_decode(text(&v["pairing"]["secret"])).unwrap()).unwrap();
        let seal = &v["seal"];
        let mut nonce = [0; NONCE_BYTES];
        nonce.copy_from_slice(&from_hex(text(&seal["nonce"])));
        assert_eq!(text(&seal["kind"]), "cmd");
        let blob = pairing.seal_with(BlobKind::Command, text(&seal["ref"]), text(&seal["plain"]).as_bytes(), nonce).unwrap();
        assert_eq!(b64url_encode(&blob), text(&seal["blob"]));
        let plain = pairing.open(BlobKind::Command, text(&seal["ref"]), &b64url_decode(text(&seal["blob"])).unwrap()).unwrap();
        assert_eq!(plain, text(&seal["plain"]).as_bytes());
    }

    #[test]
    fn a_blob_in_another_place_or_with_a_changed_byte_does_not_open() {
        let pairing = derive(&random_bytes::<32>().unwrap()).unwrap();
        let blob = pairing.seal(BlobKind::Command, "abc12345", b"{\"hello\":1}").unwrap();
        assert!(pairing.open(BlobKind::Command, "abc12345", &blob).is_ok());
        assert!(pairing.open(BlobKind::Receipt, "abc12345", &blob).is_err());
        assert!(pairing.open(BlobKind::Command, "other123", &blob).is_err());
        let mut changed = blob.clone();
        changed[20] ^= 1;
        assert!(pairing.open(BlobKind::Command, "abc12345", &changed).is_err());
        assert!(pairing.open(BlobKind::Command, "abc12345", &blob[..10]).is_err());
        // Een nieuwe nonce per keer: hetzelfde twee keer versleutelen geeft een andere blob.
        assert_ne!(pairing.seal(BlobKind::Command, "abc12345", b"{\"hello\":1}").unwrap(), blob);
        let other = derive(&random_bytes::<32>().unwrap()).unwrap();
        assert!(other.open(BlobKind::Command, "abc12345", &blob).is_err());
    }

    #[test]
    fn base64url_round_trips_every_length() {
        for length in 0..40 {
            let bytes: Vec<u8> = (0..length).map(|index| (index * 37 + 11) as u8).collect();
            let encoded = b64url_encode(&bytes);
            assert!(!encoded.contains('=') && !encoded.contains('+') && !encoded.contains('/'));
            assert_eq!(b64url_decode(&encoded).unwrap(), bytes);
        }
        assert_eq!(b64url_encode(&[0xfb, 0xff]), "-_8");
        assert!(b64url_decode("ab+c").is_err());
        assert!(b64url_decode("abcde").is_err());
        assert!(derive(&[0; 31]).is_err());
    }
}
