export type Rule = { source: string; port: number; mapped: number; auto: boolean };
export type Route = Rule & { destination: string };

export const validHost = (s: unknown): s is string =>
  typeof s === "string" && /^srv_[\w-]{1,128}$/.test(s);
export const validPort = (p: number) => Number.isInteger(p) && p >= 1 && p <= 65535;
export const slot = (r: Route) => r.destination + ":" + r.mapped;
export const origin = (r: Route) => r.source + ":" + r.port;
export const same = (a: Route, b: Route) => slot(a) === slot(b) && origin(a) === origin(b);

export function validate(dest: string, rules: Rule[]) {
  if (!validHost(dest) || !Array.isArray(rules) || rules.length > 32)
    throw Error("Допустимо до 32 пробросов на хост.");
  const ports = new Set<number>();
  for (const r of rules) {
    if (!r || !validHost(r.source) || r.source === dest || typeof r.auto !== "boolean")
      throw Error("Выберите два разных хоста.");
    if (!validPort(r.port) || !validPort(r.mapped)) throw Error("Нужен порт от 1 до 65535.");
    if (ports.has(r.mapped)) throw Error("Этот порт назначения уже есть в таблице.");
    ports.add(r.mapped);
  }
  return rules;
}

export function conflict(r: Route, routes: Route[]) {
  if (routes.some(x => slot(x) === slot(r))) return "Этот порт назначения уже есть в таблице.";
  if (routes.some(x => slot(x) === origin(r) || origin(x) === slot(r)))
    return "Проброс через другой проброс не поддерживается.";
  return "";
}

export function portNumber(value: string) {
  const clean = value.trim();
  return /^\d{1,5}$/.test(clean) && validPort(Number(clean)) ? Number(clean) : 0;
}
