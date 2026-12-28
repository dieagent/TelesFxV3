export const LOCALES = ["en", "ar", "hi", "ur"] as const;
export type Locale = (typeof LOCALES)[number];

const dict: Record<Locale, Record<string, string>> = {
  en: {
    welcome: "TELES FX V3",
    risk: "Signals are research, not guaranteed results. No trade is placed for you.",
    menu: "Main desk",
    unavailable: "Live data is unavailable right now.",
  },
  ar: {
    welcome: "TELES FX V3",
    risk: "الإشارات بحث وليست نتائج مضمونة. لا يتم تنفيذ أي صفقة نيابة عنك.",
    menu: "القائمة الرئيسية",
    unavailable: "البيانات المباشرة غير متاحة الآن.",
  },
  hi: {
    welcome: "TELES FX V3",
    risk: "सिग्नल रिसर्च हैं, गारंटीड परिणाम नहीं। आपके लिए कोई ट्रेड नहीं लगाया जाता।",
    menu: "मुख्य मेनू",
    unavailable: "लाइव डेटा अभी उपलब्ध नहीं है।",
  },
  ur: {
    welcome: "TELES FX V3",
    risk: "سگنلز تحقیق ہیں، ضمانتی نتائج نہیں۔ آپ کے لیے کوئی ٹریڈ نہیں لگایا جاتا۔",
    menu: "مرکزی مینو",
    unavailable: "لائیو ڈیٹا ابھی دستیاب نہیں۔",
  },
};

export function t(locale: string, key: string): string {
  const lang = (LOCALES as readonly string[]).includes(locale) ? (locale as Locale) : "en";
  return dict[lang][key] ?? dict.en[key] ?? key;
}
