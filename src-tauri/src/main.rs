#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use clinic_in_session::Game;
use serde_json::Value;
use std::{fs, path::PathBuf, sync::Mutex};
use tauri::Manager;

struct Session {
    game: Mutex<Game>,
    save: PathBuf,
}

#[tauri::command]
fn action(a: Value, state: tauri::State<'_, Session>) -> Result<Value, String> {
    let mut current = state.game.lock().map_err(|_| "游戏状态异常")?;
    if a["kind"] != "view" {
        // 在副本上操作，写入失败时界面与磁盘仍保持上一次成功的进度。
        let mut next = current.clone();
        next.apply(&a)?;
        let temp = state.save.with_extension("tmp");
        let bytes = serde_json::to_vec(&next).map_err(|e| e.to_string())?;
        fs::write(&temp, bytes)
            .and_then(|_| fs::rename(temp, &state.save))
            .map_err(|e| format!("无法保存进度：{e}"))?;
        *current = next;
    }
    Ok(current.view())
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            fs::create_dir_all(&dir)?;
            let save = dir.join("demo-v1.json");
            let game = match fs::read_to_string(&save) {
                Ok(s) => Game::load(&s).unwrap_or_else(|_| {
                    let backup = save.with_extension(format!(
                        "{}.bak",
                        std::time::SystemTime::now()
                            .duration_since(std::time::UNIX_EPOCH)
                            .unwrap_or_default()
                            .as_millis()
                    ));
                    let _ = fs::rename(&save, backup);
                    Game::default()
                }),
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => Game::default(),
                Err(e) => return Err(e.into()),
            };
            app.manage(Session {
                game: Mutex::new(game),
                save,
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![action])
        .run(tauri::generate_context!())
        .expect("桌面应用启动失败");
}
