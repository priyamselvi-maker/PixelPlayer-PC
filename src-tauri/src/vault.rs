use parking_lot::Mutex;
use std::collections::BTreeMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

/// Encrypted local secret vault bound to the current Windows user account via DPAPI
/// (`CryptProtectData` / `CryptUnprotectData`), stored in `%APPDATA%\PixelPlayer\vault.bin`.
/// Raw secrets NEVER leave Rust into `localStorage` or unencrypted JSON.
pub struct SecretVault {
    path: PathBuf,
    entries: Mutex<BTreeMap<String, String>>,
}

impl SecretVault {
    pub fn open(data_dir: &Path) -> Self {
        let path = data_dir.join("vault.bin");
        let entries = load_vault_file(&path).unwrap_or_default();
        Self {
            path,
            entries: Mutex::new(entries),
        }
    }

    pub fn set_secret(&self, key: &str, value: &str) -> Result<String, String> {
        let clean_key = key.trim();
        let clean_val = value.trim();
        if clean_key.is_empty() {
            return Err("Secret key name cannot be empty".into());
        }
        let mut map = self.entries.lock();
        if clean_val.is_empty() {
            map.remove(clean_key);
            save_vault_file(&self.path, &map)?;
            return Ok(String::new());
        }
        map.insert(clean_key.to_string(), clean_val.to_string());
        save_vault_file(&self.path, &map)?;
        Ok(mask_secret(clean_val))
    }

    pub fn delete_secret(&self, key: &str) -> Result<(), String> {
        let mut map = self.entries.lock();
        map.remove(key.trim());
        save_vault_file(&self.path, &map)
    }

    pub fn get_secret(&self, key: &str) -> Option<String> {
        self.entries.lock().get(key.trim()).cloned()
    }

    pub fn masked_map(&self) -> BTreeMap<String, String> {
        self.entries
            .lock()
            .iter()
            .map(|(k, v)| (k.clone(), mask_secret(v)))
            .collect()
    }
}

pub fn mask_secret(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    let chars: Vec<char> = trimmed.chars().collect();
    if chars.len() <= 4 {
        return "••••••••".to_string();
    }
    let tail: String = chars[chars.len() - 4..].iter().collect();
    format!("••••••••{tail}")
}

fn load_vault_file(path: &Path) -> Result<BTreeMap<String, String>, String> {
    if !path.is_file() {
        return Ok(BTreeMap::new());
    }
    let blob = fs::read(path).map_err(|e| format!("read vault: {e}"))?;
    if blob.is_empty() {
        return Ok(BTreeMap::new());
    }
    let plain = unprotect_bytes(&blob)?;
    serde_json::from_slice(&plain).map_err(|e| format!("decode vault json: {e}"))
}

fn save_vault_file(path: &Path, map: &BTreeMap<String, String>) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create vault dir: {e}"))?;
    }
    let plain = serde_json::to_vec(map).map_err(|e| format!("encode vault json: {e}"))?;
    let cipher = protect_bytes(&plain)?;
    let tmp = path.with_extension("bin.tmp");
    {
        let mut f = fs::File::create(&tmp).map_err(|e| format!("create vault tmp: {e}"))?;
        f.write_all(&cipher).map_err(|e| format!("write vault tmp: {e}"))?;
        let _ = f.sync_all();
    }
    if path.exists() {
        let _ = fs::remove_file(path);
    }
    fs::rename(&tmp, path).map_err(|e| format!("rename vault tmp: {e}"))?;
    Ok(())
}

#[cfg(target_os = "windows")]
#[repr(C)]
struct DataBlob {
    cb_data: u32,
    pb_data: *mut u8,
}

#[cfg(target_os = "windows")]
#[link(name = "crypt32")]
extern "system" {
    fn CryptProtectData(
        p_data_in: *const DataBlob,
        sz_data_descr: *const u16,
        p_optional_entropy: *const DataBlob,
        pv_reserved: *mut std::ffi::c_void,
        p_prompt_struct: *mut std::ffi::c_void,
        dw_flags: u32,
        p_data_out: *mut DataBlob,
    ) -> i32;

    fn CryptUnprotectData(
        p_data_in: *const DataBlob,
        ppsz_data_descr: *mut *mut u16,
        p_optional_entropy: *const DataBlob,
        pv_reserved: *mut std::ffi::c_void,
        p_prompt_struct: *mut std::ffi::c_void,
        dw_flags: u32,
        p_data_out: *mut DataBlob,
    ) -> i32;
}

#[cfg(target_os = "windows")]
#[link(name = "kernel32")]
extern "system" {
    fn LocalFree(h_mem: *mut std::ffi::c_void) -> *mut std::ffi::c_void;
}

#[cfg(target_os = "windows")]
fn protect_bytes(plain: &[u8]) -> Result<Vec<u8>, String> {
    let input = DataBlob {
        cb_data: plain.len() as u32,
        pb_data: plain.as_ptr() as *mut u8,
    };
    let mut output = DataBlob {
        cb_data: 0,
        pb_data: std::ptr::null_mut(),
    };
    // CRYPTPROTECT_UI_FORBIDDEN = 0x1
    let ok = unsafe {
        CryptProtectData(
            &input,
            std::ptr::null(),
            std::ptr::null(),
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            0x1,
            &mut output,
        )
    };
    if ok == 0 || output.pb_data.is_null() {
        return Err("Windows DPAPI CryptProtectData failed".into());
    }
    let slice = unsafe { std::slice::from_raw_parts(output.pb_data, output.cb_data as usize) };
    let out = slice.to_vec();
    unsafe {
        LocalFree(output.pb_data as *mut std::ffi::c_void);
    }
    Ok(out)
}

