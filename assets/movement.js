const repGoal = 3;

function jointAngle(first, middle, last) {
  const start = Math.atan2(first.y - middle.y, first.x - middle.x);
  const end = Math.atan2(last.y - middle.y, last.x - middle.x);
  const degrees = Math.abs(start - end) * 180 / Math.PI;
  return Math.min(degrees, 360 - degrees);
}

function movementPhase(movement, points, aspect) {
  const required = movement === "pushup" ? [11, 13, 15, 23, 27] : [11, 23, 25, 27];
  const sides = [0, 1].map(offset => required.map(index => points[index + offset]))
    .filter(side => side.every(point => point && point.visibility >= 0.55 &&
      point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1))
    .map(side => side.map(point => ({ ...point, x: point.x * aspect })));
  const confidence = side => Math.min(...side.map(point => point.visibility));
  const best = sides.sort((left, right) => confidence(right) - confidence(left))[0];
  if (!best) return null;

  if (movement === "pushup") {
    const [shoulder, elbow, wrist, hip, ankle] = best;
    if (Math.abs(shoulder.x - ankle.x) < Math.abs(shoulder.y - ankle.y) ||
        wrist.y <= shoulder.y || jointAngle(shoulder, hip, ankle) < 140) return null;
    const bend = jointAngle(shoulder, elbow, wrist);
    return bend >= 152 ? "top" : bend <= 110 ? "bottom" : "moving";
  }

  const [shoulder, hip, knee, ankle] = best;
  if (shoulder.y >= hip.y || hip.y >= ankle.y) return null;
  const leg = jointAngle(hip, knee, ankle);
  const hinge = jointAngle(shoulder, hip, knee);
  if (movement === "hinge") {
    if (leg < 120) return null;
    return hinge >= 155 ? "top" : hinge <= 112 ? "bottom" : "moving";
  }
  if (movement === "lunge") {
    if (sides.length !== 2) return leg >= 155 && hinge >= 150 ? "top" : null;
    const [, otherHip, otherKnee, otherAnkle] = sides[1];
    const otherLeg = jointAngle(otherHip, otherKnee, otherAnkle);
    const stride = Math.abs(ankle.x - otherAnkle.x);
    if (Math.min(leg, otherLeg) >= 150 && hinge >= 140) return "top";
    return stride > 0.8 * (hip.y - shoulder.y) && Math.max(leg, otherLeg) <= 125 ? "bottom" : "moving";
  }
  if (movement !== "squat") return null;
  return leg >= 155 && hinge >= 145 ? "top" : leg <= 112 ? "bottom" : "moving";
}

class RepCounter {
  constructor() {
    this.count = 0;
    this.interrupt();
  }

  interrupt() {
    this.expected = "start";
    this.candidate = null;
    this.lastSeen = -Infinity;
    this.tracked = false;
  }

  observe(movement, landmarks, aspect, now) {
    if (now - this.lastSeen > 500) this.interrupt();
    const phase = movementPhase(movement, landmarks, aspect);
    this.tracked = Boolean(phase);
    if (!phase) {
      this.candidate = null;
      return;
    }
    this.lastSeen = now;
    if (phase !== this.candidate) {
      this.candidate = phase;
      this.since = now;
      return;
    }
    if (now - this.since < 75) return;
    if (this.expected === "bottom" && phase === "bottom") {
      this.expected = "return";
    } else if (this.expected !== "bottom" && phase === "top") {
      if (this.expected === "return" && now - this.started >= 450) this.count++;
      this.expected = "bottom";
      this.started = now;
    }
  }
}
