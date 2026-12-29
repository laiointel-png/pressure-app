function jointAngle(first, middle, last) {
  const start = Math.atan2(first.y - middle.y, first.x - middle.x);
  const end = Math.atan2(last.y - middle.y, last.x - middle.x);
  const degrees = Math.abs(start - end) * 180 / Math.PI;
  return Math.min(degrees, 360 - degrees);
}

function visibleJoint(point) {
  return point && point.visibility >= 0.4 && (point.presence ?? 1) >= 0.4 &&
    point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1;
}

function visibleSides(points, aspect, required) {
  return [0, 1].map(offset => {
    const joint = index => {
      const point = points[index + offset];
      return visibleJoint(point) ? { x: point.x * aspect, y: point.y, z: (point.z ?? 0) * aspect } : null;
    };
    return {
      offset,
      shoulder: joint(11), elbow: joint(13), wrist: joint(15),
      hip: joint(23), knee: joint(25), ankle: joint(27),
      confidence: Math.min(...required.map(index => visibleJoint(points[index + offset])
        ? points[index + offset].visibility : 0)),
    };
  }).filter(side => side.confidence > 0).sort((left, right) => right.confidence - left.confidence);
}

function squatPhase(side, standing, other) {
  const { shoulder, hip, knee, ankle } = side;
  const height = Math.hypot(shoulder.x - hip.x, shoulder.y - hip.y);
  if (height < 0.06 || hip.y <= shoulder.y) return null;
  const gap = knee.y - hip.y;
  const leg = ankle ? jointAngle(hip, knee, ankle) : null;
  const straight = leg === null || leg >= 148;
  const upright = straight && jointAngle(shoulder, hip, knee) >= 135 &&
    hip.y - shoulder.y >= height * 0.78 && gap >= height * 0.48;
  if (!standing) return upright ? "top" : "moving";

  const dropped = (hip.y - standing.hipY) / standing.height;
  const compressed = gap <= standing.gap * 0.62 && (!other || other.knee.y - other.hip.y <= standing.height * 0.45);
  const floorPose = side.wrist && side.elbow && side.wrist.y >= knee.y - height * 0.08 &&
    (!ankle || ankle.y - knee.y < standing.height * 0.4);
  if (compressed && !floorPose && dropped >= 0.3) return "bottom";
  if (upright && gap >= standing.gap * 0.76 && dropped < 0.22) return "top";
  return "moving";
}

function pushupPhase(sides, standing, movement) {
  const { shoulder, elbow, wrist, hip, knee, ankle } = sides[0];
  const extension = wrist.y - shoulder.y;
  const torso = Math.hypot(shoulder.x - hip.x, shoulder.y - hip.y);
  if (torso < 0.07 || extension <= 0 || wrist.y < hip.y - torso * 0.12) return null;
  const other = sides[1];
  const front = other && Math.abs(shoulder.x - other.shoulder.x) > torso * 0.6 &&
    other.wrist.y > other.hip.y - torso * 0.12 &&
    (hip.z + other.hip.z - shoulder.z - other.shoulder.z) > torso * 1.15 &&
    Math.abs(other.shoulder.y - shoulder.y) < torso * 0.45 &&
    Math.abs(other.wrist.y - wrist.y) < torso * 0.45;
  if (!front) {
    const end = movement === "kneepush" ? knee : ankle || knee || hip;
    if (!end || (movement === "kneepush" && ankle && jointAngle(hip, knee, ankle) > 140)) return null;
    if (Math.abs(shoulder.x - end.x) < Math.abs(shoulder.y - end.y) ||
        (end !== hip && jointAngle(shoulder, hip, end) < 135)) return null;
  }
  const bend = jointAngle(shoulder, elbow, wrist);
  const extended = movement === "elevated" ? 122 : 133;
  if (movement === "elevated" && !standing && hip.y > shoulder.y && hip.y - shoulder.y < torso * 0.42) return null;
  if (bend >= extended && extension >= (standing ? standing.extension * 0.84 : torso * 0.55)) return "top";
  const depth = movement === "kneepush" ? 0.66 : 0.59;
  if (standing && bend <= 110 && extension <= standing.extension * depth &&
      shoulder.y - standing.shoulderY >= standing.extension * 0.33 &&
      Math.abs(wrist.y - standing.wristY) < standing.extension * 0.32) return "bottom";
  return "moving";
}

