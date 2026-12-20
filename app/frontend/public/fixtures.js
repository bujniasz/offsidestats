import { fetchLastSynced, fetchRows, isUpcomingMatch, kickoffTime, matchDay, seasonLabel, setClubName, setLastSynced, timeZone } from "./match-data.js";
import { createDateRangePicker } from "./date-range-picker.js";

const seasonSelect = document.getElementById("fixture-season");
const lastSynced = document.getElementById("last-synced");
const teamSelect = document.getElementById("fixture-team");
const upcomingOnly = document.getElementById("upcoming-only");
const params = new URLSearchParams(window.location.search);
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
let browseMode = params.get("view") === "dates" ? "dates" : "matchweek";
let selectedTeam = params.get("team_id") ?? "";
let seasonRequest = 0;
upcomingOnly.checked = params.get("upcoming") === "1";

function updateTeamFilter(matches) {
  const teams = new Map();
  for (const match of matches) {
    for (const [id, name] of [[match.home_team_id, match.home_team_name], [match.away_team_id, match.away_team_name]]) {
      if (id != null && name) {
        teams.set(id, name);
      }
    }
  }
  const options = [...teams].sort((a, b) => a[1].localeCompare(b[1], "en-GB"));
  teamSelect.replaceChildren(new Option("All clubs", ""), ...options.map(([id, name]) => new Option(name, String(id))));
  teamSelect.value = selectedTeam;
  if (teamSelect.selectedIndex < 0) {
    teamSelect.selectedIndex = 0;
    selectedTeam = "";
  }
  teamSelect.disabled = !teams.size;
}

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
  setClubName(row.querySelector(".match-home"), match.home_team_id, match.home_team_name);
  setClubName(row.querySelector(".match-away"), match.away_team_id, match.away_team_name);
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
  const dateOrWeekMatches = useDates ? fixtures.filter(({ day }) => !from || (day >= from && day <= to))
    : fixtures.filter(({ match }) => match.matchday === matchweeks[weekIndex]);
  const now = Date.now();
  const today = matchDay.format(now);
  const visible = dateOrWeekMatches.filter(({ match, timestamp }) => (
    (!selectedTeam || match.home_team_id === Number(selectedTeam) || match.away_team_id === Number(selectedTeam))
    && (!useDates || !upcomingOnly.checked || isUpcomingMatch(match, timestamp, now, today))
  ));
  if (!visible.length) {
    notice.textContent = fixtures.length
      ? "No fixtures match the selected filters."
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
  lastSynced.hidden = true;
  fetchLastSynced(seasonSelect.value).then((timestamp) => {
    if (request === seasonRequest) {
      setLastSynced(lastSynced, timestamp);
    }
  });
  matchweeks = [];
  weekIndex = -1;
  currentWeek = null;
  weekSelect.replaceChildren(new Option("—", ""));
  weekSelect.disabled = true;
  teamSelect.disabled = true;
  upcomingOnly.disabled = true;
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
    updateTeamFilter(matches);
    upcomingOnly.disabled = !matches.length;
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
  if (seasons.includes(Number(params.get("season")))) {
    seasonSelect.value = params.get("season");
  }
  seasonSelect.disabled = false;
  await loadSeason();
}

function selectMatchweek(index) {
  weekIndex = index;
  updateMatchweekNavigation();
  renderFixtures();
}

seasonSelect.addEventListener("change", loadSeason);
teamSelect.addEventListener("change", () => {
  selectedTeam = teamSelect.value;
  renderFixtures();
});
upcomingOnly.addEventListener("change", renderFixtures);
for (const button of modeButtons) {
  button.addEventListener("click", () => setBrowseMode(button.dataset.fixtureMode));
}
previousWeek.addEventListener("click", () => selectMatchweek(weekIndex - 1));
nextWeek.addEventListener("click", () => selectMatchweek(weekIndex + 1));
weekSelect.addEventListener("change", () => selectMatchweek(weekSelect.selectedIndex));

loadSeasons().catch(() => {
  notice.textContent = "Could not load seasons. Refresh the page to try again.";
});
