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
    (!ankle || ankle.y - knee.y < standing.height * 0.4 || side.wrist.y > knee.y + height * 0.25);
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
  if (front && movement !== "pushup") return null;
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
  if (height < 0.06 || !ankle) return null;
  const leg = jointAngle(hip, knee, ankle);
  const other = sides[1];
  const otherLeg = other?.ankle ? jointAngle(other.hip, other.knee, other.ankle) : 0;
  const splitStance = other?.ankle && Math.abs(ankle.x - other.ankle.x) > height &&
    Math.min(leg, otherLeg) >= 140 && Math.abs(shoulder.x - hip.x) < height * 0.35;
  const extended = Math.max(leg, otherLeg) >= 140 && (!other?.ankle || Math.min(leg, otherLeg) >= 105) &&
    (jointAngle(shoulder, hip, knee) >= 135 || splitStance);
  const drop = standing ? (hip.y - standing.hipY) / standing.height : 0;
  const upright = !standing?.staggered || shoulder.y - standing.shoulderY < standing.height * 0.31;
  if (extended && upright && drop < (standing?.staggered ? 0.25 : 0.22) && knee.y - hip.y >= height * 0.4) return "top";
  if (!other || !standing) return null;
  if (standing.staggered && drop > 0.4 && shoulder.y - standing.shoulderY > standing.height * 0.45 &&
      Math.abs(knee.y - other.knee.y) > standing.height * 0.22 &&
      Math.min(knee.y - hip.y, other.knee.y - other.hip.y) < standing.height * 0.5 &&
      Math.abs(ankle.y - standing.ankleY) < standing.height * 0.22 && leg <= 150) return "bottom";
  if (!other.ankle) return null;
  const stride = Math.abs(ankle.x - other.ankle.x) / standing.height;
  const staggered = Math.abs(knee.y - other.knee.y) > 0.25 * standing.height &&
    Math.abs(ankle.y - other.ankle.y) > 0.17 * standing.height &&
    Math.max(leg, otherLeg) >= 112;
  const bent = Math.min(leg, otherLeg) <= 120 && (Math.max(leg, otherLeg) <= 135 || staggered);
  const depthStride = Math.abs(shoulder.x - other.shoulder.x) > height * 0.5 &&
    Math.abs(ankle.z - other.ankle.z) > standing.height * 1.5 &&
    Math.abs(knee.y - other.knee.y) > standing.height * 0.22 && height > standing.height * 0.86 &&
    Math.abs(shoulder.x - hip.x) < height * 0.35;
  const walking = depthStride && drop >= 0.2 && shoulder.y - standing.shoulderY >= standing.height * 0.32;
  const lowered = Math.min(knee.y - hip.y, other.knee.y - other.hip.y) < height * 0.55;
  return bent && lowered && (walking || (drop >= 0.32 && (stride > 0.7 || staggered))) ? "bottom" : "moving";
}

const pushMovements = new Set(["pushup", "kneepush", "elevated"]);
const armMovements = new Set(["curl", "lateral", "front", "row", "upright", "press", "extension", "bench", "kickback"]);

function cyclePhase(start, peak) {
  if (start) return "top";
  return peak ? "bottom" : "moving";
}

function armLength({ shoulder, elbow, wrist }) {
  return Math.hypot(shoulder.x - elbow.x, shoulder.y - elbow.y) +
    Math.hypot(wrist.x - elbow.x, wrist.y - elbow.y);
}

