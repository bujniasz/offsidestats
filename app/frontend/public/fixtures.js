import { fetchRows, isUpcomingMatch, kickoffTime, matchDay, seasonLabel, timeZone } from "./match-data.js";
import { createDateRangePicker } from "./date-range-picker.js";

const seasonSelect = document.getElementById("fixture-season");
const modeButtons = document.querySelectorAll("[data-fixture-mode]");
const matchweekView = document.getElementById("matchweek-view");
const datesView = document.getElementById("dates-view");
const weekSelect = document.getElementById("matchweek-select");
const currentWeekLabel = document.getElementById("current-matchweek");
const previousWeek = document.getElementById("previous-matchweek");
const nextWeek = document.getElementById("next-matchweek");
const dateRange = createDateRangePicker(renderFixtures);
const notice = document.getElementById("fixtures-status");
const days = document.getElementById("fixture-days");
const fixtureTemplate = document.getElementById("fixture-template");
const dateHeading = new Intl.DateTimeFormat("en-GB", { timeZone, dateStyle: "full" });
const matchStatuses = {
  SCHEDULED: "Scheduled", TIMED: "Scheduled", IN_PLAY: "In play", PAUSED: "Half-time",
  FINISHED: "Full time", POSTPONED: "Postponed", SUSPENDED: "Suspended",
  CANCELLED: "Cancelled", AWARDED: "Awarded",
};
const inProgressStatuses = new Set(["IN_PLAY", "PAUSED"]);
const pendingStatuses = new Set(["SCHEDULED", "POSTPONED", "CANCELLED"]);

let fixtures = [];
let matchweeks = [];
let weekIndex = -1;
let currentWeek = null;
let browseMode = "matchweek";
let seasonRequest = 0;

function findCurrentMatchweek() {
  const now = Date.now();
  const today = matchDay.format(now);
  const latestStarted = fixtures.reduce((latest, { match, timestamp }) => (
    timestamp <= now && !pendingStatuses.has(match.status)
      ? Math.max(latest, match.matchday ?? 0)
      : latest
  ), 0);

  if (latestStarted && fixtures.some(({ match }) => (
    match.matchday === latestStarted && inProgressStatuses.has(match.status)
  ))) {
    return latestStarted;
  }

  // A rescheduled match from an older round should not move the default backwards.
  const upcoming = fixtures.find(({ match, timestamp }) => (
    match.matchday != null && match.matchday >= latestStarted && isUpcomingMatch(match, timestamp, now, today)
  ));
  return upcoming?.match.matchday ?? (latestStarted || matchweeks[0]);
}

function updateMatchweekNavigation() {
  const week = matchweeks[weekIndex];
  weekSelect.value = week ? String(week) : "";
  currentWeekLabel.hidden = !week || week !== currentWeek;
  previousWeek.disabled = weekIndex <= 0;
  nextWeek.disabled = weekIndex < 0 || weekIndex >= matchweeks.length - 1;
}

function setBrowseMode(mode) {
  browseMode = mode;
  matchweekView.hidden = mode !== "matchweek";
  datesView.hidden = mode !== "dates";
  for (const button of modeButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.fixtureMode === mode));
  }
  renderFixtures();
}

function renderFixture(match) {
  const row = fixtureTemplate.content.cloneNode(true);
  row.querySelector(".match-home").textContent = match.home_team_name || "To be confirmed";
  row.querySelector(".match-away").textContent = match.away_team_name || "To be confirmed";
  row.querySelector(".fixture-status").textContent = matchStatuses[match.status] ?? "Status unavailable";
  if (browseMode === "dates" && match.matchday != null) {
    const week = row.querySelector(".fixture-matchweek");
    week.textContent = `Matchweek ${match.matchday}`;
    week.hidden = false;
  }

  const score = row.querySelector(".match-score");
  if (match.home_score != null && match.away_score != null) {
    score.textContent = `${match.home_score} : ${match.away_score}`;
    score.classList.add("is-result");
  } else {
    score.textContent = "—";
  }

  const time = row.querySelector(".fixture-time");
  if (match.kickoff_at && match.status !== "SCHEDULED" && match.status !== "POSTPONED" && match.status !== "CANCELLED") {
    time.dateTime = match.kickoff_at;
    time.textContent = kickoffTime.format(Date.parse(match.kickoff_at));
    time.hidden = false;
  }
  return row;
}

