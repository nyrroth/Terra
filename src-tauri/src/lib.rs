use keyring::Entry;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    fs,
    path::{Component, Path, PathBuf},
    process::Stdio,
    sync::Mutex,
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager, State};
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    process::Command,
    sync::{oneshot, Mutex as AsyncMutex},
    time::timeout,
};

const KEYRING_SERVICE: &str = "com.terra.ai";
const KEYRING_USERNAME: &str = "freellmapi";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ModelInfo {
    pub id: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct WorkspaceItem {
    pub name: String,
    pub is_dir: bool,
    pub size: u64,
}

#[derive(Debug, Serialize)]
struct ScreenCapture {
    width: u32,
    height: u32,
    data_url: String,
}

#[cfg(target_os = "windows")]
fn screen_dimensions() -> Result<(i32, i32), String> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_CXSCREEN, SM_CYSCREEN};
    let width = unsafe { GetSystemMetrics(SM_CXSCREEN) };
    let height = unsafe { GetSystemMetrics(SM_CYSCREEN) };
    if width <= 0 || height <= 0 { return Err("Ekran ölçüsü alınamadı.".to_string()); }
    Ok((width, height))
}

#[cfg(target_os = "windows")]
#[tauri::command]
fn capture_screen() -> Result<ScreenCapture, String> {
    use std::{ffi::c_void, mem::size_of, ptr::null_mut};
    use windows_sys::Win32::Graphics::Gdi::{
        BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDIBits,
        GetDC, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, CAPTUREBLT, DIB_RGB_COLORS, SRCCOPY,
    };

    let (width, height) = screen_dimensions()?;
    let screen_dc = unsafe { GetDC(null_mut()) };
    if screen_dc.is_null() { return Err("Ekran yakalama kanalı açılamadı.".to_string()); }
    let memory_dc = unsafe { CreateCompatibleDC(screen_dc) };
    let bitmap = unsafe { CreateCompatibleBitmap(screen_dc, width, height) };
    if memory_dc.is_null() || bitmap.is_null() {
        if !memory_dc.is_null() { unsafe { DeleteDC(memory_dc); } }
        if !bitmap.is_null() { unsafe { DeleteObject(bitmap); } }
        unsafe { ReleaseDC(null_mut(), screen_dc); }
        return Err("Ekran görüntüsü hazırlanamadı.".to_string());
    }
    let previous = unsafe { SelectObject(memory_dc, bitmap) };
    let copied = unsafe { BitBlt(memory_dc, 0, 0, width, height, screen_dc, 0, 0, SRCCOPY | CAPTUREBLT) };
    let mut info = BITMAPINFO::default();
    info.bmiHeader = BITMAPINFOHEADER {
        biSize: size_of::<BITMAPINFOHEADER>() as u32,
        biWidth: width,
        biHeight: -height,
        biPlanes: 1,
        biBitCount: 32,
        biCompression: BI_RGB,
        ..Default::default()
    };
    let mut pixels = vec![0_u8; width as usize * height as usize * 4];
    if copied == 0 {
        unsafe { SelectObject(memory_dc, previous); DeleteObject(bitmap); DeleteDC(memory_dc); ReleaseDC(null_mut(), screen_dc); }
        return Err("Ekran görüntüsü alınamadı.".to_string());
    }
    unsafe { SelectObject(memory_dc, previous); }
    let rows = unsafe { GetDIBits(memory_dc, bitmap, 0, height as u32, pixels.as_mut_ptr().cast::<c_void>(), &mut info, DIB_RGB_COLORS) };
    unsafe { DeleteObject(bitmap); DeleteDC(memory_dc); ReleaseDC(null_mut(), screen_dc); }
    if rows == 0 { return Err("Ekran pikselleri okunamadı.".to_string()); }

    let pixel_bytes = pixels.len() as u32;
    let file_bytes = 54 + pixel_bytes;
    let mut bmp = Vec::with_capacity(file_bytes as usize);
    bmp.extend_from_slice(b"BM");
    bmp.extend_from_slice(&file_bytes.to_le_bytes());
    bmp.extend_from_slice(&[0; 4]);
    bmp.extend_from_slice(&54_u32.to_le_bytes());
    bmp.extend_from_slice(&40_u32.to_le_bytes());
    bmp.extend_from_slice(&width.to_le_bytes());
    bmp.extend_from_slice(&(-height).to_le_bytes());
    bmp.extend_from_slice(&1_u16.to_le_bytes());
    bmp.extend_from_slice(&32_u16.to_le_bytes());
    bmp.extend_from_slice(&0_u32.to_le_bytes());
    bmp.extend_from_slice(&pixel_bytes.to_le_bytes());
    bmp.extend_from_slice(&[0; 16]);
    bmp.extend_from_slice(&pixels);
    Ok(ScreenCapture { width: width as u32, height: height as u32, data_url: format!("data:image/bmp;base64,{}", BASE64.encode(bmp)) })
}

#[cfg(target_os = "windows")]
#[tauri::command]
fn click_screen(x: i32, y: i32) -> Result<(), String> {
    use std::mem::size_of;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_MOUSE, MOUSEINPUT, MOUSEEVENTF_ABSOLUTE,
        MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, MOUSEEVENTF_MOVE, MOUSEEVENTF_VIRTUALDESK,
    };
    let (width, height) = screen_dimensions()?;
    if x < 0 || y < 0 || x >= width || y >= height { return Err("Tıklama koordinatı ekran sınırları dışında.".to_string()); }
    let dx = (i64::from(x) * 65535 / i64::from((width - 1).max(1))) as i32;
    let dy = (i64::from(y) * 65535 / i64::from((height - 1).max(1))) as i32;
    let input = |flags| INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi: MOUSEINPUT { dx, dy, mouseData: 0, dwFlags: MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK | flags, time: 0, dwExtraInfo: 0 } } };
    let events = [input(MOUSEEVENTF_LEFTDOWN), input(MOUSEEVENTF_LEFTUP)];
    let sent = unsafe { SendInput(events.len() as u32, events.as_ptr(), size_of::<INPUT>() as i32) };
    if sent != events.len() as u32 { return Err("Fare tıklaması gönderilemedi.".to_string()); }
    Ok(())
}

