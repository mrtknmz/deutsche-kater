# Deutscher Kater · Premium ve Paddle Sandbox

`PREMIUM_ENFORCED` yalnızca `true` değerinde kilidi ve yeni ödeme başlatmayı açar. Boşken erişim değişmez ve ücretsiz soru hakkı harcanmaz. `PADDLE_ENV` boşken `sandbox` kullanılır. Ödeme kapatılırsa mevcut müşteriler için portalı ve imzalı bildirimleri çalışır tutmak üzere Paddle ayarlarını koru.

## Mert için sandbox kurulumu

1. [Paddle Sandbox](https://sandbox-vendors.paddle.com/) içinde bir Premium ürünü ve iki otomatik yenilenen fiyat oluştur. Deneme süresi ekleme. Geçici tutarlar [config.ts](../lib/billing/config.ts) içinde aylık 9,99 EUR ve yıllık 99,99 EUR. Paddle fiyatlarını ve bu dosyayı birlikte güncelle. Gerçek tahsilat tutarını Paddle belirler.
2. İzole test ortamında `PADDLE_ENV` için `sandbox` seç. İki fiyatın kimliğini `NEXT_PUBLIC_PADDLE_PRICE_MONTHLY` ve `NEXT_PUBLIC_PADDLE_PRICE_YEARLY` ile eşleştir. Sandbox istemci belirtecini `NEXT_PUBLIC_PADDLE_CLIENT_TOKEN` için kullan. Tarayıcı değişkenleri derleme sırasında okunur.
3. [Ödeme ekranı](https://developer.paddle.com/build/checkout/build-overlay-checkout/) için Checkout configuration bölümünde varsayılan ödeme bağlantısını test sitesinin `/premium` adresine ayarla. Test hesabının doğrulanmış Supabase e-postası olmalı. Ödeme, sunucunun bu hesap için açtığı tek ürünlü [işlem](https://developer.paddle.com/api-reference/transactions/create-transaction/) ile başlar.
4. `PADDLE_API_KEY` için sunucu anahtarına `customer.read`, `customer.write`, `transaction.write` ve [`customer_portal_session.write`](https://developer.paddle.com/api-reference/customer-portals/create-customer-portal-session/) izinlerini ver. Ayarlar sayfası her tıklamada oturum sahibine özel yeni bir portal bağlantısı ister.
5. Notifications bölümünde herkese açık HTTPS hedefini `https://<test-alanı>/api/billing/webhook` olarak ayarla. Önizleme koruması Paddle isteklerini engellememeli. Hedefe ait imza sırrı yalnızca sunucudaki `PADDLE_WEBHOOK_SECRET` için kullanılır. [İmza denetimi](https://developer.paddle.com/webhooks/about/signature-verification/) ham gövdeyi ve beş saniyelik zaman aralığını kullanır.
6. `subscription.created`, `subscription.updated`, `subscription.canceled`, `subscription.past_due`, `subscription.activated`, `subscription.paused`, `subscription.resumed` ve `subscription.trialing` olaylarına abone ol. Güncelleme ilk kayıttan önce gelirse uç nokta Paddle’dan yeniden teslim ister. Aynı olayın tekrarı ve eski olaylar mevcut kaydı değiştirmez.
7. Uçtan uca test için ayrı bir Supabase ortamında [migration](../supabase/migrations/20261213000000_premium_paddle.sql) ve mevcut sunucu değişkeni `SUPABASE_SERVICE_ROLE_KEY` gerekir. Bu dal migration’ı otomatik çalıştırmaz. Kurulumdan sonra test ortamında kilidi açıp iki ayrı üyeyle erişim yalıtımını doğrula.

## Kabul senaryoları

- Ücretsiz üyeyle üç ayrı metin sorusu sor. Aynı istek kimliğiyle aynı soru tekrarlandığında hak eksilmemeli. Geçmiş silinse bile dördüncü soru 402 dönmeli. Sayım ilk geçerli gönderimde yapılır. Yarım kalan yanıt için aynı isteği yeniden dene.
- Ders okuma, kapalı alıştırmalar, yazılı yanıt kaydı, mevcut kelime listeleri ve hazır sesler ücretsizdir. Yeni AI yorumu, çeviri, sentez, kart açıklaması ve ek örnek üretimi Premium gerektirir.
- İki planı ayrı hesaplarla dene. Yalnızca uygulamadan başlatılan işlemle eşleşen imzalı olay abonelik açar. Genel simülatör olayı ya da ödeme dönüş adresi erişim vermez. Ayarlar’da dönem sonunu ve portalı kontrol et.
- Süre bitmeden planlanan iptal erişimi korur. `past_due`, `paused`, `canceled` ve süresi dolmuş kayıt erişim vermez. İkinci üye ilk üyenin aboneliğini görememeli. Normal kullanıcı abonelik yazamamalı.
- Goethe ve FSP sayfaları Premium üyede mevcut müfredat yönlendirmesini korur. Eski API’ler kapalı kalır. `/voice` ve `/voice-practice` için yönlendirme hazırdır. Sesli pratik, dakika tüketimi ve yıllık planda aylık dakika yenilemesi sonraki aşamadadır. Geçici başlangıç kotası [config.ts](../lib/billing/config.ts) içindedir.
