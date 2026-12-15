/**
 * Kuwait governorates and residential areas.
 *
 * Source: Kuwait's six governorates and their areas as listed by the Public Authority for Civil
 * Information (PACI) area directory and the Kuwait Municipality, cross-checked with the
 * "Areas of Kuwait" list (Wikipedia, 2024). Keep this file the single source: add or rename an
 * area here, keyed by a stable slug. Merchants can always type an area that is not listed.
 */

export const GOVERNORATES = ["capital", "hawalli", "farwaniya", "ahmadi", "jahra", "mubarak_al_kabeer"] as const;
export type Governorate = (typeof GOVERNORATES)[number];

export interface Area {
  slug: string;
  ar: string;
  en: string;
}

export const AREAS: Record<Governorate, Area[]> = {
  capital: [
    { slug: "kuwait_city", ar: "مدينة الكويت", en: "Kuwait City" },
    { slug: "sharq", ar: "شرق", en: "Sharq" },
    { slug: "mirqab", ar: "المرقاب", en: "Mirqab" },
    { slug: "qibla", ar: "القبلة", en: "Qibla" },
    { slug: "dasman", ar: "دسمان", en: "Dasman" },
    { slug: "bneid_al_qar", ar: "بنيد القار", en: "Bneid Al-Qar" },
    { slug: "dasma", ar: "الدسمة", en: "Dasma" },
    { slug: "daiya", ar: "الدعية", en: "Daiya" },
    { slug: "mansouriya", ar: "المنصورية", en: "Mansouriya" },
    { slug: "abdullah_al_salem", ar: "ضاحية عبدالله السالم", en: "Abdullah Al-Salem" },
    { slug: "nuzha", ar: "النزهة", en: "Nuzha" },
    { slug: "faiha", ar: "الفيحاء", en: "Faiha" },
    { slug: "shamiya", ar: "الشامية", en: "Shamiya" },
    { slug: "rawda", ar: "الروضة", en: "Rawda" },
    { slug: "adailiya", ar: "العديلية", en: "Adailiya" },
    { slug: "khaldiya", ar: "الخالدية", en: "Khaldiya" },
    { slug: "kaifan", ar: "كيفان", en: "Kaifan" },
    { slug: "qadsiya", ar: "القادسية", en: "Qadsiya" },
    { slug: "yarmouk", ar: "اليرموك", en: "Yarmouk" },
    { slug: "qurtuba", ar: "قرطبة", en: "Qurtuba" },
    { slug: "surra", ar: "السرة", en: "Surra" },
    { slug: "shuwaikh", ar: "الشويخ", en: "Shuwaikh" },
    { slug: "granada", ar: "غرناطة", en: "Granada" },
    { slug: "sulaibikhat", ar: "الصليبيخات", en: "Sulaibikhat" },
    { slug: "doha", ar: "الدوحة", en: "Doha" },
    { slug: "nahdha", ar: "النهضة", en: "Nahdha" },
    { slug: "jaber_al_ahmad", ar: "مدينة جابر الأحمد", en: "Jaber Al-Ahmad City" },
    { slug: "qairawan", ar: "القيروان", en: "Qairawan" },
  ],
  hawalli: [
    { slug: "hawalli", ar: "حولي", en: "Hawalli" },
    { slug: "salmiya", ar: "السالمية", en: "Salmiya" },
    { slug: "rumaithiya", ar: "الرميثية", en: "Rumaithiya" },
    { slug: "jabriya", ar: "الجابرية", en: "Jabriya" },
    { slug: "mishref", ar: "مشرف", en: "Mishref" },
    { slug: "bayan", ar: "بيان", en: "Bayan" },
    { slug: "salwa", ar: "سلوى", en: "Salwa" },
    { slug: "shaab", ar: "الشعب", en: "Shaab" },
    { slug: "shuhada", ar: "الشهداء", en: "Shuhada" },
    { slug: "hitteen", ar: "حطين", en: "Hitteen" },
    { slug: "salam", ar: "السلام", en: "Salam" },
    { slug: "siddiq", ar: "الصديق", en: "Siddiq" },
    { slug: "zahra", ar: "الزهراء", en: "Zahra" },
    { slug: "mubarak_al_abdullah", ar: "مبارك العبدالله (غرب مشرف)", en: "Mubarak Al-Abdullah (West Mishref)" },
    { slug: "bidaa", ar: "البدع", en: "Bidaa" },
    { slug: "anjafa", ar: "أنجفة", en: "Anjafa" },
  ],
  farwaniya: [
    { slug: "farwaniya", ar: "الفروانية", en: "Farwaniya" },
    { slug: "khaitan", ar: "خيطان", en: "Khaitan" },
    { slug: "jleeb_al_shuyoukh", ar: "جليب الشيوخ", en: "Jleeb Al-Shuyoukh" },
    { slug: "abraq_khaitan", ar: "أبرق خيطان", en: "Abraq Khaitan" },
    { slug: "andalus", ar: "الأندلس", en: "Andalous" },
    { slug: "ardiya", ar: "العارضية", en: "Ardiya" },
    { slug: "ishbiliya", ar: "إشبيلية", en: "Ishbiliya" },
    { slug: "rabia", ar: "الرابية", en: "Rabia" },
    { slug: "rai", ar: "الري", en: "Al-Rai" },
    { slug: "rehab", ar: "الرحاب", en: "Rehab" },
    { slug: "omariya", ar: "العمرية", en: "Omariya" },
    { slug: "firdous", ar: "الفردوس", en: "Firdous" },
    { slug: "dhajeej", ar: "الضجيج", en: "Dhajeej" },
    { slug: "sabah_al_nasser", ar: "صباح الناصر", en: "Sabah Al-Nasser" },
    { slug: "abdullah_al_mubarak", ar: "عبدالله المبارك", en: "Abdullah Al-Mubarak" },
    { slug: "riggae", ar: "الرقعي", en: "Riggae" },
    { slug: "south_khaitan", ar: "خيطان الجنوبي", en: "South Khaitan" },
    { slug: "west_abdullah_mubarak", ar: "غرب عبدالله المبارك", en: "West Abdullah Al-Mubarak" },
  ],
  ahmadi: [
    { slug: "ahmadi", ar: "الأحمدي", en: "Ahmadi" },
    { slug: "fintas", ar: "الفنطاس", en: "Fintas" },
    { slug: "fahaheel", ar: "الفحيحيل", en: "Fahaheel" },
    { slug: "mangaf", ar: "المنقف", en: "Mangaf" },
    { slug: "mahboula", ar: "المهبولة", en: "Mahboula" },
    { slug: "abu_halifa", ar: "أبو حليفة", en: "Abu Halifa" },
    { slug: "riqqa", ar: "الرقة", en: "Riqqa" },
    { slug: "sabahiya", ar: "الصباحية", en: "Sabahiya" },
    { slug: "hadiya", ar: "هدية", en: "Hadiya" },
    { slug: "egaila", ar: "العقيلة", en: "Egaila" },
    { slug: "dhaher", ar: "الظهر", en: "Dhaher" },
    { slug: "fahad_al_ahmad", ar: "فهد الأحمد", en: "Fahad Al-Ahmad" },
    { slug: "jaber_al_ali", ar: "جابر العلي", en: "Jaber Al-Ali" },
    { slug: "ali_sabah_al_salem", ar: "علي صباح السالم", en: "Ali Sabah Al-Salem" },
    { slug: "sabah_al_ahmad", ar: "مدينة صباح الأحمد", en: "Sabah Al-Ahmad City" },
    { slug: "wafra", ar: "الوفرة", en: "Wafra" },
    { slug: "khairan", ar: "الخيران", en: "Khairan" },
    { slug: "zour", ar: "الزور", en: "Zour" },
    { slug: "sabah_al_ahmad_marine", ar: "مدينة صباح الأحمد البحرية", en: "Sabah Al-Ahmad Marine City" },
    { slug: "shuaiba", ar: "الشعيبة", en: "Shuaiba" },
  ],
  jahra: [
    { slug: "jahra", ar: "الجهراء", en: "Jahra" },
    { slug: "qasr", ar: "القصر", en: "Qasr" },
    { slug: "naeem", ar: "النعيم", en: "Naeem" },
    { slug: "oyoun", ar: "العيون", en: "Oyoun" },
    { slug: "waha", ar: "الواحة", en: "Waha" },
    { slug: "taima", ar: "تيماء", en: "Taima" },
    { slug: "naseem", ar: "النسيم", en: "Naseem" },
    { slug: "saad_al_abdullah", ar: "سعد العبدالله", en: "Saad Al-Abdullah" },
    { slug: "amghara", ar: "أمغرة", en: "Amghara" },
    { slug: "sulaibiya", ar: "الصليبية", en: "Sulaibiya" },
    { slug: "kabd", ar: "كبد", en: "Kabd" },
    { slug: "abdali", ar: "العبدلي", en: "Abdali" },
    { slug: "mutlaa", ar: "مدينة المطلاع", en: "Mutlaa City" },
    { slug: "qairawan_jahra", ar: "القيروان (الجهراء)", en: "Qairawan (Jahra)" },
  ],
  mubarak_al_kabeer: [
    { slug: "mubarak_al_kabeer", ar: "مبارك الكبير", en: "Mubarak Al-Kabeer" },
    { slug: "qurain", ar: "القرين", en: "Qurain" },
    { slug: "adan", ar: "العدان", en: "Adan" },
    { slug: "qusour", ar: "القصور", en: "Qusour" },
    { slug: "sabah_al_salem", ar: "صباح السالم", en: "Sabah Al-Salem" },
    { slug: "messila", ar: "المسيلة", en: "Messila" },
    { slug: "abu_futaira", ar: "أبو فطيرة", en: "Abu Futaira" },
    { slug: "funaitees", ar: "الفنيطيس", en: "Funaitees" },
    { slug: "abu_al_hasaniya", ar: "أبو الحصانية", en: "Abu Al-Hasaniya" },
    { slug: "wista", ar: "وسطي", en: "Wista" },
    { slug: "subhan", ar: "صبحان", en: "Subhan" },
  ],
};

