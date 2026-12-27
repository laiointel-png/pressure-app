function jointAngle(first, middle, last) {
  const start = Math.atan2(first.y - middle.y, first.x - middle.x);
  const end = Math.atan2(last.y - middle.y, last.x - middle.x);
  const degrees = Math.abs(start - end) * 180 / Math.PI;
  return Math.min(degrees, 360 - degrees);
}

function visibleJoint(point) {
  return point && point.visibility >= 0.4 && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1;
}

function visibleSides(points, aspect, required) {
  return [0, 1].map(offset => {
    const joint = index => {
      const point = points[index + offset];
      return visibleJoint(point) ? { x: point.x * aspect, y: point.y } : null;
    };
    return {
      shoulder: joint(11), elbow: joint(13), wrist: joint(15),
      hip: joint(23), knee: joint(25), ankle: joint(27),
      confidence: Math.min(...required.map(index => visibleJoint(points[index + offset])
        ? points[index + offset].visibility : 0)),
    };
  }).filter(side => side.confidence > 0).sort((left, right) => right.confidence - left.confidence);
}

function squatPhase(side, standing) {
  const { shoulder, hip, knee, ankle } = side;
  const height = Math.hypot(shoulder.x - hip.x, shoulder.y - hip.y);
  if (height < 0.06 || hip.y <= shoulder.y) return null;
  const gap = knee.y - hip.y;
  const leg = ankle ? jointAngle(hip, knee, ankle) : null;
  const straight = leg === null || leg >= 148;
  const upright = straight && jointAngle(shoulder, hip, knee) >= 135 && gap >= height * 0.48;
  if (!standing) return upright ? "top" : "moving";

  const compressed = gap <= standing.gap * 0.62;
  const lowered = hip.y - standing.hipY >= 0.25 * standing.height;
  if ((leg !== null && leg <= 122) || (compressed && lowered)) return "bottom";
  if (upright && gap >= standing.gap * 0.76) return "top";
  return "moving";
}

function movementPhase(movement, sides, standing) {
  const best = sides[0];
  if (!best) return null;
  const { shoulder, elbow, wrist, hip, knee, ankle } = best;
  if (movement === "squat") return squatPhase(best, standing);

  if (movement === "pushup") {
    const end = ankle || knee || hip;
    if (Math.abs(shoulder.x - end.x) < Math.abs(shoulder.y - end.y) ||
        wrist.y <= shoulder.y || (end !== hip && jointAngle(shoulder, hip, end) < 135)) return null;
    const bend = jointAngle(shoulder, elbow, wrist);
    return bend >= 145 ? "top" : bend <= 118 ? "bottom" : "moving";
  }

  if (shoulder.y >= hip.y || (ankle && hip.y >= ankle.y)) return null;
  const leg = ankle ? jointAngle(hip, knee, ankle) : null;
  const hinge = jointAngle(shoulder, hip, knee);
  if (movement === "hinge") {
    if (leg !== null && leg < 120) return null;
    return hinge >= 148 ? "top" : hinge <= 118 ? "bottom" : "moving";
  }
  if (movement === "lunge") {
    if (sides.length !== 2) return leg >= 150 && hinge >= 145 ? "top" : null;
    const other = sides[1];
    const otherLeg = jointAngle(other.hip, other.knee, other.ankle);
    const stride = Math.abs(ankle.x - other.ankle.x);
    if (Math.min(leg, otherLeg) >= 145 && hinge >= 140) return "top";
    return stride > 0.7 * (hip.y - shoulder.y) && Math.max(leg, otherLeg) <= 130 ? "bottom" : "moving";
  }
  return null;
}

class RepCounter {
  constructor() {
    this.count = 0;
    this.interrupt();
  }

  interrupt() {
    this.expected = "start";
    this.departure = null;
    this.lastDuration = null;
    this.tooFast = false;
    this.candidate = null;
    this.standing = null;
    this.lastSeen = -Infinity;
    this.tracked = false;
  }

  observe(movement, landmarks, aspect, now) {
    const torsoVisible = [0, 1].some(offset =>
      visibleJoint(landmarks[11 + offset]) && visibleJoint(landmarks[23 + offset]));
    const recoveringSquat = movement === "squat" && this.expected === "return" && torsoVisible;
    if (now - this.lastSeen > (recoveringSquat ? 1200 : 750)) this.interrupt();
    const required = movement === "pushup" ? [11, 13, 15, 23]
      : movement === "lunge" ? [11, 23, 25, 27] : [11, 23, 25];
    const sides = visibleSides(landmarks, aspect, required);
    const phase = movementPhase(movement, sides, this.standing);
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
    if (movement === "squat" && phase === "top") {
      const { shoulder, hip, knee } = sides[0];
      const gap = knee.y - hip.y;
      if (!this.standing || this.expected !== "bottom" || gap > this.standing.gap) {
        this.standing = { gap, hipY: hip.y, height: Math.hypot(shoulder.x - hip.x, shoulder.y - hip.y) };
      }
    }
    if (this.expected === "bottom" && phase === "bottom") {
      this.tooFast = false;
      this.expected = "return";
    } else if (this.expected !== "bottom" && phase === "top") {
      if (this.expected === "return") this.lastDuration = now - (this.departure ?? this.started);
      this.tooFast = this.expected === "return" && this.lastDuration < 450;
      if (this.expected === "return" && !this.tooFast) this.count++;
      this.expected = "bottom";
      this.started = now;
    }
  }
}
