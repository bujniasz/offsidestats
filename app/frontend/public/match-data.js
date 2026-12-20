export const timeZone = "Europe/Warsaw";

export const kickoffTime = new Intl.DateTimeFormat("en-US", {
  timeZone, hour: "numeric", minute: "2-digit", hour12: true,
});

export const matchDay = new Intl.DateTimeFormat("sv-SE", {
  timeZone, year: "numeric", month: "2-digit", day: "2-digit",
});

const syncDate = new Intl.DateTimeFormat("en-GB", {
  timeZone, dateStyle: "medium",
});

export function setLastSynced(element, value) {
  const timestamp = Date.parse(value);
  element.hidden = !Number.isFinite(timestamp);
  if (!element.hidden) {
    const time = element.querySelector("time");
    time.dateTime = value;
    time.textContent = `${syncDate.format(timestamp)}, ${kickoffTime.format(timestamp)}`;
  }
}

export async function fetchLastSynced(season) {
  const query = season ? `?season=${season}` : "";
  const standings = await fetchRows(`standings${query}`).catch(() => []);
  return standings[0]?.synced_at;
}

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

export async function fetchData(path) {
  const response = await fetch(`/api/${path}`);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return response.json();
}

export async function fetchRows(path) {
  const rows = await fetchData(path);
  if (!Array.isArray(rows)) {
    throw new Error("Invalid API response");
  }
  return rows;
}
