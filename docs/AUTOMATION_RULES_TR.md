# Terra otomasyon gereklilikleri araştırması

Araştırma tarihi: 18 Aralık 2026. Bu belge ürün tasarımı için ön araştırmadır; hukuki görüş değildir. Türkiye'de bireysel kullanım ile Türkiye/AB'de dağıtım ayrı ayrı değerlendirilmelidir. Uygulama sahibi, veri sorumlusu/işleyen rolü, kullanıcı kitlesi ve kullanım amacı hukuki kapsamı değiştirir.

## Ürün için uygulanabilir kurallar

- Kullanıcıya hangi model sağlayıcısına hangi içerik gönderileceğini göster. Sohbet geçmişi, ekran görüntüsü ve dosyaları amaç için gerekli olan en az miktarda gönder; ekrana erişim ve dış servise gönderim açıkça anlaşılır olsun.
- Agent S ekran eylemi, Open Interpreter komutu/dosya değişikliği ve tarayıcıda form gönderme gibi etkili adımlarda kullanıcı incelemesi/onayı gerekir. İlk sürümde Terra otomatik kabul etmez.
- Tarayıcı otomasyonu yalnızca kullanıcının erişmeye yetkili olduğu http/https adreslerinde kullanılmalı. Kimlik doğrulama, CAPTCHA, erişim denetimi veya ücret/robots kısıtlarını aşma özelliği eklenmemeli. Site şartları, telif ve veri tabanı hakları gözetilmeli.
- Arama yanıtlarında kaynak başlığı ve doğrudan URL korunmalı; model sentezi arama sonuçlarının ötesinde kesinlik iddiasında bulunmamalı.
- API anahtarları OS credential store içinde saklanmalı. Kayıtlar ve loglar varsayılan olarak sırları, sayfa içeriklerini veya ekran görüntülerini tutmamalı. İptal/durdurma, hata ve onay geçmişi kullanıcıya görünür olmalı.
- Eklentiler imzalı paket, en az yetki, izin ekranı, sürüm/üretici görünürlüğü, iptal ve denetlenebilir güncelleme olmadan çalıştırılmamalı. Bu aşamada eklenti yürütücüsü eklenmiyor; konu araştırma/karar aşamasında.

## Türkiye ve AB kaynakları

- 6698 sayılı KVKK: aydınlatma, amaçla sınırlılık, veri güvenliği ve ilgili kişi hakları için temel kanun. [KVKK Kurumu aydınlatma duyurusu](https://www.kvkk.gov.tr/Icerik/6765/AYDINLATMA-YUKUMLULUGUNUN-YERINE-GETIRILMESI-HAKKINDA-KAMUOYU-DUYURUSU)
- Yurt dışına kişisel veri aktarımı: 2024 değişiklikleri sonrasında KVKK m.9'daki uygun güvence mekanizmaları ve standart sözleşmeler dikkate alınmalı. Standart sözleşme imzalandıktan sonra Kuruma beş iş günü içinde bildirim şartı bulunuyor. [KVKK yurt dışına aktarım](https://www.kvkk.gov.tr/Icerik/2053/Yurtdisina-Aktarim) · [Standart sözleşme bildirimi](https://www.kvkk.gov.tr/Icerik/8170/Yurt-Disina-Kisisel-Veri-Aktariminda-Kullanilacak-Standart-Sozlesmelerde-Dikkat-Edilmesi-Gereken-Hususlara-Iliskin-Kamuoyu-Duyurusu)
- AB GDPR, bölgesel kapsam koşulları varsa uygulanabilir; veri minimizasyonu, şeffaflık, güvenlik ve işleyen sözleşmeleri ürün mimarisinde değerlendirilmelidir. [GDPR resmi metni](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng/)
- AB AI Act yükümlülükleri sistemin sağlayıcı/kullanıcı rolüne, amaçlanan kullanıma ve risk sınıfına göre değişir. Genel amaçlı masaüstü yardımcısı tek başına yüksek riskli sayılmaz; amaçlanan kullanım değişirse sınıflandırma tekrar yapılmalı. AI okuryazarlığı ve yapay zekâ etkileşiminin açıklanması gibi hükümler için takvim/kapsam resmi metinden sürüm öncesi yeniden kontrol edilmeli. [AI Act resmi metni](https://eur-lex.europa.eu/eli/reg/2024/1689)
- Yetkisiz erişim, veriye müdahale ve kişisel verilerin hukuka aykırı kaydı/aktarımı Türk Ceza Kanunu kapsamında suç oluşturabilir. [5237 sayılı TCK](https://www.mevzuat.gov.tr/MevzuatMetin/1.5/5237.htm)
- Web tarama ve üretken AI eğitim/veri kullanımı telif, veri tabanı hakkı ve site sözleşmeleri doğurabilir. [EUIPO üretken AI ve telif raporu](https://euipo.europa.eu/tunnel-web/secure/webdav/guest/document_library/observatory/documents/reports/2025_GenAI_from_copyright_perspective/2025_GenAI_from_copyright_perspective_FullR_en.pdf)

## Uygulama kararı

Öncelik: dar yetkili ve kullanıcı kontrollü otomasyon, açık kaynak gösterimi, anahtarların OS kasasında tutulması, hassas verinin varsayılan olarak saklanmaması. Ürün dağıtımından önce veri akış şeması, gizlilik bildirimi, saklama/silme politikası, alt işleyen listesi ve bölgesel mevzuat incelemesi hazırlanmalı.
