/** Landing page wording. Every line needs both languages. Keep it short. */

import type { DemoType } from "./demo-logos";

interface StartCopy {
  signIn: string;
  langToggle: string;
  h1: [string, string];
  sub: string;
  cta: string;
  /** Short answers under the first button */
  easy: string[];
  waMessage: string;
  demo: {
    typeLabel: string;
    types: Record<DemoType, string>;
    cardLine: string;
    plusOne: string;
    notes: Record<DemoType, string>;
    stamp: string;
    done: string;
    restart: string;
  };
  how: {
    title: string;
    shop: string;
    scan: { title: string; body: string; poster: string };
    stamps: { title: string; body: string; gift: string };
    remind: { title: string; body: string; now: string; note: string; left: string };
  };
  shop: {
    title: string;
    counter: { title: string; body: string; alt: string };
    owner: { title: string; body: string; point: string; saved: string; who: string };
  };
  rhythm: {
    title: string;
    chartLabel: string;
    today: string;
    late: { name: string; habit: string; status: string };
    onTime: { name: string; habit: string; status: string };
  };
  price: { title: string; body: string };
  fit: { noTitle: string; no: string[]; yesTitle: string; yes: string[] };
  faq: { title: string; items: { q: string; a: string }[] };
  final: { title: string; line: string; shop: string; card: string; gift: string };
  footer: { customer: string; signUp: string };
}

const ar: StartCopy = {
  signIn: "دخول",
  langToggle: "EN",
  h1: ["زبونك", "يرجعلك تاني"],
  sub: "كارت على موبايله باسم محلك. كل زيارة بختم، ولما يكمّل ليه هدية.",
  cta: "كلّمنا على واتساب",
  easy: ["من غير تنزيل برنامج", "من غير أجهزة", "موبايلك كفاية"],
  waMessage: "صباح الخير، عايز أعرف سعر برنامج «تاني».\nاسمي: \nاسم المحل: \nعدد الموظفين: ",
  demo: {
    typeLabel: "نوع المحل",
    types: { barbershop: "حلاق", cafe: "كافيه", restaurant: "مطعم", car_wash: "مغسلة عربيات" },
    cardLine: "كل زيارة بختم",
    plusOne: "+1 ختم",
    notes: {
      barbershop: "وحشتنا! ختمك الجاي مستنيك.",
      cafe: "قهوتك مستنياك النهارده.",
      restaurant: "وحشتنا! مستنيينك على الغدا.",
      car_wash: "عربيتك وحشتنا. مستنيينك.",
    },
    stamp: "اختم زيارة",
    done: "الكارت كمل، والهدية جاهزة.",
    restart: "ابدأ كارت جديد",
  },
  how: {
    title: "بيشتغل إزاي؟",
    shop: "كافيه",
    scan: { title: "الزبون يمسح الكود", body: "الكارت يفتح على موبايله.", poster: "امسح الكود" },
    stamps: { title: "كل زيارة بختم", body: "يكمّل الكارت، ياخد هديته.", gift: "هديتك جاهزة" },
    remind: {
      title: "لو اتأخر، نفكّره",
      body: "تذكير يوصله على موبايله.",
      now: "دلوقتي",
      note: "قهوتك مستنياك النهارده.",
      left: "باقي زيارة واحدة",
    },
  },
  shop: {
    title: "في محلك",
    counter: {
      title: "الكود على الكاونتر",
      body: "الزبون يمسحه وهو واقف.",
      alt: "لوحة صفرا عليها كود QR على كاونتر كافيه",
    },
    owner: {
      title: "وانت تختم بموبايلك",
      body: "وجّهه على كارت الزبون، والختم يتسجّل.",
      point: "امسح كارت الزبون",
      saved: "الختم اتسجّل",
      who: "أحمد، 4 من 5",
    },
  },
  rhythm: {
    title: "بنعرف كل زبون بييجي كل قد إيه، ونفكّره في وقته.",
    chartLabel: "مثال: زبون بييجي كل أسبوعين واتأخر فوصله تذكير، وزبون بييجي كل شهر ولسه في ميعاده.",
    today: "النهارده",
    late: { name: "أحمد", habit: "كل أسبوعين", status: "اتأخر، نفكّره" },
    onTime: { name: "كريم", habit: "كل شهر", status: "لسه في ميعاده، نسيبه" },
  },
  price: { title: "بكام؟", body: "ابعتلنا اسمك واسم محلك وعندك كام موظف، ونقولك السعر على واتساب." },
  fit: {
    noTitle: "مش هنقدر نساعدك لو",
    no: [
      "زباينك بييجوا مرة في العمر ومش محتاجهم يرجعوا.",
      "مش ناوي تدّي هدية لحد. من غير هدية، الزبون هيجمّع ليه؟",
      "الشغل نفسه مزعّل الزباين. صلّح ده الأول، وبعدين كلّمنا.",
    ],
    yesTitle: "هنقدر نساعدك لو",
    yes: [
      "عندك محل حلاقة أو كافيه أو مطعم أو مغسلة عربيات، والزبون المفروض ييجي كل شوية.",
      "شغلك حلو والناس بتمشي مبسوطة، بس مش كلهم بيرجعوا.",
      "عايز تعرف مين غاب من غير كشكول ولا حفظ أسامي.",
    ],
  },
  faq: {
    title: "اللي بيدور في دماغك دلوقتي",
    items: [
      { q: "الزبون لازم ينزّل برنامج؟", a: "لأ. يمسح الكود ويكتب رقمه، والكارت يفتح على طول." },
      {
        q: "الهدايا هتخسّرني؟",
        a: "انت اللي بتختار الهدية وبتحدد بعد كام زيارة. اختار حاجة ماتكلّفكش كتير وتفرّحه.",
      },
      { q: "محتاج أجهزة؟", a: "لأ. موبايلك كفاية، والكود مطبوع عندك في المحل." },
      {
        q: "لو الزبون غيّر موبايله، أختامه تضيع؟",
        a: "لأ، أختامه محفوظة عندك برقمه. ابعتله الكارت على الموبايل الجديد ويكمّل عادي.",
      },
    ],
  },
  final: { title: "يلا نعمل كارت لمحلك", line: "رسالة واحدة على واتساب، ونبدأ.", shop: "محلك", card: "كل زيارة بختم", gift: "هدية من اختيارك" },
  footer: { customer: "معاك كارت في محل؟", signUp: "سجّل محلك بنفسك" },
};

