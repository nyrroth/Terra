"""Terra JSONL adapter for Agent S3. Model-produced Python is never exec'd."""
from __future__ import annotations

import ast
import base64
import json
import os
import sys
import traceback

import pyautogui
from gui_agents.s3.agents.agent_s import AgentS3
from gui_agents.s3.agents.grounding import OSWorldACI
from PIL import Image
from io import BytesIO

# Keep third-party SDK/log output away from the JSONL channel. The app reads
# one UTF-8 JSON record per line from this original stream.
# Preserve a private handle for the protocol, then redirect the process-wide
# stdout descriptor too. Some SDK dependencies write directly to fd 1.
PROTOCOL_OUT = os.fdopen(os.dup(sys.stdout.fileno()), "wb", buffering=0)
os.dup2(sys.stderr.fileno(), sys.stdout.fileno())
sys.stdout = sys.stderr


def send(value: dict) -> None:
    payload = {"ok": "error" not in value, **value}
    PROTOCOL_OUT.write(json.dumps(payload, ensure_ascii=True).encode("ascii") + b"\n")


def literal(node):
    if isinstance(node, ast.Constant) and isinstance(node.value, (str, int, float, bool, type(None))):
        return node.value
    if isinstance(node, (ast.Tuple, ast.List)):
        return [literal(item) for item in node.elts]
    raise ValueError("Agent S önerisinde yalnızca sabit metin ve sayılara izin var.")


def parse_action(code: str) -> dict:
    try:
        tree = ast.parse(code.strip(), mode="exec")
    except SyntaxError as exc:
        raise ValueError("Agent S güvenli eylem biçiminde bir öneri üretmedi.") from exc
    allowed = {"click", "doubleClick", "rightClick", "moveTo", "write", "press", "hotkey", "scroll"}
    # Agent S may wrap a safe action in explanatory code or return several
    # actions. Never execute its script: extract one literal allowlisted call.
    call = next((node for node in ast.walk(tree)
                 if isinstance(node, ast.Call)
                 and isinstance(node.func, ast.Attribute)
                 and isinstance(node.func.value, ast.Name)
                 and node.func.value.id == "pyautogui"
                 and node.func.attr in allowed), None)
    if call is None:
        raise ValueError("Agent S önerisinde izin verilen bir fare/klavye eylemi bulunamadı.")
    if not isinstance(call.func, ast.Attribute) or not isinstance(call.func.value, ast.Name) or call.func.value.id != "pyautogui":
        raise ValueError("Agent S yalnızca izinli pyautogui eylemleri önerebilir.")
    name = call.func.attr
    args = [literal(arg) for arg in call.args]
    kwargs = {kw.arg: literal(kw.value) for kw in call.keywords if kw.arg is not None}
    if len(kwargs) != len(call.keywords):
        raise ValueError("Açık olmayan anahtar sözcüklü argümanlara izin verilmiyor.")
    if name in {"write", "press", "hotkey"}:
        text = args[0] if args else kwargs.get("message", kwargs.get("keys"))
        if not isinstance(text, (str, list)) or (isinstance(text, str) and len(text) > 1000):
            raise ValueError("Klavye girdisi metin olmalı ve 1.000 karakteri aşmamalı.")
        if name in {"press", "hotkey"}:
            keys = text if isinstance(text, list) else [text]
            if any(str(k).lower() not in {"enter", "esc", "escape", "tab", "backspace", "delete", "space", "ctrl", "control", "alt", "shift", "win", "a", "c", "v", "x", "z", "y", "left", "right", "up", "down"} for k in keys):
                raise ValueError("Tuş eyleminde izin verilmeyen bir tuş var.")
    if name in {"click", "doubleClick", "rightClick", "moveTo"}:
        x = args[0] if args else kwargs.get("x")
        y = args[1] if len(args) > 1 else kwargs.get("y")
        width, height = pyautogui.size()
        if x is not None and (not isinstance(x, (int, float)) or not 0 <= x < width):
            raise ValueError("Fare X koordinatı ekran sınırlarının dışında.")
        if y is not None and (not isinstance(y, (int, float)) or not 0 <= y < height):
            raise ValueError("Fare Y koordinatı ekran sınırlarının dışında.")
    if name == "write" and args and len(args[0]) > 1000:
        raise ValueError("Tek yazma eylemi en fazla 1.000 karakter olabilir.")
    return {"name": name, "args": args, "kwargs": kwargs, "code": code.strip()[:1200]}


