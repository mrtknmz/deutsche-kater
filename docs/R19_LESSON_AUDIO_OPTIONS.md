# Ders başına sesli anlatım

Bu seçenekler mevcut yayına eklenmedi. Çevirideki telaffuz ayrı bir özellik; iki metni olduğu gibi seslendiriyor. Sesli ders, konuyu açıklar ve örneklerin neden o biçimde kurulduğunu anlatır.

1. **Dersi dinle.** Her konu için R19’a bağlı kısa bir Türkçe anlatım hazırlanır. Almanca örnekleri doğru telaffuzla okur ve aralarındaki farkı açıklar. İlk aşamada seçili konularla denenebilir. Doğrulanmış anlatım bir kez seslendirilip aynı sürüm için yeniden kullanılabilir. Mikrofon gerekmez. Mevcut [Gemini 3.8 Live](https://ai.google.dev/gemini-api/docs/models/gemini-3.8-live) ile yapılabilir.
2. **Sesli öğretmen.** Ders açıkken sesli soru sorulur; öğretmen seçili konuya bağlı yanıt verir. Karşılıklı konuşma için mikrofon izni gerekir. Doğrudan tarayıcı bağlantısında [kısa ömürlü erişim anahtarı](https://ai.google.dev/gemini-api/docs/live-api/ephemeral-tokens) kullanılabilir. Oturum yönetimi ve yanıt doğruluğu ayrıca sınanır.
3. **Stüdyo anlatımı.** Hazır metin tek sesle veya öğretmen–öğrenci diyaloğu olarak kaydedilir. Bu seçenek [Google’ın ayrı TTS uç noktasını](https://ai.google.dev/gemini-api/docs/speech-generation) kullanır; ancak Live dışında bir model kullanımına karar verilirse uygundur.

İlk seçenek, mevcut sağlayıcı tercihini koruyup derse düşük sürtünmeyle ses ekler.
