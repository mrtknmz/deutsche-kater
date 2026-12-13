export type Comparison = {
  id: string;
  title: string;
  intro: string;
  nuance: string;
  sides: [
    {
      label: string;
      explanation: string;
      example: string;
      translation: string;
    },
    {
      label: string;
      explanation: string;
      example: string;
      translation: string;
    },
  ];
  topics: string[];
};
export const comparisons: Comparison[] = [
  {
    id: "obwohl-trotzdem",
    title: "obwohl / trotzdem",
    topics: ["R19-T-092"],
    intro:
      "İki yapı da beklenenin tersine gerçekleşen bir durumu anlatır. Ayrım, bu ilişkiyi hangi cümle kuruluşuyla verdiğimizdedir: obwohl bir yan cümle başlatır; trotzdem ise bildirme ana cümlesinde yer alır.",
    sides: [
      {
        label: "obwohl",
        explanation:
          "Beklentiye aykırılığın dayandığı durumu yan cümleye alırız. Çekimli fiil bu bölümün sonuna gider. Yan cümle baştaysa, ardından gelen ana cümlenin çekimli fiili virgülden hemen sonra yer alır.",
        example: "Obwohl es regnet, gehen wir spazieren.",
        translation: "Yağmur yağmasına rağmen yürüyüşe çıkıyoruz.",
      },
      {
        label: "trotzdem",
        explanation:
          "Önce durumu söyler, sonra buna rağmen gerçekleşen olaya geçeriz. Trotzdem ilk alanı doldurduğunda çekimli fiil hemen arkasından gelir; ikinci sözcük değil, ikinci öge konumu söz konusudur.",
        example: "Es regnet; trotzdem gehen wir spazieren.",
        translation: "Yağmur yağıyor; yine de yürüyüşe çıkıyoruz.",
      },
    ],
    nuance:
      "Trotzdem cümlenin başka bir yerinde de bulunabilir: Wir gehen trotzdem spazieren. Trotz ise bunlardan farklı olarak bir isim grubu alır. Bağlaç, cümle zarfı ve edat aynı anlam ilişkisine yaklaşsa da birbirlerinin yerine aynı kuruluşla geçmez.",
  },
  {
    id: "weil-deshalb",
    title: "weil / deshalb",
    topics: ["R19-T-090", "R19-T-091"],
    intro:
      "Weil ile bir olayın nedenini yan cümlede açıklarız. Deshalb ile daha önce belirtilen nedenden çıkan sonuca geçeriz. Türkçede ikisi de neden-sonuç ilişkisi kurar; Almancada cümlenin hangi bölümünü bağladıkları ve fiilin yeri değişir.",
    sides: [
      {
        label: "weil",
        explanation:
          "Nedeni veren yan cümlede çekimli fiil sona gelir. Ana cümlede söylenenin nedenini soran warum sorusuna bu bölüm cevap verir.",
        example: "Wir bleiben zu Hause, weil es regnet.",
        translation: "Yağmur yağdığı için evde kalıyoruz.",
      },
      {
        label: "deshalb",
        explanation:
          "Neden önce verilir; deshalb, sonraki ana cümleyi bu nedene bağlar. İlk alandaki deshalb'dan sonra çekimli fiil gelir.",
        example: "Es regnet; deshalb bleiben wir zu Hause.",
        translation: "Yağmur yağıyor; bu yüzden evde kalıyoruz.",
      },
    ],
    nuance:
      "Buradaki fiil sonu kuruluşu standart yan cümle içindir. Weil ile deshalb'ı aynı boşluğa yerleştirip sözcük sırasını koruyamayız. Deshalb'ın ardından öznenin hemen gelmesi de genel bir zorunluluk değildir; belirleyici olan çekimli fiilin bildirme ana cümlesinde ikinci konumda kalmasıdır.",
  },
  {
    id: "als-wenn",
    title: "als / wenn",
    topics: ["R19-T-093"],
    intro:
      "Geçmişte bir kez gerçekleşen olayı veya bir bütün olarak ele aldığımız dönemi als ile anlatırız. Her seferinde yinelenen zaman ilişkisini wenn ile kurarız. Wenn ayrıca bugün, gelecek ve koşul anlamında da kullanılabilir.",
    sides: [
      {
        label: "als",
        explanation:
          "Geçmişteki belirli bir olay ya da dönem, anlatının zaman çerçevesidir. O dönemin içinde birçok kez yapılan işler bulunabilir; als kullanılması bütün eylemlerin yalnızca bir kez gerçekleştiği anlamına gelmez.",
        example: "Als ich ein Kind war, spielte ich oft draußen.",
        translation: "Çocukken sık sık dışarıda oynardım.",
      },
      {
        label: "wenn",
        explanation:
          "İki olayın her defasında birlikte gerçekleşmesini öne çıkarırız. Immer wenn ifadesi bu tekrarı daha belirgin kılar. Çekimli fiil her iki yapının yan cümlesinde de sondadır.",
        example:
          "Immer wenn ich meine Großeltern besuchte, spielten wir Karten.",
        translation:
          "Büyükanne ve büyükbabamı her ziyaret ettiğimde kâğıt oynardık.",
      },
    ],
    nuance:
      "Als yalnız geçmişteki tek bir ânı anlatmaz; çocukluk gibi tek bir dönem de als ile kurulabilir. Wenn'in koşul anlamı, zaman bildiren kullanımından bağlamla ayrılır.",
  },
  {
    id: "dass-zu",
    title: "dass / zu + mastar",
    topics: ["R19-T-103", "R19-T-090"],
    intro:
      "Dass cümlesinde işi yapacak kişi açıkça söylenir ve fiil ona göre çekimlenir. Zu ile mastar grubunda ayrı bir özne yazılmaz; yapan kişi ana cümlenin kurduğu ilişkiden anlaşılır. Hangi kuruluşun mümkün olduğu, ana cümlenin fiiline ve anlamına da bağlıdır.",
    sides: [
      {
        label: "dass",
        explanation:
          "Yan cümlenin kendi öznesi ve çekimli fiili vardır. Ana cümledeki kişiyle aynı kişiyi de, başka birini de açıkça anlatabiliriz.",
        example: "Mara hofft, dass ihre Kollegin den Bericht liest.",
        translation: "Mara, iş arkadaşının raporu okuyacağını umuyor.",
      },
      {
        label: "zu + mastar",
        explanation:
          "Bu örnekte hoffen'den sonraki mastarın öznesi Mara olarak anlaşılır. Den Bericht nesnesi ise mastar grubunun içinde yer alır.",
        example: "Mara hofft, den Bericht zu lesen.",
        translation: "Mara raporu okumayı umuyor.",
      },
    ],
    nuance:
      "“Özneler aynıysa her dass cümlesi mastara dönüşür” diye bir kural yoktur. Ayrıca mastardaki işi her zaman ana cümlenin öznesi yapmaz: Er bittet die Kollegin, den Entwurf zu prüfen cümlesinde inceleyecek kişi die Kollegin'dir. Fiilin istemi ve anlamı birlikte düşünülür.",
  },
  {
    id: "um-zu-damit",
    title: "um … zu / damit",
    topics: ["R19-T-094", "R19-T-104"],
    intro:
      "Her iki yapı da bir eylemin hangi amaçla yapıldığını anlatabilir. Um … zu grubunda ayrı bir özne bulunmaz. Damit ise kendi öznesini ve ona göre çekilen fiilini taşıyan bir yan cümle kurar.",
    sides: [
      {
        label: "um … zu",
        explanation:
          "En yaygın kullanımda, ana cümledeki işi yapan kişi amaçtaki işi de yapacaktır. Zu'dan sonra mastar gelir; ayrılabilen fiillerde zu önek ile gövde arasına girer.",
        example:
          "Nora speichert die Datei, um später weiterarbeiten zu können.",
        translation:
          "Nora daha sonra çalışmaya devam edebilmek için dosyayı kaydediyor.",
      },
      {
        label: "damit",
        explanation:
          "Amacın kimin için geçerli olduğu yan cümlenin öznesiyle açıkça söylenir. Bu kişi ana cümledeki kişiyle aynı da olabilir, farklı da.",
        example:
          "Nora speichert die Datei, damit ihr Kollege später weiterarbeiten kann.",
        translation:
          "Nora dosyayı, iş arkadaşı daha sonra çalışmaya devam edebilsin diye kaydediyor.",
      },
    ],
    nuance:
      "Aynı özneyle damit kullanmak yanlış değildir. Um … zu için de “özne mutlaka ana cümlede açıkça yazılı olmalıdır” denemez; edilgen gibi yapılarda amaç taşıyan kişi anlamdan anlaşılabilir.",
  },
  {
    id: "wo-wohin",
    title: "Wo? / Wohin?",
    topics: ["R19-T-038"],
    intro:
      "İki hâl alabilen yer edatlarında konum Dativ, hedefe yönelme veya yeni bir konuma yerleştirme Akkusativ ile anlatılır. Ayrım, fiilde hareket bulunması değil, yer ilişkisinin nasıl kurulduğudur.",
    sides: [
      {
        label: "Wo?",
        explanation:
          "Olayın nerede gerçekleştiğini söyleriz. Parkın içinde koşmakta hareket vardır; ama park bu hareketin hedefi olarak gösterilmediği için im Park Dativ kalır.",
        example: "Ich laufe im Park.",
        translation: "Parkta koşuyorum.",
      },
      {
        label: "Wohin?",
        explanation:
          "Hareketin hedefini söyleriz. Burada park, içine girilen yerdir; in den Park Akkusativ alır.",
        example: "Ich laufe in den Park.",
        translation: "Parka koşarak gidiyorum.",
      },
    ],
    nuance:
      "Bu ayrım an, auf, hinter, in, neben, über, unter, vor ve zwischen için geçerlidir. Her Wohin? cevabı Akkusativ değildir: zu sabit Dativ ister, bu yüzden zum Arzt deriz.",
  },
  {
    id: "nicht-kein",
    title: "nicht / kein",
    topics: ["R19-T-003", "R19-T-009"],
    intro:
      "Kein, ein ile veya artikelsiz kurulabilecek belirsiz bir isim grubunu olumsuzlar. Nicht ise bir eylemi, niteliği veya belirli bir ögeyi olumsuzlayabilir. Sözcük seçimi, cümlede neyi reddettiğimize bağlıdır.",
    sides: [
      {
        label: "nicht",
        explanation:
          "Belirli artikel ya da iyelik sözcüğü bulunan bir isim grubunda kein, bu belirleyicinin yerini almaz. Olumsuzluğun hangi bölüme yöneldiği nicht'in yerini de etkiler.",
        example: "Das ist nicht mein Buch.",
        translation: "Bu benim kitabım değil.",
      },
      {
        label: "kein",
        explanation:
          "Belirsiz bir isim grubunun varlığını veya niteliğini reddederiz. Kein; cinsiyete, sayıya ve hâle göre çekimlenir.",
        example: "Ich habe kein Buch.",
        translation: "Kitabım yok.",
      },
    ],
    nuance:
      "Kein yalnızca ein'ın yerine gelmez; artikelsiz çoğul ve madde adlarını da olumsuzlayabilir: keine Bücher, kein Wasser. Nicht için de her cümlede geçerli tek bir “en sona gelir” kuralı yoktur; olumsuzlanan bölüme bakılır.",
  },
  {
    id: "werden-sein-passiv",
    title: "werden / sein + Partizip II",
    topics: ["R19-T-108", "R19-T-109"],
    intro:
      "Werden + Partizip II yapılan işlemi, sein + Partizip II ise bu işlemle bağlantılı durumu öne çıkarır. Kapının kapatılmasıyla kapalı olması arasındaki ayrım, iki kuruluşun anlamını açıkça gösterir.",
    sides: [
      {
        label: "werden + Partizip II",
        explanation:
          "Yapılan işe bakarız. Präsens örneğinde wird çekimli yardımcıdır; Partizip II olan geschlossen cümle sonunda yer alır.",
        example: "Die Tür wird geschlossen.",
        translation: "Kapı kapatılıyor.",
      },
      {
        label: "sein + Partizip II",
        explanation:
          "İşlemle ortaya çıkan duruma bakarız. Burada kapatma eylemini anlatmaktan çok kapının kapalı olduğunu söylüyoruz.",
        example: "Die Tür ist geschlossen.",
        translation: "Kapı kapalı.",
      },
    ],
    nuance:
      "Werden burada gelecek zaman yardımcısı değildir; yanında mastar yerine Partizip II bulunduğu için edilgen kuruluş söz konusudur. Süreç ve durum pasifi farklı zamanlarda da kurulabilir; ikisini yalnız şimdiki zaman ile geçmiş zaman arasındaki fark gibi düşünmek yanıltır.",
  },
];
export function comparisonFor(id: string) {
  return comparisons.find((c) => c.id === id);
}
export function comparisonsForTopic(code: string) {
  return comparisons.filter((c) => c.topics.includes(code));
}