#[cfg(target_os = "windows")]
#[tauri::command]
fn type_screen_text(text: String) -> Result<(), String> {
    use std::mem::size_of;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, KEYEVENTF_UNICODE,
    };
    if text.is_empty() || text.chars().count() > 1000 { return Err("Yazılacak metin 1.000 karakteri aşamaz.".to_string()); }
    let events: Vec<INPUT> = text.encode_utf16().flat_map(|unit| [
        INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: 0, wScan: unit, dwFlags: KEYEVENTF_UNICODE, time: 0, dwExtraInfo: 0 } } },
        INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: 0, wScan: unit, dwFlags: KEYEVENTF_UNICODE | KEYEVENTF_KEYUP, time: 0, dwExtraInfo: 0 } } },
    ]).collect();
    let sent = unsafe { SendInput(events.len() as u32, events.as_ptr(), size_of::<INPUT>() as i32) };
    if sent != events.len() as u32 { return Err("Klavye metni gönderilemedi.".to_string()); }
    Ok(())
}

#[cfg(target_os = "windows")]
#[tauri::command]
fn press_screen_key(key: String) -> Result<(), String> {
    use std::mem::size_of;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP,
    };
    let vk: u16 = match key.as_str() {
        "Enter" => 0x0D, "Escape" => 0x1B, "Tab" => 0x09, "Backspace" => 0x08,
        "Delete" => 0x2E, "Space" => 0x20, "ArrowUp" => 0x26, "ArrowDown" => 0x28,
        "ArrowLeft" => 0x25, "ArrowRight" => 0x27,
        _ => return Err("Bu tuş bilgisayar kontrolü için izin verilen listede değil.".to_string()),
    };
    let input = |flags| INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, wScan: 0, dwFlags: flags, time: 0, dwExtraInfo: 0 } } };
    let events = [input(0), input(KEYEVENTF_KEYUP)];
    let sent = unsafe { SendInput(events.len() as u32, events.as_ptr(), size_of::<INPUT>() as i32) };
    if sent != events.len() as u32 { return Err("Tuş basımı gönderilemedi.".to_string()); }
    Ok(())
}

struct AgentSWorker {
    task_id: String,
    child: tokio::process::Child,
    stdin: tokio::process::ChildStdin,
    stdout: BufReader<tokio::process::ChildStdout>,
}

#[derive(Default)]
struct AgentSRuntime(AsyncMutex<Option<AgentSWorker>>);

async fn agent_s_request(state: &State<'_, AgentSRuntime>, task_id: &str, payload: Value) -> Result<Value, String> {
    let mut active = state.0.lock().await;
    let worker = active.as_mut().filter(|worker| worker.task_id == task_id)
        .ok_or("Agent S oturumu bulunamadı. Görevi yeniden başlat.")?;
    write_rpc(&mut worker.stdin, payload).await?;
    let mut line = String::new();
    timeout(Duration::from_secs(300), worker.stdout.read_line(&mut line)).await
        .map_err(|_| "Agent S yanıtı zaman aşımına uğradı.".to_string())?
        .map_err(|e| format!("Agent S yanıtı okunamadı: {e}"))?;
    if line.is_empty() { return Err("Agent S bağlantısı kapandı.".to_string()); }
    let response: Value = serde_json::from_str(&line).map_err(|e| format!("Agent S yanıtı geçersiz: {e}"))?;
    if response.get("ok").and_then(Value::as_bool) != Some(true) {
        return Err(response.get("error").and_then(Value::as_str).unwrap_or("Agent S isteği başarısız.").to_string());
    }
    Ok(response)
}

#[cfg(target_os = "windows")]
#[tauri::command]
async fn agent_s_start(
    app: AppHandle,
    state: State<'_, AgentSRuntime>,
    task_id: String,
    prompt: String,
    provider: String,
    model: String,
    ground_model: String,
) -> Result<Value, String> {
    if task_id.is_empty() || task_id.len() > 100 || prompt.trim().is_empty() || prompt.len() > 8_000 {
        return Err("Görev kimliği geçersiz veya görev 8.000 karakteri aşıyor.".to_string());
    }
    if model.trim().is_empty() || ground_model.trim().is_empty() || model.len() > 200 || ground_model.len() > 200 {
        return Err("Agent S için ana ve grounding model adları gerekli.".to_string());
    }
    let (base_url, api_key) = provider_details(&provider)?;
    let manifest_root = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let dev_python = manifest_root.join("..").join(".agent-s-runtime").join("Scripts").join("python.exe");
    let profile_python = PathBuf::from(std::env::var_os("USERPROFILE").ok_or("Windows kullanıcı klasörü bulunamadı.")?)
        .join("Terra").join("agent-s").join(".venv").join("Scripts").join("python.exe");
    let python = if profile_python.is_file() { profile_python } else { dev_python };
    if !python.is_file() {
        return Err("Agent S Python ortamı bulunamadı. Terra proje klasöründeki scripts/setup-agent-s.ps1 dosyasını çalıştır.".to_string());
    }
    let dev_bridge = manifest_root.join("resources").join("agent-s").join("bridge.py");
    let bridge = if dev_bridge.is_file() {
        dev_bridge.canonicalize().map_err(|e| format!("Agent S geliştirme köprüsü açılamadı: {e}"))?
    } else {
        app.path().resolve("agent-s/bridge.py", tauri::path::BaseDirectory::Resource)
            .map_err(|e| format!("Agent S köprü dosyası bulunamadı: {e}"))?
    };
    let mut child = Command::new(python)
        .arg("-u").arg(bridge)
        .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn().map_err(|e| format!("Agent S çalışma zamanı başlatılamadı: {e}"))?;
    let stdin = child.stdin.take().ok_or("Agent S giriş kanalı açılamadı.")?;
    let stdout = child.stdout.take().ok_or("Agent S yanıt kanalı açılamadı.")?;
    {
        let mut active = state.0.lock().await;
        if let Some(previous) = active.take() { let mut previous = previous.child; let _ = previous.kill().await; }
        *active = Some(AgentSWorker { task_id: task_id.clone(), child, stdin, stdout: BufReader::new(stdout) });
    }
    let config = json!({
        "engine_type": if provider == "ollama" { "ollama" } else { "openai" },
        "model": model.trim(), "ground_model": ground_model.trim(),
        "base_url": base_url, "api_key": api_key.unwrap_or_default()
    });
    let result = agent_s_request(&state, &task_id, json!({"op":"start", "task":prompt.trim(), "config":config})).await;
    if result.is_err() {
        let mut active = state.0.lock().await;
        if let Some(mut worker) = active.take() { let _ = worker.child.kill().await; }
    }
    result
}

#[cfg(target_os = "windows")]
#[tauri::command]
async fn agent_s_next(state: State<'_, AgentSRuntime>, task_id: String) -> Result<Value, String> {
    agent_s_request(&state, &task_id, json!({"op":"step"})).await
}

