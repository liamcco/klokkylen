export function requiredText(value: string, message: string) {
  return value.trim() ? undefined : message;
}

export function wholeNumber(value: string, min: number, max: number, required = true) {
  if (!value.trim()) return required ? "Ange ett antal." : undefined;
  const number = Number(value);
  if (!/^\d+$/.test(value.trim()) || number < min || number > max) {
    return `Ange ett heltal mellan ${min} och ${max}.`;
  }
}

export function decimal(value: string, { label, places = 2, min = 0, max = Infinity, required = false }: {
  label: string;
  places?: number;
  min?: number;
  max?: number;
  required?: boolean;
}) {
  const text = value.trim().replace(",", ".");
  if (!text) return required ? `Ange ${label}.` : undefined;
  const number = Number(text);
  if (!new RegExp(`^\\d+(\\.\\d{1,${places}})?$`).test(text) || !Number.isFinite(number) || number < min || number > max) {
    return `Ange ${label} med ett giltigt värde och högst ${places} decimal${places === 1 ? "" : "er"}.`;
  }
}