function lungePhase(sides, standing) {
  const { shoulder, hip, knee, ankle } = sides[0];
  const height = hip.y - shoulder.y;
  if (height < 0.06) return null;
  const leg = jointAngle(hip, knee, ankle);
  const other = sides[1];
  const otherLeg = other ? jointAngle(other.hip, other.knee, other.ankle) : 0;
  const extended = Math.max(leg, otherLeg) >= 140 && (!other || Math.min(leg, otherLeg) >= 105) &&
    jointAngle(shoulder, hip, knee) >= 135;
  const drop = standing ? (hip.y - standing.hipY) / standing.height : 0;
  if (extended && drop < 0.22 && knee.y - hip.y >= height * 0.4) return "top";
  if (!other || !standing) return null;
  const stride = Math.abs(ankle.x - other.ankle.x) / standing.height;
  const staggered = Math.abs(knee.y - other.knee.y) > 0.25 * standing.height &&
    Math.abs(ankle.y - other.ankle.y) > 0.17 * standing.height &&
    Math.max(leg, otherLeg) >= 112;
  const bent = Math.min(leg, otherLeg) <= 120 && (Math.max(leg, otherLeg) <= 135 || staggered);
  return drop >= 0.32 && bent && (stride > 0.7 || staggered) ? "bottom" : "moving";
}

const pushMovements = new Set(["pushup", "kneepush", "elevated"]);
const armMovements = new Set(["curl", "lateral", "front", "row", "upright", "press", "extension", "bench", "kickback"]);

function cyclePhase(start, peak) {
  if (start) return "top";
  return peak ? "bottom" : "moving";
}

function armPhase(movement, sides, standing) {
  const { shoulder, elbow, wrist, hip } = sides[0];
  const height = Math.hypot(shoulder.x - hip.x, shoulder.y - hip.y);
  if (height < 0.06) return null;
  const upright = (hip.y - shoulder.y) / height;
  const hand = (wrist.y - shoulder.y) / height;
  const upper = (elbow.y - shoulder.y) / height;
  const reach = Math.abs(wrist.x - shoulder.x) / height;
  const bend = jointAngle(shoulder, elbow, wrist);
  const lift = jointAngle(hip, shoulder, elbow);
  const other = sides[1];
  if (movement === "bench") {
    if (Math.abs(upright) > 0.36) return null;
    return cyclePhase(hand < -0.65 && bend >= 122, hand > -0.18 && upper > 0.05 &&
      standing && Math.abs(shoulder.y - standing.shoulderY) < height * 0.25);
  }
  if (standing && Math.abs(shoulder.y - standing.shoulderY) > standing.height * 0.26) return null;
  if (movement === "row" || movement === "kickback") {
    if (upright < -0.1 || upright > 0.84) return null;
    if (movement === "row") {
      return cyclePhase(bend >= 138 && hand > 0.74, bend <= 100 && upper < 0.13 && hand < 0.39);
    }
    return cyclePhase(bend < 150 && lift < 35 && reach < 0.75 && hand > 0.54,
      bend >= 158 && lift < 35 && reach > 0.82 && hand < 0.63);
  }
  if (upright < 0.82) return null;
  switch (movement) {
    case "curl":
      return cyclePhase(bend > 145 && hand > 0.6 && lift < 35,
        bend < 94 && hand < 0.5 && upper > 0.28 && lift < 36);
    case "front":
      if (other && Math.abs(wrist.x - other.wrist.x) > height * 1.4) return null;
      return cyclePhase(upper > 0.34 && lift < 28 && reach < 0.35 && hand > 0.43,
        hand < 0.25 && hand > -0.3 && lift > 48 && bend > 125 && reach > 0.62);
    case "lateral": {
      if (!other) return null;
      const span = Math.abs(wrist.x - other.wrist.x) / height;
      const otherHand = (other.wrist.y - other.shoulder.y) / height;
      return cyclePhase(upper > 0.33 && lift < 38 && span < 1.55 && hand > 0.42,
        lift > 68 && bend > 135 && Math.abs(hand) < 0.28 && Math.abs(otherHand) < 0.28 && span > 1.85);
    }
    case "upright":
      return cyclePhase(upper > 0.34 && lift < 35 && hand > 0.52 && bend > 135,
        upper < 0.22 && lift > 66 && bend < 104 && hand > upper && hand < 0.48);
    case "press":
      if (!other) return null;
      return cyclePhase(bend < 110 && hand < 0.18 && hand > -0.4 && upper > 0.14,
        hand < -0.62 && other.wrist.y < other.shoulder.y - height * 0.58 && bend > 132 && lift > 135);
    case "extension":
      if (other && Math.abs(wrist.x - other.wrist.x) > height * 0.65) return null;
      return cyclePhase(hand > -0.46 && hand < 0.12 && upper < 0.15 && (bend < 120 || upper > -0.16),
        hand < -0.71 && upper < -0.21 && bend > 142 && lift > 125);
  }
  return null;
}