#[cfg(target_os = "windows")]
fn unprotect_bytes(cipher: &[u8]) -> Result<Vec<u8>, String> {
    let input = DataBlob {
        cb_data: cipher.len() as u32,
        pb_data: cipher.as_ptr() as *mut u8,
    };
    let mut output = DataBlob {
        cb_data: 0,
        pb_data: std::ptr::null_mut(),
    };
    let ok = unsafe {
        CryptUnprotectData(
            &input,
            std::ptr::null_mut(),
            std::ptr::null(),
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            0x1,
            &mut output,
        )
    };
    if ok == 0 || output.pb_data.is_null() {
        return Err("Windows DPAPI CryptUnprotectData failed".into());
    }
    let slice = unsafe { std::slice::from_raw_parts(output.pb_data, output.cb_data as usize) };
    let out = slice.to_vec();
    unsafe {
        LocalFree(output.pb_data as *mut std::ffi::c_void);
    }
    Ok(out)
}

#[cfg(not(target_os = "windows"))]
fn protect_bytes(plain: &[u8]) -> Result<Vec<u8>, String> {
    use aes_gcm::{aead::Aead, Aes256Gcm, KeyInit, Nonce};
    use sha2::{Digest, Sha256};
    let seed = std::env::var("USER").unwrap_or_else(|_| "pixelplayer-local".into());
    let key_bytes = Sha256::digest(seed.as_bytes());
    let cipher = Aes256Gcm::new_from_slice(&key_bytes).map_err(|e| e.to_string())?;
    let nonce = Nonce::from_slice(b"pxplayerv110");
    cipher
        .encrypt(nonce, plain)
        .map_err(|_| "vault encrypt failed".to_string())
}

#[cfg(not(target_os = "windows"))]
fn unprotect_bytes(cipher_bytes: &[u8]) -> Result<Vec<u8>, String> {
    use aes_gcm::{aead::Aead, Aes256Gcm, KeyInit, Nonce};
    use sha2::{Digest, Sha256};
    let seed = std::env::var("USER").unwrap_or_else(|_| "pixelplayer-local".into());
    let key_bytes = Sha256::digest(seed.as_bytes());
    let cipher = Aes256Gcm::new_from_slice(&key_bytes).map_err(|e| e.to_string())?;
    let nonce = Nonce::from_slice(b"pxplayerv110");
    cipher
        .decrypt(nonce, cipher_bytes)
        .map_err(|_| "vault decrypt failed".to_string())
}

/// One-time migration moving any plaintext API keys/tokens found inside legacy `preferences` JSON
/// directly into the DPAPI encrypted vault and scrubbing them from the plaintext JSON.
pub fn migrate_plaintext_prefs_secrets(vault: &SecretVault, prefs_json: &str) -> Option<String> {
    let mut val: serde_json::Value = serde_json::from_str(prefs_json).ok()?;
    let mut changed = false;

    if let Some(ai) = val.get_mut("aiConfig").and_then(|v| v.as_object_mut()) {
        let provider = ai
            .get("provider")
            .and_then(|v| v.as_str())
            .unwrap_or("gemini")
            .to_string();
        if let Some(k) = ai.get("apiKey").and_then(|v| v.as_str()).map(|s| s.trim().to_string()) {
            if !k.is_empty() && !k.starts_with("••••") {
                let _ = vault.set_secret(&format!("ai:{provider}"), &k);
                ai.insert("apiKey".into(), serde_json::Value::String(String::new()));
                changed = true;
            }
        }
    }

    if let Some(tok) = val.get("listenBrainzToken").and_then(|v| v.as_str()).map(|s| s.trim().to_string()) {
        if !tok.is_empty() && !tok.starts_with("••••") {
            let _ = vault.set_secret("listenbrainz:token", &tok);
            val.as_object_mut()?.insert("listenBrainzToken".into(), serde_json::Value::String(String::new()));
            changed = true;
        }
    }

    changed.then(|| serde_json::to_string(&val).unwrap_or_else(|_| prefs_json.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dpapi_vault_encrypts_decrypts_and_never_writes_plaintext() {
        let dir = std::env::temp_dir().join(format!("pp_vault_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        let secret = "sk-test-super-secret-value-9876";
        let vault = SecretVault::open(&dir);
        let masked = vault.set_secret("ai:openai", secret).unwrap();
        assert_eq!(masked, "••••••••9876");

        // Raw file bytes on disk MUST NEVER contain plaintext secret!
        let disk_bytes = fs::read(dir.join("vault.bin")).unwrap();
        let disk_lossy = String::from_utf8_lossy(&disk_bytes);
        assert!(!disk_lossy.contains(secret));
        assert!(!disk_lossy.contains("ai:openai"));

        // Reopening vault from disk decrypts accurately
        let vault2 = SecretVault::open(&dir);
        assert_eq!(vault2.get_secret("ai:openai").as_deref(), Some(secret));
        assert_eq!(vault2.masked_map().get("ai:openai").map(String::as_str), Some("••••••••9876"));

        vault2.delete_secret("ai:openai").unwrap();
        assert!(vault2.get_secret("ai:openai").is_none());

        let _ = fs::remove_dir_all(&dir);
    }
}
