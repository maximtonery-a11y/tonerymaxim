// The plus is part of the model, including internal positions such as MB491+LP.
// Keep the original label for display and expand the sign only for keys and URLs.
export function okiModelIdentity(label: string): string {
  return label.includes("+") && /^oki[\s-]*[a-z]+\d[a-z0-9-]*\+[a-z0-9]*$/i.test(label.trim())
    ? label.replace("+", "-plus-") : label;
}

export function isOkiModel(label: string): boolean {
  return /^oki\s+[a-z]+\d[a-z0-9+-]*(?:\s+[a-z0-9-]+)?$/i.test(label);
}
