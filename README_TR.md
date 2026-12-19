# Terra V1 — Windows Desktop

Terra V1, Tauri 2 + Rust + React + TypeScript ile hazırlanmış masaüstü AI çalışma alanı başlangıç sürümüdür.

## Bu pakette gerçekten çalışan parçalar

- Windows masaüstü uygulama iskeleti (Tauri 2)
- Kahve/toprak/krem tonlarında yeni React arayüzü
- Yerel Ollama OpenAI uyumlu Chat Completions bağlantısı (`127.0.0.1:11434/v1`)
- FreeLLMAPI Desktop Chat Completions bağlantısı (`127.0.0.1:31415/v1`)
- Ollama ve FreeLLMAPI model listesini API'den yenileme
- FreeLLMAPI Unified API Key'i Windows Credential Manager'da saklama
- Proje ve sohbet geçmişini Tauri AppData altındaki JSON dosyasına kaydetme
- Terra workspace klasöründe dosya listeleme, 2 MB'a kadar metin dosyası okuma ve dosya yazma Rust komutları
- Sohbet yanında izole canlı ön izleme iframe alanı
- Ollama ve FreeLLMAPI yanıtlarını SSE üzerinden sohbet ekranına aktarma
- Open Interpreter 0.0.71 app-server ile Agent Merkezi'nde görev başlatma ve canlı yanıt akışı
- Agent görev geçmişini kalıcı thread ile sürdürme ve komut/dosya onaylarını arayüzde yanıtlama
- Agent işlemlerini Terra workspace sandbox'ı içinde ve ağ erişimi kapalı çalıştırma
- Windows masaüstünün Terra içinden yakalanması ve kullanıcı düğmesine bağlı manuel tık/metin/izinli tuş eylemleri
- Agent S3'ün ekranı yorumlayıp eylem önermesi ve her fare/klavye adımını kullanıcı onayından sonra yürütme
- Karmaşık görevler için planlayıcı → uzman → bağımsız inceleyici şeklinde üç gerçek model çağrısından oluşan alt-agent takımı
- Ayarlarda planlayıcı, uzman ve inceleyici için birbirinden bağımsız Ollama / FreeLLMAPI model rotaları
- DuckDuckGo HTML araması ve kaynak bağlantıları eklenmiş araştırma yanıtı
- Playwright ile açık http/https sayfalarını okuma; yazma/tıklama türü planı kullanıcıya gösterip onaydan sonra en fazla 8 sınırlı adım çalıştırma
- Claude / ChatGPT Agent Skills ve plugin uyumluluk araştırması (`docs/CLAUDE_SKILLS_PLUGIN_RESEARCH_TR.md`)
- `.vs`, `src-tauri`, `target` ve `node_modules` klasörlerini Vite izleyicisinden hariç tutma

> Open Interpreter için canlı görev çalıştırılmadı. Agent kullanımı için Open Interpreter kurulu ve oturumunun yapılandırılmış olması gerekir. Agent S3 kodu Terra'nın izinli eylem listesine çevrilir; üretilen Python kodu doğrudan çalıştırılmaz. Agent S3 canlı ekran/model ile uçtan uca henüz denenmedi.

## Hâlâ geliştirme/test bekleyen parçalar

Bunları hazır/çalışıyor gibi göstermiyoruz; sonraki geliştirme aşamalarında ayrı ayrı entegre ve test edilmeleri gerekiyor:

- Agent S3'ün gerçek model ve ekranla uçtan uca canlı denemesi
- Eklenti/skill içe aktarma ve çalıştırma sistemi (bu aşamada yalnızca uyumluluk araştırması yapıldı)
- Video/görsel/ses üretim sağlayıcıları ve FFmpeg iş akışı
- İmzalı plugin yükleme sistemi ve üçüncü taraf eklenti sandbox'ı
- Gelişmiş geri alma / dosya sürümleme ve değişiklik diff'leri
- Görev türleri arasında daha gelişmiş ve ölçümlenebilir model yönlendirme
- Android/iOS (masaüstü önceliği nedeniyle bu pakette yok)

## Gereksinimler

- Windows 10/11
- Node.js 20.19+ (kullanıcının Node 26 sürümü uygundur)
- npm
- Rust + Cargo
- Visual Studio 2022 C++ Build Tools
- WebView2 Runtime
- Ollama ve/veya FreeLLMAPI Desktop (isteğe bağlı, sohbet için)
- Agent görevleri için Open Interpreter 0.0.71 ve yapılandırılmış oturum
- Agent S3 için Python 3.12 ve Tesseract OCR
- Playwright tarayıcı eylemleri için Microsoft Edge ve Node.js

## Kurulum

PowerShell'i bu klasörde aç:

```powershell
npm install
npm run tauri dev
```

Windows kurulum paketi oluşturmak için:

```powershell
npm run tauri build
```

Çıktılar `src-tauri/target/release/bundle/` altında oluşur.

## Model ayarları

- Ollama Base URL: `http://127.0.0.1:11434/v1`
- FreeLLMAPI Desktop Base URL: `http://127.0.0.1:31415/v1`
- FreeLLMAPI anahtarı: Terra > Ayarlar > FreeLLMAPI alanından Unified API Key olarak girilir.
- API anahtarı frontend localStorage'a yazılmaz; Windows Credential Manager'da saklanır.
- Alt-agent takımının üç rol modeli Ayarlar > Uzman ajan model rotaları alanında ayrı ayrı seçilir.

## Güvenli workspace

Dosya araçları yalnızca `%USERPROFILE%\Terra\workspace` altındaki göreli yollarla sınırlandırılmıştır. Agent görevleri de app-server sandbox'ında aynı klasörle sınırlandırılır; ağ erişimi kapalıdır. App-server'ın istediği komut ve dosya onayları Terra arayüzünde gösterilir.

## Agent S3 kurulumu

Terra proje klasöründe PowerShell açıp `scripts/setup-agent-s.ps1` dosyasını çalıştır. Betik Agent S3'ü resmi Simular deposundan `%USERPROFILE%\Terra\agent-s\.venv` altındaki Python 3.12 sanal ortamına yükler ve Tesseract OCR'ı kontrol eder. Agent Merkezi'nde seçili sağlayıcıdaki görsel destekli modeli kullan; grounding modeli alanına grounding için kullanacağın modeli gir. Ekran/model çağrıları seçili sağlayıcıya gönderilir. Her bilgisayar eylemi Terra'da ayrı gösterilir ve yalnızca onaylandığında uygulanır. Kod çalıştırma, shell, dosya erişimi ve ağ eylemleri Agent S köprüsünde kapalıdır.

## Veri konumu

Proje ve sohbet verileri Tauri `app_data_dir` altındaki `terra-state.json` dosyasında saklanır. Workspace ayrı olarak `%USERPROFILE%\Terra\workspace` konumundadır.

## Not

Bu ZIP, kaynak kod ve geliştirme paketi içerir; bu ortamda Windows üzerinde gerçek Tauri derlemesi veya GPU/Ollama testi yapılamadı. İlk çalıştırmada `npm install` ve Rust bağımlılıklarının indirilmesi gerekir.
