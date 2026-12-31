//! Which kept messages and statuses their sender deleted.
//!
//! `resources/keep-deleted.js` stops WhatsApp from applying a deletion, so the
//! message itself stays where WhatsApp already keeps it, encrypted, in the
//! account's own profile. Only the mark is stored here, in
//! `deleted-messages.json`: the random message id and whether a group admin did
//! it. No text, name, number or chat, so the file says nothing on its own.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use crate::accounts;
use crate::jsonfile::{self, Loaded};

pub const FILE: &str = "deleted-messages.json";
/// Marks kept per account; the oldest go first.
const KEEP: usize = 5000;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Mark {
    id: String,
    /// Deleted by a group admin instead of its sender.
    #[serde(default)]
    admin: bool,
}

type Marks = BTreeMap<String, Vec<Mark>>;

/// Serializes read-modify-write: every account page can call at once.
static LOCK: Mutex<()> = Mutex::new(());

/// Message ids are short hex-like tokens. Anything else (a chat key carries a
/// phone number) is refused, so the page cannot store personal data here.
fn valid_id(id: &str) -> bool {
    (8..=64).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric())
}

/// Add a mark; false when there is nothing new to save.
fn add(marks: &mut Marks, account: &str, id: String, admin: bool) -> bool {
    if !valid_id(&id) {
        return false;
    }
    let list = marks.entry(account.to_string()).or_default();
    if list.iter().any(|m| m.id == id) {
        return false;
    }
    list.push(Mark { id, admin });
    let extra = list.len().saturating_sub(KEEP);
    list.drain(..extra);
    true
}

fn path(app: &AppHandle) -> Option<PathBuf> {
    let dir = app.path().app_config_dir().ok()?;
    std::fs::create_dir_all(&dir).ok()?;
    Some(dir.join(FILE))
}

fn read(path: &std::path::Path) -> Marks {
    match jsonfile::read(path) {
        Loaded::Ok(m) | Loaded::Recovered(m) => m,
        Loaded::Missing | Loaded::Corrupt => Marks::default(),
    }
}

/// The calling account, from the webview's label: a page only ever sees and
/// changes its own marks.
fn caller(window: &tauri::Webview) -> Result<String, String> {
    crate::integration::remote(window)?;
    accounts::id_from_label(window.label())
        .map(str::to_string)
        .ok_or_else(|| "forbidden".into())
}

#[tauri::command(async)]
pub fn deleted_marks(window: tauri::Webview, app: AppHandle) -> Result<Vec<Mark>, String> {
    let account = caller(&window)?;
    let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    Ok(path(&app)
        .and_then(|p| read(&p).remove(&account))
        .unwrap_or_default())
}

/// Not refused while the app is locked: deletions keep arriving then.
#[tauri::command(async)]
pub fn mark_deleted(
    window: tauri::Webview,
    app: AppHandle,
    id: String,
    admin: bool,
) -> Result<(), String> {
    let account = caller(&window)?;
    let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let path = path(&app).ok_or("no config dir")?;
    let mut marks = read(&path);
    if add(&mut marks, &account, id, admin) {
        jsonfile::save(&path, &marks).map_err(|_| {
            crate::dlog::log("keep: marks not saved");
            String::from("not saved")
        })?;
    }
    Ok(())
}

/// Forget a removed account's marks.
pub fn forget(app: &AppHandle, account: &str) {
    let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let Some(path) = path(app) else { return };
    let mut marks = read(&path);
    if marks.remove(account).is_some() && jsonfile::save(&path, &marks).is_ok() {
        // The backup still lists the account.
        let _ = std::fs::remove_file(jsonfile::backup_path(&path));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn marks_are_per_account_and_not_repeated() {
        let mut m = Marks::default();
        assert!(add(&mut m, "default", "3EB0AAAA".into(), false));
        assert!(!add(&mut m, "default", "3EB0AAAA".into(), true));
        assert!(add(&mut m, "acct-2", "3EB0AAAA".into(), true));
        assert_eq!(m["default"].len(), 1);
        assert!(m["acct-2"][0].admin);
    }

    #[test]
    fn only_bare_message_ids_are_stored() {
        let mut m = Marks::default();
        for id in [
            "",
            "short",
            "false_15550001111@c.us_3EB0AAAA",
            "hola qué tal",
        ] {
            assert!(!add(&mut m, "default", id.into(), false), "{id}");
        }
        assert!(!add(&mut m, "default", "A".repeat(65), false));
        assert!(m.is_empty());
    }

    #[test]
    fn the_oldest_marks_go_first() {
        let mut m = Marks::default();
        for n in 0..KEEP + 3 {
            assert!(add(&mut m, "default", format!("ID{n:08}"), false));
        }
        assert_eq!(m["default"].len(), KEEP);
        assert_eq!(m["default"][0].id, "ID00000003");
    }
}
