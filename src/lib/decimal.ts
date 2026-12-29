export type DecimalInput = string | number | bigint;

type Parts = { coefficient: bigint; scale: number };

const POWERS: bigint[] = [1n];
function pow10(power: number): bigint {
  if (!Number.isInteger(power) || power < 0 || power > 1000) throw new RangeError("Invalid decimal scale.");
  while (POWERS.length <= power) POWERS.push(POWERS[POWERS.length - 1]! * 10n);
  return POWERS[power]!;
}

function normalize(parts: Parts): Parts {
  let { coefficient, scale } = parts;
  if (coefficient === 0n) return { coefficient: 0n, scale: 0 };
  while (scale > 0 && coefficient % 10n === 0n) {
    coefficient /= 10n;
    scale -= 1;
  }
  return { coefficient, scale };
}

function parse(value: DecimalInput): Parts {
  const raw = typeof value === "bigint" ? value.toString() : String(value);
  const match = raw.trim().match(/^([+-]?)(\d+)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/);
  if (!match) throw new TypeError(`Invalid decimal value: ${raw}`);
  const sign = match[1] === "-" ? -1n : 1n;
  const fraction = match[3] ?? "";
  const exponent = Number(match[4] ?? 0);
  if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > 1000) throw new RangeError("Decimal exponent out of range.");
  let coefficient = BigInt((match[2] ?? "0") + fraction) * sign;
  let scale = fraction.length - exponent;
  if (scale < 0) {
    coefficient *= pow10(-scale);
    scale = 0;
  }
  return normalize({ coefficient, scale });
}

function align(a: Parts, b: Parts): [bigint, bigint, number] {
  const scale = Math.max(a.scale, b.scale);
  return [a.coefficient * pow10(scale - a.scale), b.coefficient * pow10(scale - b.scale), scale];
}

function format(parts: Parts): string {
  const value = normalize(parts);
  if (value.coefficient === 0n) return "0";
  const negative = value.coefficient < 0n;
  const digits = (negative ? -value.coefficient : value.coefficient).toString();
  const padded = value.scale === 0 ? digits : digits.padStart(value.scale + 1, "0");
  const whole = value.scale === 0 ? padded : padded.slice(0, -value.scale);
  const fraction = value.scale === 0 ? "" : padded.slice(-value.scale);
  return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
}

export function decimal(value: DecimalInput): string {
  return format(parse(value));
}

export function decimalAdd(a: DecimalInput, b: DecimalInput): string {
  const left = parse(a);
  const right = parse(b);
  const [x, y, scale] = align(left, right);
  return format({ coefficient: x + y, scale });
}

export function decimalSub(a: DecimalInput, b: DecimalInput): string {
  const left = parse(a);
  const right = parse(b);
  const [x, y, scale] = align(left, right);
  return format({ coefficient: x - y, scale });
}

export function decimalMul(a: DecimalInput, b: DecimalInput): string {
  const left = parse(a);
  const right = parse(b);
  return format({ coefficient: left.coefficient * right.coefficient, scale: left.scale + right.scale });
}

export function decimalDiv(a: DecimalInput, b: DecimalInput, precision = 24): string {
  const left = parse(a);
  const right = parse(b);
  if (right.coefficient === 0n) throw new RangeError("Division by zero.");
  const negative = (left.coefficient < 0n) !== (right.coefficient < 0n);
  const numerator = (left.coefficient < 0n ? -left.coefficient : left.coefficient) *
    pow10(right.scale + precision);
  const denominator = (right.coefficient < 0n ? -right.coefficient : right.coefficient) *
    pow10(left.scale);
  let quotient = numerator / denominator;
  const remainder = numerator % denominator;
  if (remainder * 2n >= denominator) quotient += 1n;
  return format({ coefficient: negative ? -quotient : quotient, scale: precision });
}

export function decimalCompare(a: DecimalInput, b: DecimalInput): number {
  const [x, y] = align(parse(a), parse(b));
  return x < y ? -1 : x > y ? 1 : 0;
}

export function decimalMin(a: DecimalInput, b: DecimalInput): string {
  return decimalCompare(a, b) <= 0 ? decimal(a) : decimal(b);
}

export function decimalMax(a: DecimalInput, b: DecimalInput): string {
  return decimalCompare(a, b) >= 0 ? decimal(a) : decimal(b);
}

export function decimalToNumber(value: DecimalInput): number {
  const result = Number(decimal(value));
  if (!Number.isFinite(result)) throw new RangeError("Decimal value is outside the JavaScript number range.");
  return result;
}