export function isGovernorate(value: unknown): value is Governorate {
  return typeof value === "string" && (GOVERNORATES as readonly string[]).includes(value);
}

export function findArea(slugOrName: string | null | undefined): (Area & { governorate: Governorate }) | null {
  if (!slugOrName) return null;
  for (const g of GOVERNORATES) {
    const a = AREAS[g].find((x) => x.slug === slugOrName || x.ar === slugOrName || x.en === slugOrName);
    if (a) return { ...a, governorate: g };
  }
  return null;
}

export function areaLabel(slugOrName: string | null | undefined, locale: string): string {
  if (!slugOrName) return "";
  const a = findArea(slugOrName);
  if (!a) return slugOrName;
  return locale === "ar" ? a.ar : a.en;
}

export interface KuwaitAddress {
  governorate?: string | null;
  area?: string | null;
  block?: string | null;
  street?: string | null;
  avenue?: string | null;
  building?: string | null;
  floor?: string | null;
  apartment?: string | null;
  paciNumber?: string | null;
  landmark?: string | null;
  mapsUrl?: string | null;
  instructions?: string | null;
}

/** One-line address in the order Kuwaiti couriers expect: area, block, street, avenue, house… */
export function formatAddress(a: KuwaitAddress | null | undefined, locale: string): string {
  if (!a) return "";
  const ar = locale === "ar";
  const parts: string[] = [];
  if (a.area) parts.push(areaLabel(a.area, locale));
  if (a.block) parts.push(`${ar ? "قطعة" : "Block"} ${a.block}`);
  if (a.street) parts.push(`${ar ? "شارع" : "Street"} ${a.street}`);
  if (a.avenue) parts.push(`${ar ? "جادة" : "Avenue"} ${a.avenue}`);
  if (a.building) parts.push(`${ar ? "منزل/بناية" : "House/Bldg"} ${a.building}`);
  if (a.floor) parts.push(`${ar ? "الدور" : "Floor"} ${a.floor}`);
  if (a.apartment) parts.push(`${ar ? "شقة" : "Apt"} ${a.apartment}`);
  if (a.paciNumber) parts.push(`${ar ? "الرقم الآلي" : "PACI"} ${a.paciNumber}`);
  if (a.landmark) parts.push(a.landmark);
  return parts.join(ar ? "، " : ", ");
}

/** A Google Maps link: the saved one, or a search for the written address. */
export function mapsLink(a: KuwaitAddress | null | undefined, locale: string): string | null {
  if (!a) return null;
  if (a.mapsUrl && a.mapsUrl.startsWith("https://")) return a.mapsUrl;
  const text = formatAddress({ ...a, paciNumber: null, floor: null, apartment: null }, "en");
  if (!text) return null;
  void locale;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(text + ", Kuwait")}`;
}
