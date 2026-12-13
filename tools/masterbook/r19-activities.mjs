import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { loadR19Package } from "./r19-db-rows.mjs";
import { sha256, sourceIdentity } from "./r19-contract.mjs";

// New source-grounded questions; no legacy exercise is copied or relabelled.
const choices = [
  [
    "R19-O-001",
    "“Yarın sabah Almanca çalışacağım.” Zamanı başta söyleyerek bu planı Präsens’te hangi cümleyle anlatırsın?",
    ["Morgen früh lerne ich Deutsch.", "Morgen früh ich lerne Deutsch."],
    1,
    "Morgen früh birkaç sözcükten oluşsa da tek zaman öbeğidir. Çekimli fiil lerne bu öbeği izler; özne ich fiilden sonra gelir. İkinci konum, ikinci sözcük demek değildir.",
  ],
  [
    "R19-O-002",
    "“Bugün yüzebilirim” derken çekimli können ile schwimmen cümlede nerede durur? Hangi cümle bu sırayı gösterir?",
    ["Ich kann heute schwimmen.", "Ich heute schwimmen kann."],
    1,
    "Çekimli modal fiil kann ana cümlenin ikinci konumundadır; schwimmen mastarı sona gider. Heute bu iki parçanın arasında kalabilir.",
  ],
  [
    "R19-O-003",
    "Fiille başlayan nötr bir evet-hayır sorusu hangisidir?",
    ["Kommst du morgen?", "Du kommst morgen?"],
    1,
    "Nötr bir evet-hayır sorusu çekimli fiille başlar: Kommst du morgen? Du kommst morgen? yükselen tonla bir doğrulama veya şaşırma sorusu olabilir; burada istenen nötr fiil-başta soru kuruluşudur.",
  ],
  [
    "R19-O-006",
    "“Kommst du heute nicht?” sorusuna aslında bugün geleceğini söylüyorsun. Hangi yanıt olumsuz beklentiyi düzeltiyor?",
    ["Doch, ich komme heute.", "Nein, ich komme heute nicht."],
    1,
    "Doch, sorudaki gelmeme beklentisinin tersini bildirir: “Aksine, geliyorum.” Nein, ich komme heute nicht ise gelmeyeceğini onaylar; burada anlatmak istediğin düşünceyi karşılamaz.",
  ],
  [
    "R19-O-008",
    "“Bir arabam yok” cümlesindeki isim grubunu hangi seçenekle olumsuzlarsın? **Ich habe ___ Auto.**",
    ["kein", "nicht"],
    1,
    "Belirsiz bir Auto isim grubu kein ile olumsuzlanır: Ich habe kein Auto. Auto nötrdür; Akkusativ’de de kein biçimi değişmez. Nicht başka bir ögeyi veya bütün işi olumsuzlarken kullanılır.",
  ],
  [
    "R19-O-014",
    "Gerekçeyi weil ile eklerken hangi cümle uygun sözcük sırasını koruyor?",
    [
      "Ich bleibe zu Hause, weil ich krank bin.",
      "Ich bleibe zu Hause, weil ich bin krank.",
    ],
    1,
    "Bu cümlede çekimli bin sondadır: weil ich krank bin. Burada gerekçeyi nötr yazı diliyle verirken ana cümlenin ich bin krank sırasını kullanmayız.",
  ],
  [
    "R19-O-015",
    "Gerekçe yan cümlesi başta olduğunda ana cümle nasıl devam eder?",
    [
      "Weil ich krank bin, bleibe ich zu Hause.",
      "Weil ich krank bin, ich bleibe zu Hause.",
    ],
    1,
    "Baştaki weil cümlesi ana cümlenin ilk alanını bir bütün olarak doldurur. Bu nedenle ardından ana cümlenin çekimli fiili bleibe, sonra özne ich gelir.",
  ],
  [
    "R19-O-016",
    "Deshalb ile sonuca geçilen nötr ana cümlede hangi sıra uygundur?",
    [
      "Es regnet. Deshalb bleiben wir zu Hause.",
      "Es regnet. Deshalb wir bleiben zu Hause.",
    ],
    1,
    "Deshalb bir yan cümle bağlacı gibi fiili sona göndermez. Ana cümlenin ilk alanına geldiğinde çekimli fiil bleiben onu izler; özne wir fiilden sonra yer alır.",
  ],
  [
    "R19-O-018",
    "“Çay içmiyorum, onun yerine kahve içiyorum” düzeltmesinde hangi bağlaç eksik? **Ich trinke keinen Tee, ___ Kaffee.**",
    ["sondern", "denn"],
    1,
    "İlk bilgi olumsuzlanıp yerine doğrusu getirildiğinde sondern kullanılır. Denn gerekçe ekler; Kaffee sözcüğü burada bir gerekçe cümlesi değil, reddedilen Tee bilgisinin yerine getirilen doğrudur.",
  ],
  [
    "R19-O-022",
    "**das Haus + die Tür** birleştiğinde Haustür sözcüğünün artikelini hangi parça belirler?",
    ["die Tür → die Haustür", "das Haus → das Haustür"],
    1,
    "Birleşik ismin dilbilgisel cinsiyetini sonda yer alan temel isim belirler. Burada kapı türü anlatıldığı ve temel sözcük die Tür olduğu için die Haustür denir.",
  ],
  [
    "R19-O-027",
    "“Arkadaşlarımla gidiyorum” cümlesinde Dativ çoğul nasıl kurulur? **Ich gehe mit meinen ___.**",
    ["Freunden", "Freunde"],
    1,
    "Mit, Dativ ister. Freunde çoğulu zaten n veya s ile bitmediği için Dativ çoğulda Freunden olur; meinen de aynı grubun Dativ çoğul belirleyicisidir.",
  ],
  [
    "R19-O-030",
    "Birinin mesleğini yalın biçimde söylüyorsun; mesleği ayrıca nitelemiyorsun. Hangi cümle buna uygun?",
    ["Sie ist Ärztin.", "Sie ist eine Ärztin mit viel Erfahrung."],
    1,
    "Yalın meslek adı genellikle artikelsiz kullanılır: Sie ist Ärztin. Eine Ärztin mit viel Erfahrung ifadesi de dilbilgisel olarak doğrudur; ancak bir niteleme ekler ve soruda istenen yalın meslek bildiriminden farklıdır.",
  ],
  [
    "R19-O-032",
    "Sein ile özneyi yeniden adlandırırken hangi hâl kullanılır? **Er ist ___ Arzt.**",
    ["ein guter", "einen guten"],
    1,
    "Sein sonrasındaki adlandırma Akkusativ nesne değildir; özneyi Nominativ ile yeniden tanımlar. Bu nedenle Er ist ein guter Arzt denir.",
  ],
  [
    "R19-O-037",
    "Zayıf eril isim Student, belirli Akkusativ nesne olduğunda hangi biçimi alır? **Ich sehe den ___.**",
    ["Studenten", "Student"],
    1,
    "Student zayıf eril isimdir. Tekil Nominativ dışındaki hâllerde -en alır: den Studenten. Çoğul görünümüne benzese de buradaki den ve bağlam tekil Akkusativ’i gösterir.",
  ],
  [
    "R19-O-043",
    "Aitliği von ile kurarken doğru isim grubu hangisidir? **Das ist das Auto ___.**",
    ["von meinem Vater", "von meinen Vater"],
    1,
    "Von Dativ ister. Tekil eril Vater grubunda iyelik belirleyicisi meinem olur: von meinem Vater.",
  ],
  [
    "R19-O-045",
    "“Sana yardım ediyorum” anlamında helfen fiiliyle hangi kişi zamiri gerekir? **Ich helfe ___.**",
    ["dir", "dich"],
    1,
    "Helfen yardım edilen kişiyi Dativ ile alır. Bu yüzden du kişisine burada dir ile dönülür: Ich helfe dir. Türkçedeki karşılık, Almancadaki hâli tek başına belirlemez.",
  ],
  [
    "R19-O-051",
    "Euer sözcüğü dişil bir isimden önce ek alırken hangi biçim ortaya çıkar? **Ist das ___ Mutter?**",
    ["eure", "euer"],
    1,
    "Dişil Mutter ile Nominativ’de eure biçimi kullanılır. Euer kökü ek alırken içteki e düşer: euer → eure.",
  ],
  [
    "R19-O-054",
    "Helfen fiilinde yardım edilen kişiyi hangi soru sözcüğüyle sorarsın? **___ hilfst du?**",
    ["Wem", "Wen"],
    1,
    "Helfen Dativ istediği için kişiye yönelik soru da Dativ olur: Wem hilfst du? Wen ise Akkusativ kişi sorusudur.",
  ],
  [
    "R19-O-064",
    "Hava durumunu anlatan yerleşik cümlede hangi özne yer alır? **___ regnet.**",
    ["Es", "Man"],
    1,
    "Yağmur yağdığını anlatan regnen cümlesi es ile kurulur: Es regnet. Buradaki es belirli bir kişiyi göstermez; bu kuruluşun dilbilgisel öznesidir.",
  ],
  [
    "R19-O-068",
    "“Burada bir park var” cümlesinde es gibt sonrasındaki isim grubu nasıl kurulur? **Hier gibt es ___ Park.**",
    ["einen", "ein"],
    1,
    "Es gibt ile varlığı bildirilen öge Akkusativ’dedir. Park eril olduğu için belirsiz artikel einen olur: Hier gibt es einen Park.",
  ],
  [
    "R19-O-073",
    "“Bir film izliyorum” anlamındaki sich etwas ansehen kuruluşunda hangi zamir uygundur? **Ich sehe ___ einen Film an.**",
    ["mir", "mich"],
    1,
    "Einen Film izlenen şeyi Akkusativ olarak zaten gösterir. Sich etwas ansehen kuruluşunda kişi Dativ dönüşlü zamirle yer alır: Ich sehe mir einen Film an.",
  ],
  [
    "R19-O-084",
    "Düzenli lernen fiili çoğul wir öznesiyle nasıl çekilir? **Wir ___ Deutsch.**",
    ["lernen", "lernt"],
    1,
    "Wir ile düzenli fiilin Präsens biçimi -en alır: wir lernen. Lernt biçimi burada wir öznesiyle uyumlu değildir.",
  ],
  [
    "R19-O-088",
    "Fahren fiili du öznesiyle kök değişimini nasıl gösterir? **Du ___ morgen nach Berlin.**",
    ["fährst", "fahrst"],
    1,
    "Fahren güçlü fiilinin du ve üçüncü tekil Präsens biçimlerinde a → ä değişimi görülür. Du ile fährst denir; kişi eki de -st olarak korunur.",
  ],
  [
    "R19-O-090",
    "Anrufen fiili nötr bir ana cümlede hangi biçimde yerleşir?",
    ["Ich rufe dich morgen an.", "Ich anrufe dich morgen."],
    1,
    "Ana cümlede çekimli rufe ikinci konumdadır; ayrılabilen an sona gider. Bu ayrılma, fiilin mastar biçimi anrufen ile ana cümledeki çekimli kullanımını birbirinden ayırır.",
  ],
  [
    "R19-O-108",
    "Warten auf kalıbında beklenen şeyi hangi hâlle kurarsın? **Ich warte auf ___ Bus.**",
    ["den", "dem"],
    1,
    "Warten fiili bu anlamda auf + Akkusativ ile kullanılır: auf den Bus warten. Buradaki hâl, hareket var mı sorusundan değil fiilin yerleşik edatlı kuruluşundan gelir.",
  ],
  [
    "R19-O-111",
    "“Film hoşuma gidiyor” cümlesinde beğenen kişi hangi biçimde yer alır? **___ gefällt der Film.**",
    ["Mir", "Mich"],
    1,
    "Gefallen ile beğenen kişi Dativ’dir: Mir gefällt der Film. Der Film ise cümlenin öznesidir; yapı Türkçedeki özne düzeniyle bire bir aynı değildir.",
  ],
  [
    "R19-O-112",
    "Dativ kişi grubu fiilin sayısını belirlemez. Hangi cümlede fiil gerçek özneyle uyumludur?",
    ["Mir gefallen die Schuhe.", "Mir gefällt die Schuhe."],
    1,
    "Özne çoğul die Schuhe olduğu için fiil gefallen biçimindedir. Mir tek bir kişiyi gösterse de Dativ’dir ve özne-fiil uyumunu belirlemez.",
  ],
  [
    "R19-O-117",
    "Es ve ihm zamirlerinin ikisi de vurgusuzken nötr sırayı hangi cümle gösterir?",
    ["Ich gebe es ihm.", "Ich gebe ihm es."],
    1,
    "İki vurgusuz kişi zamiri birlikte kullanıldığında nötr sırada Akkusativ önce gelir: es ihm. Farklı vurgu ve karşıtlık düzenleri ayrı değerlendirilir; burada sorulan nötr, vurgusuz kuruluştur.",
  ],
  [
    "R19-O-120",
    "Modal können ile yüzebilme yeteneğini hangi cümle anlatır?",
    ["Ich kann schwimmen.", "Ich kann zu schwimmen."],
    1,
    "Modal fiilin tamamladığı eylem yalın mastarla kurulur: kann schwimmen. Bu yapıda mastarın önüne zu gelmez.",
  ],
  [
    "R19-O-123",
    "**Du musst heute nicht kommen.** cümlesindeki kişi için hangi anlam doğrudur?",
    ["Bugün gelmek zorunda değilsin.", "Bugün gelmene izin yok."],
    1,
    "Müssen’in olumsuzu zorunluluğu kaldırır: gelmek gerekmiyor. Yasak veya izinsizlik anlamı için darfst nicht gibi başka bir kuruluş gerekir.",
  ],
  [
    "R19-O-129",
    "Bir kişiye samimi du hitabıyla sakin olmasını söylerken sein fiili hangi biçimdedir?",
    ["Sei ruhig!", "Bist ruhig!"],
    1,
    "Sein fiilinin du emir biçimi sei’dir. Bist, Präsens bildirme biçimidir; du emri onun aynen kullanılmasıyla kurulmaz.",
  ],
  [
    "R19-O-254",
    "Bir işi gelecek için Futur I ile söylerken hangi yapı uygundur?",
    ["Ich werde morgen lernen.", "Ich werde morgen gelernt."],
    1,
    "Futur I, çekimli werden ile eylemin mastarından oluşur: werde ... lernen. Partizip II gelernt tek başına bu mastarın yerine geçmez.",
  ],
  [
    "R19-O-283",
    "“Yarın geleceğini biliyorum.” Bu bilgiyi dass ile ana cümleye bağladığımızda hangi sözcük sırası kullanılır?",
    ["Ich weiß, dass er morgen kommt.", "Ich weiß, dass kommt er morgen."],
    1,
    "Ana cümlede çekimli fiil ikinci konumdadır: Er kommt morgen. Bu bilgiyi dass ile bağladığımızda kommt yan cümlenin sonuna geçer: dass er morgen kommt.",
  ],
  [
    "R19-O-284",
    "Açık olup olmadığını dolaylı olarak sorarken hangi bağlaç uygundur? **Ich weiß nicht, ___ das Geschäft heute geöffnet ist.**",
    ["ob", "dass"],
    1,
    "Sorulan şey evet-hayırla yanıtlanabilecek “Mağaza açık mı?” bilgisidir; bu dolaylı soru ob ile kurulur. Dass burada sorunun açık olup olmadığı anlamını vermez.",
  ],
  [
    "R19-O-287",
    "“Yağmur yağıyor; yine de yürüyüşe çıkıyoruz” düşüncesini trotzdem ile hangi sıra anlatır?",
    [
      "Es regnet. Trotzdem gehen wir spazieren.",
      "Es regnet. Trotzdem wir gehen spazieren.",
    ],
    1,
    "Trotzdem ana cümlenin ilk alanında yer aldığında çekimli fiil gehen hemen ardından gelir. Bu sözcük yan cümle kurup fiili sona göndermez.",
  ],
  [
    "R19-O-288",
    "Geçmişte beş yaşında olduğun tek dönemi anlatırken hangi bağlaç uygundur? **___ ich fünf Jahre alt war, wohnte ich in Ankara.**",
    ["Als", "Wenn"],
    1,
    "Geçmişteki belirli, tek bir dönem als ile anlatılır; bu dönemin uzun sürmesi seçimi değiştirmez. Wenn geçmişte her seferinde tekrarlanan olaylarda başka bir anlam kurar.",
  ],
  [
    "R19-O-289",
    "Öğrenen ve Almanya’da çalışmak isteyen kişi aynıysa amaç cümlesinin doğru biçimi hangisidir?",
    [
      "Ich lerne Deutsch, um in Deutschland zu arbeiten.",
      "Ich lerne Deutsch, um ich in Deutschland arbeite.",
    ],
    1,
    "Um ... zu kuruluşunda ayrıca bir çekimli özne-fiil cümlesi kurulmaz. Aynı kişinin amacı mastarla belirtilir: um ... zu arbeiten. Açık özneyle amaç cümlesi kurulacaksa damit kullanılabilir.",
  ],
  [
    "R19-O-300",
    "İlgi cümlesinde sözü edilen adam wohnen fiilinin öznesidir. **Das ist der Mann, ___ hier wohnt.**",
    ["der", "den"],
    1,
    "Mann eril tekildir; ilgi cümlesinde kim oturuyor sorusunun yanıtı, yani özne olduğu için ilgi zamiri Nominativ der olur. Dış cümledeki konumdan ayrı olarak ilgi cümlesindeki görev değerlendirilir.",
  ],
  [
    "R19-O-307",
    "Ayrılabilen aufstehen fiilinin zu mastarı hangi biçimdedir? **Ich versuche, früh ___.**",
    ["aufzustehen", "zu aufstehen"],
    1,
    "Ayrılabilen fiilin zu mastarında zu, önek ile fiil kökünün arasına girer: auf-zu-stehen. Bu nedenle aufzustehen tek sözcük olarak yazılır.",
  ],
  [
    "R19-O-318",
    "Hangi cümle “Kapı açılıyor” anlamına gelir? Diğer cümle kapının açık olduğunu söyler.",
    ["Die Tür wird geöffnet.", "Die Tür ist geöffnet."],
    1,
    "Wird geöffnet açılma işlemini, yani süreç pasifini anlatır. Ist geöffnet ise açık olma durumunu bildirir. İki cümle de Almancada doğrudur; sorulan anlam açılma sürecidir.",
  ],
  [
    "R19-O-323",
    "“Kapı açıldı” anlamını süreç edilgeninin Perfekt biçimiyle kuruyoruz. Bu cümlede werden hangi biçimi alır? **Die Tür ist geöffnet ___.**",
    ["worden", "geworden"],
    1,
    "Kapının açılması anlatılırken werden, edilgenin yardımcısıdır: Die Tür ist geöffnet worden. Bir değişimi werden’in kendisi anlatıyorsa geworden kullanılır: Es ist dunkel geworden. — Hava karardı.",
  ],
  [
    "R19-O-396",
    "Masa kurallarına dikkat etmeyi achten auf ve beachten ile anlatırken hangi cümle çifti bu kuruluşları koruyor?",
    [
      "Ich achte auf die Tischregeln. / Ich beachte die Tischregeln.",
      "Ich achte auf die Tischregeln. / Ich beachte auf die Tischregeln.",
    ],
    1,
    "Beachten bu anlamda doğrudan Akkusativ nesne alır; ayrıca auf eklenmez. Auf die Tischregeln achten ise edatlı kuruluştur. Türkçede ikisi de dikkat etmekle karşılanabilse de Almancadaki tamamlayıcıları aynı değildir.",
  ],
];
const learnerPromptRows = readFileSync(
  new URL("./r19-practice-prompts.tsv", import.meta.url),
  "utf8",
)
  .trim()
  .split(/\r?\n/u)
  .map((line) => line.split("\t"));
