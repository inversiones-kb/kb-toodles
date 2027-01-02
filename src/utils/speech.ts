// Words a transcriber gets wrong unless told about them: our stores and what we sell.
export const STORE_WORDS = [
  "Toodles", "La Fría", "Colón", "cuadre", "descuadre", "punto de venta", "pago móvil",
  "foami", "lapicero", "Pointer", "lápiz", "Mongol", "resma", "cartulina", "papel contact",
  "Primavera", "Bernice", "sacapunta", "silicón", "morral", "juguetería", "papelería", "bisutería",
];

/** An answer as it should be read aloud: money said in words, no symbols. */
export function speakable(text: string): string {
  return text
    .replace(/([-−])\s?(\$|Bs\.?)\s?/g, "menos $2 ")
    .replace(/\+\s?(\$|Bs\.?)\s?/g, "más $1 ")
    .replace(/\$\s?(\d+(?:\.\d{3})*(?:,\d+)?)/g, "$1 pesos")
    .replace(/\bBs\.?\s?(\d+(?:\.\d{3})*(?:,\d+)?)/g, "$1 bolívares")
    .replace(/[*_#"“”]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** What the voice agent says on connecting. Besides telling her it is ready, it starts the sound while the app is on
 *  screen: a call that never played anything goes dead in the background (seen on her phone, 2027-01-02). */
export const VOICE_GREETING = "Dime.";
