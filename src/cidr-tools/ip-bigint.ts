export const max4: bigint = 2n ** 32n - 1n;
export const max6: bigint = 2n ** 128n - 1n;

export type IPVersion = 4 | 6 | 0; // eslint-disable-line import/no-unused-modules

export type ParsedIP = { // eslint-disable-line import/no-unused-modules
  number: bigint,
  version: IPVersion,
  ipv4mapped?: boolean,
  scopeid?: string,
}

export type StringifyOpts = { // eslint-disable-line import/no-unused-modules
  compress?: boolean,
  hexify?: boolean,
}

export function ipVersion(ip: string): IPVersion {
  if (ip.includes(":")) return 6;
  return ip.includes(".") ? 4 : 0;
}

// parts are most significant first
function partsToNumber(parts: bigint[], bitsPerPart: bigint): bigint {
  let number = 0n;
  let exp = 0n;
  for (const n of parts.reverse()) {
    number += n * (2n ** exp);
    exp += bitsPerPart;
  }
  return number;
}

function expandIPv4Mapped(ip: string): string {
  return ip.split(":").map(part => {
    if (!part.includes(".")) return part;
    const [a, b, c, d] = part.split(".").map(str => Number(str).toString(16).padStart(2, "0"));
    return `${a}${b}:${c}${d}`;
  }).join(":");
}

function parseIPv6Number(ip: string): bigint {
  const parts = ip.split(":");
  const index = parts.indexOf("");

  if (index !== -1) {
    while (parts.length < 8) {
      parts.splice(index, 0, "");
    }
  }

  return partsToNumber(parts.map(part => BigInt(Number.parseInt(part || "0", 16))), 16n);
}

export function parseIp(ip: string): ParsedIP {
  const version = ipVersion(ip);
  if (!version) throw new Error(`Invalid IP address: ${ip}`);

  let number: bigint;
  const res: Partial<ParsedIP> = Object.create(null);

  if (version === 4) {
    number = partsToNumber(ip.split(".").map(BigInt), 8n);
  } else {
    if (ip.includes(".")) {
      res.ipv4mapped = true;
      ip = expandIPv4Mapped(ip);
    }

    if (ip.includes("%")) {
      // same split as the former /(.+)%(.+)/: the last "%" that has text on both sides
      const zoneAt = ip.lastIndexOf("%", ip.length - 2);
      if (zoneAt < 1) throw new Error(`Invalid IP address: ${ip}`);
      res.scopeid = ip.slice(zoneAt + 1);
      ip = ip.slice(0, zoneAt);
    }

    number = parseIPv6Number(ip);
  }

  res.number = number;
  res.version = version;
  return res as ParsedIP;
}

// splits the number into 4 bytes (IPv4) or 8 16-bit groups (IPv6), most significant first
function numberToParts(number: bigint, version: IPVersion): bigint[] {
  let step = version === 4 ? 24n : 112n;
  const stepReduction = version === 4 ? 8n : 16n;
  let remain = number;
  const parts: bigint[] = [];

  while (step > 0n) {
    const divisor = 2n ** step;
    parts.push(remain / divisor);
    remain = number % divisor;
    step -= stepReduction;
  }
  parts.push(remain);
  return parts;
}

function stringifyIPv4Mapped(parts: bigint[], compress: boolean): string {
  let ip = "";
  for (const [index, num] of parts.entries()) {
    if (index < 6) {
      ip += `${num.toString(16)}:`;
    } else {
      ip += `${String(num >> 8n)}.${String(num & 255n)}${index === 6 ? "." : ""}`;
    }
  }
  return compress ? compressIPv6(ip.split(":")) : ip;
}

export function stringifyIp({number, version, ipv4mapped, scopeid}: ParsedIP, {compress = true, hexify = false}: StringifyOpts = {}): string {
  const parts = numberToParts(number, version);
  if (version === 4) return parts.join(".");

  let ip: string;
  if (ipv4mapped && !hexify) {
    ip = stringifyIPv4Mapped(parts, compress);
  } else if (compress) {
    ip = compressIPv6(parts.map(n => n.toString(16)));
  } else {
    ip = parts.map(n => n.toString(16)).join(":");
  }

  return scopeid ? `${ip}%${scopeid}` : ip;
}

export function normalizeIp(ip: string, {compress = true, hexify = false}: StringifyOpts = {}): string {
  return stringifyIp(parseIp(ip), {compress, hexify});
}

function longerRun(longest: Set<number> | null, current: Set<number>): Set<number> {
  return !longest || current.size > longest.size ? current : longest;
}

// take the longest or first sequence of "0" segments and replace it with "::"
function compressIPv6(parts: string[]): string {
  let longest: Set<number> | null = null;
  let current: Set<number> | null = null;

  for (const [index, part] of parts.entries()) {
    if (part === "0") {
      current ??= new Set<number>();
      current.add(index);
    } else if (current) {
      longest = longerRun(longest, current);
      current = null;
    }
  }

  if (current) {
    longest = longerRun(longest, current);
  }

  for (const index of longest || []) {
    parts[index] = ":";
  }

  return parts.filter(Boolean).join(":").replace(/:{2,}/, "::");
}