assert.ok(
  learnerPromptRows.every(
    (row) =>
      row.length === 2 && /^R19-O-\d{3}$/u.test(row[0]) && row[1].length >= 60,
  ),
);
const learnerPrompts = new Map(learnerPromptRows);
assert.equal(learnerPrompts.size, learnerPromptRows.length);
export function checkedItems(bundle) {
  const { contract, corpus, release } = bundle;
  const goals = new Map(contract.objectives.map((goal) => [goal.code, goal]));
  assert.deepEqual(
    new Set(learnerPrompts.keys()),
    new Set(goals.keys()),
    "Every goal needs its own authored learner prompt",
  );
  const nodes = new Map(
    corpus.topics.flatMap((topic) =>
      topic.nodes.map((node) => [node.id, node]),
    ),
  );
  const make = (
    goal,
    kind,
    prompt,
    options = [],
    correct = null,
    explanation = null,
  ) => {
    assert.ok(goal);
    const code = goal.code + (kind === "closed" ? "__CHOICE_V1" : "__OPEN_V1");
    const refs = goal.evidence.slice(0, 2).map((e) => ({
      node_id: e.material_node_id,
      source_id: e.node_id,
      source_sha256: e.source_sha256,
      quote: e.quote,
    }));
    for (const ref of refs) {
      const node = nodes.get(ref.source_id);
      assert.ok(
        node &&
          node.source_sha256 === ref.source_sha256 &&
          sha256(node.markdown) === ref.source_sha256 &&
          node.markdown.includes(ref.quote),
      );
      assert.ok(goal.node_ids.includes(ref.source_id));
    }
    const value = {
      id: sourceIdentity("exercise", code),
      code,
      objective_id: goal.id,
      objective_code: goal.code,
      kind,
      prompt_markdown: prompt,
      instructions_tr: null,
      options: options.map((text, index) => ({
        id: sourceIdentity("exercise-option", code + "/" + (index + 1)),
        option_order: index + 1,
        option_text: text,
      })),
      correct_option_order: correct,
      explanation_tr: explanation,
      source_refs: refs,
    };
    return { ...value, content_sha256: sha256(JSON.stringify(value)) };
  };
  const open = contract.objectives.map((goal) =>
    make(goal, "open_feedback", learnerPrompts.get(goal.code)),
  );
  const reverseCodes = new Set(
    choices
      .map((choice) => choice[0])
      .sort((a, b) => sha256(a).localeCompare(sha256(b)))
      .slice(0, Math.floor(choices.length / 2)),
  );
  const closed = choices.map(
    ([code, prompt, options, correct, explanation]) => {
      const goal = goals.get(code);
      assert.ok(
        goal.activity_eligibility.allowed_tasks.includes("single_choice"),
      );
      assert.equal(options.length, new Set(options).size);
      assert.ok(correct >= 1 && correct <= options.length);
      const ordered = reverseCodes.has(code) ? [...options].reverse() : options;
      return make(
        goal,
        "closed",
        prompt,
        ordered,
        ordered.indexOf(options[correct - 1]) + 1,
        explanation,
      );
    },
  );
  const items = [...open, ...closed].sort((a, b) =>
    a.code.localeCompare(b.code),
  );
  assert.equal(new Set(items.map((item) => item.id)).size, items.length);
  assert.equal(
    new Set(items.map((item) => item.objective_id)).size,
    goals.size,
  );
  return {
    schema_version: 1,
    edition_id: release.edition_id,
    source_corpus_sha256: release.source_lock.corpus_sha256,
    objectives_sha256: release.objectives_sha256,
    policy: {
      open_activity: "guided_formative_response_only",
      open_is_formal_assessment: false,
      no_legacy_items: true,
      closed_correctness: "one_server_key_for_the_exact_stated_question",
      same_chat_authorship: true,
    },
    coverage: {
      goals: goals.size,
      guided_open: open.length,
      curated_closed: closed.length,
      total: items.length,
    },
    items,
  };
}
export async function loadR19Activities(root = process.cwd()) {
  const bundle = await loadR19Package(root),
    expected = checkedItems(bundle),
    saved = JSON.parse(
      await readFile(root + "/content/r19/activities.authoring.json", "utf8"),
    );
  assert.deepEqual(saved, expected, "Authored bank/source lock mismatch");
  return { ...bundle, bank: saved };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const bank = checkedItems(await loadR19Package(process.cwd()));
  await writeFile(
    "content/r19/activities.authoring.json",
    JSON.stringify(bank, null, 2) + "\n",
  );
  console.log(
    JSON.stringify({
      status: "AUTHORED_SOURCE_BINDINGS_VALIDATED_NOT_DEPLOYED",
      ...bank.coverage,
    }),
  );
}