#[cfg(target_os = "windows")]
#[tauri::command]
async fn agent_s_approve_action(state: State<'_, AgentSRuntime>, task_id: String) -> Result<Value, String> {
    agent_s_request(&state, &task_id, json!({"op":"approve"})).await
}

#[cfg(target_os = "windows")]
#[tauri::command]
async fn agent_s_reject_action(state: State<'_, AgentSRuntime>, task_id: String) -> Result<Value, String> {
    agent_s_request(&state, &task_id, json!({"op":"reject"})).await
}

#[cfg(target_os = "windows")]
#[tauri::command]
async fn agent_s_stop(state: State<'_, AgentSRuntime>, task_id: String) -> Result<(), String> {
    let mut active = state.0.lock().await;
    if let Some(mut worker) = active.take() {
        if worker.task_id != task_id { *active = Some(worker); return Err("Başka bir Agent S görevi çalışıyor.".to_string()); }
        let _ = write_rpc(&mut worker.stdin, json!({"op":"stop"})).await;
        let _ = worker.child.kill().await;
    }
    Ok(())
}

#[derive(Default)]
struct AgentApprovalState(Mutex<HashMap<String, oneshot::Sender<bool>>>);

#[derive(Debug, Serialize)]
struct AgentTaskResult {
    thread_id: String,
    answer: String,
}

fn rpc_key(task_id: &str, request_id: &Value) -> String {
    format!("{task_id}:{}", request_id)
}

async fn write_rpc(input: &mut tokio::process::ChildStdin, value: Value) -> Result<(), String> {
    let mut line = serde_json::to_vec(&value).map_err(|e| format!("Agent isteği hazırlanamadı: {e}"))?;
    line.push(b'\n');
    input.write_all(&line).await.map_err(|e| format!("Agent'e istek gönderilemedi: {e}"))?;
    input.flush().await.map_err(|e| format!("Agent isteği tamamlanamadı: {e}"))
}

#[tauri::command]
async fn resolve_agent_approval(
    state: State<'_, AgentApprovalState>,
    task_id: String,
    request_id: Value,
    accept: bool,
) -> Result<(), String> {
    let key = rpc_key(&task_id, &request_id);
    let sender = state.0.lock().map_err(|_| "Agent onay kuyruğu kullanılamıyor.".to_string())?
        .remove(&key).ok_or("Bu onay isteği artık etkin değil.")?;
    sender.send(accept).map_err(|_| "Agent görevi onay yanıtını beklemiyor.".to_string())
}

#[tauri::command]
async fn run_interpreter_task(
    app: AppHandle,
    state: State<'_, AgentApprovalState>,
    task_id: String,
    prompt: String,
    thread_id: Option<String>,
    autonomous: bool,
) -> Result<AgentTaskResult, String> {
    let prompt = prompt.trim();
    if task_id.is_empty() || task_id.len() > 100 || prompt.is_empty() || prompt.len() > 12_000 {
        return Err("Görev kimliği veya açıklaması geçersiz (görev en fazla 12.000 karakter olabilir).".to_string());
    }
    let workspace = canonical_workspace_root()?;
    let mut child = Command::new("interpreter")
        .args(["app-server", "--listen", "stdio://"])
        .current_dir(&workspace)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| format!("Open Interpreter başlatılamadı. Kurulumu ve PATH ayarını kontrol et. Ayrıntı: {e}"))?;
    let mut input = child.stdin.take().ok_or("Agent giriş kanalı açılamadı.")?;
    let stdout = child.stdout.take().ok_or("Agent çıktı kanalı açılamadı.")?;
    let mut lines = BufReader::new(stdout).lines();
    let init = json!({
        "method": "initialize", "id": 0,
        "params": {
            "clientInfo": { "name": "terra", "title": "Terra", "version": "1.0.0" },
            "capabilities": { "experimentalApi": true }
        }
    });
    write_rpc(&mut input, init).await?;

    let result = timeout(Duration::from_secs(900), async {
        let mut next_request_id = 1_i64;
        let mut thread_id = thread_id.unwrap_or_default();
        let mut answer = String::new();
        let mut initialized = false;
        let mut thread_ready = false;
        let mut turn_started = false;
        while let Some(line) = lines.next_line().await.map_err(|e| format!("Agent çıktısı okunamadı: {e}"))? {
            let message: Value = serde_json::from_str(&line).map_err(|e| format!("Agent geçersiz JSONL gönderdi: {e}"))?;
            if let Some(rpc_id) = message.get("id") {
                if message.get("method").is_some() {
                    let method = message.get("method").and_then(Value::as_str).unwrap_or_default();
                    let params = message.get("params").cloned().unwrap_or_else(|| json!({}));
                    if matches!(method, "item/commandExecution/requestApproval" | "item/fileChange/requestApproval") {
                        let key = rpc_key(&task_id, rpc_id);
                        let (sender, receiver) = oneshot::channel();
                        state.0.lock().map_err(|_| "Agent onay kuyruğu kullanılamıyor.".to_string())?.insert(key, sender);
                        app.emit("agent-task-approval", json!({
                            "taskId": task_id,
                            "requestId": rpc_id,
                            "kind": if method.contains("fileChange") { "file" } else { "command" },
                            "command": params.get("command").cloned().unwrap_or(Value::Null),
                            "cwd": params.get("cwd").cloned().unwrap_or(Value::Null),
                            "reason": params.get("reason").cloned().unwrap_or(Value::Null)
                        })).map_err(|e| format!("Agent onayı arayüze gönderilemedi: {e}"))?;
                        let accepted = receiver.await.unwrap_or(false);
                        write_rpc(&mut input, json!({ "id": rpc_id, "result": { "decision": if accepted { "accept" } else { "decline" } } })).await?;
                    } else {
                        write_rpc(&mut input, json!({ "id": rpc_id, "error": { "code": -32601, "message": "Terra bu Agent isteğini desteklemiyor." } })).await?;
                    }
                    continue;
                }
                if let Some(error) = message.get("error") {
                    return Err(format!("Open Interpreter hatası: {}", error.get("message").and_then(Value::as_str).unwrap_or("Bilinmeyen app-server hatası")));
                }
                let response_id = rpc_id.as_i64().unwrap_or(-1);
                if response_id == 0 && !initialized {
                    initialized = true;
                    write_rpc(&mut input, json!({ "method": "initialized", "params": {} })).await?;
                    let params = if thread_id.is_empty() {
                        json!({ "cwd": workspace, "approvalPolicy": if autonomous { "never" } else { "on-request" }, "sandbox": "workspace-write", "serviceName": "terra" })
                    } else {
                        json!({ "threadId": thread_id, "excludeTurns": true })
                    };
                    let method = if thread_id.is_empty() { "thread/start" } else { "thread/resume" };
                    write_rpc(&mut input, json!({ "method": method, "id": next_request_id, "params": params })).await?;
                    next_request_id += 1;
                } else if response_id == 1 && !thread_ready {
                    let thread = message.pointer("/result/thread/id").and_then(Value::as_str).ok_or("Open Interpreter thread kimliği döndürmedi.")?;
                    thread_id = thread.to_string();
                    thread_ready = true;
                    write_rpc(&mut input, json!({
                        "method": "turn/start", "id": next_request_id,
                        "params": {
                            "threadId": thread_id,
                            "input": [{ "type": "text", "text": prompt }],
                            "approvalPolicy": if autonomous { "never" } else { "on-request" },
                            "sandbox": "workspace-write"
                        }
                    })).await?;
                    next_request_id += 1;
                } else if response_id == 2 {
                    turn_started = true;
                }
                continue;
            }
            let method = message.get("method").and_then(Value::as_str).unwrap_or_default();
            let params = &message["params"];
            if method == "item/agentMessage/delta" {
                if let Some(delta) = params.get("delta").and_then(Value::as_str) {
                    answer.push_str(delta);
                    app.emit("agent-task-delta", json!({ "taskId": task_id, "content": delta }))
                        .map_err(|e| format!("Agent yanıtı arayüze aktarılamadı: {e}"))?;
                }
            } else if method == "turn/completed" {
                let status = params.pointer("/turn/status").and_then(Value::as_str).unwrap_or("failed");
                if status != "completed" {
                    let detail = params.pointer("/turn/error/message").and_then(Value::as_str).unwrap_or(status);
                    return Err(format!("Agent görevi tamamlanamadı: {detail}"));
                }
                if !turn_started { return Err("Agent görevi başlatılmadan tamamlandı.".to_string()); }
                if answer.trim().is_empty() { answer = "Görev tamamlandı.".to_string(); }
                return Ok(AgentTaskResult { thread_id, answer });
            }
        }
        Err("Open Interpreter bağlantıyı görev tamamlanmadan kapattı.".to_string())
    }).await.map_err(|_| "Agent görevi 15 dakika sonra zaman aşımına uğradı.".to_string())?;
    let _ = child.kill().await;
    if let Ok(mut pending) = state.0.lock() {
        let prefix = format!("{task_id}:");
        pending.retain(|key, _| !key.starts_with(&prefix));
    }
    result
}