function renderFixtures() {
  days.replaceChildren();

  const { from, to } = dateRange.getRange();
  const useDates = browseMode === "dates";
  const visible = useDates ? fixtures.filter(({ day }) => !from || (day >= from && day <= to))
    : fixtures.filter(({ match }) => match.matchday === matchweeks[weekIndex]);
  if (!visible.length) {
    notice.textContent = useDates && (from || to)
      ? "No fixtures in this date range."
      : "No fixtures have been imported for this season.";
    return;
  }

  const matchesByDay = new Map();
  for (const { day, match } of visible) {
    if (!matchesByDay.has(day)) {
      matchesByDay.set(day, []);
    }
    matchesByDay.get(day).push(match);
  }

  const cards = document.createDocumentFragment();
  for (const [day, matches] of matchesByDay) {
    const card = document.createElement("section");
    card.className = "panel fixture-day";
    const heading = document.createElement("h2");
    heading.textContent = day ? dateHeading.format(new Date(`${day}T12:00:00Z`)) : "Date to be confirmed";
    const list = document.createElement("ul");
    list.className = "match-list";
    list.append(...matches.map(renderFixture));
    card.append(heading, list);
    cards.append(card);
  }

  days.append(cards);
  notice.textContent = `${visible.length} ${visible.length === 1 ? "match" : "matches"}`;
}

async function loadSeason() {
  const request = ++seasonRequest;
  matchweeks = [];
  weekIndex = -1;
  currentWeek = null;
  weekSelect.replaceChildren(new Option("—", ""));
  weekSelect.disabled = true;
  updateMatchweekNavigation();
  for (const button of modeButtons) {
    button.disabled = true;
  }
  dateRange.setSeasonDates([]);
  days.replaceChildren();
  notice.textContent = "Loading fixtures…";

  try {
    const matches = await fetchRows(`matches?${new URLSearchParams({ season: seasonSelect.value })}`);
    if (request !== seasonRequest) {
      return;
    }
    fixtures = matches.map((match) => {
      const timestamp = Date.parse(match.kickoff_at ?? match.date);
      return { day: Number.isFinite(timestamp) ? matchDay.format(timestamp) : "", timestamp, match };
    });
    matchweeks = [...new Set(matches.map(({ matchday }) => matchday).filter(Number.isInteger))]
      .sort((a, b) => a - b);
    if (seasonSelect.selectedIndex === 0 && matchweeks.length) {
      currentWeek = findCurrentMatchweek();
    }
    if (matchweeks.length) {
      weekSelect.replaceChildren(...matchweeks.map((week) => new Option(`Matchweek ${week}`, String(week))));
      weekSelect.disabled = false;
    }
    weekIndex = matchweeks.indexOf(currentWeek ?? matchweeks[0]);
    updateMatchweekNavigation();
    for (const button of modeButtons) {
      button.disabled = button.dataset.fixtureMode === "matchweek" ? !matchweeks.length : !fixtures.length;
    }
    dateRange.setSeasonDates(fixtures.map(({ day }) => day), seasonSelect.selectedIndex === 0 ? matchDay.format(Date.now()) : "");
    setBrowseMode(matchweeks.length ? browseMode : "dates");
  } catch {
    if (request === seasonRequest) {
      notice.textContent = "Could not load fixtures. Refresh the page to try again.";
    }
  }
}

async function loadSeasons() {
  const seasons = await fetchRows("matches/seasons");
  if (!seasons.length) {
    notice.textContent = "No seasons have been imported yet.";
    return;
  }
  seasonSelect.append(...seasons.map((year) => new Option(seasonLabel(year), String(year))));
  seasonSelect.disabled = false;
  await loadSeason();
}

function selectMatchweek(index) {
  weekIndex = index;
  updateMatchweekNavigation();
  renderFixtures();
}

seasonSelect.addEventListener("change", loadSeason);
for (const button of modeButtons) {
  button.addEventListener("click", () => setBrowseMode(button.dataset.fixtureMode));
}
previousWeek.addEventListener("click", () => selectMatchweek(weekIndex - 1));
nextWeek.addEventListener("click", () => selectMatchweek(weekIndex + 1));
weekSelect.addEventListener("change", () => selectMatchweek(weekSelect.selectedIndex));

loadSeasons().catch(() => {
  notice.textContent = "Could not load seasons. Refresh the page to try again.";
});
