const fullDate = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", dateStyle: "full" });
const shortDate = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
const monthName = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", month: "long", year: "numeric" });
const dayOffsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

function calendarDate(day) {
  return new Date(`${day}T12:00:00Z`);
}

export function createDateRangePicker(onChange) {
  const trigger = document.getElementById("open-date-range");
  const summary = document.getElementById("date-range-summary");
  const dialog = document.getElementById("date-range-dialog");
  const hint = document.getElementById("date-range-hint");
  const monthSelect = document.getElementById("calendar-month");
  const previousMonth = document.getElementById("previous-month");
  const nextMonth = document.getElementById("next-month");
  const grid = document.getElementById("calendar-days");
  const clearDates = document.getElementById("clear-dates");

  let firstDay = "";
  let lastDay = "";
  let initialDay = "";
  let range = { from: "", to: "" };
  let draftStart = "";

  function updateSummary() {
    if (!range.from) {
      summary.textContent = "Choose date range";
      return;
    }
    const from = calendarDate(range.from);
    const to = calendarDate(range.to);
    summary.textContent = range.from === range.to ? shortDate.format(from) : shortDate.formatRange(from, to);
  }

  function renderMonth(focusDay = "") {
    const month = monthSelect.value;
    const start = calendarDate(`${month}-01`);
    const end = new Date(start);
    end.setUTCMonth(end.getUTCMonth() + 1, 0);
    const firstColumn = (start.getUTCDay() + 6) % 7 + 1;
    const from = draftStart || range.from;
    const to = draftStart || range.to;
    const dayButtons = [];

    for (let number = 1; number <= end.getUTCDate(); number += 1) {
      const day = `${month}-${String(number).padStart(2, "0")}`;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "calendar-day";
      button.dataset.date = day;
      button.textContent = number;
      button.disabled = day < firstDay || day > lastDay;
      button.tabIndex = -1;
      button.setAttribute("aria-label", fullDate.format(calendarDate(day)));
      button.setAttribute("aria-pressed", String(day >= from && day <= to));
      button.classList.toggle("is-range-edge", day === from || day === to);
      if (number === 1) {
        button.style.gridColumnStart = firstColumn;
      }
      dayButtons.push(button);
    }

    grid.replaceChildren(...dayButtons);
    const active = dayButtons.find((button) => button.dataset.date === focusDay)
      ?? dayButtons.find((button) => !button.disabled);
    active.tabIndex = 0;
    if (focusDay) {
      active.focus();
    }
    previousMonth.disabled = monthSelect.selectedIndex === 0;
    nextMonth.disabled = monthSelect.selectedIndex === monthSelect.length - 1;
    clearDates.disabled = !from;
  }

  function setSeasonDates(days, preferredDay = "") {
    const availableDays = days.filter(Boolean).sort();
    firstDay = availableDays[0] ?? "";
    lastDay = availableDays.at(-1) ?? "";
    initialDay = preferredDay >= firstDay && preferredDay <= lastDay ? preferredDay : firstDay;
    range = { from: "", to: "" };
    trigger.disabled = !firstDay;
    updateSummary();

    const months = [];
    if (firstDay) {
      const month = calendarDate(`${firstDay.slice(0, 7)}-01`);
      const end = calendarDate(lastDay);
      while (month <= end) {
        months.push(new Option(monthName.format(month), month.toISOString().slice(0, 7)));
        month.setUTCMonth(month.getUTCMonth() + 1);
      }
    }
    monthSelect.replaceChildren(...months);
  }

  function applyRange(from, to) {
    range = { from, to };
    updateSummary();
    dialog.close();
    onChange();
  }

  function stepMonth(offset) {
    monthSelect.selectedIndex += offset;
    renderMonth();
  }

  trigger.addEventListener("click", () => {
    draftStart = "";
    hint.textContent = "Choose a start date.";
    const focusDay = range.from || initialDay;
    monthSelect.value = focusDay.slice(0, 7);
    dialog.showModal();
    renderMonth(focusDay);
  });
  dialog.addEventListener("close", () => trigger.focus());
  monthSelect.addEventListener("change", () => renderMonth());
  previousMonth.addEventListener("click", () => stepMonth(-1));
  nextMonth.addEventListener("click", () => stepMonth(1));
  clearDates.addEventListener("click", () => applyRange("", ""));

  grid.addEventListener("click", (event) => {
    const day = event.target.dataset.date;
    if (!day || event.target.disabled) {
      return;
    }
    if (!draftStart) {
      draftStart = day;
      hint.textContent = "Choose an end date. Select the same day for a one-day range.";
      renderMonth(day);
      return;
    }
    const [from, to] = [draftStart, day].sort();
    applyRange(from, to);
  });

  grid.addEventListener("keydown", (event) => {
    const offset = dayOffsets[event.key];
    if (!offset || !event.target.dataset.date) {
      return;
    }
    event.preventDefault();
    const date = calendarDate(event.target.dataset.date);
    date.setUTCDate(date.getUTCDate() + offset);
    const day = date.toISOString().slice(0, 10);
    if (day >= firstDay && day <= lastDay) {
      monthSelect.value = day.slice(0, 7);
      renderMonth(day);
    }
  });

  return { setSeasonDates, getRange: () => range };
}
