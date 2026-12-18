// Playwright runs the same Rust engine over stdin without exposing a TCP server.
use clinic_in_session::Game;
use serde_json::{json, Value};
use std::io::{self, BufRead};
fn main() {
    let mut game = Game::default();
    for line in io::stdin().lock().lines().map_while(Result::ok) {
        let a: Value = serde_json::from_str(&line).unwrap();
        // 仅测试进程允许从内存恢复场景，不读写玩家的本地存档。
        let result = if a["kind"] == "test_restore" {
            Game::load(&a["save"].to_string()).map(|saved| game = saved)
        } else {
            game.apply(&a)
        };
        let response = match result {
            Ok(()) => game.view(),
            Err(e) => json!({"error":e}),
        };
        println!("{response}");
    }
}
