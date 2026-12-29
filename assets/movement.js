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

function pushupPhase(sides, standing) {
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
    const end = ankle || knee || hip;
    if (Math.abs(shoulder.x - end.x) < Math.abs(shoulder.y - end.y) ||
        (end !== hip && jointAngle(shoulder, hip, end) < 135)) return null;
  }
  const bend = jointAngle(shoulder, elbow, wrist);
  if (bend >= 133 && extension >= (standing ? standing.extension * 0.84 : torso * 0.55)) return "top";
  if (standing && bend <= 118 && extension <= standing.extension * 0.7 &&
      shoulder.y - standing.shoulderY >= standing.extension * 0.25 &&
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

function movementPhase(movement, sides, standing) {
  const best = sides[0];
  if (!best) return null;
  const { shoulder, hip, knee, ankle } = best;
  if (movement === "squat") return squatPhase(best, standing, sides[1]);
  if (movement === "pushup") return pushupPhase(sides, standing);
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
    const required = movement === "pushup" ? [11, 13, 15, 23]
      : movement === "lunge" ? [11, 23, 25, 27] : [11, 23, 25];
    const sides = visibleSides(landmarks, aspect, required);
    if (movement === "pushup" && this.standing && sides[0]?.offset !== this.standing.offset) {
      if (sides.length > 1) sides.reverse();
      else sides.length = 0;
    }
    if (movement === "squat" && sides.length === 2 && this.standing &&
        Math.abs(sides[0].knee.y - sides[1].knee.y) > this.standing.height * 0.4) {
      this.splitUntil = now + 320;
    }
    const phase = sides.length === 1 && now < this.splitUntil ? null : movementPhase(movement, sides, this.standing);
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
      const higher = !this.standing || (movement !== "pushup" && hip.y < this.standing.hipY);
      if (this.expected !== "bottom" || higher) {
        this.standing = {
          offset: sides[0].offset, gap: knee ? knee.y - hip.y : 0, hipY: hip.y, shoulderY: shoulder.y,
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
