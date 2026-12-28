import { measure, analyze } from "./analysis.mjs";
import { PoseLandmarker, FilesetResolver } from "./vision_bundle.mjs";
const $ = (id) => document.getElementById(id);
const video = document.querySelector("video"),
  bar = document.querySelector("progress");
let url,
  run = 0,
  update = false,
  model;
const say = (msg) => ($("status").textContent = msg);
function setup() {
  const lift = $("lift").value,
    lunge = lift === "lunge";
  if (!lunge) $("view").value = "side";
  $("view").disabled = !lunge;
  $("leg").hidden = !lunge;
  const front = $("view").value === "front";
  $("guide").textContent = front
    ? "Face the lens squarely. Keep both feet visible. Use one lead leg and an unmirrored clip. Checks lateral knee movement only."
    : "Film at 90° with shoulders overlapping. " +
      {
        curl: "Keep the curling arm closest and wrist visible.",
        rdl: "Show shoulder, hip, knee and ankle throughout the hinge.",
        lunge:
          "Keep the same lead leg closest. Show both shoes. Use unmirrored video.",
      }[lift];
  $("figure").setAttribute(
    "d",
    front
      ? "M31 44H73M52 44V78M31 44L23 76M73 44L81 76M52 78L36 95V116M52 78L68 116"
      : {
          curl: "M52 40V79L53 116M52 40L51 67L76 50",
          rdl: "M71 46L33 72L55 90L48 116H64M71 46L70 87",
          lunge: "M52 40V78L81 84V116M52 78L25 103L11 116M52 41L42 72",
        }[lift],
  );
  $("head").setAttribute("cx", lift === "rdl" ? 80 : 52);
  $("head").setAttribute("cy", lift === "rdl" ? 34 : 23);
  $("report").replaceChildren();
  if (url) say("");
}
$("lift").onchange = $("view").onchange = $("lead").onchange = setup;
setup();
function clear() {
  model?.close();
  model = null;
  run++;
  video.removeAttribute("src");
  video.load();
  video.controls = true;
  if (url) URL.revokeObjectURL(url);
  url = null;
  video.hidden = bar.hidden = $("clear").hidden = $("go").hidden = true;
  $("setup").disabled = false;
  $("report").replaceChildren();
  say("");
  if (update) location.reload();
}
$("clear").onclick = clear;
$("clip").onchange = () => {
  const file = $("clip").files[0];
  if (!file) return;
  clear();
  $("clip").value = "";
  url = URL.createObjectURL(file);
  video.src = url;
  video.hidden = $("clear").hidden = false;
  video.onloadedmetadata = () => {
    if (!(video.duration >= 2 && video.duration <= 90))
      return say("Trim to one set lasting 2–90 seconds.");
    $("go").hidden = false;
    say(
      video.duration.toFixed(1) +
        " s · " +
        (video.videoWidth > video.videoHeight ? "Landscape" : "Portrait") +
        " · Check that you appear upright.",
    );
  };
  video.onerror = () => {
    if (url) {
      $("go").hidden = true;
      say("Cannot read this clip. Try an H.264 MP4 saved on the device.");
    }
  };
};
function seek(v, t) {
  return new Promise((resolve, reject) => {
    const done = (ok) => {
      clearTimeout(timeout);
      v.onseeked = v.onerror = null;
      ok
        ? resolve()
        : reject(Error("Video decoding failed. Try a shorter H.264 MP4."));
    };
    const timeout = setTimeout(() => done(false), 12000);
    v.onseeked = () => done(v.readyState >= 2);
    v.onerror = () => done(false);
    v.currentTime = t;
  });
}
function display(result) {
  if (result.error) return say(result.error);
  const { coverage, side, reps, flags, summary } = result;
  say(
    coverage +
      "% usable frames · " +
      side +
      " side estimated · " +
      (coverage < 85
        ? "Limited tracking. Some reps may be missing."
        : "Check for missed reps or mirrored sides."),
  );
  const add = (parent, tag, str) => {
    const el = document.createElement(tag);
    el.textContent = str;
    parent.append(el);
    return el;
  };
  const report = $("report");
  add(
    report,
    "h2",
    reps.length + " complete rep" + (reps.length === 1 ? "" : "s"),
  );
  add(report, "b", "Next set" + (flags ? " · " + flags + " flagged" : ""));
  add(report, "p", summary);
  add(
    report,
    "p",
    "Approximate 2D readings at the turn. Cues are suggestions. Camera movement can change these estimates.",
  );
  reps.forEach(({ t, cue, evidence }, i) => {
    const row = add(report, "article", "");
    add(row, "strong", "Rep " + (i + 1) + " · " + t.toFixed(1) + " s");
    add(row, "p", evidence);
    add(row, "b", cue);
  });
}
$("go").onclick = async () => {
  const token = ++run,
    lift = $("lift").value,
    front = $("view").value === "front",
    lead = $("lead").selectedIndex;
  video.pause();
  video.controls = false;
  $("go").hidden = $("setup").disabled = true;
  $("report").replaceChildren();
  bar.hidden = false;
  bar.value = 0;
  say("Preparing local model…");
  const v = document.createElement("video");
  v.muted = true;
  v.playsInline = true;
  v.preload = "auto";
  v.src = url;
  try {
    if (!model)
      model = await PoseLandmarker.createFromOptions(
        await FilesetResolver.forVisionTasks("."),
        {
          baseOptions: { modelAssetPath: "./pose.task", delegate: "CPU" },
          numPoses: 2,
          runningMode: "IMAGE",
        },
      );
    if (token !== run) return;
    const frames = [],
      canvas = document.createElement("canvas"),
      ctx = canvas.getContext("2d");
    const scale = Math.min(
      1,
      720 / Math.max(video.videoWidth, video.videoHeight),
    );
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const duration = video.duration;
    say("Checking movement locally. Keep this screen open.");
    for (let i = 0; i / 6 < duration - 0.04; i++) {
      await seek(v, i / 6 + 0.01);
      if (token !== run) return;
      ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
      frames.push(
        measure(
          model.detect(canvas).landmarks,
          canvas.width,
          canvas.height,
          i / 6,
          lift,
          front,
          lead,
        ),
      );
      bar.value = i / 6 / duration;
    }
    display(analyze(frames, lift, front, lead));
  } catch (err) {
    if (token === run)
      say(
        err.message.startsWith("Video decoding")
          ? err.message
          : "Local tracking unavailable. Reopen online to refresh the model or try a newer browser.",
      );
  } finally {
    v.removeAttribute("src");
    v.load();
    if (token === run) {
      video.controls = true;
      bar.hidden = true;
      $("setup").disabled = $("go").hidden = false;
    }
  }
};
if ("serviceWorker" in navigator) {
  const sw = navigator.serviceWorker;
  let controlled = !!sw.controller;
  sw.oncontrollerchange = () => {
    if (controlled) {
      if (!url) location.reload();
      else {
        update = true;
        $("cache").textContent = "Update on clear";
      }
    }
    controlled = true;
  };
  sw.register("./sw.js", { updateViaCache: "none" })
    .then((reg) => {
      document.addEventListener("visibilitychange", () => {
        if (!document.hidden) reg.update().catch(() => {});
      });
      return sw.ready;
    })
    .then(() => {
      $("cache").textContent = "Offline ready";
    })
    .catch(() => {
      $("cache").textContent = "Online only";
    });
}