fn credential_entry() -> Result<Entry, String> {
    Entry::new(KEYRING_SERVICE, KEYRING_USERNAME)
        .map_err(|e| format!("Windows kimlik bilgileri deposu açılamadı: {e}"))
}

fn get_freellmapi_key() -> Result<String, String> {
    credential_entry()?
        .get_password()
        .map_err(|_| "FreeLLMAPI Unified API Key kayıtlı değil. Ayarlar bölümünden ekle.".to_string())
}

fn provider_details(provider: &str) -> Result<(&'static str, Option<String>), String> {
    match provider.trim().to_ascii_lowercase().as_str() {
        "ollama" => Ok(("http://127.0.0.1:11434/v1", None)),
        "freellmapi" => Ok(("http://127.0.0.1:31415/v1", Some(get_freellmapi_key()?))),
        _ => Err("Sağlayıcı ollama veya freellmapi olmalı.".to_string()),
    }
}

fn http_client() -> Result<Client, String> {
    Client::builder()
        .connect_timeout(Duration::from_secs(8))
        .timeout(Duration::from_secs(240))
        .build()
        .map_err(|e| format!("HTTP istemcisi başlatılamadı: {e}"))
}

#[tauri::command]
fn save_freellmapi_key(api_key: String) -> Result<(), String> {
    let clean = api_key.trim();
    if clean.is_empty() || clean.len() > 4096 {
        return Err("API anahtarı boş olamaz ve 4096 karakteri aşamaz.".to_string());
    }
    credential_entry()?
        .set_password(clean)
        .map_err(|e| format!("API anahtarı Windows Kimlik Bilgileri'ne kaydedilemedi: {e}"))
}

#[tauri::command]
fn has_freellmapi_key() -> bool {
    credential_entry()
    .and_then(|entry| entry.get_password().map_err(|e| e.to_string()))
    .is_ok()
}

#[tauri::command]
fn delete_freellmapi_key() -> Result<(), String> {
    match credential_entry()?.delete_credential() {
        Ok(()) => Ok(()),
        Err(_) => Ok(()),
    }
}

#[tauri::command]
async fn list_models(provider: String) -> Result<Vec<ModelInfo>, String> {
    let (base, key) = provider_details(&provider)?;
    let client = http_client()?;
    let mut request = client.get(format!("{base}/models"));
    if let Some(token) = key.as_deref() {
        request = request.bearer_auth(token);
    }
    let response = request.send().await.map_err(|e| format!("{} bağlantısı kurulamadı: {e}", provider))?;
    let status = response.status();
    let body = response.text().await.map_err(|e| format!("Model listesi okunamadı: {e}"))?;
    if !status.is_success() {
        return Err(format!("Model listesi HTTP {}: {}", status.as_u16(), body.chars().take(800).collect::<String>()));
    }
    let value: Value = serde_json::from_str(&body).map_err(|e| format!("Model yanıtı JSON değil: {e}"))?;
    let models = value.get("data").and_then(Value::as_array).ok_or("API data alanı döndürmedi.")?;
    let mut output: Vec<ModelInfo> = models.iter().filter_map(|item| {
        item.get("id").and_then(Value::as_str).map(|id| ModelInfo { id: id.to_string() })
    }).collect();
    output.sort_by(|a, b| a.id.cmp(&b.id));
    Ok(output)
}

