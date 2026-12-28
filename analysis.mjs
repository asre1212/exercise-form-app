const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export function angle(a, b, c) {
  const den = 2 * dist(a, b) * dist(b, c);
  return (
    (Math.acos(
      Math.max(
        -1,
        Math.min(
          1,
          (dist(a, b) ** 2 + dist(b, c) ** 2 - dist(a, c) ** 2) / den,
        ),
      ),
    ) *
      180) /
    Math.PI
  );
}
const median = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
// Reduce immediately to scalars. MediaPipe coordinates have different x and y units.
export function measure(poses, w, h, t, lift, front, lead) {
  if (poses.length !== 1)
    return { t, issue: poses.length ? "Multiple people" : "No pose" };
  const p = poses[0].map(({ x, y, visibility: v }, i) =>
    i < 11 ? null : { x: x * w, y: y * h, v },
  );
  const visible = (a) =>
    a.every(
      (j) =>
        j?.v >= 0.6 &&
        j.x > 0.015 * w &&
        j.x < 0.985 * w &&
        j.y > 0.015 * h &&
        j.y < 0.985 * h,
    );
  const shoulders = p.slice(11, 13),
    hips = p.slice(23, 25);
  const size = (dist(p[11], p[23]) + dist(p[12], p[24])) / 2;
  if (!visible(shoulders) || size < 0.12 * h)
    return { t, issue: "Shoulders unclear or too far away" };
  const width = dist(...shoulders) / size;
  const view = front ? width > 0.49 : width < 0.41;
  const sides = [0, 1].map((i) => {
    const [s, e, r, b, k, a] = [11, 13, 15, 23, 25, 27].map((n) => p[n + i]);
    const needed = lift === "curl" ? [s, e, r, b] : [s, b, k, a];
    if (
      !visible(needed) ||
      Math.min(...needed.slice(1).map((j, n) => dist(j, needed[n]))) <
        0.035 * size
    )
      return null;
    let value, extra;
    if (lift === "curl") {
      value = angle(s, e, r);
      extra = angle(e, s, b);
    } else if (lift === "rdl") {
      value = angle(s, b, k);
      extra = angle(b, k, a);
    } else if (front) {
      if (!visible(hips) || dist(...hips) < size * 0.22) return null;
      value = b.y / h;
      extra = ((k.x - a.x) * Math.sign(hips[1 - i].x - b.x)) / dist(...hips);
    } else {
      value = angle(b, k, a);
      extra = Math.abs((Math.atan2(s.x - b.x, b.y - s.y) * 180) / Math.PI);
    }
    return Number.isFinite(value + extra)
      ? { value, extra, q: Math.min(...needed.map((j) => j.v)) }
      : null;
  });
  return { t, view, sides, size: size / h };
}
export function analyze(samples, lift, front, lead) {
  const fail = (error) => ({ error, reps: [] });
  const views = samples.filter((s) => s.sides);
  if (views.length < samples.length * 0.65 || views.length < 6) {
    const reasons = samples.map((s) => s.issue).filter(Boolean);
    return fail(
      (reasons.sort(
        (a, b) =>
          reasons.filter((r) => r === b).length -
          reasons.filter((r) => r === a).length,
      )[0] || "Too few frames") +
        ". Use a steady, well-lit clip of one person.",
    );
  }
  const aligned = views.filter((s) => s.view);
  if (aligned.length < views.length * 0.7)
    return fail(
      "Camera angle unclear. Film straight " +
        (front
          ? "from the front."
          : "from the side with shoulders overlapping."),
    );
  const scores = [0, 1].map((i) =>
    aligned.reduce((n, s) => n + (s.sides[i]?.q || 0), 0),
  );
  const side = lift === "lunge" ? lead : Number(scores[1] > scores[0]);
  const frames = aligned
    .filter((s) => s.sides[side])
    .map((s) => ({ ...s.sides[side], t: s.t, size: s.size }));
  const coverage = Math.round((100 * frames.length) / samples.length);
  if (coverage < 65)
    return fail(
      "Only " +
        coverage +
        "% usable. Keep the working joints visible and away from the frame edges.",
    );
  const baseline = median(frames.slice(0, 3).map((f) => f.value)),
    size = median(frames.map((f) => f.size));
  if (!front && baseline < 140)
    return fail("Begin standing tall with arms down for half a second.");
  const start = front ? 12 : 24,
    peak = front ? 22 : lift === "curl" ? 55 : 35;
  const reps = [];
  let active = null,
    rest = null;
  for (let i = 1; i < frames.length - 1; i++) {
    const group = frames.slice(i - 1, i + 2),
      f = frames[i];
    if (group[2].t - group[0].t > 0.55) {
      active = rest = null;
      continue;
    }
    const value = median(group.map((a) => a.value)),
      extra = median(group.map((a) => a.extra));
    const depth = front ? (100 * (value - baseline)) / size : baseline - value;
    const point = { ...f, value, extra, depth };
    if (depth < start * 0.55) {
      if (
        active &&
        active.top.depth >= peak &&
        f.t - active.from.t >= 0.55 &&
        active.count >= 3
      ) {
        const { from, top } = active;
        const delta = top.extra - from.extra;
        const change = Math.round(Math.abs(delta)),
          deg = Math.round(top.value) + "°";
        let flag, evidence, cue;
        if (front) {
          flag = delta > 0.18;
          evidence =
            "Hip drop ≈ " +
            Math.round(top.depth) +
            "% of torso length · knee shifted " +
            Math.round(Math.abs(delta) * 100) +
            "% of hip width " +
            (delta > 0 ? "inward" : "outward") +
            " relative to ankle";
          cue = flag
            ? "Try keeping the lead knee aligned with the foot. Verify from a centered angle."
            : "Repeat the same stance and keep the knee tracking over the foot.";
        } else if (lift === "rdl") {
          flag = delta < -25;
          evidence = "Hip ≈ " + deg + " · knee bend changed " + change + "°";
          cue = flag
            ? "Try moving the hips farther back with a steadier knee bend."
            : "Repeat that hinge with a steady knee bend.";
        } else if (lift === "curl") {
          flag = delta > 18;
          evidence =
            "Elbow ≈ " +
            deg +
            " · upper arm moved " +
            change +
            "° relative to torso";
          cue = flag
            ? "Keep your elbow beside your ribs as you curl."
            : "Keep the upper arm steady on the way down too.";
        } else {
          flag = top.value > 115;
          evidence =
            "Lead knee ≈ " +
            deg +
            " · torso ≈ " +
            Math.round(top.extra) +
            "° from vertical";
          cue = flag
            ? "For a deeper rep, try lowering the back knee a little more if comfortable."
            : "Repeat this depth with a controlled return.";
        }
        reps.push({ t: top.t, flag, evidence, cue });
      }
      rest = point;
      active = null;
    } else if (rest && depth >= start && !active)
      active = { from: rest, top: point, count: 1 };
    else if (active) {
      active.count++;
      if (depth > active.top.depth) active.top = point;
    }
  }
  if (!reps.length)
    return fail(
      "No clear complete reps. Include the start, turn and full return. Slow down and keep joints visible.",
    );
  const flags = reps.filter((r) => r.flag);
  return {
    coverage,
    side: side ? "Right" : "Left",
    reps,
    summary: (flags.length ? flags : reps)[0].cue,
    flags: flags.length,
  };
}