const en: StartCopy = {
  signIn: "Sign in",
  langToggle: "عربي",
  h1: ["Customers", "who come back"],
  sub: "A card on their phone with your shop's name. Every visit is a stamp, and a full card is a gift.",
  cta: "Message us on WhatsApp",
  easy: ["No app to install", "No equipment", "Your phone is enough"],
  waMessage: "Good morning, I'd like to know the price of Tany.\nMy name: \nShop name: \nNumber of staff: ",
  demo: {
    typeLabel: "Shop type",
    types: { barbershop: "Barber", cafe: "Café", restaurant: "Restaurant", car_wash: "Car wash" },
    cardLine: "Every visit is a stamp",
    plusOne: "+1 stamp",
    notes: {
      barbershop: "We miss you! Your next stamp is waiting.",
      cafe: "Your coffee is waiting today.",
      restaurant: "We miss you! Come by for lunch.",
      car_wash: "We miss your car. Come on by.",
    },
    stamp: "Stamp a visit",
    done: "Card complete. The gift is ready.",
    restart: "Start a new card",
  },
  how: {
    title: "How does it work?",
    shop: "Café",
    scan: { title: "They scan the code", body: "The card opens on their phone.", poster: "Scan me" },
    stamps: { title: "Every visit is a stamp", body: "A full card gets a gift.", gift: "Your gift is ready" },
    remind: {
      title: "If they're late, we remind them",
      body: "A reminder lands on their phone.",
      now: "now",
      note: "Your coffee is waiting today.",
      left: "1 visit left",
    },
  },
  shop: {
    title: "In your shop",
    counter: {
      title: "The code on your counter",
      body: "Customers scan it while they wait.",
      alt: "A yellow sign with a QR code on a café counter",
    },
    owner: {
      title: "You stamp with your phone",
      body: "Point it at their card and the stamp is saved.",
      point: "Scan the customer's card",
      saved: "Stamp saved",
      who: "Ahmed, 4 of 5",
    },
  },
  rhythm: {
    title: "We learn how often each customer comes, and remind them on time.",
    chartLabel:
      "Example: a customer who comes every two weeks is late and gets a reminder; a customer who comes monthly is still on time.",
    today: "Today",
    late: { name: "Ahmed", habit: "Every 2 weeks", status: "Late, so we remind him" },
    onTime: { name: "Karim", habit: "Every month", status: "On time, so we leave him alone" },
  },
  price: {
    title: "How much?",
    body: "Send us your name, your shop's name and how many staff you have, and we'll tell you the price on WhatsApp.",
  },
  fit: {
    noTitle: "We can't help you if",
    no: [
      "Your customers come once in a lifetime and you don't need them back.",
      "You don't plan to give anyone a gift. Without one, why would they collect?",
      "Customers are unhappy with the work itself. Fix that first, then message us.",
    ],
    yesTitle: "We can help you if",
    yes: [
      "You run a barbershop, café, restaurant or car wash, and customers should be coming back regularly.",
      "Your work is good and people leave happy, but they don't all return.",
      "You want to know who's missing without a notebook or memorizing names.",
    ],
  },
  faq: {
    title: "What you're thinking right now",
    items: [
      { q: "Does the customer need an app?", a: "No. They scan the code, type their number, and the card opens." },
      {
        q: "Will the gifts cost me money?",
        a: "You choose the gift and how many visits it takes. Pick something that costs you little and makes them happy.",
      },
      { q: "Do I need special equipment?", a: "No. Your phone is enough, with the code printed in your shop." },
      {
        q: "If a customer changes phone, do they lose their stamps?",
        a: "No. Their stamps are saved with you under their number. Send the card to the new phone and they carry on.",
      },
    ],
  },
  final: { title: "Let's make your shop's card", line: "One WhatsApp message, and we start.", shop: "Your shop", card: "Visit card", gift: "A gift you choose" },
  footer: { customer: "Have a card?", signUp: "Register your shop" },
};

export const START_COPY = { ar, en };
