import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Activity, ArrowDown, ArrowLeft, ArrowRight, ArrowUpRight, Bot, Check, CheckCircle2,
  ChevronDown, ChevronRight, CircleHelp, Clock3, Code2, Command, Copy, Cpu, ExternalLink,
  Eye, File, FilePlus2, FileText, Film, Folder, FolderPlus, Globe2, HardDrive, KeyRound,
  LayoutDashboard, LoaderCircle, LockKeyhole, Menu, MessageSquare, Monitor, MoreHorizontal,
  PanelRightClose, PanelRightOpen, Paperclip, Plus, RefreshCw, Search, Send, Settings2,
  ShieldCheck, Sparkles, Square, Trash2, Upload, X, Zap,
} from "lucide-react";
import "./App.css";

type Provider = "ollama" | "freellmapi";
type TaskRoute = "auto" | "chat" | "team" | "interpreter" | "agent_s" | "research" | "browser";
type RouteProfile = { provider: Provider; model: string };
type BrowserStep = { action: "click_text" | "fill_label" | "press" | "wait"; text?: string; label?: string; value?: string; key?: string; ms?: number };
type Role = "user" | "assistant";
type ChatMessage = { id: string; role: Role; content: string; createdAt: number; error?: boolean };
type Project = { id: string; name: string; messages: ChatMessage[]; updatedAt: number };
type PersistedState = {
  projects?: Project[];
  activeProjectId?: string | null;
  provider?: Provider;
  model?: string;
  previewUrl?: string;
  agentThreadId?: string;
  teamProfiles?: { planner?: RouteProfile; specialist?: RouteProfile; reviewer?: RouteProfile };
  autonomousMode?: boolean;
};
type ModelInfo = { id: string };
type WorkspaceItem = { name: string; is_dir: boolean; size: number };
type AgentApproval = { taskId: string; requestId: string | number; kind: "command" | "file"; command?: unknown; cwd?: string; reason?: string };
type ScreenCapture = { width: number; height: number; data_url: string };
type AgentSResult = { status: string; message?: string; descriptions?: string[]; action_count?: number; width?: number; height?: number };
type View = "chat" | "projects" | "agents" | "workspace" | "plugins" | "settings";

const DEFAULT_PROJECT: Project = {
  id: "project-main",
  name: "Genel çalışma alanı",
  messages: [],
  updatedAt: Date.now(),
};

const NAV_ITEMS: { id: View; label: string; icon: typeof MessageSquare }[] = [
  { id: "chat", label: "Sohbet", icon: MessageSquare },
  { id: "projects", label: "Projeler", icon: Folder },
  { id: "agents", label: "Agent merkezi", icon: Bot },
  { id: "workspace", label: "Dosyalar", icon: HardDrive },
  { id: "plugins", label: "Eklentiler", icon: Zap },
];

