export type PasswordProblem = "SHORT" | "LONG" | "COMMON" | "PERSONAL";

export const MIN_PASSWORD = 8;
const MAX_PASSWORD = 72;

/** Often-used passwords of 8 or more characters (shorter ones are refused anyway). Compared after simplify(). */
const COMMON = new Set(
  `password passw0rd p4ssword password1 passw0rd1 password123 password1234 mypassword welcome1 welcome123 letmein1 letmein123
  iloveyou iloveyou1 iloveyou2 ilovegod princess princess1 sunshine sunshine1 football football1 baseball baseball1 basketball
  superman superman1 batman123 spiderman pokemon1 master123 dragon123 monkey123 shadow123 michael1 jordan23 whatever trustno1
  starwars computer computer1 internet samsung1 samsung123 iphone123 facebook facebook1 instagram whatsapp google123 gmail123
  admin123 admin1234 admin12345 administrator root1234 test1234 test12345 testtest user1234 guest123 changeme default1 secret123
  qwerty12 qwerty123 qwerty1234 qwertyui qwertyuiop asdfghjk asdfghjkl asdf1234 zxcvbnm1 zxcvbnm123 1q2w3e4r 1q2w3e4r5t 1qaz2wsx
  qazwsxedc q1w2e3r4 q1w2e3r4t5 abc12345 abcd1234 abcde123 a1b2c3d4 aa123456 a1234567 a12345678 abc123456 aaa12345 zaq12wsx
  egypt123 egypt2024 egypt2025 egypt2026 masr1234 cairo123 ahly1907 alahly1907 zamalek1911 alahly123 zamalek123 elahly123
  mohamed1 mohamed123 mohammed1 mohammed123 mohamed12 ahmed123 ahmed1234 ahmed12345 mahmoud1 mahmoud123 mostafa1 mostafa123
  mustafa1 mustafa123 ali12345 hassan123 omar1234 youssef1 youssef123 ibrahim1 ibrahim123 khaled123 bismillah allahakbar alhamdulillah
  habibi123 habibty1 loveyou1 mylove123 11223344 12344321 12121212 10203040 147258369 159357258 123654789 741852963 789456123 987654321
  0123456789 1234567890 9876543210 12345678910 123123123 112233445566 14725836 15935728 tany1234 taany123`.split(/\s+/),
);

const ascii = (s: string) =>
  s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

const simplify = (s: string) => ascii(s).toLowerCase().trim();
const bare = (s: string) => simplify(s).replace(/[^\p{L}\p{N}]/gu, "");

/** 12345678, abcdefgh, 87654321 */
function isRun(s: string): boolean {
  const step = s.charCodeAt(1) - s.charCodeAt(0);
  if (Math.abs(step) > 1) return false;
  for (let i = 1; i < s.length; i++) {
    const d = s.charCodeAt(i) - s.charCodeAt(i - 1);
    // 1234567890 goes back to zero at the end
    if (d !== step && !(step === 1 && s[i] === "0" && s[i - 1] === "9")) return false;
  }
  return true;
}

/**
 * Is this good enough as a NEW password? null when it is. Never ask this when somebody
 * signs in: accounts made before keep the password they have.
 */
export function passwordProblem(
  password: string,
  who: { email?: string | null; phone?: string | null; shopName?: string | null } = {},
): PasswordProblem | null {
  if (password.length < MIN_PASSWORD) return "SHORT";
  if (new TextEncoder().encode(password).length > MAX_PASSWORD) return "LONG";
  const p = simplify(password);
  const b = bare(password);
  if (COMMON.has(p) || COMMON.has(b) || isRun(p) || /^(.{1,4})\1+$/.test(p)) return "COMMON";

  const email = simplify(who.email ?? "");
  const local = bare(email.split("@")[0]);
  if (email && (p === email || b === bare(email) || (local.length >= 4 && b === local))) return "PERSONAL";
  const phone = ascii(who.phone ?? "").replace(/\D/g, "").replace(/^0+/, "").replace(/^20(?=1)/, "");
  if (phone.length >= 8 && b.replace(/^0+/, "").replace(/^20(?=1)/, "") === phone) return "PERSONAL";
  const shop = bare(who.shopName ?? "");
  if (shop.length >= 4 && b === shop) return "PERSONAL";
  return null;
}

export function passwordProblemText(problem: PasswordProblem, ar: boolean): string {
  switch (problem) {
    case "SHORT":
      return ar ? "كلمة المرور لازم تكون 8 حروف أو أرقام على الأقل" : "Use at least 8 characters";
    case "LONG":
      return ar ? "كلمة المرور طويلة زيادة" : "That password is too long";
    case "COMMON":
      return ar ? "كلمة المرور دي سهلة، حد ممكن يخمّنها. اختار واحدة تانية." : "That one is easy to guess. Choose another.";
    case "PERSONAL":
      return ar ? "ماتستخدمش رقمك أو إيميلك أو اسم المحل ككلمة مرور" : "Don't use your phone, email or shop name as the password";
  }
}