#[tauri::command]
async fn send_chat(app: AppHandle, request_id: String, provider: String, model: String, messages: Vec<ChatMessage>) -> Result<String, String> {
    let model = model.trim();
    if model.is_empty() || model.len() > 200 {
        return Err("Geçerli bir model seç.".to_string());
    }
    if messages.is_empty() || messages.len() > 60 {
        return Err("Sohbet geçmişi boş olamaz ve en fazla 60 mesaj içerebilir.".to_string());
    }
    let mut total = 0usize;
    for message in &messages {
        if !matches!(message.role.as_str(), "system" | "user" | "assistant") {
            return Err("Geçersiz mesaj rolü.".to_string());
        }
        if message.content.len() > 48_000 {
            return Err("Bir mesaj 48.000 karakter sınırını aşıyor.".to_string());
        }
        total += message.content.len();
    }
    if total > 180_000 {
        return Err("Sohbet çok uzun. Yeni bir sohbet başlat veya geçmişi kısalt.".to_string());
    }

    let (base, key) = provider_details(&provider)?;
    let client = http_client()?;
    if request_id.is_empty() || request_id.len() > 100 {
        return Err("Geçersiz istek kimliği.".to_string());
    }
    let payload = json!({ "model": model, "messages": messages, "stream": true });
    let mut request = client.post(format!("{base}/chat/completions")).json(&payload);
    if let Some(token) = key.as_deref() {
        request = request.bearer_auth(token);
    }
    let response = request.send().await.map_err(|e| {
        if provider.eq_ignore_ascii_case("ollama") {
            format!("Ollama'ya bağlanılamadı. Ollama'nın açık olduğunu kontrol et. Ayrıntı: {e}")
        } else {
            format!("FreeLLMAPI'ye bağlanılamadı. Desktop yönlendiricisinin açık olduğunu kontrol et. Ayrıntı: {e}")
        }
    })?;
    let status = response.status();
    if !status.is_success() {
        let body = response.text().await.map_err(|e| format!("API yanıtı okunamadı: {e}"))?;
        return Err(format!("{} HTTP {}: {}", provider, status.as_u16(), body.chars().take(1200).collect::<String>()));
    }
    let mut response = response;
    let mut buffer = Vec::new();
    let mut answer = String::new();
    while let Some(chunk) = response.chunk().await.map_err(|e| format!("API akışı okunamadı: {e}"))? {
        buffer.extend_from_slice(&chunk);
        while let Some(newline) = buffer.iter().position(|byte| *byte == b'\n') {
            let mut line: Vec<u8> = buffer.drain(..=newline).collect();
            if line.last() == Some(&b'\n') { line.pop(); }
            if line.last() == Some(&b'\r') { line.pop(); }
            let line = String::from_utf8_lossy(&line);
            let Some(data) = line.strip_prefix("data:").map(str::trim) else { continue };
            if data == "[DONE]" { return if answer.trim().is_empty() { Err("Model boş yanıt verdi.".to_string()) } else { Ok(answer) }; }
            let event: Value = serde_json::from_str(data).map_err(|e| format!("API akış olayı geçerli JSON değil: {e}"))?;
            if let Some(text) = event.pointer("/choices/0/delta/content").and_then(Value::as_str) {
                answer.push_str(text);
                app.emit("chat-delta", json!({ "requestId": request_id, "content": text }))
                    .map_err(|e| format!("Yanıt arayüze aktarılamadı: {e}"))?;
            }
            if event.pointer("/choices/0/finish_reason").and_then(Value::as_str).is_some() {
                return if answer.trim().is_empty() { Err("Model boş yanıt verdi.".to_string()) } else { Ok(answer) };
            }
        }
    }
    if answer.trim().is_empty() { Err("Model boş yanıt verdi veya akış tamamlanmadan kapandı.".to_string()) } else { Ok(answer) }
}

#[derive(Debug, Serialize)]
struct SearchResult { title: String, url: String, snippet: String }

#[tauri::command]
async fn web_search(query: String) -> Result<Vec<SearchResult>, String> {
    let query = query.trim();
    if query.is_empty() || query.len() > 300 { return Err("Arama sorgusu 1–300 karakter olmalı.".into()); }
    let client = http_client()?;
    let response = client.get("https://html.duckduckgo.com/html/")
        .query(&[("q", query)])
        .header("User-Agent", "TerraDesktop/1.0 (web research)")
        .send().await.map_err(|e| format!("Web aramasına bağlanılamadı: {e}"))?;
    if !response.status().is_success() { return Err(format!("Web araması HTTP {} döndürdü.", response.status())); }
    let html = response.text().await.map_err(|e| format!("Arama sonucu okunamadı: {e}"))?;
    let mut results = Vec::new();
    for block in html.split("class=\"result ").skip(1).take(8) {
        let Some(title_start) = block.find("class=\"result__a\"") else { continue };
        let after = &block[title_start..];
        let Some(href_start) = after.find("href=\"").map(|i| i + 6) else { continue };
        let Some(href_end) = after[href_start..].find('"') else { continue };
        let raw_url = &after[href_start..href_start + href_end];
        let url = if raw_url.starts_with("//duckduckgo.com/l/?") {
            reqwest::Url::parse(&format!("https:{raw_url}")).ok().and_then(|parsed| parsed.query_pairs().find(|(key, _)| key == "uddg").map(|(_, value)| value.into_owned())).unwrap_or_default()
        } else { raw_url.to_string() };
        let Some(text_start) = after[href_start + href_end..].find('>').map(|i| href_start + href_end + i + 1) else { continue };
        let Some(text_end) = after[text_start..].find("</a>") else { continue };
        let title = after[text_start..text_start + text_end].replace("&amp;", "&").replace("&quot;", "\"").replace("&#x27;", "'").replace("&lt;", "<").replace("&gt;", ">");
        let snippet = block.split("class=\"result__snippet\"").nth(1).and_then(|s| s.split('>').nth(1)).and_then(|s| s.split("</").next()).unwrap_or("").replace("&amp;", "&").replace("&quot;", "\"").replace("&#x27;", "'").replace("&lt;", "<").replace("&gt;", ">");
        if url.starts_with("http") && !title.trim().is_empty() { results.push(SearchResult { title: title.trim().to_string(), url, snippet: snippet.trim().to_string() }); }
    }
    if results.is_empty() { return Err("Arama sonucu bulunamadı; servis CAPTCHA döndürmüş olabilir.".into()); }
    Ok(results)
}