def description(action: dict) -> str:
    name, args = action["name"], action["args"]
    if name in {"click", "doubleClick", "rightClick", "moveTo"}:
        return f"{name} · {args[0] if args else '?'} / {args[1] if len(args) > 1 else '?'}"
    if name == "write":
        value = args[0] if args else action["kwargs"].get("message", "")
        return f"Yaz: {str(value)[:120]}"
    if name in {"press", "hotkey"}:
        return f"Tuş: {args[0] if args else '?'}"
    return f"Kaydır: {args[0] if args else '?'}"


def execute(action: dict) -> None:
    fn = getattr(pyautogui, action["name"])
    fn(*action["args"], **action["kwargs"])


agent = None
task = ""
pending = None
stopped = False


def predict() -> dict:
    width, height = pyautogui.size()
    image = pyautogui.screenshot().convert("RGB")
    scaled = image.copy()
    scaled.thumbnail((1600, 1600))
    buffer = BytesIO()
    scaled.save(buffer, format="PNG")
    observation = {"screenshot": buffer.getvalue()}
    info, actions = agent.predict(instruction=task, observation=observation)
    code = str(actions[0] if actions else "").strip()
    marker = code.lower()
    if "done" in marker or "fail" in marker:
        return {"status": "done" if "done" in marker else "failed", "message": code[:1000] or "Görev sona erdi."}
    if "next" in marker or "wait" in marker:
        return {"status": "thinking", "message": "Agent S yeni ekran adımı hazırlıyor."}
    action = parse_action(code)
    global pending
    pending = action
    return {"status": "action", "message": description(action), "descriptions": [description(action)], "action_count": 1, "width": width, "height": height}


for line in sys.stdin:
    try:
        request = json.loads(line)
        op = request.get("op")
        if op == "start":
            config = request["config"]
            task = str(request.get("task", "")).strip()
            if not task:
                raise ValueError("Agent S görevi boş olamaz.")
            width, height = pyautogui.size()
            engine = {"engine_type": config["engine_type"], "model": config["model"], "base_url": config["base_url"], "api_key": config.get("api_key", "")}
            grounding = {**engine, "model": config.get("ground_model", config["model"]), "grounding_width": width, "grounding_height": height}
            aci = OSWorldACI(env=None, platform="windows", engine_params_for_generation=engine, engine_params_for_grounding=grounding, width=width, height=height)
            agent = AgentS3(engine, aci, platform="windows", max_trajectory_length=8, enable_reflection=True)
            agent.reset()
            stopped = False
            send({"status": "ready", "message": "Agent S3 hazır. İlk ekran adımı isteniyor."})
        elif op == "step":
            if agent is None or stopped:
                raise ValueError("Agent S oturumu açık değil.")
            result = predict()
            send(result)
        elif op == "approve":
            if pending is None:
                raise ValueError("Onaylanacak Agent S eylemi yok.")
            action = pending
            pending = None
            execute(action)
            send({"status": "approved", "message": "İzinli masaüstü eylemi yürütüldü."})
        elif op == "reject":
            pending = None
            send({"status": "rejected", "message": "Eylem reddedildi. Yeni adım istenebilir."})
        elif op == "stop":
            stopped = True
            pending = None
            send({"status": "stopped", "message": "Agent S durduruldu."})
        else:
            raise ValueError("Agent S isteği tanınmadı.")
    except Exception as exc:
        print(traceback.format_exc(), file=sys.stderr)
        send({"status": "failed", "error": f"{type(exc).__name__}: {exc}"})
