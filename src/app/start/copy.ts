/** Landing page wording. Every line needs both languages. */

interface StartCopy {
  signIn: string;
  langToggle: string;
  h1: [string, string];
  sub: string;
  cta: string;
  waMessage: (shop: string) => string;
  demo: {
    nameLabel: string;
    namePlaceholder: string;
    typeLabel: string;
    types: Record<"barbershop" | "salon" | "cafe" | "restaurant" | "car_wash", string>;
    cardLine: string;
    defaultShop: string;
    stamp: string;
    done: string;
    restart: string;
  };
  problem: { title: [string, string]; lines: string[] };
  calc: {
    title: string;
    bill: string;
    lost: string;
    currency: string;
    customers: string;
    result: string;
    year: (amount: string) => string;
    note: string;
  };
  how: { title: string; steps: { title: string; body: string }[] };
  reminders: {
    title: [string, string];
    body: string[];
    chartLabel: string;
    today: string;
    late: { name: string; habit: string; status: string };
    onTime: { name: string; habit: string; status: string };
    on: { label: string; body: string; now: string };
    off: { label: string; body: string; lateBy: string; send: string };
  };
  offer: {
    title: string;
    get: string;
    lose: string;
    items: { get: string; lose: string; plan?: boolean }[];
    somePlans: string;
    closing: string;
    priceTitle: string;
    /** Shown while the plan prices are still being decided */
    priceBody: string;
  };
  fit: { noTitle: string; no: string[]; yesTitle: string; yes: string[] };
  faq: { title: string; items: { q: string; a: string }[] };
  final: { title: [string, string]; line: string };
  footer: { customer: string; signUp: string };
}