function formatTime(timestamp: number) {
  return new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit" }).format(timestamp);
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function renderMessageContent(content: string) {
  return content.split(/(\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g).map((part, index) => {
    const match = part.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
    return match ? <a key={index} href={match[2]} target="_blank" rel="noreferrer">{match[1]}</a> : part;
  });
}

function App() {
  const [view, setView] = useState<View>("chat");
  const [projects, setProjects] = useState<Project[]>([DEFAULT_PROJECT]);
  const [activeProjectId, setActiveProjectId] = useState(DEFAULT_PROJECT.id);
  const [provider, setProvider] = useState<Provider>("ollama");
  const [model, setModel] = useState("qwen3.5:9b");
  const [teamProfiles, setTeamProfiles] = useState<{ planner: RouteProfile; specialist: RouteProfile; reviewer: RouteProfile }>({
    planner: { provider: "ollama", model: "qwen3.5:9b" }, specialist: { provider: "ollama", model: "qwen3.5:9b" }, reviewer: { provider: "ollama", model: "qwen3.5:9b" },
  });
  const [pendingBrowserPlan, setPendingBrowserPlan] = useState<{ url: string; steps: BrowserStep[] } | null>(null);
  const [models, setModels] = useState<string[]>(["qwen3.5:4b", "qwen3.5:9b"]);
  const [modelLoading, setModelLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [taskRoute, setTaskRoute] = useState<TaskRoute>("auto");
  const [booted, setBooted] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [showPreview, setShowPreview] = useState(true);
  const [previewUrl, setPreviewUrl] = useState("");
  const [loadedPreviewUrl, setLoadedPreviewUrl] = useState("");
  const [previewStatus, setPreviewStatus] = useState<"idle" | "loading" | "ready" | "failed">("idle");
  const [previewStarting, setPreviewStarting] = useState(false);
  const [draft, setDraft] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const [hasApiKey, setHasApiKey] = useState(false);
  const [keySaving, setKeySaving] = useState(false);
  const [workspacePath, setWorkspacePath] = useState("");
  const [workspaceItems, setWorkspaceItems] = useState<WorkspaceItem[]>([]);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [selectedFile, setSelectedFile] = useState("");
  const [fileContent, setFileContent] = useState("");
  const [showNewProject, setShowNewProject] = useState(false);
  const [newProjectName, setNewProjectName] = useState("");
  const [showNewFile, setShowNewFile] = useState(false);
  const [newFileName, setNewFileName] = useState("");
  const [newFileContent, setNewFileContent] = useState("");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [previewMode, setPreviewMode] = useState<"desktop" | "mobile">("desktop");
  const [agentThreadId, setAgentThreadId] = useState("");
  const [agentPrompt, setAgentPrompt] = useState("");
  const [agentTaskId, setAgentTaskId] = useState("");
  const [agentBusy, setAgentBusy] = useState(false);
  const [autonomousMode, setAutonomousMode] = useState(false);
  const [agentOutput, setAgentOutput] = useState("");
  const [agentError, setAgentError] = useState("");
  const [agentApprovals, setAgentApprovals] = useState<AgentApproval[]>([]);
  const [screenCapture, setScreenCapture] = useState<ScreenCapture | null>(null);
  const [screenPoint, setScreenPoint] = useState<{ x: number; y: number } | null>(null);
  const [screenText, setScreenText] = useState("");
  const [screenKey, setScreenKey] = useState("Enter");
  const [screenBusy, setScreenBusy] = useState(false);
  const [screenError, setScreenError] = useState("");
  const [agentSPrompt, setAgentSPrompt] = useState("");
  const [agentSGroundModel, setAgentSGroundModel] = useState("");
  const [agentSTaskId, setAgentSTaskId] = useState("");
  const [agentSResult, setAgentSResult] = useState<AgentSResult | null>(null);
  const [agentSBusy, setAgentSBusy] = useState(false);
  const [agentSError, setAgentSError] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const activeAgentTaskRef = useRef("");
  const autonomousModeRef = useRef(autonomousMode);
  autonomousModeRef.current = autonomousMode;

  const activeProject = useMemo(
    () => projects.find((project) => project.id === activeProjectId) ?? projects[0] ?? DEFAULT_PROJECT,
    [projects, activeProjectId],
  );

  const notify = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(""), 3200);
  }, []);

  useEffect(() => {
    let mounted = true;
    invoke<PersistedState>("load_app_data")
      .then((saved) => {
        if (!mounted) return;
        const validProjects = Array.isArray(saved.projects) && saved.projects.length > 0 ? saved.projects : [DEFAULT_PROJECT];
        setProjects(validProjects);
        setActiveProjectId(saved.activeProjectId && validProjects.some((p) => p.id === saved.activeProjectId) ? saved.activeProjectId : validProjects[0].id);
        if (saved.provider === "ollama" || saved.provider === "freellmapi") setProvider(saved.provider);
        if (saved.model) setModel(saved.model);
        if (saved.previewUrl) setPreviewUrl(saved.previewUrl);
        if (saved.agentThreadId) setAgentThreadId(saved.agentThreadId);
        if (saved.teamProfiles) setTeamProfiles((current) => ({ ...current, ...saved.teamProfiles }));
        if (typeof saved.autonomousMode === "boolean") setAutonomousMode(saved.autonomousMode);
      })
      .catch((err) => {
        console.error("Terra state load failed", err);
        if (mounted) setError(String(err));
      })
      .finally(() => {
        if (mounted) setBooted(true);
      });
    invoke<boolean>("has_freellmapi_key").then(setHasApiKey).catch(() => setHasApiKey(false));
    invoke<string>("get_workspace_path").then(setWorkspacePath).catch(() => undefined);
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    if (!booted) return;
    const timer = window.setTimeout(() => {
      const data: PersistedState = { projects, activeProjectId, provider, model, previewUrl, agentThreadId: agentThreadId || undefined, teamProfiles, autonomousMode };
      invoke("save_app_data", { data }).catch((err) => console.error("Terra state save failed", err));
    }, 350);
    return () => window.clearTimeout(timer);
  }, [booted, projects, activeProjectId, provider, model, previewUrl, agentThreadId, teamProfiles, autonomousMode]);

  useEffect(() => {
    let unlistenDelta: (() => void) | undefined;
    let unlistenApproval: (() => void) | undefined;
    let mounted = true;
    void listen<{ taskId: string; content: string }>("agent-task-delta", ({ payload }) => {
      if (mounted && payload.taskId === activeAgentTaskRef.current) setAgentOutput((current) => current + payload.content);
    }).then((unlisten) => { if (mounted) unlistenDelta = unlisten; else unlisten(); });
    void listen<AgentApproval>("agent-task-approval", ({ payload }) => {
      if (mounted && payload.taskId === activeAgentTaskRef.current) {
        if (autonomousModeRef.current) {
          void invoke("resolve_agent_approval", { taskId: payload.taskId, requestId: payload.requestId, accept: true })
            .catch((err) => setAgentError(String(err)));
        } else {
          setAgentApprovals((current) => [...current.filter((item) => item.requestId !== payload.requestId), payload]);
        }
      }
    }).then((unlisten) => { if (mounted) unlistenApproval = unlisten; else unlisten(); });
    return () => { mounted = false; unlistenDelta?.(); unlistenApproval?.(); };
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [activeProject.messages, busy]);

  useEffect(() => {
    if (provider === "ollama") {
      setModels(["qwen3.5:4b", "qwen3.5:9b"]);
      if (!model.startsWith("qwen3.5:")) setModel("qwen3.5:9b");
    } else {
      setModels((current) => current.includes("auto") ? current : ["auto", ...current]);
      if (model.startsWith("qwen3.5:")) setModel("auto");
    }
  // Provider changes intentionally reset incompatible default model values.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider]);

  const refreshModels = async (targetProvider: Provider = provider) => {
    setModelLoading(true);
    setError("");
    try {
      const results = await invoke<ModelInfo[]>("list_models", { provider: targetProvider });
      const names = results.map((item) => item.id).filter(Boolean);
      if (targetProvider === "freellmapi" && !names.includes("auto")) names.unshift("auto");
      setModels(names);
      if (names.length > 0 && !names.includes(model)) setModel(names[0]);
      notify(`${names.length} model bulundu.`);
    } catch (err) {
      setError(String(err));
      notify("Model listesi alınamadı.");
    } finally {
      setModelLoading(false);
    }
  };

  const captureDesktop = async () => {
    setScreenBusy(true);
    setScreenError("");
    try {
      setScreenCapture(await invoke<ScreenCapture>("capture_screen"));
      setScreenPoint(null);
    } catch (err) { setScreenError(String(err)); }
    finally { setScreenBusy(false); }
  };

  const doScreenAction = async (command: string, args: Record<string, unknown>) => {
    setScreenBusy(true);
    setScreenError("");
    try { await invoke(command, args); notify("Eylem gönderildi. Yeni ekran görüntüsünü sen yenileyebilirsin."); }
    catch (err) { setScreenError(String(err)); }
    finally { setScreenBusy(false); }
  };

  const nextAgentSStep = async (taskId = agentSTaskId) => {
    if (!taskId) return;
    setAgentSBusy(true);
    setAgentSError("");
    try {
      const result = await invoke<AgentSResult>("agent_s_next", { taskId });
      setAgentSResult(result);
      if (result.status === "action") setScreenCapture(await invoke<ScreenCapture>("capture_screen"));
      if (result.status === "action" && autonomousModeRef.current) {
        for (let step = 0; step < 12; step += 1) {
          await invoke("agent_s_approve_action", { taskId });
          setScreenCapture(await invoke<ScreenCapture>("capture_screen"));
          const next = await invoke<AgentSResult>("agent_s_next", { taskId });
          setAgentSResult(next);
          if (next.status !== "action") {
            if (["done", "failed", "unsupported"].includes(next.status)) notify(next.message || "Agent S adımı tamamlandı.");
            return;
          }
        }
        setAgentSError("Agent S güvenlik sınırı: tek görevde en fazla 12 otomatik masaüstü eylemi.");
      }
      if (["done", "failed", "unsupported"].includes(result.status)) notify(result.message || "Agent S adımı tamamlandı.");
    } catch (err) { setAgentSError(String(err)); }
    finally { setAgentSBusy(false); }
  };

  const startAgentS = async (event: FormEvent) => {
    event.preventDefault();
    const prompt = agentSPrompt.trim();
    if (!prompt || agentSBusy) return;
    const taskId = crypto.randomUUID();
    setAgentSBusy(true);
    setAgentSError("");
    setAgentSResult(null);
    try {
      await invoke("agent_s_start", { taskId, prompt, provider, model, groundModel: agentSGroundModel.trim() || model });
      setAgentSTaskId(taskId);
      await captureDesktop();
      await nextAgentSStep(taskId);
    } catch (err) { setAgentSError(String(err)); }
    finally { setAgentSBusy(false); }
  };

  const approveAgentSStep = async () => {
    if (!agentSTaskId) return;
    setAgentSBusy(true);
    setAgentSError("");
    try {
      await invoke("agent_s_approve_action", { taskId: agentSTaskId });
      setAgentSResult(null);
      setScreenCapture(await invoke<ScreenCapture>("capture_screen"));
      const result = await invoke<AgentSResult>("agent_s_next", { taskId: agentSTaskId });
      setAgentSResult(result);
      if (["done", "failed", "unsupported"].includes(result.status)) notify(result.message || "Agent S adımı tamamlandı.");
    } catch (err) { setAgentSError(String(err)); }
    finally { setAgentSBusy(false); }
  };

  const rejectAgentSStep = async () => {
    if (!agentSTaskId) return;
    setAgentSBusy(true);
    try { const result = await invoke<AgentSResult>("agent_s_reject_action", { taskId: agentSTaskId }); setAgentSResult(result); }
    catch (err) { setAgentSError(String(err)); }
    finally { setAgentSBusy(false); }
  };

  const stopAgentS = async () => {
    if (agentSTaskId) await invoke("agent_s_stop", { taskId: agentSTaskId }).catch(() => undefined);
    setAgentSTaskId("");
    setAgentSResult(null);
  };

  const updateProjectMessages = (next: ChatMessage[]) => {
    setProjects((current) => current.map((project) => project.id === activeProject.id
      ? { ...project, messages: next, updatedAt: Date.now() }
      : project));
  };

  const updateTeamProfile = (role: keyof typeof teamProfiles, key: keyof RouteProfile, value: string) => {
    setTeamProfiles((current) => ({ ...current, [role]: { ...current[role], [key]: value } as RouteProfile }));
  };

  const runPendingBrowserPlan = async () => {
    if (!pendingBrowserPlan) return;
    setBusy(true); setError("");
    try {
      const result = JSON.parse(await invoke<string>("playwright_run_steps", { url: pendingBrowserPlan.url, steps: pendingBrowserPlan.steps })) as { title: string; url: string; text: string; executedSteps: number };
      const message: ChatMessage = { id: crypto.randomUUID(), role: "assistant", content: `Playwright ${result.executedSteps} adım çalıştırdı.\n\n**${result.title}** · ${result.url}\n\n${result.text}`, createdAt: Date.now() };
      updateProjectMessages([...activeProject.messages, message]);
      setPendingBrowserPlan(null);
    } catch (err) { setError(String(err)); }
    finally { setBusy(false); }
  };

  const sendMessage = async (event?: FormEvent) => {
    event?.preventDefault();
    const text = draft.trim();
    if (!text || busy) return;
    let route: TaskRoute = taskRoute;
    if (taskRoute === "auto") {
      try {
        route = await invoke<TaskRoute>("route_task", { provider, model, prompt: text });
      } catch {
        route = /\b(araştır|kaynak|web'de ara|internette ara|güncel bilgi)\b/i.test(text) ? "research"
          : (/\b(çok aşamalı|uzman ajan|ajan ekibi|alt ajan|alt-agent|birden fazla uzman|karmaşık görev)\b/i.test(text) ? "team"
          : (/\b(tarayıcı|browser|siteyi aç|sayfayı aç|web sitesine git)\b/i.test(text) ? "browser"
            : (/\b(ekrana|fare|tıkla|klavye|bilgisayarda|agent s)\b/i.test(text) ? "agent_s"
              : (/\b(workspace|dosya|kod çalıştır|terminal|klasör)\b/i.test(text) ? "interpreter" : "chat"))));
      }
    }
    const codingRequest = /\b(site|web sitesi|web uygulaması|uygulama oluştur|uygulama yap|arayüz oluştur|landing page|dashboard|website|web app|build me|create an app)\b/i.test(text)
      && /\b(yap|oluştur|kur|tasarla|kodla|geliştir|yaz|build|create|make|implement)\b/i.test(text);
    if (route === "chat" && codingRequest) route = "interpreter";
    if (route === "interpreter" || route === "agent_s") {
      setDraft("");
      setView("agents");
      if (route === "interpreter") void executeAgentTask(text);
      else { setAgentSPrompt(text); notify("Agent S görevini başlatmak için model bağlantısını kontrol et."); }
      return;
    }
    setDraft("");
    setError("");
    const userMessage: ChatMessage = { id: crypto.randomUUID(), role: "user", content: text, createdAt: Date.now() };
    const newHistory = [...activeProject.messages, userMessage];
    const projectId = activeProject.id;
    const requestId = crypto.randomUUID();
    const assistantId = crypto.randomUUID();
    const assistantMessage: ChatMessage = { id: assistantId, role: "assistant", content: "", createdAt: Date.now() };
    updateProjectMessages(newHistory);
    setProjects((current) => current.map((project) => project.id === projectId
      ? { ...project, messages: [...newHistory, assistantMessage], updatedAt: Date.now() }
      : project));
    setBusy(true);
    let unlisten: (() => void) | undefined;
    try {
      unlisten = await listen<{ requestId: string; content: string }>("chat-delta", ({ payload }) => {
        if (payload.requestId !== requestId) return;
        setProjects((current) => current.map((project) => project.id === projectId
          ? { ...project, messages: project.messages.map((message) => message.id === assistantId
            ? { ...message, content: message.content + payload.content }
            : message), updatedAt: Date.now() }
          : project));
      });
      const requestMessages = [
        { role: "system", content: "Sen Terra adlı kişisel AI çalışma alanının yardımcısısın. Kullanıcı Türkçe yazıyorsa Türkçe yanıt ver. Net, dürüst ve uygulanabilir ol. Bilgisayarda işlem yaptığını iddia etme; yalnızca gerçekten bağlı araçlarla yaptığın işleri tamamlandı olarak bildir." },
        ...newHistory.map(({ role, content }) => ({ role, content })),
      ];
      let answer: string;
      if (route === "research") {
        const results = await invoke<{title:string;url:string;snippet:string}[]>("web_search", { query: text });
        const sourceText = results.map((item, index) => `${index + 1}. **[${item.title}](${item.url})**\n   ${item.snippet}`).join("\n\n");
        const synthesis = await invoke<string>("send_chat", { requestId, provider, model, messages: [
          { role: "system", content: "Soruyu yalnızca aşağıdaki arama sonuçlarına dayanarak yanıtla. Bilgi sonuçlarda yoksa bunu belirt. Kaynak numaralarını [1], [2] biçiminde kullan." },
          { role: "user", content: `Soru: ${text}\n\nArama sonuçları:\n${results.map((item,index)=>`[${index+1}] ${item.title}\n${item.url}\n${item.snippet}`).join("\n\n")}` },
        ] });
        answer = `${synthesis}\n\nKaynaklar:\n${sourceText}`;
      } else if (route === "browser") {
        const candidate = text.match(/https?:\/\/[^\s]+/i)?.[0];
        if (!candidate) throw new Error("Playwright için http/https adresi mesajda olmalı.");
        if (/\b(tıkla|doldur|yaz|seç|bas|form|gönder)\b/i.test(text)) {
          const plan = JSON.parse(await invoke<string>("plan_browser_steps", { provider, model, prompt: text })) as { steps: BrowserStep[] };
          if (!plan.steps.length) throw new Error("Model güvenli ve açık adımlar çıkaramadı. Görevi daha açık yaz.");
          setPendingBrowserPlan({ url: candidate, steps: plan.steps });
          answer = "Playwright adımlarını hazırladım. Aşağıdaki listeden inceleyip onaylayınca çalıştıracağım.";
        } else {
          const summary = JSON.parse(await invoke<string>("playwright_open", { url: candidate })) as {title:string;url:string;text:string;links:{title:string;url:string}[]};
          answer = `**${summary.title || summary.url}**\n${summary.url}\n\n${summary.text || "Sayfa metni bulunamadı."}\n\nSayfadaki bağlantılar:\n${summary.links.map((link) => `- [${link.title || link.url}](${link.url})`).join("\n")}`;
        }
      } else if (route === "team") {
        answer = await invoke<string>("run_subagent_team", { prompt: text, planner: teamProfiles.planner, specialist: teamProfiles.specialist, reviewer: teamProfiles.reviewer });
      } else {
        answer = await invoke<string>("send_chat", { requestId, provider, model, messages: requestMessages });
      }
      setProjects((current) => current.map((project) => project.id === projectId
        ? { ...project, messages: project.messages.map((message) => message.id === assistantId
          ? { ...message, content: answer }
          : message), updatedAt: Date.now() }
        : project));
    } catch (err) {
      const message = String(err);
      setError(message);
      setProjects((current) => current.map((project) => project.id === projectId
        ? { ...project, messages: [...newHistory, { id: crypto.randomUUID(), role: "assistant", content: `Bağlantı hatası: ${message}`, createdAt: Date.now(), error: true }], updatedAt: Date.now() }
        : project));
    } finally {
      unlisten?.();
      setBusy(false);
      textareaRef.current?.focus();
    }
  };

  const handleComposerKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void sendMessage();
    }
  };

  const createProject = () => {
    const name = newProjectName.trim();
    if (!name) return;
    const project: Project = { id: crypto.randomUUID(), name, messages: [], updatedAt: Date.now() };
    setProjects((current) => [project, ...current]);
    setActiveProjectId(project.id);
    setNewProjectName("");
    setShowNewProject(false);
    setView("chat");
  };

  const removeProject = (id: string) => {
    if (projects.length <= 1) {
      notify("En az bir proje kalmalı.");
      return;
    }
    const remaining = projects.filter((project) => project.id !== id);
    setProjects(remaining);
    if (activeProjectId === id) setActiveProjectId(remaining[0].id);
  };

  const runAgentTask = async (event: FormEvent) => {
    event.preventDefault();
    const prompt = agentPrompt.trim();
    if (!prompt || agentBusy) return;
    await executeAgentTask(prompt);
  };

  const executeAgentTask = async (prompt: string) => {
    if (!prompt.trim() || agentBusy) return;
    const taskId = crypto.randomUUID();
    activeAgentTaskRef.current = taskId;
    setAgentTaskId(taskId);
    setAgentOutput("");
    setAgentError("");
    setAgentApprovals([]);
    setAgentBusy(true);
    setAgentPrompt("");
    try {
      const result = await invoke<{ thread_id: string; answer: string }>("run_interpreter_task", {
        taskId, prompt, threadId: agentThreadId || null, autonomous: autonomousMode,
      });
      setAgentThreadId(result.thread_id);
      if (!agentOutput && result.answer) setAgentOutput(result.answer);
      await refreshWorkspace();
      if (/\b(site|web sitesi|web uygulaması|uygulama|landing page|dashboard|website|web app)\b/i.test(prompt)) {
        try {
          const url = await invoke<string>("start_preview_server", { projectPath: "" });
          setPreviewUrl(url); setLoadedPreviewUrl(url); setPreviewStatus("loading"); setShowPreview(true);
          notify("Web projesi başlatıldı; canlı ön izleme açılıyor.");
        } catch (err) { setAgentError(`Kod görevi tamamlandı; ön izleme başlatılamadı: ${String(err)}`); }
      }
    } catch (err) {
      setAgentError(String(err));
    } finally {
      setAgentApprovals([]);
      setAgentBusy(false);
    }
  };

  const resolveAgentApproval = async (accept: boolean) => {
    const approval = agentApprovals[0];
    if (!approval) return;
    try {
      await invoke("resolve_agent_approval", {
        taskId: approval.taskId, requestId: approval.requestId, accept,
      });
      setAgentApprovals((current) => current.filter((item) => item.requestId !== approval.requestId));
    } catch (err) { setAgentError(String(err)); }
  };

  const saveApiKey = async (event: FormEvent) => {
    event.preventDefault();
    if (!apiKey.trim()) return;
    setKeySaving(true);
    try {
      await invoke("save_freellmapi_key", { apiKey: apiKey.trim() });
      setHasApiKey(true);
      setApiKey("");
      notify("Unified API Key Windows kasasına kaydedildi.");
    } catch (err) {
      setError(String(err));
    } finally {
      setKeySaving(false);
    }
  };

  const deleteApiKey = async () => {
    try {
      await invoke("delete_freellmapi_key");
      setHasApiKey(false);
      notify("FreeLLMAPI anahtarı silindi.");
    } catch (err) { setError(String(err)); }
  };

  const refreshWorkspace = async () => {
    setWorkspaceLoading(true);
    try {
      const items = await invoke<WorkspaceItem[]>("list_workspace_files");
      setWorkspaceItems(items);
      const path = await invoke<string>("get_workspace_path");
      setWorkspacePath(path);
    } catch (err) { setError(String(err)); }
    finally { setWorkspaceLoading(false); }
  };

  const openWorkspaceFile = async (name: string) => {
    try {
      const content = await invoke<string>("read_workspace_file", { relativePath: name });
      setSelectedFile(name);
      setFileContent(content);
    } catch (err) { setError(String(err)); }
  };

  const createWorkspaceFile = async (event: FormEvent) => {
    event.preventDefault();
    if (!newFileName.trim()) return;
    try {
      await invoke("write_workspace_file", { relativePath: newFileName.trim(), content: newFileContent });
      setShowNewFile(false);
      setNewFileName("");
      setNewFileContent("");
      await refreshWorkspace();
      notify("Dosya workspace içine kaydedildi.");
    } catch (err) { setError(String(err)); }
  };

  const saveEditedWorkspaceFile = async () => {
    if (!selectedFile) return;
    try {
      await invoke("write_workspace_file", { relativePath: selectedFile, content: fileContent });
      notify("Dosya kaydedildi.");
      await refreshWorkspace();
    } catch (err) { setError(String(err)); }
  };

  const useSuggestion = (prompt: string) => {
    setDraft(prompt);
    textareaRef.current?.focus();
  };

  const safePreviewUrl = (raw: string) => {
    try {
      const url = new URL(raw);
      return ["http:", "https:"].includes(url.protocol) ? url.toString() : "";
    } catch { return ""; }
  };

  const startWorkspacePreview = async () => {
    setPreviewStarting(true); setError("");
    try {
      const url = await invoke<string>("start_preview_server", { projectPath: "" });
      setPreviewUrl(url); setLoadedPreviewUrl(url); setPreviewStatus("loading"); setShowPreview(true);
      notify("Canlı ön izleme sunucusu başlatıldı.");
    } catch (err) { setError(String(err)); }
    finally { setPreviewStarting(false); }
  };

  const verifyPreviewConnection = async (url: string) => {
    try {
      const parsed = new URL(url);
      if (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") {
        await fetch(url, { mode: "no-cors", cache: "no-store", signal: AbortSignal.timeout(5000) });
      }
      setPreviewStatus("ready");
    } catch {
      setPreviewStatus("failed");
    }
  };

  const pageTitle = NAV_ITEMS.find((item) => item.id === view)?.label ?? (view === "settings" ? "Ayarlar" : "Sohbet");

  return (
    <div className={`terra-app ${sidebarCollapsed ? "sidebar-collapsed" : ""}`}>
      <aside className="sidebar">
        <div className="brand-row">
          <div className="brand-emblem">t</div>
          {!sidebarCollapsed && <div className="brand-copy"><strong>TERRA</strong><span>PERSONAL AI WORKSPACE</span></div>}
          <button className="icon-button sidebar-collapse" title="Menüyü daralt" onClick={() => setSidebarCollapsed((v) => !v)}><Menu size={17} /></button>
        </div>

        {!sidebarCollapsed && <div className="sidebar-kicker">ÇALIŞMA ALANI</div>}
        <nav className="main-nav">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return <button key={item.id} className={`nav-link ${view === item.id ? "active" : ""}`} onClick={() => setView(item.id)} title={sidebarCollapsed ? item.label : undefined}>
              <Icon size={17} strokeWidth={1.8} />{!sidebarCollapsed && <span>{item.label}</span>}{!sidebarCollapsed && view === item.id && <i />}
            </button>;
          })}
        </nav>

        {!sidebarCollapsed && <div className="project-head"><span>PROJELER</span><button className="tiny-icon" title="Yeni proje" onClick={() => setShowNewProject(true)}><Plus size={15} /></button></div>}
        {!sidebarCollapsed && <div className="project-list">
          {projects.map((project) => <button key={project.id} className={`project-link ${activeProjectId === project.id ? "selected" : ""}`} onClick={() => { setActiveProjectId(project.id); setView("chat"); }}>
            <span className="project-bullet" /><span className="project-name">{project.name}</span><span className="project-count">{project.messages.length || ""}</span>
          </button>)}
        </div>}

        <div className="sidebar-spacer" />
        <div className="sidebar-local-card">
          <div className="local-icon"><ShieldCheck size={16} /></div>
          {!sidebarCollapsed && <div><strong>Kontrol sende</strong><span>Önemli işlemler izin gerektirir.</span></div>}
        </div>
        <button className={`nav-link settings-link ${view === "settings" ? "active" : ""}`} onClick={() => setView("settings")} title={sidebarCollapsed ? "Ayarlar" : undefined}><Settings2 size={17} />{!sidebarCollapsed && <span>Ayarlar</span>}</button>
        <div className="profile-row"><div className="profile-avatar">T</div>{!sidebarCollapsed && <div className="profile-copy"><strong>Terra kullanıcısı</strong><span>Yerel masaüstü</span></div>}<span className="profile-state" title="Masaüstü"></span></div>
      </aside>

      <main className="main-area">
        <header className="titlebar" data-tauri-drag-region>
          <div className="titlebar-brand" data-tauri-drag-region><span className="titlebar-mark">t</span><strong data-tauri-drag-region>Terra</strong><i data-tauri-drag-region /> <span data-tauri-drag-region>Personal AI Workspace</span></div>
          <div className="window-controls"><button title="Simge durumuna küçült" aria-label="Simge durumuna küçült" onClick={() => void getCurrentWindow().minimize()}><span className="window-minimize" /></button><button title="Pencereyi büyüt veya geri al" aria-label="Pencereyi büyüt veya geri al" onClick={() => void getCurrentWindow().toggleMaximize()}><span className="window-maximize" /></button><button className="window-close" title="Terra'yı kapat" aria-label="Terra'yı kapat" onClick={() => void getCurrentWindow().close()}><X size={15} /></button></div>
        </header>
        <header className="topbar">
          <div className="breadcrumbs"><span>WORKSPACE</span><ChevronRight size={13} /><strong>{pageTitle.toUpperCase()}</strong></div>
          <div className="topbar-right">
            <div className="runtime-pill"><span className={`runtime-dot ${provider === "ollama" ? "local" : "cloud"}`} />{provider === "ollama" ? "YEREL MODEL" : "BULUT MODELİ"}</div>
            <div className="provider-switch" role="group" aria-label="Model sağlayıcısı">
              <button className={provider === "ollama" ? "active" : ""} onClick={() => setProvider("ollama")}>Ollama</button>
              <button className={provider === "freellmapi" ? "active" : ""} onClick={() => setProvider("freellmapi")}>FreeLLMAPI</button>
            </div>
            <div className="model-select-wrap"><Cpu size={14} /><select value={model} onChange={(event) => setModel(event.target.value)} aria-label="Model seç">
              {models.map((name) => <option key={name} value={name}>{name}</option>)}
            </select><ChevronDown size={13} /></div>
            <button className="icon-button refresh-models" title="Modelleri yenile" onClick={() => void refreshModels()} disabled={modelLoading}>{modelLoading ? <LoaderCircle className="spin" size={16} /> : <RefreshCw size={15} />}</button>
            <button className={`icon-button preview-toggle ${showPreview ? "selected" : ""}`} title="Ön izlemeyi aç/kapat" onClick={() => setShowPreview((v) => !v)}>{showPreview ? <PanelRightClose size={17} /> : <PanelRightOpen size={17} />}</button>
          </div>
        </header>

        {view === "chat" && <div className={`workbench ${showPreview ? "with-preview" : ""}`}>
          <section className="chat-pane">
            <div className="chat-scroll">
              {activeProject.messages.length === 0 ? <div className="welcome-wrap">
                <div className="welcome-banner">
                  <div className="welcome-content"><div className="overline"><span /> PERSONAL AI WORKSPACE</div><h1>Fikirlerini<br /><em>gerçeğe dönüştürelim.</em></h1><p>Araştır, üret, geliştir ve yönet. Bütün çalışma alanın tek bir yerde.</p>
                    <div className="welcome-tags"><span><Sparkles size={13} /> Akıllı çalışma alanı</span><span><ShieldCheck size={13} /> Kontrol sende</span></div>
                  </div>
                  <div className="hero-art"><div className="hero-ring ring-a" /><div className="hero-ring ring-b" /><div className="hero-orb"><Sparkles size={27} /></div><div className="hero-glow" /></div>
                </div>
                <div className="quick-start-head"><span>NEREDEN BAŞLAYALIM?</span><i /></div>
                <div className="quick-grid">
                  <button onClick={() => useSuggestion("Şu konu için kapsamlı bir araştırma planı hazırla; doğrulanması gereken iddiaları, aranacak kaynak türlerini ve adımları belirt: ")}><span className="quick-icon"><Globe2 size={18} /></span><strong>Araştırma planla</strong><small>Kaynakları ve araştırma adımlarını tasarla.</small><ArrowUpRight size={15} className="quick-arrow" /></button>
                  <button onClick={() => useSuggestion("Şu fikir için modern bir web sitesi tasarımı ve teknik planı hazırla: ")}><span className="quick-icon"><Code2 size={18} /></span><strong>Web sitesi tasarla</strong><small>Sayfa yapısı, görsel dil ve teknik plan.</small><ArrowUpRight size={15} className="quick-arrow" /></button>
                  <button onClick={() => useSuggestion("Şu konu için video üretim planı hazırla: ")}><span className="quick-icon"><Film size={18} /></span><strong>Video planla</strong><small>Senaryo, görsel ve üretim akışını tasarla.</small><ArrowUpRight size={15} className="quick-arrow" /></button>
                </div>
                <div className="welcome-note"><Sparkles size={13} /> Bir fikir yaz veya hazır başlangıçlardan birini seç.</div>
              </div> : <div className="message-list">
                {activeProject.messages.map((message) => <article key={message.id} className={`message ${message.role} ${message.error ? "message-error" : ""}`}>
                  {message.role === "assistant" && <div className="assistant-avatar"><Sparkles size={16} /></div>}
                  <div className="message-body"><div className="message-meta"><strong>{message.role === "user" ? "SEN" : "TERRA"}</strong><time>{formatTime(message.createdAt)}</time>{message.error && <span className="error-label">HATA</span>}</div><p>{renderMessageContent(message.content)}</p>{message.role === "assistant" && !message.error && <button className="copy-response" onClick={() => { void navigator.clipboard.writeText(message.content); notify("Yanıt kopyalandı."); }}><Copy size={12} /> Kopyala</button>}</div>
                </article>)}
                {busy && <div className="thinking-row"><div className="assistant-avatar"><Sparkles size={16} /></div><div><span className="thinking-label">TERRA DÜŞÜNÜYOR</span><div className="thinking-dots"><i /><i /><i /></div></div></div>}
                <div ref={messagesEndRef} />
              </div>}
            </div>

              <div className="composer-zone">
                {pendingBrowserPlan && <div className="browser-plan"><div><strong>Playwright eylem planı</strong><span>Onayla düğmesi adımları çalıştırır; sayfa farklı siteye yönlenirse işlem durur.</span></div><ol>{pendingBrowserPlan.steps.map((step, i) => <li key={i}>{step.action === "click_text" ? `“${step.text}” metnine tıkla` : step.action === "fill_label" ? `“${step.label}” alanına “${step.value}” yaz` : step.action === "press" ? `${step.key} tuşuna bas` : `${step.ms} ms bekle`}</li>)}</ol><div className="modal-actions"><button className="secondary-button" onClick={() => setPendingBrowserPlan(null)}>İptal</button><button className="primary-button" disabled={busy} onClick={() => void runPendingBrowserPlan()}><Check size={14} /> Adımları onayla ve çalıştır</button></div></div>}
              {error && <div className="inline-error"><CircleHelp size={14} /><span>{error}</span><button onClick={() => setError("")}><X size={14} /></button></div>}
              <form className="composer" onSubmit={(event) => void sendMessage(event)}>
                <textarea ref={textareaRef} value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={handleComposerKey} placeholder="Terra'ya ne yapmak istediğini anlat..." rows={2} disabled={busy} />
                <div className="composer-bottom"><div className="composer-tools"><label className="route-picker"><Bot size={14} /><span>Görev</span><select value={taskRoute} onChange={(event) => setTaskRoute(event.target.value as TaskRoute)} aria-label="Görev yönlendirmesi"><option value="auto">Otomatik</option><option value="chat">Sohbet</option><option value="team">Uzman ajan ekibi</option><option value="research">Web araştırması</option><option value="browser">Playwright</option><option value="interpreter">Open Interpreter</option><option value="agent_s">Agent S</option></select></label></div><div className="send-side"><span>Enter gönder · Shift+Enter yeni satır</span><button className="send-button" type="submit" disabled={!draft.trim() || busy}>{busy ? <LoaderCircle className="spin" size={17} /> : <Send size={16} />}<span>Gönder</span></button></div></div>
              </form>
              <div className="composer-footnote"><LockKeyhole size={12} /> API anahtarları Windows kimlik kasasında tutulur. Otomasyon izinleri seçili çalışma kipine göre uygulanır.</div>
            </div>
          </section>

          <aside className={`preview-pane ${showPreview ? "preview-open" : "preview-closed"}`} aria-hidden={!showPreview} inert={!showPreview}>
            <div className="preview-head"><div><span className="section-eyebrow">ÇALIŞMA ALANI</span><h2>Canlı ön izleme</h2></div><button className="icon-button" onClick={() => setShowPreview(false)} title="Paneli kapat"><X size={16} /></button></div>
              <div className="preview-toolbar"><div className="browser-dots"><i /><i /><i /></div><input value={previewUrl} onChange={(event) => setPreviewUrl(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { const safe = safePreviewUrl(previewUrl); if (!safe) { setError("Tam adres gir: ör. http://localhost:3000"); return; } setError(""); setPreviewStatus("loading"); setLoadedPreviewUrl(safe); } }} placeholder="http://localhost:3000" aria-label="Ön izleme adresi" /><button onClick={() => { const safe = safePreviewUrl(previewUrl); if (!safe) { setError("Tam adres gir: ör. http://localhost:3000"); return; } setError(""); setPreviewStatus("loading"); setLoadedPreviewUrl(safe); }} title="Adresi aç"><ArrowRight size={14} /></button></div>
            <div className={`preview-frame ${previewMode}`}>
              {loadedPreviewUrl ? <iframe key={loadedPreviewUrl} title="Terra canlı ön izleme" src={loadedPreviewUrl} sandbox="allow-scripts allow-forms allow-modals allow-same-origin" referrerPolicy="no-referrer" onLoad={() => void verifyPreviewConnection(loadedPreviewUrl)} /> : <div className="preview-placeholder"><div className="preview-icon"><Monitor size={26} /></div><strong>Çalışmanı burada gör</strong><p>Önce projenin geliştirme sunucusunu başlat, sonra adresini buraya yaz. Örnek: <code>http://localhost:3000</code></p><span>{previewStatus === "loading" ? "AÇILIYOR" : "SUNUCU ADRESİ BEKLENİYOR"}</span></div>}
            </div>
            {loadedPreviewUrl && <div className={`preview-connection ${previewStatus}`}><span />{previewStatus === "ready" ? `Ön izleme yüklendi · ${new URL(loadedPreviewUrl).host}` : previewStatus === "failed" ? "Yerel sunucuya bağlanılamadı. Workspace projesini başlat veya sunucu adresini kontrol et." : "Adres yükleniyor… Sunucunun çalıştığından emin ol."}</div>}
            <button className="preview-start-button" onClick={() => void startWorkspacePreview()} disabled={previewStarting}>{previewStarting ? <LoaderCircle className="spin" size={14} /> : <Zap size={14} />}{previewStarting ? "Sunucu açılıyor…" : "Workspace projesini başlat"}</button>
            <div className="preview-mode-row"><button className={previewMode === "desktop" ? "active" : ""} onClick={() => setPreviewMode("desktop")}><Monitor size={14} /> Masaüstü</button><button className={previewMode === "mobile" ? "active" : ""} onClick={() => setPreviewMode("mobile")}><Square size={13} /> Mobil görünüm</button></div>
            <div className="agent-status-card"><div className="status-card-top"><div><span className="section-eyebrow">ÇALIŞMA MOTORU</span><strong>Agent durumu</strong></div><span className="status-badge pending"><i /> Model bekleniyor</span></div><div className="status-line"><Activity size={14} /><span>Open Interpreter workspace görevleri, Agent S masaüstü görevleri için hazır.</span></div><div className="status-line"><Clock3 size={14} /><span>Görev başlatmak için Agent merkezini kullan.</span></div></div>
            <div className="privacy-card"><ShieldCheck size={17} /><div><strong>Güvenli çalışma</strong><span>Workspace dışındaki dosyalara bu sürüm erişmez.</span></div></div>
          </aside>
        </div>}

        {view === "projects" && <section className="page-panel view-enter"><div className="page-heading"><div><span className="section-eyebrow">ÇALIŞMA ALANLARI</span><h1>Projelerin</h1><p>Konuşmalarını ve çalışmalarını ayrı projelerde düzenle.</p></div><button className="primary-button" onClick={() => setShowNewProject(true)}><Plus size={16} /> Yeni proje</button></div><div className="project-cards">{projects.map((project) => <article className={`project-card ${activeProjectId === project.id ? "current" : ""}`} key={project.id}><div className="project-card-icon"><Folder size={20} /></div><div className="project-card-info"><strong>{project.name}</strong><span>{project.messages.length} mesaj · Son etkinlik {formatTime(project.updatedAt)}</span></div><button className="text-button" onClick={() => { setActiveProjectId(project.id); setView("chat"); }}>Aç <ArrowRight size={14} /></button><button className="icon-button subtle-danger" title="Projeyi sil" onClick={() => removeProject(project.id)}><Trash2 size={15} /></button></article>)}</div></section>}

        {view === "agents" && <section className="page-panel agent-page view-enter">
          <div className="page-heading"><div><span className="section-eyebrow">OTOMASYON</span><h1>Agent merkezi</h1><p>Open Interpreter ile workspace içinde görev yürüt.</p></div><span className={`status-badge ${agentBusy ? "pending" : ""}`}><i />{agentBusy ? "Görev çalışıyor" : agentThreadId ? "Önceki oturum hazır" : "Görev başlatmaya hazır"}</span></div>
          <div className={`autonomy-switch ${autonomousMode ? "enabled" : ""}`}><div><strong>{autonomousMode ? "Tam otonom" : "Manuel onay"}</strong><span>{autonomousMode ? "Workspace içinde dosya ve komut adımları otomatik onaylanır." : "Dosya ve komut adımları için ayrı onay istenir."}</span></div><button role="switch" aria-checked={autonomousMode} onClick={() => setAutonomousMode((value) => !value)}><i /></button></div>
          <div className="agent-work-card">
            <div className="agent-card-heading"><div className="feature-icon"><Bot size={21} /></div><div><strong>Open Interpreter</strong><span>App-server · Kalıcı görev geçmişi</span></div></div>
            <form className="agent-task-form" onSubmit={(event) => void runAgentTask(event)}>
              <label htmlFor="agent-prompt">Görev</label>
              <textarea id="agent-prompt" value={agentPrompt} onChange={(event) => setAgentPrompt(event.target.value)} placeholder="Örn. Workspace içindeki notları özetle ve summary.md dosyası oluştur." rows={3} disabled={agentBusy} />
              <div className="agent-form-footer"><span>Enter ile gönder · Shift+Enter yeni satır</span><button className="primary-button" type="submit" disabled={!agentPrompt.trim() || agentBusy}>{agentBusy ? <LoaderCircle className="spin" size={15} /> : <Send size={15} />}{agentBusy ? "Çalışıyor" : "Görevi başlat"}</button></div>
            </form>
            <div className="notice-box agent-safety"><ShieldCheck size={17} /><p>Görevler yalnızca <code>{workspacePath || "%USERPROFILE%\\Terra\\workspace"}</code> içinde çalışır. Ağ erişimi kapalıdır. Otonom kip, bu sınır içinde istekleri otomatik onaylar; manuel kip tek tek sorar.</p></div>
            {agentApprovals[0] && <div className="agent-approval"><span className="section-eyebrow">ONAY GEREKLİ{agentApprovals.length > 1 ? ` · ${agentApprovals.length} İSTEK` : ""}</span><strong>{agentApprovals[0].kind === "file" ? "Dosya değişikliği" : "Komut çalıştırma"} izni</strong>{agentApprovals[0].reason && <p>{agentApprovals[0].reason}</p>}{Boolean(agentApprovals[0].command) && <pre>{typeof agentApprovals[0].command === "string" ? agentApprovals[0].command : JSON.stringify(agentApprovals[0].command, null, 2)}</pre>}{agentApprovals[0].cwd && <code>{agentApprovals[0].cwd}</code>}<div className="modal-actions"><button className="secondary-button" onClick={() => void resolveAgentApproval(false)}>Reddet</button><button className="primary-button" onClick={() => void resolveAgentApproval(true)}><Check size={14} /> Bu isteğe izin ver</button></div></div>}
            {agentError && <div className="inline-error"><CircleHelp size={14} /><span>{agentError}</span><button onClick={() => setAgentError("")}><X size={14} /></button></div>}
            {(agentBusy || agentOutput) && <div className="agent-output"><div><strong>Görev çıktısı</strong>{agentBusy && <span>Canlı akış</span>}</div><pre>{agentOutput || "Agent hazırlanıyor…"}</pre></div>}
          </div>
          <div className="computer-use-card">
            <div className="agent-s-autonomy">
              <div className="agent-s-autonomy-head"><div className="feature-icon"><Bot size={20} /></div><div><span className="section-eyebrow">AGENT S3 · GÖRÜNTÜDEN EYLEME</span><h2>Agent S görevi</h2><p>{autonomousMode ? "Terra ekranı yorumlar ve izinli adımları görev başına en fazla 12 işlemle otomatik yürütür." : "Terra ekranı yorumlar; önerilen her masaüstü eylemi için senden onay ister."}</p></div><span className={`status-badge ${agentSTaskId ? "pending" : ""}`}><i />{agentSTaskId ? agentSBusy ? "Düşünüyor" : "Görev açık" : "Hazır"}</span></div>
              <form className="agent-task-form" onSubmit={(event) => void startAgentS(event)}>
                <label htmlFor="agent-s-prompt">Bilgisayarda yapılacak görev</label>
                <textarea id="agent-s-prompt" value={agentSPrompt} onChange={(event) => setAgentSPrompt(event.target.value)} placeholder="Örn. Tarayıcıda yeni sekme aç ve example.com adresini görüntüle." rows={3} maxLength={8000} disabled={Boolean(agentSTaskId) || agentSBusy} />
                <div className="agent-s-model-row"><span>Görüntü modeli: <strong>{model}</strong> · {provider === "ollama" ? "Ollama" : "FreeLLMAPI"}</span><label htmlFor="agent-s-ground-model">Grounding modeli</label><input id="agent-s-ground-model" value={agentSGroundModel} onChange={(event) => setAgentSGroundModel(event.target.value)} placeholder={model} disabled={Boolean(agentSTaskId) || agentSBusy} /></div>
                <div className="agent-form-footer"><span>{autonomousMode ? "Otonom kip · en fazla 12 masaüstü adımı" : "Her önerilen adım ayrı ayrı onaylanır."}</span>{agentSTaskId ? <button className="secondary-button" type="button" onClick={() => void stopAgentS()}><X size={14} /> Görevi durdur</button> : <button className="primary-button" type="submit" disabled={!agentSPrompt.trim() || agentSBusy}>{agentSBusy ? <LoaderCircle className="spin" size={15} /> : <Send size={15} />}{agentSBusy ? "Başlatılıyor" : "Agent S görevini başlat"}</button>}</div>
              </form>
              <div className="notice-box agent-safety"><ShieldCheck size={17} /><p>Agent S3 ekran görüntüsünü seçili sağlayıcıya gönderir. Manuel kipte her eylem onay bekler; tam otonom kip izinli fare/klavye eylemlerini görev başına en fazla 12 adım otomatik yürütür. Modelin görsel destekli olması gerekir.</p></div>
              {agentSError && <div className="inline-error"><CircleHelp size={14} /><span>{agentSError}</span><button onClick={() => setAgentSError("")}><X size={14} /></button></div>}
              {agentSResult && <div className={`agent-suggestion ${agentSResult.status === "action" ? "needs-approval" : ""}`}><span className="section-eyebrow">{agentSResult.status === "action" ? "ONAYIN GEREKİYOR" : `AGENT S · ${agentSResult.status.toUpperCase()}`}</span><strong>{agentSResult.status === "action" ? "Önerilen bilgisayar eylemi" : agentSResult.message || "Agent S yanıtı"}</strong>{agentSResult.descriptions?.map((description, index) => <code key={`${index}-${description}`}>{description}</code>)}{agentSResult.status === "unsupported" && <p>{agentSResult.message} Bu adım için modelden başka eylem istemen veya görevi durdurman gerekebilir.</p>}{agentSResult.status === "rejected" && <button className="secondary-button" disabled={agentSBusy} onClick={() => void nextAgentSStep()}>Yeni öneri iste</button>}{agentSResult.status === "action" && <div className="modal-actions"><button className="secondary-button" disabled={agentSBusy} onClick={() => void rejectAgentSStep()}>Reddet</button><button className="primary-button" disabled={agentSBusy} onClick={() => void approveAgentSStep()}><Check size={14} /> Bu eyleme izin ver</button></div>}</div>}
            </div>
            <div className="computer-use-head"><div><span className="section-eyebrow">AGENT S · COMPUTER USE</span><h2>Ekran ve manuel kontrol</h2><p>Ekran görüntüsünü al; görüntü üzerinde bir noktaya tıklayıp koordinatı seç. Her fare veya klavye eylemi yalnızca ilgili düğmeye bastığında gönderilir.</p></div><button className="secondary-button" onClick={() => void captureDesktop()} disabled={screenBusy}><Monitor size={14} />{screenBusy ? "İşleniyor" : screenCapture ? "Ekranı yenile" : "Ekranı yakala"}</button></div>
            {screenError && <div className="inline-error"><CircleHelp size={14} /><span>{screenError}</span><button onClick={() => setScreenError("")}><X size={14} /></button></div>}
            {screenCapture ? <div className="screen-control-layout"><div className="screen-image-wrap"><img src={screenCapture.data_url} alt="Yakalanan masaüstü ekranı" onClick={(event) => { const rect = event.currentTarget.getBoundingClientRect(); setScreenPoint({ x: Math.min(screenCapture.width - 1, Math.floor((event.clientX - rect.left) / rect.width * screenCapture.width)), y: Math.min(screenCapture.height - 1, Math.floor((event.clientY - rect.top) / rect.height * screenCapture.height)) }); }} /><span>Görüntü: {screenCapture.width} × {screenCapture.height} · Nokta seçmek için görüntüye tıkla</span></div><div className="screen-actions"><strong>{screenPoint ? `Seçili nokta: ${screenPoint.x}, ${screenPoint.y}` : "Önce ekranda bir nokta seç"}</strong><button className="secondary-button" disabled={!screenPoint || screenBusy} onClick={() => screenPoint && void doScreenAction("click_screen", screenPoint)}>Sol tık gönder</button><label htmlFor="screen-text">Yazılacak metin (en fazla 1.000 karakter)</label><textarea id="screen-text" value={screenText} onChange={(event) => setScreenText(event.target.value)} rows={3} maxLength={1000} placeholder="Önce bilgisayardaki hedef alanı seç..." /><button className="secondary-button" disabled={!screenText || screenBusy} onClick={() => void doScreenAction("type_screen_text", { text: screenText })}>Metni yaz</button><label htmlFor="screen-key">Tuş</label><div className="screen-key-row"><select id="screen-key" value={screenKey} onChange={(event) => setScreenKey(event.target.value)}>{["Enter", "Escape", "Tab", "Backspace", "Delete", "Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].map((key) => <option key={key}>{key}</option>)}</select><button className="secondary-button" disabled={screenBusy} onClick={() => void doScreenAction("press_screen_key", { key: screenKey })}>Tuşa bas</button></div></div></div> : <div className="screen-empty"><Monitor size={22} /><span>Ekran görüntüsü henüz alınmadı.</span></div>}
          <div className="notice-box agent-safety"><ShieldCheck size={17} /><p>Ekran görüntüsü seçili modele gönderilir. Otonom kipte Agent S’in yalnızca izin verilen fare/klavye işlemleri yürütülür; görev başına 12 adımda otomatik durur.</p></div>
          </div>
          <div className="feature-grid agent-roadmap"><article className="feature-card"><div className="feature-icon"><Monitor size={21} /></div><h3>Agent S · Computer Use</h3><p>Agent S3 ekranı yorumlayıp izinli fare ve klavye adımları önerebilir. Manuel kipte her eylem onaylanır; otonom kipte sınırlı adımlar otomatik yürür.</p><span className="feature-state">AGENT S3 · MODEL BAĞLANTISI GEREKLİ</span></article><article className="feature-card"><div className="feature-icon"><ShieldCheck size={21} /></div><h3>İzin yöneticisi</h3><p>Manuel ve otonom kipler, workspace sınırı ve izinli bilgisayar eylemleri etkin.</p><span className="feature-state">ÇALIŞMA KİPİNE GÖRE İZİN</span></article></div>
        </section>}

        {view === "workspace" && <section className="page-panel workspace-page view-enter"><div className="page-heading"><div><span className="section-eyebrow">YEREL DOSYALAR</span><h1>Workspace</h1><p>Terra'nın erişebildiği güvenli çalışma klasörü.</p></div><div className="page-actions"><button className="secondary-button" onClick={() => setShowNewFile(true)}><FilePlus2 size={14} /> Yeni dosya</button><button className="primary-button" onClick={() => void refreshWorkspace()} disabled={workspaceLoading}>{workspaceLoading ? <LoaderCircle className="spin" size={15} /> : <RefreshCw size={15} />} Yenile</button></div></div><div className="path-banner"><Folder size={16} /><code>{workspacePath || "%USERPROFILE%\\Terra\\workspace"}</code></div><div className="file-browser"><div className="file-browser-head"><span>AD</span><span>TÜR</span><span>BOYUT</span></div>{workspaceItems.length === 0 ? <div className="empty-files"><HardDrive size={26} /><strong>Henüz dosya yok</strong><span>Workspace boş. Dosyaları bu klasöre eklediğinde burada görünür.</span></div> : workspaceItems.map((item) => <button className="file-row" key={item.name} onClick={() => item.is_dir ? notify("Alt klasör listeleme sonraki sürümde eklenecek.") : void openWorkspaceFile(item.name)}><span className="file-name">{item.is_dir ? <Folder size={16} /> : <File size={16} />}{item.name}</span><span>{item.is_dir ? "Klasör" : "Dosya"}</span><span>{item.is_dir ? "—" : formatBytes(item.size)}</span></button>)}</div>{selectedFile && <div className="file-content-card"><div><strong>{selectedFile}</strong><div className="file-content-actions"><button className="secondary-button" onClick={() => void saveEditedWorkspaceFile()}><Check size={13} /> Kaydet</button><button className="icon-button" onClick={() => setSelectedFile("")}><X size={15} /></button></div></div><textarea className="file-editor" value={fileContent} onChange={(event) => setFileContent(event.target.value)} spellCheck={false} /></div>}</section>}

        {view === "plugins" && <section className="page-panel view-enter"><div className="page-heading"><div><span className="section-eyebrow">GENİŞLETİLEBİLİRLİK</span><h1>Eklentiler</h1><p>Claude ve ChatGPT ekosistemlerindeki skills, agents ve tools biçimleri incelendi.</p></div></div><div className="feature-grid"><article className="feature-card"><div className="feature-icon"><Globe2 size={21} /></div><h3>Web araştırması</h3><p>DuckDuckGo araması ve kaynak gösteren yanıtlar bağlı.</p><span className="feature-state">ÇALIŞIR DURUMDA</span></article><article className="feature-card"><div className="feature-icon"><Code2 size={21} /></div><h3>Playwright</h3><p>Sayfa okuma ve kullanıcı onaylı, sınırlandırılmış adım planı.</p><span className="feature-state">KULLANILABİLİR · EDGE GEREKLİ</span></article><article className="feature-card"><div className="feature-icon"><Film size={21} /></div><h3>Agent Skills biçimi</h3><p>Claude skill'lerinin yönerge kısmı taşınabilir; plugin, hook ve tool izinleri bire bir uymaz.</p><span className="feature-state">ARAŞTIRMA TAMAMLANDI</span></article></div><div className="notice-box"><ShieldCheck size={17} /><p>GitHub depoları otomatik kurulmaz ve içlerindeki kod çalıştırılmaz. Uyumluluk, lisans ve güven sınırlarının özeti: docs/CLAUDE_SKILLS_PLUGIN_RESEARCH_TR.md</p></div></section>}

        {view === "settings" && <section className="page-panel settings-page view-enter"><div className="page-heading"><div><span className="section-eyebrow">UYGULAMA</span><h1>Ayarlar</h1><p>Model sağlayıcını ve kişisel bağlantılarını yönet.</p></div></div><div className="settings-layout"><div className="settings-card"><div className="settings-card-head"><div className="settings-icon"><KeyRound size={18} /></div><div><strong>FreeLLMAPI</strong><span>Unified API Key · Windows Credential Manager</span></div><span className={`key-state ${hasApiKey ? "good" : "missing"}`}>{hasApiKey ? "KAYITLI" : "ANAHTAR YOK"}</span></div><form onSubmit={(event) => void saveApiKey(event)} className="key-form"><label htmlFor="api-key">Unified API Key</label><div className="key-input-row"><input id="api-key" type="password" autoComplete="new-password" placeholder="API anahtarını buraya yapıştır..." value={apiKey} onChange={(event) => setApiKey(event.target.value)} /><button className="primary-button" type="submit" disabled={!apiKey.trim() || keySaving}>{keySaving ? <LoaderCircle className="spin" size={14} /> : <Check size={15} />} Kaydet</button></div><small>Anahtar uygulama dosyalarına yazılmaz; Windows kimlik bilgileri deposunda tutulur.</small></form>{hasApiKey && <button className="danger-text-button" onClick={() => void deleteApiKey()}><Trash2 size={14} /> Kayıtlı anahtarı sil</button>}</div><div className="settings-card"><div className="settings-card-head"><div className="settings-icon"><Cpu size={18} /></div><div><strong>Ollama yerel bağlantısı</strong><span>OpenAI uyumlu yerel API</span></div><span className="key-state good">11434</span></div><p className="settings-description">Base URL: <code>http://127.0.0.1:11434/v1</code></p><button className="secondary-button" onClick={() => { setProvider("ollama"); void refreshModels("ollama"); }}><RefreshCw size={14} /> Modelleri kontrol et</button></div><div className="settings-card"><div className="settings-card-head"><div className="settings-icon"><CloudIcon /></div><div><strong>FreeLLMAPI Desktop</strong><span>Yerel yönlendirici</span></div><span className="key-state">31415</span></div><p className="settings-description">Base URL: <code>http://127.0.0.1:31415/v1</code></p><button className="secondary-button" onClick={() => { setProvider("freellmapi"); void refreshModels("freellmapi"); }}><RefreshCw size={14} /> Modelleri kontrol et</button></div>
          <div className="settings-card team-model-card"><div className="settings-card-head"><div className="settings-icon"><Bot size={18} /></div><div><strong>Uzman ajan model rotaları</strong><span>Her rol farklı sağlayıcı/model kullanabilir.</span></div></div><div className="team-model-grid">{([['planner','Planlayıcı'],['specialist','Uzman'],['reviewer','İnceleyici']] as const).map(([role,label]) => <div className="team-model-row" key={role}><strong>{label}</strong><select value={teamProfiles[role].provider} onChange={(event) => updateTeamProfile(role,'provider',event.target.value)}><option value="ollama">Ollama</option><option value="freellmapi">FreeLLMAPI</option></select><input aria-label={`${label} model adı`} value={teamProfiles[role].model} onChange={(event) => updateTeamProfile(role,'model',event.target.value)} placeholder="model-id" /></div>)}</div><small>Model kimlikleri sağlayıcıda kullanılabilir olmalı. Roller Terra verilerine otomatik kaydedilir.</small></div></div></section>}

        <footer className="statusbar"><div><span className="status-light" /> TERRA V1.0 <span className="status-divider">·</span> {booted ? "Veriler kaydedildi" : "Başlatılıyor..."}</div><div><span>ÖZEL ÇALIŞMA ALANI</span><span className="status-divider">·</span><span>Windows Desktop</span></div></footer>
      </main>

      {showNewProject && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowNewProject(false); }}><form className="modal-card" onSubmit={(event) => { event.preventDefault(); createProject(); }}><div className="modal-head"><div><span className="section-eyebrow">YENİ ÇALIŞMA</span><h2>Proje oluştur</h2></div><button type="button" className="icon-button" onClick={() => setShowNewProject(false)}><X size={17} /></button></div><label htmlFor="project-name">Proje adı</label><input id="project-name" autoFocus value={newProjectName} onChange={(event) => setNewProjectName(event.target.value)} placeholder="Örn. YouTube video projesi" /><div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setShowNewProject(false)}>Vazgeç</button><button type="submit" className="primary-button" disabled={!newProjectName.trim()}><Plus size={15} /> Oluştur</button></div></form></div>}

      {showNewFile && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowNewFile(false); }}><form className="modal-card file-modal" onSubmit={(event) => void createWorkspaceFile(event)}><div className="modal-head"><div><span className="section-eyebrow">WORKSPACE</span><h2>Yeni metin dosyası</h2></div><button type="button" className="icon-button" onClick={() => setShowNewFile(false)}><X size={17} /></button></div><label htmlFor="file-name">Göreli dosya yolu</label><input id="file-name" autoFocus value={newFileName} onChange={(event) => setNewFileName(event.target.value)} placeholder="notlar/ilk-not.txt" /><label htmlFor="file-content">İçerik</label><textarea id="file-content" value={newFileContent} onChange={(event) => setNewFileContent(event.target.value)} placeholder="Dosya içeriği..." rows={6} /><div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setShowNewFile(false)}>Vazgeç</button><button type="submit" className="primary-button" disabled={!newFileName.trim()}><FilePlus2 size={15} /> Oluştur</button></div></form></div>}

      {toast && <div className="toast"><CheckCircle2 size={16} />{toast}</div>}
      {!booted && <div className="boot-overlay"><div className="boot-mark">t</div><span>Terra hazırlanıyor...</span></div>}
    </div>
  );
}

function CloudIcon() {
  return <Globe2 size={18} />;
}

export default App;

