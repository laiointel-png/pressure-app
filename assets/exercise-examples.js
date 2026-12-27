const exercisePoses = {
  squat: [
    { head: [134,25], shoulder: [130,48], hip: [130,103], leg: [132,145,130,184,147,184], arm: [151,80,155,48] },
    { head: [140,66], shoulder: [127,84], hip: [97,132], leg: [143,143,130,184,147,184], arm: [154,109,163,87] },
  ],
  hinge: [
    { head: [135,25], shoulder: [132,48], hip: [130,103], leg: [136,144,130,184,147,184], arm: [139,80,145,110] },
    { head: [163,85], shoulder: [142,88], hip: [91,111], leg: [130,140,130,184,147,184], arm: [144,120,146,153] },
  ],
  pushup: [
    { head: [207,114], shoulder: [184,119], hip: [126,140], leg: [83,155,39,170,45,184], arm: [184,151,184,184] },
    { head: [213,158], shoulder: [191,155], hip: [129,160], leg: [84,165,39,170,45,184], arm: [160,154,184,184] },
  ],
  lunge: [
    { head: [111,25], shoulder: [108,48], hip: [106,103], leg: [110,144,108,184,125,184], rear: [99,144,93,184,110,184], arm: [89,78,112,95] },
    { head: [136,60], shoulder: [132,83], hip: [127,139], leg: [171,142,172,184,189,184], rear: [107,177,67,170,76,184], arm: [113,113,137,131] },
  ],
};

function renderMovementExample(movement, weighted) {
  const [muscles, mistake] = {
    squat: ["Bovenbenen en billen", "Niet halverwege stoppen. Kom weer rechtop."],
    hinge: ["Hamstrings en billen", "Maak er geen squat van. Beweeg vanuit je heupen."],
    pushup: ["Borst en triceps", "Laat je heupen niet zakken. Houd je romp in één lijn."],
    lunge: ["Bovenbenen en billen", "Sla de terugweg niet over. Kom na elke stap rechtop."],
  }[movement];
  const [start, bottom] = exercisePoses[movement];
  const animate = (attribute, from, to) =>
    `<animate attributeName="${attribute}" dur="3.2s" repeatCount="indefinite" keyTimes="0;0.12;0.5;0.62;1" values="${from};${from};${to};${to};${from}"/>`;
  function line(color, width, coordinates) {
    const from = coordinates(start);
    const to = coordinates(bottom);
    return `<polyline stroke="${color}" stroke-width="${width}" points="${from}">${animate("points", from, to)}</polyline>`;
  }
  function disk(radius, color, coordinates) {
    const [left, top] = coordinates(start);
    const [right, low] = coordinates(bottom);
    return `<circle r="${radius}" fill="${color}" cx="${left}" cy="${top}">${animate("cx", left, right)}${animate("cy", top, low)}</circle>`;
  }
  const panel = document.querySelector("#movement-example");
  panel.innerHTML = `
    <svg viewBox="0 0 250 205" aria-hidden="true" fill="none" stroke-linecap="round" stroke-linejoin="round">
      <path d="M22 193H228" stroke="#52515c" stroke-width="2"/>
      ${start.rear ? line("#9391a3", 12, pose => [...pose.hip, ...pose.rear]) : ""}
      ${line("#f3f1fa", 14, pose => [...pose.hip, ...pose.leg])}
      ${line("#ff6536", 24, pose => [...pose.shoulder, ...pose.hip])}
      ${disk(13, "#fff", pose => pose.head)}
      ${line("#ffc4a5", 11, pose => [...pose.shoulder, ...pose.arm])}
      ${weighted ? disk(13, "#807f99", pose => pose.arm.slice(-2)) + disk(5, "#201f29", pose => pose.arm.slice(-2)) : ""}
    </svg>
    <button class="example-toggle" type="button"></button>
    <div class="form-tip"><strong>${muscles}</strong><p><b>Let op</b> · ${mistake}</p>
      <p>Richttempo: 3,2 seconden per herhaling, net als in het voorbeeld.</p></div>`;
  panel.hidden = false;
  const animation = panel.querySelector("svg");
  const button = panel.querySelector("button");
  function setPaused(paused) {
    if (paused) animation.pauseAnimations();
    else animation.unpauseAnimations();
    button.textContent = paused ? "Voorbeeld afspelen" : "Voorbeeld pauzeren";
  }
  setPaused(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  button.onclick = () => setPaused(!animation.animationsPaused());
}
