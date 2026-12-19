# Terra V1 kapsam / durum tablosu

## Bu pakette çalışan
- Windows masaüstü kabuğu: Tauri 2.
- Yeni React/TypeScript arayüzü.
- Ollama Chat Completions istekleri.
- FreeLLMAPI Desktop Chat Completions istekleri.
- API model listesi çekme.
- FreeLLMAPI Unified API Key'i Windows Credential Manager'da saklama.
- Sohbet ve proje geçmişini uygulama verisine kaydetme.
- Workspace dizini oluşturma, dosya listeleme, metin dosyası okuma/yazma komutları.
- Sohbet yanındaki izole iframe ön izleme alanı.
- Ön izleme panelinin genişlik/kayma/opaklık animasyonuyla açılıp kapanması.
- Ollama ve FreeLLMAPI SSE yanıtlarının sohbet ekranında anlık gösterilmesi.
- Open Interpreter 0.0.71 app-server üzerinden Agent Merkezi'nde görev başlatma ve anlık yanıt akışı.
- Agent thread kimliğinin Terra verisiyle saklanması ve sonraki görevlerde sürdürülmesi.
- Agent komut/dosya onay isteklerinin arayüzde sıraya alınması; otomatik izin verilmemesi.
- Agent sandbox'ının Terra workspace klasörüyle sınırlandırılması ve ağ erişiminin kapatılması.
- Agent S3 `gui-agents` resmi Windows paketi için Python 3.12 izole ortamı ve bağımlılıkları.
- Agent S3'ün ekranı yorumlayıp tek bilgisayar eylemi önermesi; eylemlerin dar bir izinli fare/klavye listesine çevrilmesi ve her adımın kullanıcı onayından sonra uygulanması.
- Windows masaüstünün Terra içinde yakalanması; görüntüde nokta seçerek açık kullanıcı eylemiyle sol tık, metin yazma ve izinli tuşları gönderme.

## Bu turda eklenen ilk sürümler
- Sohbet görev seçicisi ve kalıp tabanlı otomatik yönlendirme: sohbet, Open Interpreter, Agent S, web araştırması ve Playwright sayfa incelemesi.
- Web araması komutu DuckDuckGo HTML sonuçlarından başlık, bağlantı ve snippet döndürür; sohbet sentezine doğrudan kaynak bağlantıları eklenir.
- Playwright Core worker, Edge kanalını ayrı ve başsız browser context içinde açarak sayfa başlığı/metni/bağlantılarını okur. Yalnızca http/https gezinmeye izin verir.
- Playwright çalıştırma gereksinimi: Node.js 20.19+ ve Microsoft Edge kurulu olmalı. Bu çalışma ortamında Edge bulunmadığı için tarayıcı açma testi tamamlanamadı.
- Agent yönlendirmesi görev metnini Agent Merkezi'ne taşır; başlatma ve her araç eylemi kullanıcının kontrolündedir.
- Türkiye/AB otomasyon ve veri koruma ön araştırması: `AUTOMATION_RULES_TR.md`.

## Henüz tamamlanmayan sonraki işler
- Gerçek model tabanlı orkestratör, uzman alt-agent'lara görev devri ve sağlayıcı/model bazlı gelişmiş model yönlendirme.
- Playwright'ta çok adımlı eylem planı, izinli site sınırları ve eylem başına onay.
- Agent S3 entegrasyonu bağlandı; bu geliştirme adımında uçtan uca canlı deneme yapılmadı.
- Agent S canlı denemesi: localhost model servisleri (Ollama 11434 / FreeLLMAPI 31415) kapalıydı; gerçek ekran görev testi bu yüzden yapılamadı.
- Plugin manifesti, imza kontrolü, izin sandbox'ı ve mağaza. Önceki karara göre bu başlık araştırma ve ortak tasarım aşamasında.
- Video/görsel/ses üretim adaptörleri, FFmpeg pipeline.
- Android ve iOS uygulaması.

Bu özellikler için menü/ekran prototipleri yer alabilir; fakat canlı bağlantı kurulana ve test edilene kadar özellik tamamlandı sayılmaz.

> Open Interpreter görevi bu geliştirme oturumunda canlı çalıştırılmadı. Agent S3 Python 3.12 sanal ortamında kuruldu (`%USERPROFILE%\Terra\agent-s\.venv`); bu turda Agent S canlı ekran denemesi yapılmadı. Agent S için görsel model ve grounding model gerekir. Önerilen bilgisayar eylemleri onay olmadan yürütülmez. Yerel model endpoint'lerinin açık olup olmadığı son doğrulama sırasında tekrar kontrol edilecek.