function overheadPhase(movement, sides, standing) {
  const [side, other] = sides;
  const { shoulder, elbow, wrist, hip } = side;
  const length = armLength(side);
  if (length < 0.02 || (hip && hip.y <= shoulder.y)) return null;
  const spread = other && Math.abs(wrist.x - other.wrist.x) / length;
  const bend = jointAngle(shoulder, elbow, wrist);
  const hand = (shoulder.y - wrist.y) / length;
  const upper = (shoulder.y - elbow.y) / length;
  if (movement === "press") {
    if (length < 0.035) return null;
    const cropped = standing && hip && Math.hypot(hip.x - shoulder.x, hip.y - shoulder.y) < length * 0.3;
    const stable = standing && shoulder.y <= standing.shoulderY + length * 0.1;
    if (hip && !cropped && hip.y - shoulder.y < Math.abs(hip.x - shoulder.x) * (stable ? 0.5 : 0.78)) return null;
    const profile = !other || spread < 0.55 || Math.abs(shoulder.x - other.shoulder.x) < length * 0.42;
    const sidePress = profile && (hip || length > 0.15);
    const wideGrip = other && spread > 1 && hip && hip.y - shoulder.y > length * 1.15;
    if (wideGrip && bend < 130 && upper < 0.16 && hand > 0.18 &&
        other.shoulder.y - other.elbow.y < length * 0.12) return "top";
    const profileReturn = !other && standing && hip && hip.y - shoulder.y > length &&
      bend < 125 && hand < 0.8 && upper < 0.27 && jointAngle(hip, shoulder, elbow) < 120;
    if (sidePress && hand > -0.15 && (profileReturn || (bend < 112 && hand < 0.75 && upper < 0.025))) return "top";
    if ((sidePress || cropped) && bend > 132 && hand > 0.79 && upper > 0.22) return "bottom";
    if (!other || armLength(other) < 0.035) return sidePress ? "moving" : null;
    const farReach = other.shoulder.y - other.wrist.y;
    const farHand = farReach / armLength(other);
    return cyclePhase(spread > 0.5 && bend < 110 && hand < 0.9 && hand > -0.22 && upper < 0.08 &&
      farHand > -0.22 && farReach < length * 0.89 && other.shoulder.y - other.elbow.y < length * 0.18,
      hand > 0.79 && farHand > 0.76 && bend >= 122 && upper > 0.22);
  }
  if (other && Math.abs(wrist.x - other.wrist.x) > (hip ? (hip.y - shoulder.y) * 0.65 : length * 0.52)) return null;
  if (hip) {
    const height = Math.hypot(shoulder.x - hip.x, shoulder.y - hip.y);
    if (hip.y - shoulder.y < 0.82 * height || height < 0.06) return null;
    return cyclePhase(hand > 0 && hand * length < 0.46 * height && (bend < 120 || upper * length < 0.16 * height),
      hand * length > 0.71 * height && upper * length > 0.21 * height && bend > 142 && jointAngle(hip, shoulder, elbow) > 125);
  }
  if (!other || upper < 0.28) return null;
  return cyclePhase(bend < 100 && hand > 0 && hand < 0.71, hand > 0.85 && bend >= 125);
}

function benchPhase(sides, standing) {
  const arms = sides.filter(({ shoulder, hip }) => {
    const height = Math.hypot(shoulder.x - hip.x, shoulder.y - hip.y);
    return height > 0.06 && Math.abs(shoulder.y - hip.y) < height * 0.68;
  });
  if (!arms.length) return null;
  const reaches = arms.map(({ shoulder, hip, elbow, wrist }) => {
    const height = Math.hypot(shoulder.x - hip.x, shoulder.y - hip.y);
    return {
      hand: (shoulder.y - wrist.y) / height,
      upper: (shoulder.y - elbow.y) / height,
      bend: jointAngle(shoulder, elbow, wrist),
      travel: standing && (wrist.y - standing.wristY) / standing.height,
    };
  });
  const extended = reaches.some(arm => (arm.hand > 0.68 && arm.upper > 0.15 && arm.bend > 116) ||
    (arm.hand > 0.65 && arm.upper > 0.13 && arm.bend > 162));
  const lowered = reaches.every(arm => arm.hand < 0.5 && arm.upper < 0.1) &&
    reaches.some(arm => arm.upper < 0.02 && (arm.travel > 0.28 ||
      (arm.bend < 105 && arm.upper < -0.05 && arm.travel > 0.15)));
  return cyclePhase(extended, lowered);
}