function floorPhase(movement, side, standing) {
  const { shoulder, hip, knee } = side;
  const height = Math.hypot(shoulder.x - hip.x, shoulder.y - hip.y);
  if (height < 0.08 || knee.y >= hip.y) return null;
  const inclination = (hip.y - shoulder.y) / height;
  const angle = jointAngle(shoulder, hip, knee);
  if (movement === "bridge") {
    if (inclination > 0.23) return null;
    return cyclePhase(inclination > -0.19 && angle < 157,
      standing && angle >= 159 && standing.hipY - hip.y > standing.height * 0.19 &&
      Math.abs(shoulder.y - standing.shoulderY) < standing.height * 0.16);
  }
  const seated = movement === "situp";
  return cyclePhase(Math.abs(inclination) < 0.17 && angle > 115,
    standing && inclination > (seated ? 0.73 : 0.34) && angle < (seated ? 95 : 119) &&
    standing.shoulderY - shoulder.y > standing.height * (seated ? 0.54 : 0.28) &&
    Math.abs(hip.y - standing.hipY) < standing.height * 0.22);
}

function jackPhase(sides) {
  if (sides.length !== 2) return null;
  const [first, second] = sides;
  const height = first.hip.y - first.shoulder.y;
  if (height < 0.06) return null;
  const spread = Math.abs(first.ankle.x - second.ankle.x) / height;
  return cyclePhase(spread < 0.56 && sides.every(side => side.wrist.y > side.shoulder.y + height * 0.55),
    spread > 0.86 && sides.every(side => side.wrist.y < side.shoulder.y - height * 0.45));
}

function movementPhase(movement, sides, standing) {
  const best = sides[0];
  if (!best) return null;
  const { shoulder, hip, knee, ankle } = best;
  if (movement === "squat") return squatPhase(best, standing, sides[1]);
  if (pushMovements.has(movement)) return pushupPhase(sides, standing, movement);
  if (armMovements.has(movement)) return armPhase(movement, sides, standing);
  if (movement === "jack") return jackPhase(sides);
  if (["bridge", "crunch", "situp"].includes(movement)) return floorPhase(movement, best, standing);
  if (shoulder.y >= hip.y || (ankle && hip.y >= ankle.y)) return null;
  if (movement === "lunge") return lungePhase(sides, standing);
  if (movement === "hinge") {
    if (ankle && jointAngle(hip, knee, ankle) < 120) return null;
    const hinge = jointAngle(shoulder, hip, knee);
    if (hinge >= 148) return "top";
    if (standing && hinge <= 118 && hip.y - standing.hipY < standing.height * 0.35 &&
        shoulder.y - standing.shoulderY >= standing.height * 0.3) return "bottom";
    return "moving";
  }
  return null;
}

class RepCounter {
  constructor() {
    this.count = 0;
    this.totalMs = 0;
    this.rejected = 0;
    this.interrupt();
  }

  interrupt() {
    this.expected = "start";
    this.departure = null;
    this.lastDuration = null;
    this.tooFast = false;
    this.candidate = null;
    this.standing = null;
    this.splitUntil = -Infinity;
    this.strideUntil = -Infinity;
    this.lastSeen = -Infinity;
    this.tracked = false;
  }