const ar: StartCopy = {
  signIn: "دخول",
  langToggle: "EN",
  h1: ["زبونك", "يرجعلك تاني"],
  sub: "كارت أختام على موبايل الزبون، باسم محلك. كل زيارة بختم، ولما يكمّل ياخد هدية. ولو اتأخر عن ميعاده، هتعرف وتفكّره.",
  cta: "كلّمنا على واتساب",
  waMessage: (shop) =>
    shop
      ? `السلام عليكم، عندي محل اسمه ${shop} وعايز أعرف برنامج «تاني» هيشتغل عندي إزاي وبكام.`
      : "السلام عليكم، عندي محل وعايز أعرف برنامج «تاني» هيشتغل عندي إزاي وبكام.",
  demo: {
    nameLabel: "اكتب اسم محلك وشوف الكارت",
    namePlaceholder: "اسم المحل",
    typeLabel: "نوع المحل",
    types: { barbershop: "حلاق", salon: "صالون", cafe: "كافيه", restaurant: "مطعم", car_wash: "غسيل عربيات" },
    cardLine: "كل زيارة بختم",
    defaultShop: "محلك",
    stamp: "اختم زيارة",
    done: "الكارت كمل، والهدية جاهزة.",
    restart: "ابدأ كارت جديد",
  },
  problem: {
    title: ["الزبون اللي مارجعش مش زعلان منك.", "ده نسيك."],
    lines: [
      "دخل عندك، انبسط، ودفع، ومشي. بعدها الدنيا أخدته.",
      "وانت مش هتاخد بالك إنه غاب، عشان المحل فيه ناس وانت مشغول.",
    ],
  },
  calc: {
    title: "احسبها بنفسك",
    bill: "الزبون بيدفع كام في المرة؟",
    lost: "كام زبون مارجعش الشهر ده؟",
    currency: "جنيه",
    customers: "زبون",
    result: "فلوس مادخلتش محلك الشهر ده",
    year: (amount) => `لو كل شهر زي ده، يبقوا ${amount} جنيه في السنة.`,
    note: "حرّك الأرقام على حسب محلك. دي حسبتك انت، مش وعد مننا، ومحسوبة على زيارة واحدة لكل زبون.",
  },
  how: {
    title: "بيشتغل إزاي؟",
    steps: [
      {
        title: "الزبون يمسح الكود",
        body: "الكود محطوط عندك على الكاونتر. يمسحه بالكاميرا ويكتب رقمه، والكارت يفتح على موبايله. من غير برنامج ينزّله ولا باسورد يفتكره.",
      },
      {
        title: "كل زيارة بختم",
        body: "ييجي، ياخد ختم. يكمّل الكارت، ياخد الهدية اللي انت اخترتها بعدد الزيارات اللي انت حددته.",
      },
      {
        title: "لو اتأخر، نفكّره",
        body: "بعد تلات زيارات، «تاني» يعرف الزبون ده بييجي كل قد إيه. عدّى ميعاده وماجاش؟ يبقى وقت التذكير.",
      },
    ],
  },
  reminders: {
    title: ["الكارت الورق مايعرفش مين غاب.", "«تاني» يعرف."],
    body: [
      "فيه زبون بيحلق كل أسبوعين، وزبون بيحلق كل شهر. لو بعتّ للاتنين في نفس اليوم، هتزهّق واحد منهم.",
      "«تاني» بيتعلم ميعاد كل زبون لوحده، ويفكّره لما يتأخر عن عادته هو.",
    ],
    chartLabel: "مثال: زبون بييجي كل أسبوعين واتأخر فوصله تذكير، وزبون بييجي كل شهر ولسه في ميعاده.",
    today: "النهارده",
    late: { name: "أحمد", habit: "كل أسبوعين", status: "اتأخر، نفكّره" },
    onTime: { name: "كريم", habit: "كل شهر", status: "لسه في ميعاده، نسيبه" },
    on: {
      label: "الزبون مشغّل الإشعارات؟",
      body: "يوصله إشعار على موبايله، وانت ماتعملش حاجة.",
      now: "دلوقتي",
    },
    off: {
      label: "مش مشغّلها؟",
      body: "تلاقي اسمه عندك ورسالة الواتساب مكتوبة. دوسة تفتحها، وتبعت.",
      lateBy: "اتأخر عن ميعاده",
      send: "واتساب",
    },
  },
  offer: {
    title: "هتاخد إيه بالظبط؟",
    get: "هتاخد",
    lose: "وتخلص من",
    items: [
      { get: "كارت أختام باسم محلك على موبايل الزبون", lose: "الكارت الورق اللي بيضيع أو يتنسي في البيت" },
      { get: "تذكير لكل زبون على حسب عادته", lose: "إن الزبون ينساك وماحدش يفكّره" },
      { get: "قايمة بالزباين اللي اتأخروا", lose: "إنك ماتعرفش إن الزبون راح غير بعدها بكتير" },
      { get: "شغل النهارده قصاد نفس اليوم من الأسبوع اللي فات", lose: "إنك تقول «الشغل نايم» ومش عارف نايم قد إيه" },
      { get: "حساب لكل موظف، وسجل بكل ختم ومين عمله", plan: true, lose: "سؤال «مين اللي ضاف الختم ده؟» وماحدش يرد" },
      { get: "منيو بخدماتك، وهدايا كل واحدة بعدد أختام", plan: true, lose: "«بكام؟» و«أكسب إيه؟» كل شوية" },
    ],
    somePlans: "في بعض الباقات",
    closing: "كل ده بتشغّله من الموبايل اللي في إيدك.",
    priceTitle: "بكام؟",
    priceBody: "السعر على حسب الباقة. ابعتلنا اسم محلك وعندك كام موظف، ونقولك السعر واللي يناسبك.",
  },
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
      {
        q: "زبايني مالهمش في التكنولوجيا.",
        a: "بيعرف يبعت واتساب؟ يبقى هيعرف. يفتح الكاميرا على الكود ويكتب رقمه وخلاص. ولو مش عايز يعمل ده، سجّله انت برقمه.",
      },
      {
        q: "الزبون لازم ينزّل برنامج؟",
        a: "لأ. الكارت بيفتح من الكود على طول. لو معاه آيفون وعايز الإشعارات، يضيف الكارت على الشاشة الرئيسية الأول، والخطوات مكتوباله.",
      },
      {
        q: "والموظف لو ادّى أختام لصحابه؟",
        a: "كل ختم بيتسجل باسم اللي عمله وبالساعة. هتفتح السجل وتشوف. وانت اللي بتحدد كل موظف يقدر يعمل إيه.",
      },
      {
        q: "الكارت الورق أرخص.",
        a: "ممكن. بس الورق مش هيقولك مين بطّل ييجي، ومش هيفكّر حد. لو كل اللي محتاجه كارت يتختم، خليك على الورق.",
      },
      {
        q: "الهدايا هتخسّرني؟",
        a: "الهدية ليها تكلفة، آه. بس انت اللي بتختارها وبتحدد بكام ختم، والزبون مابياخدهاش غير بعد ما يكون جه كذا مرة. اختار حاجة ماتكلّفكش كتير وتفرّحه.",
      },
      {
        q: "محتاج أجهزة؟",
        a: "لأ. موبايلك، والكود مطبوع على ورقة. لا تابلت ولا ماكينة.",
      },
      {
        q: "لو الزبون غيّر موبايله، أختامه تضيع؟",
        a: "لأ، أختامه محفوظة عندك برقمه. ابعتله الكارت على واتساب، يفتحه من الموبايل الجديد ويكمّل عادي.",
      },
    ],
  },
  final: {
    title: ["فيه زبون ميعاده النهارده ومش هييجي.", "هتعرف؟"],
    line: "دوس، والرسالة مكتوبة جاهزة. ابعتها ونرد عليك بالسعر وتبدأ إزاي.",
  },
  footer: { customer: "معاك كارت في محل؟", signUp: "سجّل محلك بنفسك" },
};

