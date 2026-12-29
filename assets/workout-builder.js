function setupWorkoutBuilder() {
  const ui = id => document.getElementById(id);
  const form = ui("builder-form");
  const list = ui("builder-steps");
  const name = ui("workout-name");
  const catalog = ui("exercise-catalog");
  const search = ui("exercise-search");
  const categoryFilter = ui("exercise-category");
  const equipmentFilter = ui("exercise-equipment");
  const reset = ui("exercise-reset");
  const jump = ui("builder-jump");
  const choices = [];
  const save = ui("builder-save");
  const back = ui("builder-back");
  const shelf = ui("builder-library");
  let draft;
  let drag;

  function libraryKey() {
    return "pressure.workouts." + state.user.id;
  }

  function saved() {
    try {
      const entries = JSON.parse(localStorage.getItem(libraryKey()));
      return Array.isArray(entries) ? entries.filter(entry => typeof entry?.id === "string" &&
        typeof entry.name === "string" && validSteps(entry.steps)) : [];
    } catch {
      return [];
    }
  }

  function storeWorkouts(entries) {
    try {
      const data = JSON.stringify(entries);
      localStorage.setItem(libraryKey(), data);
      if (localStorage.getItem(libraryKey()) === data) return true;
    } catch {}
    showSheet({ title: "Niet opgeslagen", message: "Controleer je browseropslag. Je kunt het opnieuw proberen." });
    return false;
  }

  function button(label, action, style = "") {
    const control = document.createElement("button");
    control.type = "button";
    control.className = style;
    control.textContent = label;
    control.onclick = action;
    return control;
  }

  function header(title, subtitle, editing) {
    ui("builder-title").textContent = title;
    ui("builder-context").textContent = subtitle;
    form.hidden = !editing;
    shelf.hidden = editing;
    showScreen("builder");
    back.focus({ preventScroll: true });
  }

  function groupAction() {
    return checksFor(state.group) ? "Vanaf morgen gebruiken" : "Toevoegen aan Vandaag";
  }

  function library() {
    draft = null;
    const entries = saved();
    header("Mijn workouts", entries.length + " bewaard op dit apparaat", false);
    const cards = ui("saved-workouts");
    cards.replaceChildren();
    if (!entries.length) cards.textContent = "Maak je eerste workout en bewaar hem hier.";
    for (const entry of entries) {
      const card = document.createElement("article");
      const title = document.createElement("h2");
      title.textContent = entry.name;
      const summary = document.createElement("p");
      summary.textContent = entry.steps.map(step => step.reps + "× " + exerciseById.get(step.id).title).join(" · ");
      const actions = document.createElement("div");
      actions.append(button("Los trainen", () => startSolo(entry), "build-button"));
      if (!state.group.joined) {
        actions.append(button(groupAction(), () => confirmPlan(entry)));
      }
      actions.append(button("Bewerken", () => open("library", entry, null, entry.id)),
        button("Verwijderen", () => showSheet({
          title: "Workout verwijderen?",
          message: entry.name + " verdwijnt uit Mijn workouts. Een ingeplande training blijft staan.",
          primary: "Verwijderen", secondary: "Annuleren",
          onPrimary() {
            if (storeWorkouts(saved().filter(item => item.id !== entry.id))) library();
          },
        })));
      card.append(title, summary, actions);
      cards.append(card);
    }
  }

  function open(origin, source, trigger, id = null) {
    const embedded = origin === "onboard" || origin === "create";
    const apply = origin === "home" && !state.group.joined;
    const steps = source ? normalizeRoutine(source).steps : [];
    draft = { origin, trigger, id, steps, embedded, apply, groupId: state.group.id, dirty: false };
    name.value = source?.name || "";
    header(source ? "Workout bewerken" : "Workout maken",
      embedded ? "Voor je groepsroutine" : apply ? groupLabel(state.group) : "Mijn workouts", true);
    save.textContent = embedded ? "Bewaren en kiezen" : apply
      ? (checksFor(state.group) ? "Opslaan voor morgen" : "Opslaan voor vandaag") : "Workout opslaan";
    ui("builder-save-only").hidden = !apply;
    ui("builder-note").textContent = embedded ? "Bevestig de routine daarna in je formulier." : apply
      ? "Voor " + groupLabel(state.group) + (checksFor(state.group) ? " · je training van vandaag blijft staan." : " · vervangt de huidige routine.")
      : "Alleen in Mijn workouts. Je groepsroutine verandert niet.";
    resetFilters();
    renderSteps();
  }

  function leave() {
    if (!draft) {
      showScreen("home");
      ui("my-workouts").focus();
      return;
    }
    const { origin, trigger } = draft;
    draft = null;
    if (origin === "library") return library();
    showScreen(origin, true);
    trigger?.focus();
  }

  back.onclick = () => {
    if (!draft?.dirty) return leave();
    showSheet({ title: "Wijzigingen weggooien?", message: "Je workout is nog niet opgeslagen.",
      primary: "Verder bewerken", secondary: "Weggooien", onSecondary: leave });
  };
  name.oninput = () => { draft.dirty = true; };
  function searchKey(value) {
    return value.normalize("NFD").toLowerCase().replace(/[^a-z0-9]/g, "");
  }

  function filterCatalog() {
    const terms = search.value.split(/\s+/).map(searchKey).filter(Boolean);
    let matches = 0;
    for (const { control, category, equipment, keywords } of choices) {
      control.parentElement.hidden = (categoryFilter.value && categoryFilter.value !== category) ||
        (equipmentFilter.value && equipmentFilter.value !== equipment) ||
        !terms.every(term => keywords.includes(term));
      if (!control.parentElement.hidden) matches++;
    }
    catalog.hidden = !matches;
    catalog.scrollTop = 0;
    ui("exercise-empty").hidden = matches > 0;
    ui("exercise-hint").hidden = !matches;
    ui("exercise-count").textContent = matches === 1 ? "1 oefening" : matches + " oefeningen";
    reset.hidden = !search.value && !categoryFilter.value && !equipmentFilter.value;
  }

  function resetFilters() {
    search.value = categoryFilter.value = equipmentFilter.value = "";
    filterCatalog();
  }

  search.oninput = categoryFilter.onchange = equipmentFilter.onchange = filterCatalog;
  reset.onclick = () => {
    resetFilters();
    search.focus();
  };
  jump.onclick = () => {
    const heading = ui("builder-order");
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: "start" });
  };
  name.onkeydown = search.onkeydown = event => {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      const first = catalog.querySelector(".exercise-tile:not([hidden]) [data-add]:enabled");
      (first || (catalog.hidden ? reset : jump)).focus();
    }
  };

  function showPlan(plan) {
    const { origin } = draft;
    const panel = ui(origin + "-routine");
    const editing = origin === "create" ? !ui("create-new-toggle").checked : state.onboardingMode === "edit";
    showRoutinePicker(origin, plan, editing);
    showScreen(origin, true);
    if (origin === "onboard") scheduleOnboardingDraftSave();
    else {
      scheduleCreateDraftSave();
      updateInvitePreview();
    }
    panel.querySelector("summary").focus();
    setLiveStatus(plan.name + " gekozen. Bevestig het formulier om door te gaan.");
    draft = null;
  }

  function confirmPlan(plan) {
    const groupId = state.group.id;
    showSheet({
      title: groupAction() + "?",
      message: plan.name + " wordt de routine van " + groupLabel(state.group) +
        ". Eerder afgeronde oefeningen blijven staan.",
      primary: "Workout gebruiken", secondary: "Annuleren",
      onPrimary: () => applyPlan(plan, groupId),
    });
  }

  async function applyPlan(plan, groupId) {
    if (state.group.joined || state.group.id !== groupId) return library();
    loadWorkout();
    const previous = state.group;
    const updated = { ...previous, routine: normalizeRoutine(plan) };
    state.group = updated;
    upsertGroup(updated);
    persistCoreState();
    if (JSON.stringify(loadModel()?.groups?.[groupId]?.routine) !== JSON.stringify(updated.routine)) {
      state.group = previous;
      upsertGroup(previous);
      showSheet({ title: "Niet ingepland", message: "Controleer de opslagruimte van je browser." });
      return;
    }
    draft = null;
    syncGroupUI();
    showScreen("home");
    const locked = state.todayChecks > 0;
    const synced = state.apiBase ? await saveGroupToBackend(updated) : false;
    if (state.group.id !== groupId || !screens.home.classList.contains("active") || isSheetOpen()) return;
    const notice = state.apiBase ? (synced ? "" : " Alleen lokaal opgeslagen. Controleer je verbinding.")
      : " Train je samen? Deel de nieuwe groepslink.";
    showSheet({
      label: "Mijn workouts", title: locked ? "Ingepland voor morgen" : "Toegevoegd aan Vandaag",
      message: plan.name + (locked ? " start morgen. Je training van vandaag blijft staan." :
        " · " + plan.steps.length + (plan.steps.length === 1 ? " oefening" : " oefeningen")) + notice,
      primary: locked ? "Naar overzicht" : "Start workout", secondary: locked ? "Mijn workouts" : "Sluiten",
      onPrimary: locked ? null : openCamera, onSecondary: locked ? library : null,
    });
  }

  function saveWorkoutPlan(onlySave) {
    if (!draft || !validSteps(draft.steps)) return;
    if (!state.onboardingComplete && !loadModel()?.user?.id) saveModel({ user: { id: state.user.id } });
    const entries = saved();
    const id = draft.id || newId("workout");
    let number = entries.length + 1;
    while (entries.some(item => item.name === "Workout " + number)) number++;
    const title = name.value.trim() || "Workout " + number;
    const routine = normalizeRoutine({ preset: "custom", name: title, steps: draft.steps });
    if (!storeWorkouts([{ ...routine, id }, ...entries.filter(item => item.id !== id)])) return;
    draft.id = id;
    draft.dirty = false;
    if (draft.embedded) return showPlan(routine);
    if (draft.apply && !onlySave) return applyPlan(routine, draft.groupId);
    library();
    setLiveStatus(title + " opgeslagen in Mijn workouts.");
  }

  form.onsubmit = event => {
    event.preventDefault();
    saveWorkoutPlan(false);
  };
  ui("builder-save-only").onclick = () => saveWorkoutPlan(true);

  function updateTotal() {
    const total = draft.steps.reduce((sum, step) => sum + step.reps, 0);
    ui("builder-total").textContent = draft.steps.length + "/" + maxWorkoutSteps + " · " + total + " reps";
    return total;
  }

  function renderSteps(message, focusIndex, action) {
    const steps = draft.steps;
    const count = steps.length;
    const full = count === maxWorkoutSteps;
    const total = updateTotal();
    ui("builder-empty").hidden = count > 0;
    ui("builder-chosen").textContent = count;
    ui("exercise-hint").textContent = full ? "Maximaal " + maxWorkoutSteps + " stappen. Verwijder eerst een stap."
      : "Tik nogmaals op een oefening voor een extra set.";
    jump.hidden = !count;
    save.disabled = ui("builder-save-only").disabled = !count;
    const amounts = new Map();
    for (const step of steps) amounts.set(step.id, (amounts.get(step.id) || 0) + 1);
    for (const { control, detail } of choices) {
      control.disabled = full;
      const amount = amounts.get(control.dataset.add);
      control.classList.toggle("chosen", Boolean(amount));
      control.setAttribute("aria-description", detail + (amount ? ". " + amount + " keer gekozen." : ""));
      control.querySelector("b").textContent = amount ? amount + "×" : "+";
    }
    list.replaceChildren(...steps.map(({ id, reps }, index) => {
      const title = escapeHtml(exerciseById.get(id).title);
      const label = title + ", stap " + (index + 1);
      const row = document.createElement("li");
      row.innerHTML = `
        <span class="grip" aria-hidden="true">⠿</span>
        <strong>${index + 1}. ${title}</strong>
        <select aria-label="Herhalingen ${label}">${repChoices.map(value =>
          `<option value="${value}">${value}×</option>`).join("")}</select>
        <div>
          <button type="button" data-action="up" aria-label="${label} omhoog">↑</button>
          <button type="button" data-action="down" aria-label="${label} omlaag">↓</button>
          <button type="button" data-action="copy" aria-label="${label} dupliceren">＋ Set</button>
          <button type="button" data-action="remove" aria-label="${label} verwijderen">Verwijder</button>
        </div>`;
      row.querySelector("select").value = reps;
      row.querySelector("[data-action=up]").disabled = !index;
      row.querySelector("[data-action=down]").disabled = index === count - 1;
      row.querySelector("[data-action=copy]").disabled = full;
      return row;
    }));
    if (message) {
      draft.dirty = true;
      setLiveStatus(message + " " + total + " reps." + (full ? " Maximaal " + maxWorkoutSteps + " stappen." : ""));
    }
    if (focusIndex === undefined) return;
    const row = list.children[Math.min(focusIndex, count - 1)];
    const control = action && row?.querySelector("[data-action=" + action + "]");
    if (!row) return search.focus();
    (control && !control.disabled ? control : row.querySelector("select")).focus({ preventScroll: true });
    row.scrollIntoView({ block: "nearest" });
  }

  function move(from, to, action) {
    if (from === to || to < 0 || to >= draft.steps.length) return;
    const [step] = draft.steps.splice(from, 1);
    draft.steps.splice(to, 0, step);
    renderSteps(exerciseById.get(step.id).title + " op plek " + (to + 1) + ".", to, action);
  }

  list.onchange = event => {
    const position = Array.from(list.children).indexOf(event.target.closest("li"));
    draft.steps[position].reps = Number(event.target.value);
    draft.dirty = true;
    setLiveStatus(updateTotal() + " reps in totaal.");
  };
  list.onclick = event => {
    const control = event.target.closest("button");
    if (!control) return;
    const index = Array.from(list.children).indexOf(control.closest("li"));
    const action = control.dataset.action;
    const steps = draft.steps;
    const title = exerciseById.get(steps[index].id).title;
    if (action === "remove") {
      steps.splice(index, 1);
      renderSteps(title + " verwijderd.", index, action);
    } else if (action === "copy" && steps.length < maxWorkoutSteps) {
      steps.splice(index, 0, { ...steps[index] });
      renderSteps(title + " gedupliceerd.", index + 1, action);
    } else move(index, index + (action === "up" ? -1 : 1), action);
  };

  list.onpointerdown = event => {
    if (!event.target.closest(".grip") || event.button !== 0 || drag) return;
    const row = event.target.closest("li");
    drag = { row, pointer: event.pointerId, from: Array.from(list.children).indexOf(row) };
    list.setPointerCapture(event.pointerId);
    row.classList.add("moving");
  };
  list.onpointermove = event => {
    if (drag?.pointer !== event.pointerId) return;
    const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest("#builder-steps li");
    const bounds = screens.builder.getBoundingClientRect();
    if (event.clientY < bounds.top + 52) screens.builder.scrollBy(0, -16);
    if (event.clientY > Math.min(bounds.bottom, ui("builder-footer").getBoundingClientRect().top) - 30) screens.builder.scrollBy(0, 16);
    drag.target?.classList.remove("drop-target");
    drag.target = hit;
    if (hit && hit !== drag.row) hit.classList.add("drop-target");
  };
  list.onlostpointercapture = () => {
    drag?.row.classList.remove("moving");
    drag?.target?.classList.remove("drop-target");
    drag = null;
  };
  list.onpointerup = event => {
    if (drag?.pointer !== event.pointerId || !drag.target) return;
    move(drag.from, Array.from(list.children).indexOf(drag.target));
  };

  const originalCategories = {
    air: "Benen", pushup: "Borst", morning: "Rug", lunge: "Benen", squat: "Benen", hinge: "Benen",
  };
  for (const id of new Set([...Object.keys(originalCategories), ...exerciseById.keys()])) {
    const exercise = exerciseById.get(id);
    const category = exercise.category || originalCategories[id];
    const equipment = exercise.equipment === "dumbbell" ? "Dumbbells" : "Eigen gewicht";
    const detail = category + " · " + equipment;
    const keywords = [exercise.title, exercise.datasetId !== null && exercise.datasetName, category, equipment, exercise.equipment]
      .filter(Boolean).map(searchKey).join(" ");
    const control = button("", () => {
      if (draft.steps.length >= maxWorkoutSteps) return;
      draft.steps.push({ id, reps: 10 });
      renderSteps(exercise.title + " toegevoegd op plek " + draft.steps.length + ".",
        draft.steps.length === maxWorkoutSteps ? draft.steps.length - 1 : undefined);
    });
    const tile = document.createElement("div");
    tile.className = "exercise-tile";
    control.dataset.add = id;
    control.setAttribute("aria-label", exercise.title + " toevoegen");
    control.innerHTML = `<b>+</b><strong>${escapeHtml(exercise.title)}</strong><small>${escapeHtml(detail)}</small>`;
    const preview = button("", () => {
      const full = draft.steps.length >= maxWorkoutSteps;
      showSheet({
        label: detail, title: exercise.title,
        message: [exercise.instruction, exercise.setup].filter(Boolean).join(" "),
        primary: full ? "Terug naar workout" : "Toevoegen aan workout",
        onPrimary: full ? null : () => control.click(),
      });
      ui("sheet-secondary").hidden = full;
      releaseExample = renderMovementExample(exercise);
    }, "exercise-preview");
    preview.setAttribute("aria-label", "Voorbeeld van " + exercise.title);
    preview.innerHTML = `<img alt="" loading="lazy" src="./assets/form/${id}.webp" width="72" height="54">
      <svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M5 3l8 5-8 5z"/></svg>`;
    tile.append(control, preview);
    choices.push({ control, category, equipment: exercise.equipment, keywords, detail });
    catalog.append(tile);
  }

  function startSolo(plan) {
    soloSession = { name: plan.name, steps: trainingSteps(plan), index: 0, reps: 0 };
    showScreen("camera");
  }

  function finishSet() {
    const session = soloSession;
    session.reps += vision.counter.count;
    session.index++;
    if (session.index === session.steps.length) {
      library();
      showSheet({ label: session.name, title: "Workout klaar",
        message: session.reps + " reps · " + session.index + " sets. Je groepsscore blijft gelijk.",
        primary: "Naar Vandaag", secondary: "Mijn workouts", onPrimary: () => showScreen("home") });
      return;
    }
    library();
    showSheet({ label: session.name, title: "Set klaar",
      message: "Volgende oefening: " + session.steps[session.index].title + ".",
      primary: "Volgende oefening", secondary: "Stoppen",
      onPrimary() {
        soloSession = session;
        showScreen("camera");
      } });
  }

  screens.builder.addEventListener("keydown", event => {
    if (event.key !== "Escape" || isSheetOpen()) return;
    event.stopPropagation();
    if (event.target === search && search.value) {
      event.preventDefault();
      search.value = "";
      return filterCatalog();
    }
    back.click();
  });
  ui("build-workout").onclick = event => open("home", null, event.currentTarget);
  ui("edit-workout").onclick = event => open("home", state.group.routine, event.currentTarget);
  ui("my-workouts").onclick = library;
  ui("builder-new").onclick = () => open("library");
  for (const origin of ["onboard", "create"]) {
    ui("build-" + origin).onclick = event => open(origin, null, event.currentTarget);
  }
  return { open, library, finishSet };
}