  observe(movement, landmarks, aspect, now) {
    if (!Array.isArray(landmarks) || !Number.isFinite(aspect) || aspect <= 0 || !Number.isFinite(now)) {
      this.interrupt();
      return;
    }
    if (movement !== this.movement || Math.abs(aspect - this.aspect) > 0.05 || now < this.lastSeen) {
      this.interrupt();
      this.movement = movement;
      this.aspect = aspect;
    }
    if (now === this.lastSeen) return;
    const torsoVisible = [0, 1].some(offset =>
      visibleJoint(landmarks[11 + offset]) && visibleJoint(landmarks[23 + offset]));
    const recoveringSquat = movement === "squat" && this.expected === "return" && torsoVisible;
    if (now - this.lastSeen > (recoveringSquat ? 1200 : 750)) this.interrupt();
    const push = pushMovements.has(movement);
    const required = movement === "jack" ? [11, 15, 23, 27]
      : push || armMovements.has(movement) ? [11, 13, 15, 23]
      : movement === "lunge" ? [11, 23, 25, 27] : [11, 23, 25];
    const sides = visibleSides(landmarks, aspect, required);
    const feet = [landmarks[27], landmarks[28]];
    const span = movement === "squat" && feet.every(visibleJoint)
      ? Math.abs(feet[0].x - feet[1].x) * aspect : null;
    if (span !== null && this.standing?.span != null && span > this.standing.span + this.standing.height * 0.45) {
      this.strideUntil = now + 500;
    }
    if (this.expected === "return" && sides.length) {
      const { shoulder, hip } = sides[0];
      const height = this.standing.height;
      const overshoot = movement === "crunch" && hip.y - shoulder.y > height * 0.68;
      const overhead = movement === "lateral" && sides.every(side => side.wrist.y < side.shoulder.y - height * 0.45);
      if (overshoot || overhead) this.interrupt();
    }
    if ((push || armMovements.has(movement)) && this.standing && sides[0]?.offset !== this.standing.offset) {
      if (sides.length > 1) sides.reverse();
      else sides.length = 0;
    }
    if (movement === "squat" && sides.length === 2 && this.standing &&
        Math.abs(sides[0].knee.y - sides[1].knee.y) > this.standing.height * 0.4) {
      this.splitUntil = now + 320;
    }
    const split = now < this.strideUntil || (sides.length === 1 && now < this.splitUntil);
    const phase = split ? null : movementPhase(movement, sides, this.standing);
    this.tracked = Boolean(phase);
    if (!phase) {
      this.candidate = null;
      return;
    }
    this.lastSeen = now;
    if (this.expected === "bottom") {
      if (phase === "top") this.departure = null;
      else this.departure ??= now;
    }
    if (phase !== this.candidate) {
      this.candidate = phase;
      this.since = now;
      return;
    }
    if (now - this.since < 65) return;
    if (phase === "top") {
      const { shoulder, hip, knee, wrist } = sides[0];
      const higher = !this.standing || (!push && hip.y < this.standing.hipY);
      if (this.expected !== "bottom" || higher) {
        this.standing = {
          offset: sides[0].offset, gap: knee ? knee.y - hip.y : 0, hipY: hip.y, shoulderY: shoulder.y,
          span,
          height: Math.hypot(shoulder.x - hip.x, shoulder.y - hip.y),
          extension: wrist ? wrist.y - shoulder.y : 0, wristY: wrist?.y,
        };
      }
    }
    if (this.expected === "bottom" && phase === "bottom") {
      this.tooFast = false;
      this.expected = "return";
    } else if (this.expected !== "bottom" && phase === "top") {
      if (this.expected === "return") this.lastDuration = now - (this.departure ?? this.started);
      this.tooFast = this.expected === "return" && this.lastDuration < 450;
      if (this.tooFast) this.rejected++;
      else if (this.expected === "return") {
        this.count++;
        this.totalMs += this.lastDuration;
      }
      this.expected = "bottom";
      this.started = now;
    }
  }
}
