/** Indian mobile numbers, stored as +91 and 10 digits. Numbers that start 00000 are for sample data. */
export function normalisePhone(input: string): string | null {
  const match = /^(?:\+?91|0)?([6-9]\d{9}|0{5}\d{5})$/.exec(input.replace(/[\s().-]/g, ""));
  return match ? `+91${match[1]}` : null;
}

/** "+919876543210" becomes "98765 43210", with a space that never breaks over two lines. */
export function showPhone(phone: string): string {
  const digits = phone.replace(/^\+91/, "");
  return `${digits.slice(0, 5)}\u00A0${digits.slice(5)}`;
}