#[tauri::command]
async fn route_task(provider: String, model: String, prompt: String) -> Result<String, String> {
    if prompt.trim().is_empty() || prompt.len() > 12_000 { return Err("Görev metni boş veya çok uzun.".into()); }
    let (base, key) = provider_details(&provider)?;
    let client = http_client()?;
    let payload = json!({
        "model": model,
        "stream": false,
        "messages": [
            {"role":"system","content":"Terra için görev yönlendiricisisin. Yalnızca tek JSON nesnesi döndür: {\"route\":\"chat|team|interpreter|agent_s|research|browser\",\"reason\":\"kısa Türkçe gerekçe\"}. team: planlama, farklı uzmanlıkların birlikte gerekmesi veya kapsamlı çok parçalı görev; chat: basit konuşma/yazma; interpreter: workspace dosya/kod görevi; agent_s: masaüstü uygulaması/görsel arayüz eylemi; research: kaynak gerektiren internet araştırması; browser: açıkça verilen http/https sayfasını Playwright ile inceleme. Kullanıcı onayı olmadan bilgisayar eylemi yürütme anlamı çıkarma. Belirsizse chat."},
            {"role":"user","content":prompt}
        ]
    });
    let mut request = client.post(format!("{base}/chat/completions")).json(&payload);
    if let Some(token) = key.as_deref() { request = request.bearer_auth(token); }
    let response = request.send().await.map_err(|e| format!("Görev yönlendiricisine bağlanılamadı: {e}"))?;
    if !response.status().is_success() { return Err(format!("Görev yönlendiricisi HTTP {} döndürdü.", response.status())); }
    let value: Value = response.json().await.map_err(|e| format!("Yönlendirme cevabı okunamadı: {e}"))?;
    let content = value.pointer("/choices/0/message/content").and_then(Value::as_str).ok_or("Model yönlendirme kararı döndürmedi.")?;
    let decision: Value = serde_json::from_str(content.trim()).or_else(|_| {
        let start = content.find('{').ok_or(serde_json::Error::io(std::io::Error::new(std::io::ErrorKind::InvalidData, "JSON yok")))?;
        let end = content.rfind('}').ok_or(serde_json::Error::io(std::io::Error::new(std::io::ErrorKind::InvalidData, "JSON kapatma yok")))?;
        serde_json::from_str(&content[start..=end])
    }).map_err(|_| "Model geçerli bir yönlendirme kararı üretmedi.".to_string())?;
    let route = decision.get("route").and_then(Value::as_str).unwrap_or("chat");
    if !matches!(route, "chat" | "team" | "interpreter" | "agent_s" | "research" | "browser") { return Err("Model bilinmeyen görev türü seçti.".into()); }
    Ok(route.to_string())
}

#[derive(Debug, Deserialize)]
struct TeamModel { provider: String, model: String }

async fn one_shot(provider: &str, model: &str, system: &str, prompt: &str) -> Result<String, String> {
    let (base, key) = provider_details(provider)?;
    let client = http_client()?;
    let mut request = client.post(format!("{base}/chat/completions")).json(&json!({
        "model": model, "stream": false,
        "messages": [{"role":"system","content":system},{"role":"user","content":prompt}]
    }));
    if let Some(token) = key.as_deref() { request = request.bearer_auth(token); }
    let response = request.send().await.map_err(|e| format!("{provider}/{model} agent bağlantı hatası: {e}"))?;
    if !response.status().is_success() { return Err(format!("{provider}/{model} agent HTTP {} döndürdü.", response.status())); }
    let body: Value = response.json().await.map_err(|e| format!("Agent cevabı JSON okunamadı: {e}"))?;
    body.pointer("/choices/0/message/content").and_then(Value::as_str).map(str::to_string).ok_or_else(|| "Agent boş yanıt verdi.".into())
}

#[tauri::command]
async fn run_subagent_team(prompt: String, planner: TeamModel, specialist: TeamModel, reviewer: TeamModel) -> Result<String, String> {
    if prompt.trim().is_empty() || prompt.len() > 20_000 { return Err("Görev 1–20.000 karakter arasında olmalı.".into()); }
    let plan = one_shot(&planner.provider, &planner.model,
        "Sen Terra orkestratörüsün. Görevi alt işlere ayır, uzman ajan için kapsamlı ve kısa görev yönergesi çıkar. Yalnızca plan ve kabul kriterleri yaz; araç çalıştırdığını iddia etme.", prompt.trim()).await?;
    let work = one_shot(&specialist.provider, &specialist.model,
        "Sen Terra uzman alt ajanısın. Sana verilen görev ve plana göre çözüm üret. Bilmediğin noktaları belirt, bilgisayarda eylem yaptığını iddia etme.",
        &format!("Kullanıcı görevi:\n{prompt}\n\nOrkestratör planı:\n{plan}")).await?;
    let reviewed = one_shot(&reviewer.provider, &reviewer.model,
        "Sen bağımsız gözden geçiren alt ajansın. Önceki cevaptaki iddiaları, eksikleri ve güvenlik risklerini kontrol et. Kaynak yoksa kaynak uydurma. Sonra düzeltilmiş, kullanıcıya verilecek yanıtı yaz.",
        &format!("Görev:\n{prompt}\n\nPlan:\n{plan}\n\nUzman taslağı:\n{work}")).await?;
    Ok(format!("### Orkestratör planı\n{plan}\n\n### Uzman ajan\n{work}\n\n### Bağımsız inceleme\n{reviewed}"))
}

