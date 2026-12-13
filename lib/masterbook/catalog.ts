export const MASTERBOOK_SOURCE_SHA256 = "530aaee71fff7dc26dac7bd5f90d0b5e6d42749d98c9b24018946d2388abeb6a" as const;

export type MasterbookSection = {
  id: string;
  sequence: number;
  kind: "front_matter" | "chapter";
  title: string;
  pageStart: number;
  pageEnd: number;
};

export const MASTERBOOK_SECTIONS = [
  {
    "id": "start",
    "sequence": 0,
    "kind": "front_matter",
    "title": "Başlangıç ve terimler",
    "pageStart": 2,
    "pageEnd": 4
  },
  {
    "id": "chapter-01",
    "sequence": 1,
    "kind": "chapter",
    "title": "1. Cümleyi kuran iskelet: fiilin yeri",
    "pageStart": 5,
    "pageEnd": 8
  },
  {
    "id": "chapter-02",
    "sequence": 2,
    "kind": "chapter",
    "title": "2. İsimler, artikeller ve dört hâl",
    "pageStart": 9,
    "pageEnd": 13
  },
  {
    "id": "chapter-03",
    "sequence": 3,
    "kind": "chapter",
    "title": "3. Zamirlerle tekrar etmeden anlatmak",
    "pageStart": 14,
    "pageEnd": 18
  },
  {
    "id": "chapter-04",
    "sequence": 4,
    "kind": "chapter",
    "title": "4. Sıfatlar: çekim, karşılaştırma ve ortaçlar",
    "pageStart": 19,
    "pageEnd": 23
  },
  {
    "id": "chapter-05",
    "sequence": 5,
    "kind": "chapter",
    "title": "5. Fiiller: nesne, edat ve mastar ilişkileri",
    "pageStart": 24,
    "pageEnd": 31
  },
  {
    "id": "chapter-06",
    "sequence": 6,
    "kind": "chapter",
    "title": "6. Edatlar: nerede, nereye, ne zaman, hangi hâl?",
    "pageStart": 32,
    "pageEnd": 37
  },
  {
    "id": "chapter-07",
    "sequence": 7,
    "kind": "chapter",
    "title": "7. Zamanlar: geçmişi, bugünü ve geleceği doğru kurmak",
    "pageStart": 38,
    "pageEnd": 40
  },
  {
    "id": "chapter-08",
    "sequence": 8,
    "kind": "chapter",
    "title": "8. Konjunktiv II: dilek, varsayım ve nezaket",
    "pageStart": 41,
    "pageEnd": 43
  },
  {
    "id": "chapter-09",
    "sequence": 9,
    "kind": "chapter",
    "title": "9. Passiv: yapılan işlem ve ortaya çıkan durum",
    "pageStart": 44,
    "pageEnd": 45
  },
  {
    "id": "chapter-10",
    "sequence": 10,
    "kind": "chapter",
    "title": "10. Relativsätze: isimlere ek bilgi vermek",
    "pageStart": 46,
    "pageEnd": 48
  },
  {
    "id": "chapter-11",
    "sequence": 11,
    "kind": "chapter",
    "title": "11. Bağlaçlarla neden, koşul, sonuç ve karşıtlık",
    "pageStart": 49,
    "pageEnd": 53
  },
  {
    "id": "chapter-12",
    "sequence": 12,
    "kind": "chapter",
    "title": "12. Mastar yapıları: cümleyi kısaltırken anlamı korumak",
    "pageStart": 54,
    "pageEnd": 56
  },
  {
    "id": "chapter-13",
    "sequence": 13,
    "kind": "chapter",
    "title": "13. B2 anlatımı: daha yoğun ve bağlantılı cümleler",
    "pageStart": 57,
    "pageEnd": 63
  },
  {
    "id": "chapter-14",
    "sequence": 14,
    "kind": "chapter",
    "title": "14. Mektup ve e-posta: amaca göre doğru dil",
    "pageStart": 64,
    "pageEnd": 69
  },
  {
    "id": "chapter-15",
    "sequence": 15,
    "kind": "chapter",
    "title": "15. Konuşma: görüş bildirmek, yanıt vermek, uzlaşmak",
    "pageStart": 70,
    "pageEnd": 72
  },
  {
    "id": "chapter-16",
    "sequence": 16,
    "kind": "chapter",
    "title": "16. Kelimeyi kalıbıyla birlikte hatırlamak",
    "pageStart": 73,
    "pageEnd": 94
  },
  {
    "id": "chapter-17",
    "sequence": 17,
    "kind": "chapter",
    "title": "17. Sık karıştırılan yapılar: kişiselleştirilmiş hata kliniği",
    "pageStart": 95,
    "pageEnd": 100
  },
  {
    "id": "chapter-18",
    "sequence": 18,
    "kind": "chapter",
    "title": "18. Hızlı gramer rehberi",
    "pageStart": 101,
    "pageEnd": 103
  },
  {
    "id": "chapter-19",
    "sequence": 19,
    "kind": "chapter",
    "title": "19. Ayrıntılı kurallar ve gerçek istisnalar",
    "pageStart": 104,
    "pageEnd": 112
  }
] as const satisfies readonly MasterbookSection[];

export function getMasterbookSection(id: string) {
  return MASTERBOOK_SECTIONS.find((section) => section.id === id) ?? null;
}
