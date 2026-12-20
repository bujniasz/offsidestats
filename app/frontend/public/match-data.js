export const timeZone = "Europe/Warsaw";

export const kickoffTime = new Intl.DateTimeFormat("en-GB", {
  timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export const matchDay = new Intl.DateTimeFormat("sv-SE", {
  timeZone, year: "numeric", month: "2-digit", day: "2-digit",
});

export function isUpcomingMatch(match, timestamp, now, today) {
  if (match.status === "TIMED" && match.kickoff_at) {
    return timestamp >= now;
  }
  return ["SCHEDULED", "TIMED"].includes(match.status)
    && Number.isFinite(timestamp) && matchDay.format(timestamp) >= today;
}

export function seasonLabel(year) {
  return `${year}/${String(year + 1).slice(-2)}`;
}

export function setClubName(container, id, name) {
  const label = name || "To be confirmed";
  if (id == null) {
    container.textContent = label;
    return;
  }
  const link = document.createElement("a");
  link.className = "club-link";
  link.href = `/teams/${id}`;
  link.textContent = label;
  container.replaceChildren(link);
}

export async function fetchRows(path) {
  const response = await fetch(`/api/${path}`);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  const rows = await response.json();
  if (!Array.isArray(rows)) {
    throw new Error("Invalid API response");
  }
  return rows;
}
