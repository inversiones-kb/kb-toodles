// A typed amount spelled out, so an extra group of zeros is obvious: "cinco millones…" is not "cinco mil…".

/** Mobile payments from this amount on (Bs) ask for a confirmation; real ones rarely pass 120.000. */
export const HIGH_MOBILE_PAYMENT_BS = 150000;

const SMALL = [
  "cero", "un", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez", "once", "doce", "trece",
  "catorce", "quince", "dieciséis", "diecisiete", "dieciocho", "diecinueve", "veinte", "veintiún", "veintidós",
  "veintitrés", "veinticuatro", "veinticinco", "veintiséis", "veintisiete", "veintiocho", "veintinueve",
];
const TENS = ["", "", "", "treinta", "cuarenta", "cincuenta", "sesenta", "setenta", "ochenta", "noventa"];
const HUNDREDS = ["", "ciento", "doscientos", "trescientos", "cuatrocientos", "quinientos", "seiscientos", "setecientos", "ochocientos", "novecientos"];

/** 1 to 999, in the form that goes before a noun ("un", "veintiún"). */
function below1000(n: number): string {
  if (n === 100) return "cien";
  const rest = n % 100;
  const tens = rest < 30 ? (rest ? SMALL[rest] : "") : TENS[Math.floor(rest / 10)] + (rest % 10 ? ` y ${SMALL[rest % 10]}` : "");
  return [HUNDREDS[Math.floor(n / 100)], tens].filter(Boolean).join(" ");
}

/** "ocho mil quinientos bolívares con 50 céntimos". Empty for what it can't spell. */
export function bolivaresInWords(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0 || amount >= 1e9) return "";
  const total = Math.round(amount * 100);
  const whole = Math.floor(total / 100);
  const cents = total % 100;
  const millions = Math.floor(whole / 1e6);
  const thousands = Math.floor((whole % 1e6) / 1000);
  const units = whole % 1000;
  const words = [
    millions ? (millions === 1 ? "un millón" : `${below1000(millions)} millones`) : "",
    thousands ? (thousands === 1 ? "mil" : `${below1000(thousands)} mil`) : "",
    units ? below1000(units) : "",
  ].filter(Boolean).join(" ") || "cero";
  const noun = whole === 1 ? "bolívar" : millions && !thousands && !units ? "de bolívares" : "bolívares";
  return `${words} ${noun}${cents ? ` con ${cents} céntimos` : ""}`;
}
