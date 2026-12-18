#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use clinic_in_session::Game;
use serde_json::Value;
use std::{fs, path::PathBuf, sync::Mutex};
use tauri::{LogicalSize, Manager, Size};

struct Session {
    game: Mutex<Game>,
    save: PathBuf,
}

fn apply_window_prefs(window: &tauri::WebviewWindow, mode: &str, resolution: &str) {
    match mode {
        "fullscreen" => {
            let _ = window.set_decorations(true);
            let _ = window.set_fullscreen(true);
        }
        "borderless" => {
            let _ = window.set_fullscreen(false);
            let _ = window.set_decorations(false);
            let _ = window.maximize();
        }
        _ => {
            let _ = window.set_fullscreen(false);
            let _ = window.unmaximize();
            let _ = window.set_decorations(true);
            if let Some((w, h)) = resolution.split_once('x') {
                if let (Ok(w), Ok(h)) = (w.parse::<f64>(), h.parse::<f64>()) {
                    let _ = window
                        .set_size(Size::Logical(LogicalSize::new(w.max(880.0), h.max(600.0))));
                    let _ = window.center();
                }
            }
        }
    }
}

#[tauri::command]
fn apply_window(mode: String, resolution: String, app: tauri::AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("main") {
        apply_window_prefs(&window, &mode, &resolution);
    }
    Ok(())
}

#[tauri::command]
fn apply_zoom(scale: f64, app: tauri::AppHandle) -> Result<(), String> {
    let clamped = if scale.is_finite() {
        scale.clamp(0.75, 1.5)
    } else {
        1.0
    };
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_zoom(clamped);
    }
    Ok(())
}

#[tauri::command]
async fn action(a: Value, state: tauri::State<'_, Session>) -> Result<Value, String> {
    let mut current = state.game.lock().map_err(|_| "游戏状态异常")?;
    let kind = a["kind"].as_str().unwrap_or_default();
    if kind != "view" {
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
    if kind == "settings" {
        return Ok(serde_json::json!({ "settings": current.settings }));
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
            if let Some(window) = app.get_webview_window("main") {
                let mode = game.settings()["windowMode"].as_str().unwrap_or("windowed");
                let res = game.settings()["resolution"].as_str().unwrap_or("1280x850");
                if mode != "windowed" || res != "1280x850" {
                    apply_window_prefs(&window, mode, res);
                }
                if let Some(scale) = game.settings()["fontScale"].as_f64() {
                    if (scale - 100.0).abs() > f64::EPSILON {
                        let _ = window.set_zoom((scale / 100.0).clamp(0.75, 1.5));
                    }
                }
            }
            app.manage(Session {
                game: Mutex::new(game),
                save,
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![action, apply_window, apply_zoom])
        .run(tauri::generate_context!())
        .expect("桌面应用启动失败");
}
