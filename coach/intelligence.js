import { createParser } from "@openuidev/lang-core";

const component = properties => ({ type: "object", properties, required: Object.keys(properties) });
const parser = createParser({
  $defs: {
    Coach: component({ cards: { type: "array", items: {} } }),
    Results: component({}),
    Technique: component({}),
    Team: component({}),
    Plan: component({ minutes: { type: "number" }, weights: { type: "boolean" }, focus: { type: "string" } }),
  },
}, "Coach");

function cards(program) {
  const { root, meta } = parser.parse(program);
  if (meta.errors.length || meta.incomplete || root?.typeName !== "Coach") throw new Error("Invalid coach cards");
  return root.props.cards;
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(text, onClick, className = "primary-button") {
  const control = element("button", text, className);
  control.type = "button";
  control.addEventListener("click", onClick);
  return control;
}

function stats(sets) {
  const valid = sets.filter(set => Number.isSafeInteger(set?.count) && set.count > 0 &&
    Number.isFinite(set.totalMs) && set.totalMs >= 450 * set.count);
  const count = valid.reduce((sum, set) => sum + set.count, 0);
  const rejected = valid.reduce((sum, set) => sum + (Number.isSafeInteger(set.rejected) ? set.rejected : 0), 0);
  const pace = count ? valid.reduce((sum, set) => sum + set.totalMs, 0) / count / 1000 : 0;
  return { count, pace, rejected };
}

const seconds = value => value.toFixed(1).replace(".", ",") + " s";

function results({ sets, steps, completed }) {
  const section = element("section", "", "coach-card");
  const { count, pace, rejected } = stats(sets);
  section.append(element("h3", count ? count + " reps · " + seconds(pace) + " per rep" : "Jouw voortgang"));
  const list = element("ol");
  steps.forEach((step, index) => {
    const row = element("li");
    const measured = stats([sets[index]]);
    row.append(element("span", step.title), element("b", measured.count
      ? measured.count + "× · " + seconds(measured.pace)
      : index < completed ? "Klaar" : step.reps + "× gepland"));
    if (index < completed) row.className = "coach-done";
    list.append(row);
  });
  section.append(list);
  if (count) section.append(element("p", rejected
    ? rejected + "× te snel, niet meegeteld. Neem rustig de tijd om terug te komen."
    : "Gemiddelde per getelde rep, zonder rust tussen de sets."));
  return section;
}

function technique({ steps, completed, sets }) {
  const section = element("section", "", "coach-card coach-tip");
  const next = steps[completed];
  const { pace, rejected } = stats(sets);
  const guidance = rejected || (pace && pace < 2)
    ? "Probeer het tempo van het voorbeeld: 3,2 seconden per rep."
    : next ? next.cues[0] + ". " + next.descend : "Je hebt alle oefeningen afgerond.";
  section.append(element("h3", next ? "Nu · " + next.title + " × " + next.reps : "Training klaar"),
    element("p", guidance));
  return section;
}

function team({ members, finished, steps }) {
  const section = element("section", "", "coach-card");
  section.append(element("h3", "Groepsdoel · " + finished + "/" + members + " klaar"),
    element("p", finished === members ? "Iedereen op de dagstand is klaar."
      : `Haal samen ${steps.length}/${steps.length}. Nog ${members - finished} te gaan volgens de dagstand.`));
  return section;
}

function renderToday(output, context) {
  const { completed, steps, members, start } = context;
  const components = { Results: results, Technique: technique, Team: team };
  const order = completed ? ["Results()", "Technique()"] : ["Technique()", "Results()"];
  if (members > 1) order.push("Team()");
  const nodes = cards("root = Coach([" + order.join(",") + "])");
  output.replaceChildren(...nodes.map(node => components[node.typeName](context)));
  if (completed < steps.length) output.append(button("Start " + steps[completed].title, start));
}

const focuses = { full: "Hele lichaam", legs: "Benen", duo: "Squat & push-up" };
const times = [5, 10, 15];

function choice(label, options, initial) {
  const field = element("label", label);
  const select = element("select");
  for (const [value, text] of options) select.add(new Option(text, value));
  select.value = String(initial);
  field.append(select);
  return field;
}

function renderPlan(card, context) {
  const { minutes, weights, focus } = card.props;
  const { library, setup, sets, completed, apply } = context;
  const squat = weights ? "squat" : "air";
  const hinge = weights ? "hinge" : "morning";
  const order = {
    full: [squat, "pushup", hinge, "lunge"],
    legs: [squat, hinge, "lunge", "air"],
    duo: [squat, "pushup", squat, "pushup"],
  }[focus];
  const { pace, rejected } = stats(sets);
  const estimate = Math.max(3.2, pace);
  const cap = rejected ? 10 : minutes === 5 ? 10 : minutes === 10 ? 15 : 20;
  const reps = [20, 15, 12, 10].find(amount => amount <= cap && amount * 4 * estimate + 135 <= minutes * 60);
  const result = element("section", "", "coach-card");
  if (!reps) {
    result.append(element("h3", "Kies meer tijd"), element("p",
      "Op je gemeten tempo past de kortste routine niet in dit tijdvak met drie pauzes van 45 seconden."));
    return result;
  }
  const steps = order.map(id => ({ id, reps }));
  const duration = Math.ceil((reps * 4 * estimate + 135) / 60);
  result.append(element("h3", focuses[focus] + " · ± " + duration + " min"));
  const list = element("ol");
  for (const step of steps) {
    const row = element("li");
    row.append(element("span", library.get(step.id).title), element("b", step.reps + "×"));
    list.append(row);
  }
  result.append(list, element("p", "Gerekend met " + seconds(estimate) + " per rep en 3 × 45 s rust." +
    (rejected ? " Na je snelle reps kiezen we 10 per set." : "")));
  if (!setup) result.append(element("p", completed
    ? "Je training van vandaag blijft staan. Na opslaan geldt dit voorstel voor jou vanaf morgen."
    : "Controleer het voorstel en sla het daarna op voor je groep."));
  result.append(button(setup ? "Kies deze workout" : "Voorstel bekijken", () => apply(steps)));
  return result;
}

function programFor(minutes, weights, focus) {
  return 'root = Coach([Plan(' + minutes + ',' + weights + ',"' + focus + '")])';
}

const programs = times.flatMap(minutes => [false, true].flatMap(weights =>
  Object.keys(focuses).map(focus => programFor(minutes, weights, focus))));

async function suggest(request, defaults, signal) {
  const model = window.LanguageModel;
  if (!model || await model.availability() !== "available" || signal.aborted) return null;
  const session = await model.create({ signal });
  try {
    const prompt = "Select one OpenUI workout matching the Dutch request. Use defaults for missing details. " +
      "Plan(minutes, dumbbells, focus): full = whole body, legs = lower body, duo = squat and push-up. " +
      "Defaults: " + defaults + ". Return one allowed program as a JSON string. Request: " + request;
    const answer = await session.prompt(prompt, { signal, responseConstraint: { type: "string", enum: programs } });
    const program = JSON.parse(answer);
    return programs.includes(program) ? program : null;
  } finally {
    session.destroy();
  }
}

function localPlan(request, defaults) {
  const text = request.toLowerCase();
  const duration = text.match(/\b(5|10|15)\s*(?:min|m\b)/);
  const minutes = duration ? Number(duration[1]) : /kwartier|vijftien min/.test(text) ? 15 :
    /vijf min/.test(text) ? 5 : /tien min/.test(text) ? 10 : defaults.minutes;
  const weights = /(zonder|geen)\s+(?:extra )?(gewichten?|dumbbells?|materiaal|apparat\w*|spullen)|eigen gewicht|lichaamsgewicht|bodyweight/.test(text)
    ? false : /dumbbell|gewichten/.test(text) ? true : defaults.weights;
  const focus = /benen|onderlichaam|leg day|beenspieren/.test(text) ? "legs" : /duo|dubbele ronde/.test(text) ? "duo" :
    /full body|hele (?:lichaam|lijf)/.test(text) ? "full" : defaults.focus;
  return programFor(minutes, weights, focus);
}

function planner(output, context) {
  const controls = element("div", "", "coach-fields");
  const duration = choice("Tijd", times.map(value => [value, value + " min"]), 10);
  const gear = choice("Materiaal", [["no", "Eigen gewicht"], ["yes", "Dumbbells"]],
    context.steps.some(step => step.equipment === "dumbbell") ? "yes" : "no");
  const target = choice("Focus", Object.entries(focuses), "full");
  const request = element("input");
  request.type = "text";
  request.maxLength = 140;
  request.placeholder = "Bijv. 5 min zonder gewichten";
  request.setAttribute("aria-label", "Jouw trainingswens");
  const status = element("small");
  status.setAttribute("role", "status");
  const preview = element("div");
  const fields = [duration, gear, target].map(field => field.querySelector("select"));
  function preferences() {
    return { minutes: Number(fields[0].value), weights: fields[1].value === "yes", focus: fields[2].value };
  }
  function show(program, source) {
    const [card] = cards(program);
    const { minutes, weights, focus } = card.props;
    fields[0].value = String(minutes);
    fields[1].value = weights ? "yes" : "no";
    fields[2].value = focus;
    status.textContent = source;
    preview.replaceChildren(renderPlan(card, context));
  }
  function refresh() {
    request.value = "";
    show(localPlan("", preferences()), "Lokaal voorstel · pas de keuzes hierboven aan.");
  }
  const submit = button("Maak voorstel", async () => {
    const text = request.value.trim();
    if (!text) return refresh();
    const defaults = preferences();
    const controller = new AbortController();
    const cancel = () => controller.abort();
    context.signal.addEventListener("abort", cancel, { once: true });
    const timer = setTimeout(cancel, 6000);
    status.textContent = "Voorstel maken…";
    preview.replaceChildren();
    for (const control of [...fields, request, submit]) control.disabled = true;
    const program = await Promise.race([
      suggest(text, localPlan("", defaults), controller.signal).catch(() => null),
      new Promise(resolve => controller.signal.addEventListener("abort", () => resolve(null), { once: true })),
    ]);
    clearTimeout(timer);
    context.signal.removeEventListener("abort", cancel);
    if (context.signal.aborted || !output.contains(controls)) return;
    for (const control of [...fields, request, submit]) control.disabled = false;
    show(program || localPlan(text, defaults), program ? "AI op dit toestel · controleer de keuzes." :
      "Lokale trefwoorden · controleer tijd, materiaal en focus.");
    submit.focus({ preventScroll: true });
  }, "secondary-button");
  request.onkeydown = event => {
    if (event.key === "Enter") {
      event.preventDefault();
      submit.click();
    }
  };
  controls.onchange = event => {
    if (event.target instanceof HTMLSelectElement) refresh();
  };
  controls.append(duration, gear, target);
  output.replaceChildren(controls, request, submit, status, preview);
  refresh();
}

export function mount(panel, context) {
  const output = element("div", "", "coach-output");
  if (context.setup) {
    panel.replaceChildren(output);
    planner(output, context);
    return;
  }
  const menu = element("div", "", "coach-menu");
  function select(index) {
    Array.from(menu.children).forEach((item, position) => item.setAttribute("aria-pressed", String(position === index)));
    if (index === 0) renderToday(output, context);
    else planner(output, context);
  }
  if (context.canEdit) menu.append(button("Vandaag", () => select(0), "coach-tab"),
    button("Workout maken", () => select(1), "coach-tab"));
  panel.replaceChildren(menu, output);
  select(0);
  if (!context.canEdit) panel.append(element("small", "De groepsmaker kiest de routine."));
}
