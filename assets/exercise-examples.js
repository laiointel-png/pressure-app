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

const standingPose = exercisePoses.hinge[0];
const bentPose = exercisePoses.hinge[1];
const seatedPose = { head: [99,67], shoulder: [98,90], hip: [100,140], leg: [145,140,145,184,161,184] };
const lyingPose = { head: [44,169], shoulder: [68,169], hip: [128,169], leg: [160,132,180,184,198,184], arm: [95,164,125,166] };

function armPoses(base, from, to) {
  return [{ ...base, arm: from }, { ...base, arm: to }];
}

Object.assign(exercisePoses, {
  curl: armPoses(standingPose, [137,80,140,111], [137,80,158,56]),
  lateral: armPoses(standingPose, [146,78,156,108], [166,48,198,45]),
  front: armPoses(standingPose, [137,80,140,111], [165,50,197,50]),
  row: armPoses(bentPose, [144,120,146,153], [112,79,119,108]),
  upright: armPoses(standingPose, [137,80,140,111], [162,43,143,69]),
  press: armPoses(seatedPose, [129,106,133,76], [107,59,107,27]),
  extension: armPoses(seatedPose, [79,60,55,78], [87,59,85,27]),
  kickback: armPoses(bentPose, [111,100,111,132], [111,100,80,112]),
  bench: armPoses(lyingPose, [69,139,69,105], [41,177,44,145]),
  jack: [
    { ...standingPose, arm: [147,77,151,108], rear: [123,144,122,184,105,184] },
    { ...standingPose, arm: [158,32,181,9], leg: [153,141,174,179,190,179], rear: [107,141,86,179,70,179] },
  ],
  bridge: [lyingPose, { ...lyingPose, hip: [126,146], leg: [166,125,180,184,198,184] }],
  crunch: [lyingPose, { ...lyingPose, head: [58,125], shoulder: [79,143], arm: [107,135,138,131] }],
  situp: [lyingPose, { ...lyingPose, head: [110,88], shoulder: [114,111], arm: [141,103,170,103] }],
  kneepush: exercisePoses.pushup.map(pose => ({ ...pose, leg: [88,184,45,165,44,150] })),
  elevated: exercisePoses.pushup,
});

function renderMovementExample(exercise) {
  const { movement } = exercise;
  const weighted = exercise.equipment === "dumbbell";
  const clip = exercise.id || movement;
  const [muscles, mistake] = exercise.tip ? [exercise.category, exercise.tip] : {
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
    <div class="form-stage">
    <video muted loop playsinline preload="auto" aria-describedby="sheet-message" hidden></video>
    <svg viewBox="0 0 250 205" aria-hidden="true" fill="none" stroke-linecap="round" stroke-linejoin="round">
      <path d="M22 193H228" stroke="#52515c" stroke-width="2"/>
      ${start.rear ? line("#9391a3", 12, pose => [...pose.hip, ...pose.rear]) : ""}
      ${line("#f3f1fa", 14, pose => [...pose.hip, ...pose.leg])}
      ${line("#ff6536", 24, pose => [...pose.shoulder, ...pose.hip])}
      ${disk(13, "#fff", pose => pose.head)}
      ${line("#ffc4a5", 11, pose => [...pose.shoulder, ...pose.arm])}
      ${weighted ? disk(13, "#807f99", pose => pose.arm.slice(-2)) + disk(5, "#201f29", pose => pose.arm.slice(-2)) : ""}
    </svg>
    </div>
    <div class="form-controls">
      <button class="example-toggle" type="button"></button>
      <button class="form-speed" type="button" aria-label="½× · Halve snelheid" aria-pressed="false" hidden>½×</button>
      <button class="form-angle" type="button" aria-label="Schuin aanzicht" aria-pressed="false" hidden>Schuin</button>
    </div>
    <input class="form-seek" type="range" min="0" max="100" step="1" value="0" aria-label="Positie in de beweging" hidden>
    <div class="form-tip"><strong>${muscles}</strong><p><b>Let op</b> · ${mistake}</p></div>`;
  panel.hidden = false;
  const animation = panel.querySelector("svg");
  const video = panel.querySelector("video");
  const button = panel.querySelector(".example-toggle");
  const speed = panel.querySelector(".form-speed");
  const angle = panel.querySelector(".form-angle");
  const seek = panel.querySelector(".form-seek");
  let paused = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let slow = false;
  let diagonal = false;
  let position = 0;
  let download;
  let objectUrl;
  video.muted = true;
  video.setAttribute("aria-label", exercise.title + " · uitvoering");

  function playback(stop) {
    paused = stop;
    if (paused || !video.hidden) animation.pauseAnimations();
    else animation.unpauseAnimations();
    button.textContent = paused ? "Afspelen" : "Pauzeren";
    button.setAttribute("aria-label", "Voorbeeld " + button.textContent.toLowerCase());
    if (paused) video.pause();
    else if (!video.hidden && objectUrl) video.play().catch(error => {
      if (error.name !== "AbortError" && video.isConnected) playback(true);
    });
  }

  function releaseView() {
    video.pause();
    download?.abort();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  }

  async function loadView() {
    releaseView();
    angle.setAttribute("aria-pressed", String(diagonal));
    download = new AbortController();
    const { signal } = download;
    try {
      const suffix = exercise.singleView ? "" : diagonal ? "-angle" : "-side";
      const response = await fetch("./assets/form/" + clip + suffix + ".mp4", { signal });
      if (!response.ok) throw new Error("Voorbeeld niet beschikbaar");
      const data = await response.blob();
      if (signal.aborted || !video.isConnected) return;
      objectUrl = URL.createObjectURL(data.slice(0, data.size, "video/mp4"));
      video.src = objectUrl;
    } catch {
      if (!signal.aborted) fallback();
    }
  }

  video.onloadeddata = () => {
    if (!video.isConnected || !objectUrl) return;
    video.hidden = false;
    animation.style.display = "none";
    speed.hidden = seek.hidden = false;
    angle.hidden = Boolean(exercise.singleView);
    video.playbackRate = slow ? 0.5 : 1;
    video.currentTime = position * video.duration;
    playback(paused);
  };
  function fallback() {
    if (!video.isConnected) return;
    releaseView();
    video.hidden = angle.hidden = speed.hidden = seek.hidden = true;
    animation.style.display = "";
    playback(paused);
  }
  video.onerror = fallback;
  video.ontimeupdate = () => {
    if (!paused && !video.paused && !video.seeking && video.duration) {
      position = video.currentTime / video.duration;
      seek.value = Math.round(position * 100);
    }
  };
  button.onclick = () => playback(!paused);
  speed.onclick = () => {
    slow = !slow;
    speed.setAttribute("aria-pressed", String(slow));
    video.playbackRate = slow ? 0.5 : 1;
  };
  angle.onclick = () => {
    if (video.duration) position = video.currentTime / video.duration;
    diagonal = !diagonal;
    loadView();
  };
  seek.oninput = () => {
    playback(true);
    position = Math.min(0.999, seek.valueAsNumber / 100);
    if (video.duration) video.currentTime = position * video.duration;
  };
  playback(paused);
  loadView();
  return releaseView;
}
