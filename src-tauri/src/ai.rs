//! AI Coach provider calls (spec 27). The webview never sees an API key and cannot reach the network itself (the CSP
//! allows only the app and IPC); the only way out is `complete` here, which the UI calls after the user has reviewed
//! the exact text and pressed Send. Keys live in Windows Credential Manager (a file in the app's data folder on other
//! systems, for development only).
//!
//! Two request formats cover most providers: "openai" (Chat Completions: OpenAI, Azure-compatible gateways, Ollama,
//! LM Studio, vLLM) and "anthropic" (Messages API).

use serde::{Deserialize, Serialize};
use std::path::Path;
use std::time::Duration;

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct Message {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompletionRequest {
    pub provider_id: String,
    pub kind: String,
    pub endpoint: String,
    pub model: String,
    pub system: String,
    pub messages: Vec<Message>,
    pub max_tokens: u32,
    /// The user allowed external providers in Settings (checked again here; local endpoints never need it).
    pub allow_external: bool,
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CompletionResponse {
    pub text: String,
    pub input_tokens: Option<u64>,
    pub output_tokens: Option<u64>,
    pub model: Option<String>,
}

const MAX_PROMPT_CHARS: usize = 400_000;
const MAX_OUTPUT_TOKENS: u32 = 8_000;
const SERVICE: &str = "Workloss Management Studio AI";

pub fn valid_provider_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 40 && id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

/// Host of an http(s) URL, lower-case, without port or brackets.
fn host(url: &str) -> Option<String> {
    let rest = url.strip_prefix("https://").or_else(|| url.strip_prefix("http://"))?;
    let authority = rest.split(['/', '?', '#']).next()?;
    let authority = authority.rsplit('@').next()?;
    let h = if let Some(v6) = authority.strip_prefix('[') { v6.split(']').next()? } else { authority.split(':').next()? };
    (!h.is_empty()).then(|| h.to_ascii_lowercase())
}

pub fn is_local(url: &str) -> bool {
    matches!(host(url).as_deref(), Some("localhost") | Some("127.0.0.1") | Some("::1"))
}

/// HTTPS anywhere, plain HTTP only to this computer. External hosts only when the user allowed them.
pub fn check_endpoint(url: &str, allow_external: bool) -> Result<(), String> {
    if host(url).is_none() {
        return Err("The provider address must start with https:// (or http:// for a model running on this computer).".into());
    }
    let local = is_local(url);
    if url.starts_with("http://") && !local {
        return Err("Plain http:// is only accepted for a model running on this computer; use https:// for other hosts.".into());
    }
    if !local && !allow_external {
        return Err("External AI providers are off (Settings › AI Coach). Nothing was sent.".into());
    }
    Ok(())
}

fn join(base: &str, path: &str) -> String {
    format!("{}/{}", base.trim_end_matches('/'), path.trim_start_matches('/'))
}

/// URL and JSON body for a request, without the key (tested without a network).
pub fn build(req: &CompletionRequest) -> Result<(String, serde_json::Value), String> {
    if req.max_tokens == 0 || req.max_tokens > MAX_OUTPUT_TOKENS {
        return Err(format!("Output tokens must be between 1 and {MAX_OUTPUT_TOKENS}."));
    }
    let size: usize = req.system.len() + req.messages.iter().map(|m| m.content.len()).sum::<usize>();
    if size > MAX_PROMPT_CHARS {
        return Err(format!("The request is too large ({size} characters; the limit is {MAX_PROMPT_CHARS}). Share fewer items."));
    }
    if req.model.trim().is_empty() {
        return Err("Choose a model name for this provider.".into());
    }
    if req.messages.iter().any(|m| m.role != "user" && m.role != "assistant") {
        return Err("Messages must be from the user or the assistant.".into());
    }
    match req.kind.as_str() {
        "openai" => {
            let mut messages = vec![serde_json::json!({ "role": "system", "content": req.system })];
            messages.extend(req.messages.iter().map(|m| serde_json::json!({ "role": m.role, "content": m.content })));
            Ok((join(&req.endpoint, "chat/completions"), serde_json::json!({ "model": req.model, "messages": messages, "max_tokens": req.max_tokens, "temperature": 0.2 })))
        }
        "anthropic" => Ok((
            join(&req.endpoint, "v1/messages"),
            serde_json::json!({ "model": req.model, "system": req.system, "messages": req.messages, "max_tokens": req.max_tokens, "temperature": 0.2 }),
        )),
        other => Err(format!("Unknown provider format \"{other}\".")),
    }
}

/// Reads the answer text and token usage from a provider response.
pub fn parse(kind: &str, body: &serde_json::Value) -> Result<CompletionResponse, String> {
    let u = |k: &str| body.pointer(k).and_then(|v| v.as_u64());
    let model = body.get("model").and_then(|v| v.as_str()).map(String::from);
    match kind {
        "openai" => {
            let text = body.pointer("/choices/0/message/content").and_then(|v| v.as_str()).ok_or("The provider answered without text.")?;
            Ok(CompletionResponse { text: text.to_string(), input_tokens: u("/usage/prompt_tokens"), output_tokens: u("/usage/completion_tokens"), model })
        }
        "anthropic" => {
            let parts = body.get("content").and_then(|v| v.as_array()).ok_or("The provider answered without text.")?;
            let text: Vec<&str> = parts.iter().filter(|p| p.get("type").and_then(|t| t.as_str()) == Some("text")).filter_map(|p| p.get("text").and_then(|t| t.as_str())).collect();
            if text.is_empty() {
                return Err("The provider answered without text.".into());
            }
            Ok(CompletionResponse { text: text.join("\n"), input_tokens: u("/usage/input_tokens"), output_tokens: u("/usage/output_tokens"), model })
        }
        other => Err(format!("Unknown provider format \"{other}\".")),
    }
}

fn provider_error(status: u16, body: &str) -> String {
    let msg = serde_json::from_str::<serde_json::Value>(body)
        .ok()
        .and_then(|v| v.pointer("/error/message").or_else(|| v.pointer("/message")).and_then(|m| m.as_str()).map(String::from))
        .unwrap_or_else(|| body.chars().take(300).collect());
    let hint = match status {
        401 | 403 => " Check the API key in Settings › AI Coach.",
        404 => " Check the address and the model name.",
        429 => " The provider is limiting requests or the account has no credit.",
        _ => "",
    };
    format!("The provider answered {status}: {}.{hint}", msg.chars().take(400).collect::<String>().trim_end_matches('.'))
}

/// Sends one request. `key` is None for local providers that need none.
pub fn complete(req: &CompletionRequest, key: Option<&str>) -> Result<CompletionResponse, String> {
    check_endpoint(&req.endpoint, req.allow_external)?;
    let (url, body) = build(req)?;
    let agent = ureq::AgentBuilder::new().timeout_connect(Duration::from_secs(10)).timeout(Duration::from_secs(180)).build();
    let mut call = agent.post(&url).set("content-type", "application/json");
    match (req.kind.as_str(), key) {
        ("anthropic", Some(k)) => call = call.set("x-api-key", k).set("anthropic-version", "2023-06-01"),
        ("anthropic", None) => call = call.set("anthropic-version", "2023-06-01"),
        (_, Some(k)) => call = call.set("authorization", &format!("Bearer {k}")),
        _ => {}
    }
    let resp = match call.send_string(&body.to_string()) {
        Ok(r) => r,
        Err(ureq::Error::Status(code, r)) => return Err(provider_error(code, &r.into_string().unwrap_or_default())),
        Err(e) => return Err(format!("The provider could not be reached: {e}")),
    };
    let text = resp.into_string().map_err(|e| format!("The answer could not be read: {e}"))?;
    let json: serde_json::Value = serde_json::from_str(&text).map_err(|_| "The provider did not answer with JSON.".to_string())?;
    parse(&req.kind, &json)
}

// Keys -------------------------------------------------------------------------------------------------------------

#[cfg(windows)]
pub fn key_set(_dir: &Path, id: &str, key: &str) -> Result<(), String> {
    keyring::Entry::new(SERVICE, id).and_then(|e| e.set_password(key)).map_err(|e| format!("The key could not be stored: {e}"))
}
#[cfg(windows)]
pub fn key_get(_dir: &Path, id: &str) -> Result<Option<String>, String> {
    match keyring::Entry::new(SERVICE, id).and_then(|e| e.get_password()) {
        Ok(k) => Ok(Some(k)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(format!("The key could not be read: {e}")),
    }
}
#[cfg(windows)]
pub fn key_clear(_dir: &Path, id: &str) -> Result<(), String> {
    match keyring::Entry::new(SERVICE, id).and_then(|e| e.delete_credential()) {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!("The key could not be removed: {e}")),
    }
}

/// Development fallback outside Windows: one file per provider in the app's data folder, owner-only permissions.
#[cfg(not(windows))]
fn key_path(dir: &Path, id: &str) -> std::path::PathBuf {
    dir.join("ai-keys").join(id)
}
#[cfg(not(windows))]
pub fn key_set(dir: &Path, id: &str, key: &str) -> Result<(), String> {
    let p = key_path(dir, id);
    std::fs::create_dir_all(p.parent().unwrap()).map_err(|e| e.to_string())?;
    std::fs::write(&p, key).map_err(|e| e.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o600)).map_err(|e| e.to_string())?;
    }
    let _ = SERVICE;
    Ok(())
}
#[cfg(not(windows))]
pub fn key_get(dir: &Path, id: &str) -> Result<Option<String>, String> {
    match std::fs::read_to_string(key_path(dir, id)) {
        Ok(k) => Ok(Some(k)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}
#[cfg(not(windows))]
pub fn key_clear(dir: &Path, id: &str) -> Result<(), String> {
    match std::fs::remove_file(key_path(dir, id)) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;

    fn req(kind: &str, endpoint: &str) -> CompletionRequest {
        CompletionRequest {
            provider_id: "local".into(),
            kind: kind.into(),
            endpoint: endpoint.into(),
            model: "m1".into(),
            system: "rules".into(),
            messages: vec![Message { role: "user".into(), content: "hello".into() }],
            max_tokens: 100,
            allow_external: false,
        }
    }

    #[test]
    fn endpoints() {
        assert!(check_endpoint("http://localhost:11434/v1", false).is_ok());
        assert!(check_endpoint("http://127.0.0.1:1234/v1", false).is_ok());
        assert!(check_endpoint("http://[::1]:8080", false).is_ok());
        assert!(check_endpoint("https://api.example.com/v1", false).unwrap_err().contains("off"));
        assert!(check_endpoint("https://api.example.com/v1", true).is_ok());
        assert!(check_endpoint("http://api.example.com/v1", true).unwrap_err().contains("http://"));
        assert!(check_endpoint("http://localhost.evil.com/v1", true).is_err());
        assert!(check_endpoint("https://user@localhost.evil.com/v1", false).is_err());
        assert!(check_endpoint("file:///etc/passwd", true).is_err());
        assert!(check_endpoint("ftp://x", true).is_err());
        assert!(valid_provider_id("ollama-1") && !valid_provider_id("../x") && !valid_provider_id(""));
    }

    #[test]
    fn builds_and_parses_both_formats() {
        let (url, body) = build(&req("openai", "http://localhost:1/v1/")).unwrap();
        assert_eq!(url, "http://localhost:1/v1/chat/completions");
        assert_eq!(body["messages"][0]["role"], "system");
        assert_eq!(body["messages"][1]["content"], "hello");
        let (url, body) = build(&req("anthropic", "https://api.anthropic.com")).unwrap();
        assert_eq!(url, "https://api.anthropic.com/v1/messages");
        assert_eq!(body["system"], "rules");
        let mut big = req("openai", "http://localhost:1");
        big.messages[0].content = "x".repeat(MAX_PROMPT_CHARS + 1);
        assert!(build(&big).unwrap_err().contains("too large"));
        let mut bad = req("openai", "http://localhost:1");
        bad.messages[0].role = "system".into();
        assert!(build(&bad).is_err());
        let o = parse("openai", &serde_json::json!({ "model": "m1", "choices": [{ "message": { "content": "Hi" } }], "usage": { "prompt_tokens": 12, "completion_tokens": 3 } })).unwrap();
        assert_eq!(o, CompletionResponse { text: "Hi".into(), input_tokens: Some(12), output_tokens: Some(3), model: Some("m1".into()) });
        let a = parse("anthropic", &serde_json::json!({ "content": [{ "type": "text", "text": "A" }, { "type": "text", "text": "B" }], "usage": { "input_tokens": 5, "output_tokens": 2 } })).unwrap();
        assert_eq!(a.text, "A\nB");
        assert!(parse("openai", &serde_json::json!({})).is_err());
    }

    /// A one-shot HTTP server on this computer: checks the request the provider would get and answers like it.
    fn serve(answer: &'static str, status: &'static str) -> (String, std::thread::JoinHandle<String>) {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        let h = std::thread::spawn(move || {
            let (mut s, _) = l.accept().unwrap();
            let mut buf = Vec::new();
            let mut chunk = [0u8; 4096];
            loop {
                let n = s.read(&mut chunk).unwrap();
                buf.extend_from_slice(&chunk[..n]);
                let text = String::from_utf8_lossy(&buf);
                if let Some(i) = text.find("\r\n\r\n") {
                    let len = text.lines().find_map(|l| l.to_ascii_lowercase().strip_prefix("content-length:").map(|v| v.trim().parse::<usize>().unwrap())).unwrap_or(0);
                    if buf.len() >= i + 4 + len {
                        break;
                    }
                }
                if n == 0 {
                    break;
                }
            }
            write!(s, "HTTP/1.1 {status}\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{answer}", answer.len()).unwrap();
            String::from_utf8_lossy(&buf).into_owned()
        });
        (format!("http://127.0.0.1:{port}/v1"), h)
    }

    #[test]
    fn sends_to_a_local_openai_compatible_server() {
        let (url, h) = serve(r#"{"choices":[{"message":{"content":"[Hypothesis] check the heater"}}],"usage":{"prompt_tokens":20,"completion_tokens":6}}"#, "200 OK");
        let r = complete(&req("openai", &url), Some("sk-test")).unwrap();
        assert_eq!(r.text, "[Hypothesis] check the heater");
        assert_eq!(r.input_tokens, Some(20));
        let seen = h.join().unwrap().to_ascii_lowercase();
        assert!(seen.starts_with("post /v1/chat/completions"));
        assert!(seen.contains("authorization: bearer sk-test"));
        assert!(seen.contains("\"max_tokens\":100"));
    }

    #[test]
    fn reports_provider_errors_with_a_hint() {
        let (url, h) = serve(r#"{"error":{"message":"invalid x-api-key"}}"#, "401 Unauthorized");
        let e = complete(&req("anthropic", &url.replace("/v1", "")), Some("bad")).unwrap_err();
        assert!(e.contains("401") && e.contains("invalid x-api-key") && e.contains("API key"));
        let seen = h.join().unwrap().to_ascii_lowercase();
        assert!(seen.starts_with("post /v1/messages"));
        assert!(seen.contains("x-api-key: bad") && seen.contains("anthropic-version"));
    }

    #[cfg(not(windows))]
    #[test]
    fn stores_keys_outside_the_database() {
        let dir = std::env::temp_dir().join(format!("wms-ai-{}", std::process::id()));
        assert_eq!(key_get(&dir, "p1").unwrap(), None);
        key_set(&dir, "p1", "secret").unwrap();
        assert_eq!(key_get(&dir, "p1").unwrap().as_deref(), Some("secret"));
        key_clear(&dir, "p1").unwrap();
        assert_eq!(key_get(&dir, "p1").unwrap(), None);
        let _ = std::fs::remove_dir_all(dir);
    }
}