const en: StartCopy = {
  signIn: "Sign in",
  langToggle: "عربي",
  h1: ["Customers", "who come back"],
  sub: "A stamp card on your customer's phone, with your shop's name on it. Every visit earns a stamp, and a full card earns a gift. Running late? You'll know, and you can remind them.",
  cta: "Message us on WhatsApp",
  waMessage: (shop) =>
    shop
      ? `Hi, my shop is called ${shop} and I'd like to know how Tany would work for me, and the price.`
      : "Hi, I have a shop and I'd like to know how Tany would work for me, and the price.",
  demo: {
    nameLabel: "Type your shop's name and see the card",
    namePlaceholder: "Shop name",
    typeLabel: "Shop type",
    types: { barbershop: "Barber", salon: "Salon", cafe: "Café", restaurant: "Restaurant", car_wash: "Car wash" },
    cardLine: "Every visit is a stamp",
    defaultShop: "Your shop",
    stamp: "Stamp a visit",
    done: "Card complete. The gift is ready.",
    restart: "Start a new card",
  },
  problem: {
    title: ["The customer who didn't come back isn't angry.", "They forgot you."],
    lines: [
      "They came in, liked it, paid and left. Then life got busy.",
      "You won't notice they're gone, because the shop has people in it and you're working.",
    ],
  },
  calc: {
    title: "Do the math yourself",
    bill: "What does a customer pay per visit?",
    lost: "How many didn't come back this month?",
    currency: "EGP",
    customers: "customers",
    result: "Money that didn't reach your shop this month",
    year: (amount) => `If every month looks like this, that's EGP ${amount} a year.`,
    note: "Move the numbers to match your shop. This is your own sum, not a promise from us, and it counts one visit per customer.",
  },
  how: {
    title: "How does it work?",
    steps: [
      {
        title: "The customer scans the code",
        body: "It sits on your counter. They scan it with their camera, type their number, and the card opens on their phone. No app to download, no password to remember.",
      },
      {
        title: "Every visit is a stamp",
        body: "They visit, they get a stamp. They fill the card, they get the gift you chose, after the number of visits you set.",
      },
      {
        title: "If they're late, they get a reminder",
        body: "After three visits, Tany knows how often this customer usually comes. Their usual day passed and they didn't show? Time for a reminder.",
      },
    ],
  },
  reminders: {
    title: ["A paper card can't tell you who's missing.", "Tany can."],
    body: [
      "One customer gets a haircut every two weeks. Another, once a month. Message both on the same day and you'll annoy one of them.",
      "Tany learns each customer's own rhythm and reminds them when they're late by their own habit.",
    ],
    chartLabel:
      "Example: a customer who comes every two weeks is late and gets a reminder; a customer who comes monthly is still on time.",
    today: "Today",
    late: { name: "Ahmed", habit: "Every 2 weeks", status: "Late, so we remind him" },
    onTime: { name: "Karim", habit: "Every month", status: "On time, so we leave him alone" },
    on: {
      label: "Customer has alerts on?",
      body: "They get a notification on their phone, and you do nothing.",
      now: "now",
    },
    off: {
      label: "Alerts off?",
      body: "You see their name with the WhatsApp message already written. One tap opens it, then you hit send.",
      lateBy: "Past his usual day",
      send: "WhatsApp",
    },
  },
  offer: {
    title: "What exactly do you get?",
    get: "You get",
    lose: "You get rid of",
    items: [
      { get: "A stamp card with your shop's name, on their phone", lose: "The paper card that gets lost or left at home" },
      { get: "A reminder timed to each customer's habit", lose: "Customers who forget you while nobody reminds them" },
      { get: "A list of customers who are running late", lose: "Finding out you lost someone long after they left" },
      { get: "Today next to the same day last week", lose: "Saying “it's slow” without knowing how slow" },
      { get: "An account for each staff member, and a log of who gave every stamp", plan: true, lose: "Asking “who added this stamp?” and hearing silence" },
      { get: "A menu of your services, and gifts priced in stamps", plan: true, lose: "“How much?” and “what do I get?” all day long" },
    ],
    somePlans: "on some plans",
    closing: "You run all of it from the phone in your hand.",
    priceTitle: "How much?",
    priceBody:
      "The price depends on the plan. Send your shop's name and how many staff you have, and we'll tell you the price and what fits.",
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
      {
        q: "My customers aren't good with tech.",
        a: "Can they send a WhatsApp? Then they can do this. Point the camera at the code, type a number, done. If they'd rather not, you add them by number.",
      },
      {
        q: "Does the customer need an app?",
        a: "No. The card opens straight from the code. On an iPhone, they add the card to their home screen first if they want notifications. The steps are on the card.",
      },
      {
        q: "What if my staff give stamps to their friends?",
        a: "Every stamp is recorded with who gave it and when. Open the log and look. You also decide what each person is allowed to do.",
      },
      {
        q: "Paper cards are cheaper.",
        a: "Maybe. But paper won't tell you who stopped coming, and it won't remind anyone. If all you need is something to stamp, stay with paper.",
      },
      {
        q: "Will the gifts cost me money?",
        a: "A gift has a cost, yes. But you choose it, you set how many stamps it takes, and nobody gets it before they've come in several times. Pick something cheap for you that feels good to them.",
      },
      {
        q: "Do I need special equipment?",
        a: "No. Your phone, and the code printed on a sheet of paper. No tablet, no machine.",
      },
      {
        q: "If a customer changes phone, do they lose their stamps?",
        a: "No. Their stamps are saved with you under their number. Send them the card on WhatsApp, they open it on the new phone and carry on.",
      },
    ],
  },
  final: {
    title: ["A regular is due today and won't show up.", "Will you know?"],
    line: "Tap, and the message is already written. Send it and we'll reply with the price and how to start.",
  },
  footer: { customer: "Have a card at a shop?", signUp: "Register your shop yourself" },
};

export const START_COPY = { ar, en };
