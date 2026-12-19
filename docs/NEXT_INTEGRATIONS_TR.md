# Terra sonraki entegrasyonlar

İlkeler: kişisel kullanım öncelikli, kullanıcı onayı gereken eylemleri koru, sırları işletim sistemi kasasında tut, eklenti yürütmesini karar verilene kadar kapalı tut.

## Sıra

1. Sohbetten görevi otomatik sınıflandırıp Chat, Open Interpreter, Agent S, web araştırması veya tarayıcı worker'ına yönlendir.
2. Her görevi görünebilir uzman alt-adımlara ayır; model/provider rotasını ayarlardan seçilebilir kıl.
3. Agent S'in çok adımlı eylemlerini gerçek model ve kullanıcı onaylarıyla uygulama içinde doğrula.
4. Web aramasını başlık, URL ve kaynaklı sentezle sun.
5. Playwright'ı izole browser context, izinli alanlar ve kullanıcı onayıyla büyüt.
6. Eklenti sistemi hakkında seçenekleri ve güven sınırlarını araştır; kullanıcıyla tasarımı kararlaştırmadan uygulama.

## Durum

İlk sürümde görev seçimi ve kalıp tabanlı yönlendirme, arama/sayfa incelemesi komutları bağlandı. Gerçek alt-agent delegasyonu ve provider/model yönlendirme henüz yok. Playwright henüz sadece güvenli sayfa incelemesi yapıyor. Agent S canlı ekran testi yapılmadı. Ayrıntı için `FEATURE_STATUS_TR.md`.