#[tauri::command]
async fn playwright_open(app: AppHandle, url: String) -> Result<String, String> {
    let parsed = reqwest::Url::parse(&url).map_err(|_| "Geçerli bir http/https adresi gir.".to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") { return Err("Yalnızca http ve https adresleri açılabilir.".into()); }
    let bundled_script = app.path().resource_dir().map_err(|e| format!("Uygulama kaynak dizini bulunamadı: {e}"))?.join("scripts").join("playwright-worker.mjs");
    let dev_script = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap_or(Path::new(".")).join("scripts").join("playwright-worker.mjs");
    let script = if bundled_script.exists() { bundled_script } else { dev_script };
    let output = Command::new("node").arg(script).arg(parsed.as_str()).output().await
        .map_err(|e| format!("Playwright worker başlatılamadı (Node.js gerekli): {e}"))?;
    if !output.status.success() { return Err(String::from_utf8_lossy(&output.stderr).chars().take(1200).collect()); }
    String::from_utf8(output.stdout).map_err(|e| format!("Playwright yanıtı UTF-8 değil: {e}"))
}

#[tauri::command]
async fn plan_browser_steps(provider: String, model: String, prompt: String) -> Result<String, String> {
    let plan = one_shot(&provider, &model,
        "Tarayıcı eylem planı üreticisisin. Yalnızca JSON nesnesi döndür: {\"steps\":[...]}. Her adım action alanında yalnızca click_text (text), fill_label (label,value), press (key; Enter/Tab/Escape), wait (ms; 100-3000) olabilir. En çok 8 adım. Form gönderme, ödeme, hesap silme, dışa veri gönderme, kimlik bilgisi kullanma gibi yüksek etkili eylemleri planlama. Sayfa içeriğini bilmediğin için adım metinlerini kullanıcının isteğinden çıkar; belirsizse steps boş olsun. JavaScript/eval kullanma.", prompt.trim()).await?;
    let start = plan.find('{').ok_or("Model geçerli bir eylem planı döndürmedi.")?;
    let end = plan.rfind('}').ok_or("Model geçerli bir eylem planı döndürmedi.")?;
    let parsed: Value = serde_json::from_str(&plan[start..=end]).map_err(|_| "Eylem planı JSON biçiminde değil.")?;
    let steps = parsed.get("steps").and_then(Value::as_array).ok_or("Eylem planında steps listesi yok.")?;
    if steps.len() > 8 { return Err("Plan en fazla 8 adım içerebilir.".into()); }
    for step in steps {
        let action = step.get("action").and_then(Value::as_str).unwrap_or("");
        if !matches!(action, "click_text" | "fill_label" | "press" | "wait") { return Err("Plan desteklenmeyen bir tarayıcı eylemi içeriyor.".into()); }
    }
    Ok(serde_json::to_string(&parsed).map_err(|e| e.to_string())?)
}

#[derive(Debug, Serialize, Deserialize)]
struct BrowserStep { action: String, text: Option<String>, label: Option<String>, value: Option<String>, key: Option<String>, ms: Option<u64> }

#[tauri::command]
async fn playwright_run_steps(app: AppHandle, url: String, steps: Vec<BrowserStep>) -> Result<String, String> {
    let parsed = reqwest::Url::parse(&url).map_err(|_| "Geçerli bir http/https adresi gir.".to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") { return Err("Yalnızca http/https adresleri açılabilir.".into()); }
    if steps.is_empty() || steps.len() > 8 { return Err("1–8 onaylanmış adım gerekli.".into()); }
    for step in &steps {
        let bounded = step.text.as_deref().or(step.label.as_deref()).unwrap_or("");
        if bounded.len() > 160 || step.value.as_deref().unwrap_or("").len() > 500 { return Err("Adım metni sınırı aşıyor.".into()); }
        if !matches!(step.action.as_str(), "click_text" | "fill_label" | "press" | "wait") { return Err("Desteklenmeyen tarayıcı eylemi.".into()); }
        if step.action == "press" && !matches!(step.key.as_deref(), Some("Enter" | "Tab" | "Escape")) { return Err("Yalnızca Enter, Tab veya Escape tuşları desteklenir.".into()); }
        if step.action == "wait" && !(100..=3000).contains(&step.ms.unwrap_or(0)) { return Err("Bekleme 100–3000 ms olmalı.".into()); }
    }
    let bundled_script = app.path().resource_dir().map_err(|e| format!("Uygulama kaynak dizini bulunamadı: {e}"))?.join("scripts").join("playwright-worker.mjs");
    let dev_script = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap_or(Path::new(".")).join("scripts").join("playwright-worker.mjs");
    let script = if bundled_script.exists() { bundled_script } else { dev_script };
    let json_steps = serde_json::to_string(&steps).map_err(|e| e.to_string())?;
    let output = Command::new("node").arg(script).arg(parsed.as_str()).arg(json_steps).output().await.map_err(|e| format!("Playwright worker başlatılamadı: {e}"))?;
    if !output.status.success() { return Err(String::from_utf8_lossy(&output.stderr).chars().take(1200).collect()); }
    String::from_utf8(output.stdout).map_err(|e| format!("Playwright yanıtı UTF-8 değil: {e}"))
}

fn app_data_file(app: &AppHandle) -> Result<PathBuf, String> {
    let directory = app.path().app_data_dir().map_err(|e| format!("Terra veri klasörü bulunamadı: {e}"))?;
    fs::create_dir_all(&directory).map_err(|e| format!("Terra veri klasörü oluşturulamadı: {e}"))?;
    Ok(directory.join("terra-state.json"))
}

#[tauri::command]
fn load_app_data(app: AppHandle) -> Result<Value, String> {
    let file = app_data_file(&app)?;
    if !file.exists() {
        return Ok(json!({ "projects": [], "activeProjectId": null, "provider": "ollama", "model": "qwen3.5:9b" }));
    }
    let raw = fs::read_to_string(file).map_err(|e| format!("Terra verisi okunamadı: {e}"))?;
    serde_json::from_str(&raw).map_err(|e| format!("Terra verisi çözümlenemedi: {e}"))
}

#[tauri::command]
fn save_app_data(app: AppHandle, data: Value) -> Result<(), String> {
    let file = app_data_file(&app)?;
    let temp = file.with_extension("json.tmp");
    let serialized = serde_json::to_vec_pretty(&data).map_err(|e| format!("Terra verisi hazırlanamadı: {e}"))?;
    fs::write(&temp, serialized).map_err(|e| format!("Terra verisi yazılamadı: {e}"))?;
    fs::rename(&temp, &file).or_else(|_| {
        fs::copy(&temp, &file)?;
        fs::remove_file(&temp)
    }).map_err(|e| format!("Terra verisi kaydedilemedi: {e}"))
}

fn workspace_root() -> Result<PathBuf, String> {
    let home = std::env::var_os("USERPROFILE").ok_or("Windows kullanıcı klasörü bulunamadı.")?;
    let root = PathBuf::from(home).join("Terra").join("workspace");
    fs::create_dir_all(&root).map_err(|e| format!("Workspace oluşturulamadı: {e}"))?;
    Ok(root)
}

fn safe_workspace_path(relative: &str) -> Result<PathBuf, String> {
    let input = Path::new(relative);
    if input.as_os_str().is_empty()
        || input.is_absolute()
        || input.components().any(|component| !matches!(component, Component::Normal(_)))
    {
        return Err("Yalnızca workspace içindeki göreli yollar kullanılabilir.".to_string());
    }
    Ok(workspace_root()?.join(input))
}

fn canonical_workspace_root() -> Result<PathBuf, String> {
    let root = workspace_root()?;
    fs::canonicalize(root).map_err(|e| format!("Workspace yolu doğrulanamadı: {e}"))
}

#[tauri::command]
fn get_workspace_path() -> Result<String, String> {
    Ok(workspace_root()?.to_string_lossy().to_string())
}

#[tauri::command]
async fn start_preview_server(project_path: String) -> Result<String, String> {
    let root = canonical_workspace_root()?;
    let project = if project_path.trim().is_empty() {
        let root_package = root.join("package.json");
        let root_index = root.join("index.html");
        if root_package.is_file() || root_index.is_file() {
            root.clone()
        } else {
            fs::read_dir(&root).map_err(|e| format!("Workspace okunamadı: {e}"))?
                .filter_map(Result::ok)
                .map(|entry| entry.path())
                .find(|path| path.is_dir() && (path.join("package.json").is_file() || path.join("index.html").is_file()))
                .ok_or_else(|| "Workspace içinde package.json veya index.html bulunan bir uygulama yok.".to_string())?
        }
    } else {
        let candidate = safe_workspace_path(project_path.trim())?;
        fs::canonicalize(candidate).map_err(|e| format!("Ön izleme proje klasörü bulunamadı: {e}"))?
    };
    if !project.starts_with(&root) || !project.is_dir() {
        return Err("Ön izleme yalnızca Terra workspace içindeki proje klasörlerinde başlatılabilir.".into());
    }
    let package_file = project.join("package.json");
    let package = if package_file.is_file() {
        let package_text = fs::read_to_string(&package_file).map_err(|e| format!("package.json okunamadı: {e}"))?;
        Some(serde_json::from_str::<Value>(&package_text).map_err(|e| format!("package.json okunamadı: {e}"))?)
    } else { None };
    let has_dev = package.as_ref().and_then(|p| p.pointer("/scripts/dev")).and_then(Value::as_str).is_some();
    let is_static = project.join("index.html").is_file();
    if !has_dev && !is_static {
        return Err("Proje için package.json içinde dev betiği veya index.html bulunamadı.".into());
    }

    let ports = [5173_u16, 5174, 5175, 3000, 4173, 8080];
    let already_running = ports.iter().copied().find(|port| {
        std::net::TcpStream::connect_timeout(
            &std::net::SocketAddr::from(([127, 0, 0, 1], *port)),
            Duration::from_millis(150),
        ).is_ok()
    });
    if let Some(port) = already_running { return Ok(format!("http://127.0.0.1:{port}")); }

    let mut command = if has_dev {
        let mut command = Command::new("cmd.exe");
        command.args(["/C", "npm", "run", "dev", "--", "--host", "127.0.0.1", "--port", "5173"]);
        command
    } else {
        let mut command = Command::new("python");
        command.args(["-m", "http.server", "5173", "--bind", "127.0.0.1"]);
        command
    };
    let mut child = command.current_dir(&project)
        .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null())
        .kill_on_drop(false)
        .spawn().map_err(|e| format!("Geliştirme sunucusu başlatılamadı. Node.js/npm kurulumunu kontrol et: {e}"))?;
    for _ in 0..40 {
        if let Some(status) = child.try_wait().map_err(|e| format!("Sunucu durumu okunamadı: {e}"))? {
            return Err(format!("Geliştirme sunucusu hemen kapandı ({status}). node_modules kurulu mu ve 'npm run dev' çalışıyor mu kontrol et."));
        }
        if let Some(port) = ports.iter().copied().find(|port| {
            std::net::TcpStream::connect_timeout(
                &std::net::SocketAddr::from(([127, 0, 0, 1], *port)),
                Duration::from_millis(120),
            ).is_ok()
        }) {
            return Ok(format!("http://127.0.0.1:{port}"));
        }
        tokio::time::sleep(Duration::from_millis(500)).await;
    }
    let _ = child.kill().await;
    Err("Geliştirme sunucusu 20 saniyede hazır olmadı. 'npm install' ile bağımlılıkları kurup tekrar dene.".into())
}

#[tauri::command]
fn list_workspace_files() -> Result<Vec<WorkspaceItem>, String> {
    let root = workspace_root()?;
    let mut items = Vec::new();
    for entry in fs::read_dir(root).map_err(|e| format!("Workspace okunamadı: {e}"))? {
        let entry = entry.map_err(|e| format!("Workspace girdisi okunamadı: {e}"))?;
        let metadata = entry.metadata().map_err(|e| format!("Dosya bilgisi okunamadı: {e}"))?;
        items.push(WorkspaceItem {
            name: entry.file_name().to_string_lossy().to_string(),
            is_dir: metadata.is_dir(),
            size: if metadata.is_file() { metadata.len() } else { 0 },
        });
    }
    items.sort_by(|a, b| b.is_dir.cmp(&a.is_dir).then(a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    Ok(items)
}

#[tauri::command]
fn read_workspace_file(relative_path: String) -> Result<String, String> {
    let root = canonical_workspace_root()?;
    let candidate = safe_workspace_path(&relative_path)?;
    let path = fs::canonicalize(candidate).map_err(|e| format!("Dosya bulunamadı: {e}"))?;
    if !path.starts_with(&root) {
        return Err("Workspace dışına çıkan sembolik bağlantılara erişilemez.".to_string());
    }
    let metadata = fs::metadata(&path).map_err(|e| format!("Dosya bilgisi okunamadı: {e}"))?;
    if !metadata.is_file() || metadata.len() > 2_000_000 {
        return Err("Yalnızca 2 MB altındaki dosyalar okunabilir.".to_string());
    }
    fs::read_to_string(path).map_err(|e| format!("Dosya metin olarak okunamadı: {e}"))
}

#[tauri::command]
fn write_workspace_file(relative_path: String, content: String) -> Result<(), String> {
    if content.len() > 2_000_000 {
        return Err("Dosya içeriği 2 MB sınırını aşıyor.".to_string());
    }
    let root = canonical_workspace_root()?;
    let path = safe_workspace_path(&relative_path)?;
    let parent = path.parent().ok_or("Geçerli bir dosya yolu gerekli.")?;
    fs::create_dir_all(parent).map_err(|e| format!("Klasör oluşturulamadı: {e}"))?;
    let canonical_parent = fs::canonicalize(parent).map_err(|e| format!("Klasör yolu doğrulanamadı: {e}"))?;
    if !canonical_parent.starts_with(&root) {
        return Err("Workspace dışına yazılamaz.".to_string());
    }
    if path.exists() {
        let canonical_existing = fs::canonicalize(&path).map_err(|e| format!("Mevcut dosya yolu doğrulanamadı: {e}"))?;
        if !canonical_existing.starts_with(&root) {
            return Err("Workspace dışındaki bir bağlantının üzerine yazılamaz.".to_string());
        }
    }
    fs::write(path, content).map_err(|e| format!("Workspace dosyası yazılamadı: {e}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AgentApprovalState::default())
        .manage(AgentSRuntime::default())
        .invoke_handler(tauri::generate_handler![
            save_freellmapi_key,
            has_freellmapi_key,
            delete_freellmapi_key,
            list_models,
            send_chat,
            web_search,
            route_task,
            run_subagent_team,
            playwright_open,
            plan_browser_steps,
            playwright_run_steps,
            load_app_data,
            save_app_data,
            get_workspace_path,
            start_preview_server,
            list_workspace_files,
            read_workspace_file,
            write_workspace_file,
            run_interpreter_task,
            resolve_agent_approval,
            agent_s_start,
            agent_s_next,
            agent_s_approve_action,
            agent_s_reject_action,
            agent_s_stop,
            capture_screen,
            click_screen,
            type_screen_text,
            press_screen_key
        ])
        .run(tauri::generate_context!())
        .expect("Terra başlatılamadı");
}
