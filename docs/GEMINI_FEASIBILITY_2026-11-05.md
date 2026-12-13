# Deutscher kater — Gemini API uygunluk incelemesi

Güncel karar: Kullanıcı Extended Thinking’i bıraktı. R19’un etkin dört AI akışı yalnız Gemini 3.8 Live kullanıyor; ilk Vercel ve Pages önizlemelerinde gerçek oturumla doğrulandı. Aşağıdaki metin ilk araştırma kaydıdır. Güncel yayın durumu [uygulama kaydında](./R19_EXECUTION_STATUS.md).

5 Kasım 2026. Kullanıcının talebi: mevcut R19 entegrasyonuna devam ederken bütün AI özelliklerinin Google AI Studio/Gemini 3.8 Live ile karşılanıp karşılanamayacağını araştırmak. Bu inceleme bir sağlayıcı geçişi veya yayın makbuzu değildir.

## Sonuç

Google API ailesi uygulamadaki AI işlerini karşılayabilecek özelliklere sahip. Yalnız `gemini-3.8-live` kullanma yolu da mümkün görünüyor: modelin araç çağrısından gelen argümanları sunucuda doğrulayıp mevcut web yanıtına dönüştürebiliriz. Tek sentetik denemede Live, uygulamanın gerçek R19 geri bildirim şemasını ve doğru Almanca düzeltmeyi başarıyla döndürdü. Bu, bütün özelliklerin veya öğretim kalitesinin tamamının kabulü değildir. [Live araç desteği](https://aistudio.google.com/docs/live-api/tools).

Live, yerleşik JSON Schema çıktısını desteklemiyor; ayrıca gerçek yanıt modalitesi sesle sınırlı, metin ses dökümü üzerinden alınıyor. Model özellik tablosundaki Text/audio ifadesi, ayrı ve normal bir metin generateContent ucu bulunduğu anlamına gelmiyor. Yazılı öğretmen/çeviri için bir `return_answer` araç çağrısı, geri bildirim için şeması doğrulanan bir araç çağrısı kullanılabilir. Bu yolun yazılı işler için uyarlanması gerekiyor; ayrı Flash modeli zorunlu değildir. Flash, geleneksel metin/JSON istekleri açısından bir alternatiftir. [Live model özellikleri](https://aistudio.google.com/docs/models/gemini-3.8-live), [yapılandırılmış çıktı](https://aistudio.google.com/docs/structured-output).

Aşağıdaki dağılım, belgeler ile mevcut uygulama sözleşmelerinden çıkardığımız mühendislik önerisidir; henüz uygulanmış bir değişiklik değildir.

| Uygulamadaki iş | Google tarafındaki karşılığı | Uygulama koşulu |
| --- | --- | --- |
| Yazılı öğretmen, dilbilgisi açıklaması | Live araç çağrısında metin; alternatif `gemini-3.8-flash` | Aynı R19 pasajları, Türkçe öğretmen anlatımı, kaynak bağlantıları ve konuşma kaydı korunur. |
| Açık yanıta öğretici geri bildirim | Live araç argümanları ve sunucu şeması; alternatif Flash JSON | Sonuç yalnız geri bildirimdir. Genel ustalık, puan veya tekrar takvimi yazamaz. |
| Türkçe–Almanca yazılı çeviri | Live araç çağrısında çeviri; alternatif Flash | Üyelik, istek sınırı, süre aşımı ve çıktı doğrulama sunucuda kalır. |
| Kitaptaki seçili metni okutma | `gemini-3.8-flash-tts` | Kaynaktaki metin aynen okunmalı; içerik/konuşmacı/dil karmasıyla özel ses deposunda önbelleklenmeli. |
| Sesli, kesilebilir karşılıklı öğretmen | `gemini-3.8-live` | Yeni mikrofon/PCM/oynatma/kesme arayüzü ve kısa ömürlü oturum yetkisi gerekir. Mevcut sitede hazır bir Live sesli sohbet yok. |
| Konuşmayı yazıya çevirme | Live giriş dökümü veya ayrı transkripsiyon modeli | Yazıya dönüştürülmüş metin tek başına telaffuz başarısı sayılmaz. |
| Cevap anahtarı, başarı, SRS, erişim kararları | Mevcut deterministik uygulama motoru | Bu işler modele devredilmez; Google'a geçmek bu ayrımı değiştirmez. |

Ayrı TTS kullanımı bir kalite ve kontrol önerisidir; Live ile verilen metni okutmanın imkânsız olduğu anlamına gelmez. Uzun kitap parçalarında Live’ın aynen okuma doğruluğu burada sınanmadı. Kitaptan ses üretiminde TTS seçimi özellikle önemlidir: Google, TTS'yi verilen metni kontrollü biçimde okuma; Live'ı karşılıklı, serbest konuşma için ayırıyor. [TTS belgesi](https://aistudio.google.com/docs/speech-generation).

## Verilen anahtarla doğrulananlar

Ham anahtar yalnız `/Users/mert/Desktop/deutsche-kater/.env.local` içindeki sunucu değişkeni `GEMINI_API_KEY` olarak saklandı. Dosya 0600 izinli ve `.gitignore` kapsamındadır. Anahtar tekrar istenmez; istemciye, kaynak dosyasına, rapora veya checkpoint'e kopyalanmaz. Henüz iki yayın ortamına yüklenmedi.

Küçük, sentetik API denemeleri:

- Model listesi HTTP200; Live, Flash ve iki yeni TTS modeli listede göründü.
- Kısa ömürlü tek kullanımlık token HTTP200; gerçek Live WebSocket kurulumu ve tek yanıt tamamlandı. 60002 ses baytı ve 12 karakter döküm alındı. Token rapora kaydedilmedi.
- Almanca TTS HTTP200/357476 ses baytı; Türkçe TTS HTTP200/315236 ses baytı. Bunlar ses üretim kanıtıdır; dinleme kalitesi veya kelimesi kelimesine okuma denetimi değildir.
- Flash yapılandırılmış metin iki `generateContent` denemesinde HTTP503 `UNAVAILABLE` verdi. Güncel `interactions` uç noktasındaki tek alternatif deneme de HTTP503 `service_unavailable` döndürdü. Bu nedenle Flash üretimi bu oturumda doğrulanamadı; aynı çağrı boşta tekrarlanmayacak. Modelin listelenmesi başarılı üretim çağrısı olarak sunulmaz.

Ek Live araç çağrısı: token ve oturum HTTP/kurulum başarılı; fonksiyon çağrısı alındı; `r19FeedbackSchema` doğrulaması, beklenen `Heute lerne ich Deutsch.` düzeltmesi ve girişten alınan gerçek hata parçası geçti. Hiçbir uygulama aracı yürütülmedi; puan/ustalık/geçmiş yazılmadı. Bu yalnız tek sentetik geri bildirim yüküdür; tüm diyalog türleri, çeviri, uzun yanıtlar ve üretim kararlılığı sınanmış değildir. Kanıt `artifacts/r19/P6/gemini_live_feedback_probe.json`; araç `tools/masterbook/gemini-live-feedback-probe.mjs`. Başarılı çağrı kendiliğinden tekrarlanmaz.

İlk denemelerin kanıtı: `artifacts/r19/P5/gemini_access_probe.json`. Yeniden üretim aracı `tools/masterbook/gemini-capability-probe.mjs`; ücret/kota tükettiği için kendiliğinden tekrar çalıştırılmaz. Uygulamanın mevcut sağlayıcı zinciri değiştirilmedi.

## “Sınırsız erişim” sınırı

Anahtarın kabul edilmesi veya AI Studio arayüzündeki kullanım hakkı, API'de sınırsız kapasite garantisi değildir. Google API sınırlarını proje/model/kullanım katmanı temelinde uygular; bu hesabın gerçek sınırları AI Studio'daki kota ekranında görülür. Model listesi ve başarılı bir çağrı bu ekranın yerine geçmez. Bu incelemede hesaba ait sınırsız API kotası veya ücretsiz sınırsız kullanım doğrulanmadı. [Kota belgesi](https://aistudio.google.com/docs/rate-limits), [fiyatlandırma](https://aistudio.google.com/docs/pricing#gemini-3.8-live).

## Uygulanırsa izlenecek yol

1. Önce R19 öğretmen/etkinlik sözleşmesini tamamla. Sağlayıcı değişimini eski içerik dönüşüne bağlama.
2. Tercih edilen Live yolu için sunucu adaptörü eklensin: R19 pasajları ve istek kimliğiyle kısa ömürlü Live oturumu; yalnız izinli `return_answer`/`r19_formative_feedback` araçları; şema ve kaynak doğrulaması; araç iptali/geç yanıt/idempotency; mevcut NDJSON ve kayıt sözleşmesine dönüşüm. Bir model çağrısı öğrenme durumunu doğrudan değiştiremez. Flash seçilirse,503 sorunu ve gerçek JSON kabulü ayrıca çözülür; Live yolu Flash başarısına bağlanmaz.
3. Kaynak metni okuyan TTS adaptörü eklensin; WAV/PCM dönüşümü, tam okuma, Almanca/Türkçe ve özel önbellek sınansın.
4. Live konuşma ayrı bir arayüz özelliği olarak eklensin. Üye sunucu oturumundan kısıtlı, kısa ömürlü token üretilsin; kalıcı anahtar tarayıcıya verilmesin. Mikrofon izni yalnız kullanıcı başlatınca alınsın. Oturum sonlandırma, kesme, bağlantı yenileme ve kaynak bağlamı test edilsin. [Kısa ömürlü token](https://aistudio.google.com/docs/live-api/ephemeral-tokens), [WebSocket protokolü](https://aistudio.google.com/docs/live-api/get-started-websocket).
5. Aynı yapılandırma her iki yayın ortamına sunucu sırrı olarak yüklensin. Auth, NDJSON, ses ve hata davranışı iki hostta ayrı sınansın. Live'ın tarayıcıdan Google'a bağlanması, uzun WebSocket'i Vercel/Pages işlevinden vekâleten geçirme zorunluluğunu kaldırabilir; token üretimi ve uygulamanın kalıcı kayıtları yine yetkili sunucudadır.

Sadece bu araştırma talebi nedeniyle çalışan üretim sağlayıcıları değiştirilmedi ve yeni Live arayüzü yayımlanmadı.

## Live yolunun henüz kapanmayan kabulü

Tek geri bildirim çağrısından tüm özelliklere geçiş mühendislik çıkarımıdır. Yazılı öğretmen ve çeviri araçları, altı kaynak destek senaryosu, uzun cevabın kesilmemesi, iptal/yeniden deneme/aynı istek kimliği, eşzamanlı oturum ve süre sınırları, Türkçe anlatım ve gerçek ses oynatma iki hostta sınanmalı. Araç çağrısı başarısı, bütün özelliklerin yayında olduğu veya kotanın sınırsız olduğu anlamına gelmez.