function armPhase(movement, sides, standing) {
  if (movement === "press" || movement === "extension") return overheadPhase(movement, sides, standing);
  if (movement === "bench") return benchPhase(sides, standing);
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
  if (movement === "row" && other && upright > 0 && armLength(sides[0]) > height * 1.25) {
    const length = armLength(sides[0]);
    const pull = (elbow.y - hip.y) / length;
    const hang = (wrist.y - shoulder.y) / length;
    const belowHip = (wrist.y - hip.y) / length;
    return cyclePhase(belowHip > 0.45 && hang > 0.87 && bend > 136,
      pull < 0.06 && hang < 0.82 && bend < 148 && other.wrist.y < other.hip.y + length * 0.4);
  }
  if (movement === "row" && other && standing && bend < 115 && upper < 0.28 &&
      wrist.y < hip.y && other.wrist.y < other.hip.y &&
      standing.wristY - wrist.y > standing.height * 0.6) return "bottom";
  const drift = movement === "front" || movement === "curl" ? 0.48 : 0.26;
  const ankle = sides[0].ankle;
  if (movement === "row" && !other && upright >= 0 && upright <= 0.84 &&
      (!ankle || (ankle.y > hip.y && Math.abs(ankle.x - hip.x) < height))) {
    const hanging = hand > 0.71 && reach < 0.25 && upper > 0.48 && bend > 90;
    const flexed = bend < 95 && upper < 0.4 && hand < 0.65;
    const pulled = standing && (flexed || (bend < 104 && upper < 0.38 && hand < 0.81)) &&
      standing.wristY - wrist.y > standing.height * (flexed ? 0.16 : 0.24);
    if (hanging || pulled) return cyclePhase(hanging, pulled);
  }
  if (standing && Math.abs(shoulder.y - standing.shoulderY) > standing.height * drift) return null;
  if (movement === "row" || movement === "kickback") {
    if (upright < -0.1 || upright > 0.84) return null;
    if (movement === "row") {
      return cyclePhase(bend >= 138 && hand > 0.74, bend <= 100 && upper < 0.13 && hand < 0.39);
    }
    return cyclePhase(bend < 145 && lift < 35 && reach < 0.88 && hand > 0.54,
      bend >= 158 && lift < 35 && reach > 0.82 && hand < 0.63);
  }
  if (upright < 0.82) return null;
  switch (movement) {
    case "curl":
      return cyclePhase(((bend > 145 && hand > 0.6) || (bend > 132 && hand > 0.8)) && lift < 35,
        bend < 94 && hand < 0.56 && upper > 0.28 && lift < 36);
    case "front": {
      const facing = other && Math.abs(shoulder.x - other.shoulder.x) > height * 0.45 &&
        Math.abs(shoulder.z - other.shoulder.z) < height * 0.95;
      if (facing && hand > 0.8 && reach < 0.35 && lift < 45 &&
          other.wrist.y - other.shoulder.y > height * 0.8) return "top";
      if (facing &&
          Math.abs(wrist.x - other.wrist.x) < height * 2.1 &&
          shoulder.z - wrist.z > height && other.shoulder.z - other.wrist.z > height &&
          Math.abs(hand) < 0.3 && Math.abs(other.wrist.y - other.shoulder.y) < height * 0.3 &&
          Math.abs(upper) < 0.22 && Math.abs(other.elbow.y - other.shoulder.y) < height * 0.22) return "bottom";
      if (other && Math.abs(wrist.x - other.wrist.x) > height * 1.4) return null;
      return cyclePhase(upper > 0.34 && lift < 28 && reach < 0.6 && hand > 0.43,
        hand < 0.25 && hand > -0.65 && lift > 48 && bend > 125 && reach > 0.55);
    }
    case "lateral": {
      if (!other) return standing && hand > 0.92 && lift < 20 && bend > 125 ? "top" : null;
      const span = Math.abs(wrist.x - other.wrist.x) / height;
      const otherHand = (other.wrist.y - other.shoulder.y) / height;
      const oblique = Math.abs(shoulder.z - other.shoulder.z) > height &&
        Math.abs(shoulder.x - other.shoulder.x) < height * 0.56;
      const raised = Math.abs(hand) < 0.28 && Math.abs(otherHand) < 0.28;
      const sideRaise = oblique && hand > 0 && hand < 0.3 && otherHand > 0 && otherHand < 0.38 &&
        Math.abs(upper) < 0.34 && Math.abs(other.elbow.y - other.shoulder.y) < height * 0.34;
      return cyclePhase(upper > 0.33 && lift < 38 && span < 1.55 && hand > 0.42,
        sideRaise || (raised && lift > 68 && bend > 135 && span > 2.1));
    }
    case "upright":
      return cyclePhase(upper > 0.34 && ((lift < 35 && hand > 0.52 && bend > 135) ||
        (hand > 0.9 && lift < 45 && reach < 0.2 && bend > 100)),
        upper < 0.22 && lift > 66 && bend < 104 && hand > upper && hand < 0.48);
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
  return cyclePhase(Math.abs(inclination) < 0.17 && angle > 110,
    standing && inclination > (seated ? 0.73 : 0.34) && angle < (seated ? 95 : 119) &&
    standing.shoulderY - shoulder.y > standing.height * (seated ? 0.54 : 0.28) &&
    Math.abs(hip.y - standing.hipY) < standing.height * 0.22);
}

function jackPhase(sides, standing) {
  if (sides.length !== 2 || !sides[0].wrist) return null;
  const [first, second] = sides;
  const height = first.hip.y - first.shoulder.y;
  if (height < 0.06) return null;
  const spread = Math.abs(first.ankle.x - second.ankle.x) / height;
  const profile = Math.abs(first.shoulder.x - second.shoulder.x) < height * 0.3 &&
    Math.abs(first.shoulder.z - second.shoulder.z) > height * 0.65;
  if (profile && spread < 0.45) {
    const lifted = standing && standing.shoulderY - first.shoulder.y > standing.height * 0.16 &&
      standing.hipY - first.hip.y > standing.height * 0.11 &&
      standing.ankleY - Math.min(first.ankle.y, second.ankle.y) > standing.height * 0.045;
    return cyclePhase(first.wrist.y > first.shoulder.y + height * 0.55 && first.ankle.y > first.hip.y + height,
      lifted && first.wrist.y < first.shoulder.y - height * 0.32);
  }
  if (!second.wrist || !first.wrist) return null;
  return cyclePhase(spread < 0.79 && sides.every(side => side.wrist.y > side.shoulder.y + height * 0.55),
    spread > 1 && sides.every(side => side.wrist.y < side.shoulder.y - height * 0.4));
}

function movementPhase(movement, sides, standing) {
  const best = sides[0];
  if (!best) return null;
  const { shoulder, hip, knee, ankle } = best;
  if (movement === "squat") return squatPhase(best, standing, sides[1]);
  if (pushMovements.has(movement)) return pushupPhase(sides, standing, movement);
  if (armMovements.has(movement)) return armPhase(movement, sides, standing);
  if (movement === "jack") return jackPhase(sides, standing);
  if (["bridge", "crunch", "situp"].includes(movement)) return floorPhase(movement, best, standing);
  if (shoulder.y >= hip.y || (ankle && hip.y >= ankle.y)) return null;
  if (movement === "lunge") return lungePhase(sides, standing);
  if (movement === "hinge") {
    if (ankle && jointAngle(hip, knee, ankle) < 120) return null;
    const hinge = jointAngle(shoulder, hip, knee);
    const facing = sides.length === 2 && Math.abs(sides[1].shoulder.x - shoulder.x) > (knee.y - hip.y) * 0.85;
    if (facing && ankle && knee.y > hip.y && jointAngle(hip, knee, ankle) > 155) {
      if (standing && Math.abs(hip.y - standing.hipY) < standing.height * 0.24 &&
          hip.y - shoulder.y < standing.height * 0.45 && shoulder.y - standing.shoulderY > standing.height * 0.48 &&
          knee.y - hip.y > standing.height * 0.48 && best.wrist?.y > knee.y - standing.height * 0.18) return "bottom";
      if (hip.y - shoulder.y < knee.y - hip.y || best.wrist?.y > knee.y - (knee.y - hip.y) * 0.4) return "moving";
    }
    if (hinge >= 148 || (hinge >= 140 && ankle && jointAngle(hip, knee, ankle) >= 155 &&
        hip.y - shoulder.y > Math.abs(hip.x - shoulder.x) * 2)) return "top";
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

  detectPose(model, source, movement, now) {
    const width = source.videoWidth || source.width;
    const height = source.videoHeight || source.height;
    const wideBench = movement === "bench" && width > height * 1.5;
    if (!wideBench && !source.videoWidth) return model.detectForVideo(source, now).landmarks?.[0] || [];
    const canvas = this.poseFrame ??= document.createElement("canvas");
    const padded = wideBench ? Math.floor(height * 1.5) : height;
    if (canvas.width !== width || canvas.height !== padded) {
      canvas.width = width;
      canvas.height = padded;
    }
    const context = canvas.getContext("2d");
    const margin = wideBench ? height * 0.12 : 0;
    if (wideBench) context.setTransform(-1, 0, 0, 1, width, 0);
    else context.resetTransform();
    context.drawImage(source, 0, margin);
    const points = model.detectForVideo(canvas, now).landmarks?.[0] || [];
    if (!wideBench) return points;
    return points.map(point => ({
      ...point, x: 1 - point.x, y: (point.y * padded - margin) / height,
    }));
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
    const overhead = movement === "press" || movement === "extension";
    const required = movement === "jack" ? [11, 23, 27]
      : overhead ? [11, 13, 15]
      : push || armMovements.has(movement) ? [11, 13, 15, 23]
      : [11, 23, 25];
    const sides = visibleSides(landmarks, aspect, required);
    if (movement === "lunge" && !sides[0]?.ankle) sides.reverse();
    if (movement === "jack" && !sides[0]?.wrist) sides.reverse();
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
      const aboveHead = movement === "lateral" && sides.every(side => side.wrist.y < side.shoulder.y - height * 0.45);
      const forwardRaise = movement === "lateral" && sides.length === 2 &&
        sides.every(side => side.wrist.y < side.shoulder.y - height * 0.2) &&
        Math.abs(sides[0].wrist.x - sides[1].wrist.x) < height;
      if (overshoot || aboveHead || forwardRaise) this.interrupt();
    }
    const lockSide = push || (armMovements.has(movement) && movement !== "bench");
    if (lockSide && this.standing && sides.length && sides[0].offset !== this.standing.offset) {
      if (sides.length > 1) sides.reverse();
      else if (movement !== "press" || this.expected !== "return" ||
          Math.abs(sides[0].shoulder.y - this.standing.shoulderY) > this.standing.height * 0.45) sides.length = 0;
    }
    if (movement === "squat" && sides.length === 2 && this.standing &&
        Math.abs(sides[0].knee.y - sides[1].knee.y) > this.standing.height * 0.4) {
      this.splitUntil = now + 320;
    }
    const split = now < this.strideUntil || (sides.length === 1 && now < this.splitUntil);
    let phase = split ? null : movementPhase(movement, sides, this.standing);
    if (movement === "bench" && this.expected === "return" && phase === "top" && now - this.started < 800) {
      phase = "moving";
    }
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
    const confirmingPress = movement === "bench" && this.expected === "return" && phase === "top";
    if (now - this.since < (confirmingPress ? 120 : 60)) return;
    if (phase === "top") {
      const { shoulder, hip, knee, wrist } = sides[0];
      const higher = !this.standing || (movement === "hinge" ? hip.y - shoulder.y > this.standing.height
        : movement === "jack" ? hip.y > this.standing.hipY
        : !overhead && !push && hip.y < this.standing.hipY);
      if (this.expected !== "bottom" || higher) {
        this.standing = {
          offset: sides[0].offset, gap: knee && hip ? knee.y - hip.y : 0, hipY: hip?.y, shoulderY: shoulder.y,
          span, ankleY: movement === "jack" ? Math.max(...sides.map(side => side.ankle.y)) : sides[0].ankle?.y,
          staggered: movement === "lunge" && (sides[1]?.ankle
            ? Math.abs(sides[0].ankle.z - sides[1].ankle.z) > (hip.y - shoulder.y) * 1.5 &&
              Math.abs(sides[0].ankle.y - sides[1].ankle.y) > (hip.y - shoulder.y) * 0.45 &&
              Math.abs(shoulder.x - sides[1].shoulder.x) > (hip.y - shoulder.y) * 0.5
            : this.standing?.staggered),
          height: overhead ? armLength(sides[0]) : Math.hypot(shoulder.x - hip.x, shoulder.y - hip.y),
          extension: wrist ? wrist.y - shoulder.y : 0,
          wristY: movement === "bench" ? Math.min(...sides.map(side => side.wrist.y)) : wrist?.y,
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
