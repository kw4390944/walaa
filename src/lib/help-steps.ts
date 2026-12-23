import type { StaffPermission } from "@/lib/types";

type Pair = { ar: string; en: string };

export interface HelpStep {
  /** Also the name of its video: public/help/<id>-ar.mp4 and -en.mp4 (+ .jpg) */
  id: string;
  title: Pair;
  lines: Pair[];
  /** Who sees it: a permission, or only the owner of a shop with staff accounts */
  needs: StaffPermission | "team";
}

/** The "How to" page. The videos are recorded from the app itself: tests/e2e/record-help.js */
export const HELP_STEPS: HelpStep[] = [
  {
    id: "stamp",
    needs: "stamp",
    title: { ar: "إزاي أختم لزبون؟", en: "How do I stamp a customer?" },
    lines: [
      { ar: "دوس «ختم»، وبعدين «بالرقم».", en: "Open Stamp, then tap By number." },
      { ar: "اكتب آخر 4 أرقام واختار الزبون.", en: "Type the last 4 digits and pick the customer." },
      { ar: "دوس زرار الختم. أو صوّر كارته بالكاميرا.", en: "Tap the stamp button. Or scan their card with the camera." },
    ],
  },
  {
    id: "code",
    needs: "stamp",
    title: { ar: "إزاي الزبون يختم من كود المحل؟", en: "How does a customer stamp from the shop code?" },
    lines: [
      { ar: "في صفحة الختم دوس «كود المحل».", en: "On the stamp page tap Shop code." },
      { ar: "الزبون يصوّر الكود بكاميرا موبايله، والختم ينزل لوحده.", en: "The customer scans it with their phone camera and the stamp is added." },
      { ar: "الكود بيتغير كل شوية، فمينفعش يتصوّر ويتبعت.", en: "The code keeps changing, so a photo of it is no use later." },
    ],
  },
  {
    id: "gift",
    needs: "redeem",
    title: { ar: "إزاي أسلّم الهدية؟", en: "How do I give a gift?" },
    lines: [
      { ar: "افتح الزبون اللي جنبه علامة الهدية.", en: "Open the customer with the gift mark." },
      { ar: "دوس «سلّم»، وبعدين «سلّمتها».", en: "Tap Give, then Given." },
      { ar: "لو دوست غلط، دوس «رجوع».", en: "Pressed by mistake? Tap Undo." },
    ],
  },
  {
    id: "new",
    needs: "add_customers",
    title: { ar: "إزاي أضيف زبون من غير ما يصوّر؟", en: "How do I add a customer without a scan?" },
    lines: [
      { ar: "في صفحة الختم دوس «زبون جديد».", en: "On the stamp page tap New customer." },
      { ar: "اكتب رقمه واسمه واحفظ.", en: "Type their number and name, then save." },
    ],
  },
  {
    id: "poster",
    needs: "edit_settings",
    title: { ar: "إزاي أطبع بوستر المحل؟", en: "How do I print the shop poster?" },
    lines: [
      { ar: "من «المزيد» افتح «البوستر».", en: "From More, open Poster." },
      { ar: "اختار المقاس واللون.", en: "Choose the size and colour." },
      { ar: "نزّل الملف أو اطبعه، وعلّقه جنب الكاشير.", en: "Download or print it, and hang it by the till." },
    ],
  },
  {
    id: "card",
    needs: "edit_settings",
    title: { ar: "إزاي أغيّر الهدية أو عدد الأختام؟", en: "How do I change the gift or the number of stamps?" },
    lines: [
      { ar: "افتح صفحة «الكارت».", en: "Open the Card page." },
      { ar: "غيّر الهدية أو العدد.", en: "Change the gift or the number." },
      { ar: "دوس «حفظ». مفيش حاجة بتتغير قبل الحفظ.", en: "Tap Save. Nothing changes before that." },
    ],
  },
  {
    id: "team",
    needs: "team",
    title: { ar: "إزاي أضيف موظف؟", en: "How do I add a staff member?" },
    lines: [
      { ar: "من «المزيد» افتح «الفريق».", en: "From More, open Team." },
      { ar: "اكتب اسمه وإيميله، واختار يقدر يعمل إيه.", en: "Type their name and email, and choose what they can do." },
      { ar: "ابعت له الإيميل وكلمة المرور.", en: "Send them the email and password." },
    ],
  },
  {
    id: "whatsapp",
    needs: "send_reminders",
    title: { ar: "إزاي أبعت لزبون على واتساب؟", en: "How do I message a customer on WhatsApp?" },
    lines: [
      { ar: "من «الزباين» افتح الزبون.", en: "Open the customer from Customers." },
      { ar: "دوس «واتساب»: الرسالة بتتكتب لوحدها.", en: "Tap WhatsApp: the message is already written." },
      { ar: "ابعتها، وارجع قول إنك بعتها.", en: "Send it, then come back and say you sent it." },
    ],
  },
];
