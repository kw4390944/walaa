/** Landing page wording. Every line needs both languages. Keep it short. */

interface StartCopy {
  signIn: string;
  langToggle: string;
  h1: [string, string];
  sub: string;
  cta: string;
  waMessage: string;
  demo: {
    typeLabel: string;
    types: Record<"barbershop" | "salon" | "cafe" | "restaurant" | "car_wash", string>;
    cardLine: string;
    shop: string;
    stamp: string;
    done: string;
    restart: string;
  };
  how: {
    title: string;
    scan: { title: string; body: string; poster: string; card: string };
    stamps: { title: string; body: string; gift: string };
    remind: { title: string; body: string; now: string; notes: { shop: string; text: string }[] };
  };
  rhythm: {
    title: [string, string];
    body: string;
    chartLabel: string;
    today: string;
    late: { name: string; habit: string; status: string };
    onTime: { name: string; habit: string; status: string };
  };
  price: { title: string; body: string };
  fit: { noTitle: string; no: string[]; yesTitle: string; yes: string[] };
  faq: { title: string; items: { q: string; a: string }[] };
  final: { title: string; line: string };
  footer: { customer: string; signUp: string };
}

const ar: StartCopy = {
  signIn: "دخول",
  langToggle: "EN",
  h1: ["زبونك", "يرجعلك تاني"],
  sub: "كارت على موبايله باسم محلك. كل زيارة بختم، ولما يكمّل ليه هدية.",
  cta: "كلّمنا على واتساب",
  waMessage: "صباح الخير، عايز أعرف سعر برنامج «تاني».\nاسمي: \nاسم المحل: \nعدد الموظفين: ",
  demo: {
    typeLabel: "نوع المحل",
    types: { barbershop: "حلاق", salon: "صالون", cafe: "كافيه", restaurant: "مطعم", car_wash: "غسيل عربيات" },
    cardLine: "كل زيارة بختم",
    shop: "محلك",
    stamp: "اختم زيارة",
    done: "الكارت كمل، والهدية جاهزة.",
    restart: "ابدأ كارت جديد",
  },
  how: {
    title: "بيشتغل إزاي؟",
    scan: {
      title: "الزبون يمسح الكود",
      body: "الكارت يفتح على موبايله على طول.",
      poster: "امسح الكود",
      card: "محلك",
    },
    stamps: { title: "كل زيارة بختم", body: "يكمّل الكارت، ياخد هديته.", gift: "هديتك جاهزة" },
    remind: {
      title: "لو اتأخر، نفكّره",
      body: "تذكير يوصله على موبايله.",
      now: "دلوقتي",
      notes: [
        { shop: "باربر كلوب", text: "وحشتنا! ختمك الجاي مستنيك." },
        { shop: "روست لاب", text: "قهوتك مستنياك النهارده." },
      ],
    },
  },
  rhythm: {
    title: ["الزبون مش زعلان منك.", "ده نسيك."],
    body: "«تاني» بيعرف كل زبون بييجي كل قد إيه، ويفكّره في وقته.",
    chartLabel: "مثال: زبون بييجي كل أسبوعين واتأخر فوصله تذكير، وزبون بييجي كل شهر ولسه في ميعاده.",
    today: "النهارده",
    late: { name: "أحمد", habit: "كل أسبوعين", status: "اتأخر، نفكّره" },
    onTime: { name: "كريم", habit: "كل شهر", status: "لسه في ميعاده، نسيبه" },
  },
  price: { title: "بكام؟", body: "ابعتلنا اسمك واسم محلك وعندك كام موظف، ونقولك السعر على واتساب." },
  fit: {
    noTitle: "«تاني» مش ليك لو",
    no: [
      "زباينك بييجوا مرة في العمر ومش محتاجهم يرجعوا.",
      "مش ناوي تدّي هدية لحد. من غير هدية، الزبون هيجمّع ليه؟",
      "الشغل نفسه مزعّل الزباين. صلّح ده الأول، وبعدين كلّمنا.",
    ],
    yesTitle: "«تاني» ليك لو",
    yes: [
      "عندك محل حلاقة أو صالون أو كافيه أو مطعم أو غسيل عربيات، والزبون المفروض ييجي كل شوية.",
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
  final: { title: "يلا نعمل كارت لمحلك", line: "رسالة واحدة على واتساب، ونبدأ." },
  footer: { customer: "معاك كارت في محل؟", signUp: "سجّل محلك بنفسك" },
};

const en: StartCopy = {
  signIn: "Sign in",
  langToggle: "عربي",
  h1: ["Customers", "who come back"],
  sub: "A card on their phone with your shop's name. Every visit is a stamp, and a full card is a gift.",
  cta: "Message us on WhatsApp",
  waMessage: "Good morning, I'd like to know the price of Tany.\nMy name: \nShop name: \nNumber of staff: ",
  demo: {
    typeLabel: "Shop type",
    types: { barbershop: "Barber", salon: "Salon", cafe: "Café", restaurant: "Restaurant", car_wash: "Car wash" },
    cardLine: "Every visit is a stamp",
    shop: "Your shop",
    stamp: "Stamp a visit",
    done: "Card complete. The gift is ready.",
    restart: "Start a new card",
  },
  how: {
    title: "How does it work?",
    scan: {
      title: "They scan the code",
      body: "The card opens on their phone right away.",
      poster: "Scan me",
      card: "Your shop",
    },
    stamps: { title: "Every visit is a stamp", body: "They fill the card, they get their gift.", gift: "Your gift is ready" },
    remind: {
      title: "If they're late, we remind them",
      body: "A reminder lands on their phone.",
      now: "now",
      notes: [
        { shop: "Barber Club", text: "We miss you! Your next stamp is waiting." },
        { shop: "Roast Lab", text: "Your coffee is waiting today." },
      ],
    },
  },
  rhythm: {
    title: ["They're not upset with you.", "They just forgot."],
    body: "Tany learns how often each customer comes, and reminds them at the right time.",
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
    noTitle: "Tany is not for you if",
    no: [
      "Your customers come once in a lifetime and you don't need them back.",
      "You don't plan to give anyone a gift. Without one, why would they collect?",
      "Customers are unhappy with the work itself. Fix that first, then message us.",
    ],
    yesTitle: "Tany is for you if",
    yes: [
      "You run a barbershop, salon, café, restaurant or car wash, and customers should be coming back regularly.",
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
  final: { title: "Let's make your shop's card", line: "One WhatsApp message, and we start." },
  footer: { customer: "Have a card at a shop?", signUp: "Register your shop yourself" },
};

export const START_COPY = { ar, en };
