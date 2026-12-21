export const MYANMAR_HOLIDAYS_ICS_URL =
  "https://calendar.google.com/calendar/ical/en.mm%23holiday%40group.v.calendar.google.com/public/basic.ics";

const MAX_SPAN_DAYS = 31;

function unfoldLines(icsContent: string): string[] {
  const normalized = icsContent.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const lines: string[] = [];
  for (const rawLine of normalized.split("\n")) {
    if ((rawLine.startsWith(" ") || rawLine.startsWith("\t")) && lines.length > 0) {
      lines[lines.length - 1] += rawLine.slice(1);
    } else {
      lines.push(rawLine);
    }
  }
  return lines;
}

function unescapeIcsText(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch === "\\" && i + 1 < value.length) {
      const next = value[i + 1];
      if (next === "n" || next === "N") out += "\n";
      else if (next === "," || next === ";" || next === "\\") out += next;
      else out += ch + next;
      i += 1;
    } else {
      out += ch;
    }
  }
  return out;
}

function parseBasicDate(raw: string): string | null {
  const cleaned = raw.trim();
  if (cleaned.length < 8) return null;
  const digits = cleaned.slice(0, 8);
  if (!/^\d{8}$/.test(digits)) return null;
  const year = Number(digits.slice(0, 4));
  const month = Number(digits.slice(4, 6));
  const day = Number(digits.slice(6, 8));
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
}

function addDaysIso(isoDate: string, delta: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  const yy = String(dt.getUTCFullYear()).padStart(4, "0");
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

function isOfficialPublicHoliday(description: string): boolean {
  if (!description.trim()) return true;
  const lower = description.toLowerCase();
  if (lower.includes("observance")) return false;
  return (
    lower.includes("public holiday") ||
    lower.includes("national holiday") ||
    lower.includes("bank holiday")
  );
}

/**
 * Parses Google Calendar's Myanmar public holidays ICS payload into a sorted
 * map of YYYY-MM-DD -> holiday name, excluding observances & cancelled events.
 */
export function parseMyanmarHolidaysIcs(
  icsContent: string,
): Record<string, string> {
  const lines = unfoldLines(icsContent);
  const grouped = new Map<string, Set<string>>();

  let inEvent = false;
  let dtStartRaw: string | null = null;
  let dtEndRaw: string | null = null;
  let summaryRaw: string | null = null;
  let descriptionRaw: string | null = null;
  let statusRaw: string | null = null;

  const flush = () => {
    const startIso = dtStartRaw ? parseBasicDate(dtStartRaw) : null;
    const summary = summaryRaw ? unescapeIcsText(summaryRaw).trim() : "";
    const description = descriptionRaw
      ? unescapeIcsText(descriptionRaw).trim()
      : "";
    const status = (statusRaw ?? "").trim().toUpperCase();

    if (
      startIso &&
      summary &&
      status !== "CANCELLED" &&
      isOfficialPublicHoliday(description)
    ) {
      const parsedEnd = dtEndRaw ? parseBasicDate(dtEndRaw) : null;
      const endExclusive =
        parsedEnd && parsedEnd > startIso ? parsedEnd : addDaysIso(startIso, 1);

      let cursor = startIso;
      let count = 0;
      while (cursor < endExclusive && count < MAX_SPAN_DAYS) {
        let names = grouped.get(cursor);
        if (!names) {
          names = new Set<string>();
          grouped.set(cursor, names);
        }
        names.add(summary);
        cursor = addDaysIso(cursor, 1);
        count += 1;
      }
    }

    dtStartRaw = null;
    dtEndRaw = null;
    summaryRaw = null;
    descriptionRaw = null;
    statusRaw = null;
  };

  for (const line of lines) {
    if (line === "BEGIN:VEVENT") {
      inEvent = true;
      dtStartRaw = null;
      dtEndRaw = null;
      summaryRaw = null;
      descriptionRaw = null;
      statusRaw = null;
    } else if (line === "END:VEVENT") {
      if (inEvent) flush();
      inEvent = false;
    } else if (inEvent) {
      const colonIdx = line.indexOf(":");
      if (colonIdx <= 0) continue;
      const propName = line.slice(0, colonIdx).split(";")[0].toUpperCase();
      const value = line.slice(colonIdx + 1);
      if (propName === "DTSTART") dtStartRaw = value;
      else if (propName === "DTEND") dtEndRaw = value;
      else if (propName === "SUMMARY") summaryRaw = value;
      else if (propName === "DESCRIPTION") descriptionRaw = value;
      else if (propName === "STATUS") statusRaw = value;
    }
  }

  const sortedDates = Array.from(grouped.keys()).sort();
  const output: Record<string, string> = {};
  for (const date of sortedDates) {
    output[date] = Array.from(grouped.get(date)!).join(" & ");
  }
  return output;
}
