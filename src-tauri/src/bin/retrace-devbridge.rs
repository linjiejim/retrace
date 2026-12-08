//! Development only: serves `core::api::dispatch` over HTTP on 127.0.0.1:5198 (or
//! `RETRACE_BRIDGE_PORT`, which Vite's proxy reads too) so the UI can be worked on in a normal
//! browser (`pnpm dev`, Vite proxies `/api`). Not part of the app bundle.
//!
//! Requests must carry `X-Retrace: 1`; browsers can't add that header cross-site without a
//! preflight, which this server never approves.

use tiny_http::{Header, Method, Response, Server};

fn main() {
    let state = retrace_lib::core::State::load();
    // Another worktree's bridge may hold the usual port.
    let port = std::env::var("RETRACE_BRIDGE_PORT").ok().and_then(|p| p.parse::<u16>().ok()).unwrap_or(5198);
    let server = Server::http(("127.0.0.1", port)).unwrap_or_else(|_| panic!("port {port} is busy (RETRACE_BRIDGE_PORT picks another)"));
    eprintln!("retrace-devbridge listening on http://127.0.0.1:{port} (config: {})", state.config_path.display());
    for mut request in server.incoming_requests() {
        let state = state.clone();
        std::thread::spawn(move || {
            let json = Header::from_bytes("Content-Type", "application/json").unwrap();
            let allowed = request.method() == &Method::Post
                && request.headers().iter().any(|h| h.field.equiv("X-Retrace") && h.value.as_str() == "1");
            let Some(cmd) = request.url().strip_prefix("/api/").map(str::to_string).filter(|_| allowed) else {
                let _ = request.respond(Response::from_string("forbidden").with_status_code(403));
                return;
            };
            let mut body = String::new();
            let _ = request.as_reader().read_to_string(&mut body);
            let args = serde_json::from_str(&body).unwrap_or(serde_json::Value::Null);
            let (status, payload) = match retrace_lib::core::api::dispatch(&state, &cmd, args) {
                Ok(v) => (200, serde_json::json!({ "ok": v })),
                Err(e) => (200, serde_json::json!({ "error": format!("{e:#}") })),
            };
            let _ = request.respond(Response::from_string(payload.to_string()).with_status_code(status).with_header(json));
        });
    }
}
