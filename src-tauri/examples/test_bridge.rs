// Playwright runs the same Rust engine over stdin without exposing a TCP server.
use clinic_in_session::Game;
use serde_json::{json, Value};
use std::io::{self, BufRead};
fn main() {
    let mut game = Game::default();
    for line in io::stdin().lock().lines().map_while(Result::ok) {
        let a: Value = serde_json::from_str(&line).unwrap();
        let response = match game.apply(&a) {
            Ok(()) => game.view(),
            Err(e) => json!({"error":e}),
        };
        println!("{response}");
    }
}
