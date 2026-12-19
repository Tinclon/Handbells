const Bells = {
	"a low":	{ "color": "020,075,175", "freq": "220.00" },
	"a# low":	{ "color": "025,135,220", "freq": "233.08" },
	"b low":	{ "color": "130,045,100", "freq": "246.94" },
	"c":		{ "color": "175,040,050", "freq": "261.63" },
	"c#":		{ "color": "245,075,110", "freq": "277.18" },
	"d":		{ "color": "250,120,085", "freq": "293.66" },
	"d#":		{ "color": "250,145,110", "freq": "311.13" },
	"e":		{ "color": "255,240,080", "freq": "329.63" },
	"f":		{ "color": "032,177,044", "freq": "349.23" },
	"f#":		{ "color": "122,218,143", "freq": "369.99" },
	"g":		{ "color": "045,158,190", "freq": "392.00" },
	"g#":		{ "color": "065,180,220", "freq": "415.30" },
	"a":		{ "color": "020,075,175", "freq": "440.00" },
	"a#":		{ "color": "025,135,220", "freq": "466.16" },
	"b":		{ "color": "130,045,100", "freq": "493.88" },
	"c high":	{ "color": "175,040,050", "freq": "523.25" },
	"c# high":	{ "color": "245,075,110", "freq": "554.37" },
	"d high":	{ "color": "250,120,085", "freq": "587.33" },
	"d# high":	{ "color": "250,145,110", "freq": "622.25" },
	"e high":	{ "color": "255,240,080", "freq": "659.25" },
};

const greenCircle = "&#128994;"; // 🟢
const redOctagon = "&#128721;";  // 🛑
const gemStone = "&#128142;"; 	 // 💎
const bell = "&#128276;";		 // 🔔
const cross = "&#215;";			 // ×
const speaker = "&#128264;";	 // 🔈
const unSpeaker = "&#128263;";	 // 🔇

const audioCtx = new (window.AudioContext || window.webkitAudioContext)();

// Timing (ms). A note falls for FALL_MS and reaches the goal line at HIT_MS.
// These must match the offsets (0.45) in Note.spawn's keyframes.
const FALL_MS = 3500;
const HIT_MS = 1575;
const TICK_MS = 25;
const LYRIC_HOLD_MS = 4000;      // longest a lyric lingers after landing

// ---------------------------------------------------------------------------
// "Hit" effects: extra visual cues when a note reaches the goal bar.
//
// There are four effects, each switchable separately for the notes and for the
// goal bar (the goal bar uses its own blue, since notes of different colors can
// hit it at the same time):
//
//   ring    A shockwave ring expands outward and fades
//   glow    The glow flares, then decays
//   pop     Swells slightly, then settles
//   border  The border briefly brightens
//
// On a song page, the "Note effects" and "Goal effects" buttons toggle them and the
// choice is saved in localStorage ("noteEffects" and "goalEffects"). Without a
// saved choice the defaults below apply. To try a combination without touching
// the saved choice, add e.g. ?note=ring,glow&goal=border to the URL (use
// ?note=none for no effects); it applies until you press a button.
// ---------------------------------------------------------------------------
const HIT_FX_MS = 500;           // how long an effect lasts
const HIT_FX_LEAD_MS = 80;       // ramp-up before the hit, so the peak lands on it
const HIT_FX_DEFAULTS = {
	note: ["glow", "pop", "border"],
	goal: ["glow", "pop", "border"],
};
// Button labels for each effect, in the order shown on the page.
const HIT_FX_INFO = [
	{ key: "ring",   label: "Ring",   title: "Shockwave ring expands and fades" },
	{ key: "glow",   label: "Glow",   title: "Glow flares, then decays" },
	{ key: "pop",    label: "Pop",    title: "Swells slightly, then settles" },
	{ key: "border", label: "Border", title: "Border briefly brightens" },
];

// Live effect flags: HIT_FX.note.ring, HIT_FX.goal.glow, and so on. Effects are
// read when a note appears, so a change applies to notes that appear after it.
const HIT_FX = (() => {
	const fromList = list => Object.fromEntries(
		HIT_FX_INFO.map(info => [info.key, list.split(",").includes(info.key)]));
	const load = target => {
		const param = new URLSearchParams(location.search).get(target);
		const stored = localStorage.getItem(target + "Effects");   // "" means "all off"
		const legacy = localStorage.getItem("hitEffects");         // earlier single-set format
		if (param !== null) {
			return fromList(param);
		}
		if (stored !== null) {
			return fromList(stored);
		}
		if (target === "note" && legacy !== null) {
			return fromList(legacy.replace("scale", "pop").replace("ringFlash", "border"));
		}
		if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
			return fromList("");
		}
		return fromList(HIT_FX_DEFAULTS[target].join(","));
	};
	return { note: load("note"), goal: load("goal") };
})();
const saveHitEffects = target => localStorage.setItem(target + "Effects",
	HIT_FX_INFO.filter(info => HIT_FX[target][info.key]).map(info => info.key).join(","));

// Goal-bar effects fire once per hit time, even when several notes land together.
const goalHits = new Set();

const activeNotes = new Set();   // notes currently on screen
const oscillators = new Set();   // tones scheduled or sounding

let queue = [];                  // notes not yet on screen, sorted by start
let scheduler = null;
let songStart = 0;               // audioCtx.currentTime at song time 0
let runId = 0;
let paused = false;
let playSounds = localStorage.getItem("playSounds") === "true";
let showRecurrence = localStorage.getItem("showRecurrence") === "true";

// The audio clock is the single source of truth. It freezes while the
// context is suspended, so pausing audio pauses everything derived from it.
const songTimeMs = () => (audioCtx.currentTime - songStart) * 1000;

// start: ms into the song at which the note appears at the top.
function Note(id, tone, color, name, freq, duration, width, left, start) {
	this.start = start;
	this.element = null;
	this.animation = null;
	this.animations = [];

	this.spawn = () => {
		// Lay the columns out inside the goal bar's border, not the whole viewport.
		const goal = document.getElementById("goal");
		// (The goal bar can be mid-"pop", so undo its scale, which is about its center.)
		const rect = goal.getBoundingClientRect();
		const laneX = rect.left + (rect.width - goal.offsetWidth) / 2 + goal.clientLeft;
		const laneW = goal.clientWidth;
		const px = pct => pct / 100 * laneW;

		const note = document.createElement("div");
		note.setAttribute("class", "note");
		note.setAttribute("style",
			`min-width:${px(width)}px;max-width:${px(width)}px;z-index:${id};left:${laneX + px(left)}px;` +
			`--c:${color};background-color:rgb(${color});`);
		note.innerHTML = name ? name : tone.toUpperCase();
		document.getElementById("canvas").appendChild(note);
		this.element = note;

		const h = document.documentElement.clientHeight;
		// The fall uses the individual `translate` property, not `transform`: the scale pop
		// (individual `scale`) is applied before `transform`, so it would scale the fall's
		// translation too and push the note below the goal bar.
		const at = y => `0 ${y}px`;

		const fall = [
			{ offset: 0.00, opacity: 0.5, translate: at(-100) },
			{ offset: 0.40, opacity: 0.5, translate: at(h * 0.40) },
			{ offset: 0.45, opacity: 1.0, translate: at(h * 0.55) },
			{ offset: 0.70, opacity: 1.0, translate: at(h * 0.55) },
			{ offset: 1.00, opacity: 0.0, translate: at(h * 0.55) },
		];
		this.animation = note.animate(fall, { duration: FALL_MS, easing: "linear", fill: "forwards" });
		this.animation.onfinish = this.erase;
		this.animations = [this.animation, ...addHitEffects(note, goal)];
		this.sync();
		activeNotes.add(this);
		this.scheduleTone();
	};

	// Align the animations with the audio clock, then play (unless paused).
	this.sync = () => {
		this.animations.forEach(animation => {
			animation.currentTime = songTimeMs() - this.start;
			paused ? animation.pause() : animation.play();
		});
	};

	this.pause = () => this.animations.forEach(animation => animation.pause());

	// Build the hit-effect animations (see HIT_FX). Each one is timed from the
	// moment the note reaches the goal bar, and shares the note's clock.
	const addHitEffects = (note, goal) => {
		// Stops are [ms relative to the hit, css]. The animation covers first stop -> last stop.
		const fx = (target, stops, options = {}) => {
			const t0 = stops[0][0];
			const span = stops[stops.length - 1][0] - t0;
			return target.animate(
				stops.map(([t, css]) => ({ offset: (t - t0) / span, ...css })),
				{ delay: HIT_MS + t0, duration: span, easing: "linear", fill: "forwards", ...options });
		};
		const animations = [];
		const T = HIT_FX_MS, L = -HIT_FX_LEAD_MS;

		// Shockwave ring: a child element (of the note or of the goal bar) whose edge expands and fades.
		const addRing = (parent, className, grow) => {
			const ring = parent.querySelector("." + className) || document.createElement("div");
			ring.setAttribute("class", className);
			parent.appendChild(ring);
			animations.push(fx(ring, [
				[0, { opacity: 0.9, inset: "0px" }],
				[T, { opacity: 0, inset: grow, easing: "ease-out" }],
			]));
		};

		// --- Note effects ---
		const n = HIT_FX.note;
		if (n.ring) {
			addRing(note, "note_ring", "-20px");
		}

		// Glow + border share the note's box-shadow = [inner ring, glow, drop shadow].
		// Rest values live in CSS (--ring, --glow-blur, --glow-alpha).
		if (n.glow || n.border) {
			const shadow = (ring, blur, alpha) => `inset 0 0 0 3px ${ring}, ` +
				`0 0 ${blur} rgba(var(--c), ${alpha}), 0 8px 22px rgba(0, 0, 0, 0.45)`;
			const REST = ["var(--ring)", "var(--glow-blur)", "var(--glow-alpha)"];
			const peak = shadow(n.border ? "color-mix(in srgb, rgb(var(--c)) 50%, white)" : REST[0],
				n.glow ? "44px" : REST[1], n.glow ? "0.9" : REST[2]);
			animations.push(fx(note, [
				[L, { boxShadow: shadow(...REST) }],
				[0, { boxShadow: peak, easing: "ease-out" }],
				[T, { boxShadow: shadow(...REST) }],
			]));
		}

		// Pop: the individual `scale` property, so it composes with the fall's translate.
		if (n.pop) {
			animations.push(fx(note, [
				[L, { scale: "1 1" }],
				[0, { scale: "1.03 1.08", easing: "ease-out" }],
				[T * 0.6, { scale: "1 1" }],
			]));
		}

		// --- Goal effects: always the goal bar's own blue, once per hit time ---
		const g = HIT_FX.goal;
		const hitKey = Math.round(this.start);
		if ((g.ring || g.glow || g.pop || g.border) && !goalHits.has(hitKey)) {
			goalHits.add(hitKey);
			if (g.ring) {
				addRing(goal, "goal_ring", "-23px");
			}
			if (g.glow) {
				animations.push(fx(goal, [
					[L, { boxShadow: "var(--goal-shadow)" }],
					[0, {
						boxShadow: "0 0 56px rgba(var(--accent), 0.6), inset 0 0 50px rgba(var(--accent), 0.22)",
						easing: "ease-out",
					}],
					[T, { boxShadow: "var(--goal-shadow)" }],
				]));
			}
			if (g.pop) {
				animations.push(fx(goal, [
					[L, { scale: "1 1" }],
					[0, { scale: "1.01 1.07", easing: "ease-out" }],
					[T * 0.6, { scale: "1 1" }],
				]));
			}
			if (g.border) {
				animations.push(fx(goal, [
					[L, { borderColor: "var(--goal-border)" }],
					[0, { borderColor: "color-mix(in srgb, rgb(var(--accent)) 45%, white)", easing: "ease-out" }],
					[T, { borderColor: "var(--goal-border)" }],
				]));
			}
		}

		return animations;
	};

	// Schedule the tone on the audio clock so it lands exactly on the goal line.
	this.scheduleTone = () => {
		if (!playSounds) {
			return;
		}
		const begin = Math.max(songStart + (this.start + HIT_MS) / 1000, audioCtx.currentTime);
		const end = begin + duration / 1000;

		const oscillator = audioCtx.createOscillator();
		const gain = audioCtx.createGain();
		oscillator.frequency.value = freq;
		gain.gain.setValueAtTime(0.5, end);
		gain.gain.linearRampToValueAtTime(0, end + 0.03);
		oscillator.connect(gain);
		gain.connect(audioCtx.destination);
		oscillator.onended = () => {
			oscillators.delete(oscillator);
			gain.disconnect();
		};
		oscillators.add(oscillator);
		oscillator.start(begin);
		oscillator.stop(end + 0.05);
	};

	this.erase = () => {
		activeNotes.delete(this);
		this.animations.forEach(animation => animation.cancel());
		this.element && this.element.remove();
	};
}

// A lyric falls down the lyrics column and lands in its goal box at the same moment as
// the note it is attached to (`"l"` in the song data). It then stays put until the next
// lyric lands, so a phrase stays readable for as long as it is being played.
// start: ms into the song at which it appears at the top; hold: ms it stays after landing.
function Lyric(text, start, hold) {
	this.start = start;
	this.length = HIT_MS + hold;     // total life on screen (Note's is FALL_MS)
	this.element = null;
	this.animation = null;

	this.spawn = () => {
		const goal = document.getElementById("lyric_goal");
		const rect = goal.getBoundingClientRect();

		const lyric = document.createElement("div");
		lyric.setAttribute("class", "lyric");
		lyric.setAttribute("style",
			`left:${rect.left + goal.clientLeft}px;width:${goal.clientWidth}px;` +
			`font-size:${text.length <= 10 ? 34 : text.length <= 24 ? 26 : text.length <= 40 ? 20 : 17}px;`);
		lyric.textContent = text;
		document.getElementById("canvas").appendChild(lyric);
		this.element = lyric;

		const h = document.documentElement.clientHeight;
		const at = y => `0 ${y}px`;
		const fade = Math.min(250, hold / 2);
		const D = this.length;
		this.animation = lyric.animate([
			{ offset: 0, opacity: 0.5, translate: at(-100) },
			{ offset: (HIT_MS * 0.4 / 0.45) / D, opacity: 0.5, translate: at(h * 0.40) },
			{ offset: HIT_MS / D, opacity: 1.0, translate: at(h * 0.55) },
			{ offset: (D - fade) / D, opacity: 1.0, translate: at(h * 0.55) },
			{ offset: 1, opacity: 0.0, translate: at(h * 0.55) },
		], { duration: D, easing: "linear", fill: "forwards" });
		this.animation.onfinish = this.erase;
		this.sync();
		activeNotes.add(this);
	};

	this.sync = () => {
		if (this.animation) {
			this.animation.currentTime = songTimeMs() - this.start;
			paused ? this.animation.pause() : this.animation.play();
		}
	};

	this.pause = () => this.animation && this.animation.pause();

	this.erase = () => {
		activeNotes.delete(this);
		this.animation && this.animation.cancel();
		this.element && this.element.remove();
	};
}


function Song(title, song, tempo, tempoBeat) {
	// Songs with lyrics get a narrow column on the left for them
	// Several parts usually carry copies of the same words, so follow just one: the Melody if it
	// has lyrics, otherwise whichever part has the most.
	let lyricPart = null, lyricCount = 0;
	song.forEach(line => Object.entries(line).forEach(([part, notes]) => {
		const count = Array.isArray(notes) ? notes.filter(note => note.l).length : 0;
		if (count > (/^melody$/i.test(part) ? 0 : lyricCount)) {
			lyricPart = part;
			lyricCount = /^melody$/i.test(part) ? Infinity : count;
		}
	}));
	const hasLyrics = lyricPart !== null;
	document.body.classList.toggle("has_lyrics", hasLyrics);
	if (hasLyrics) {
		const lyricGoal = document.createElement("div");
		lyricGoal.setAttribute("id", "lyric_goal");
		lyricGoal.setAttribute("class", "lyric_goal");
		document.getElementById("canvas").appendChild(lyricGoal);
	}

	document.getElementById("title").innerHTML = `${bell}&nbsp;&nbsp;&nbsp;&nbsp;${title}&nbsp;&nbsp;&nbsp;&nbsp;${bell}`;

	const backAnchor = document.createElement("a");
	backAnchor.setAttribute("class", "back");
	backAnchor.setAttribute("href", "../All.html");
	backAnchor.setAttribute("aria-label", "Back to all songs");
	backAnchor.innerHTML = `<span class="back_arrow">&#8249;</span> Songs`;
	document.body.appendChild(backAnchor);

	// Read the lines and figure out note recurrence
	let recurrence = {};
	const determineNoteRecurrence = () => {
		recurrence = {};
		song.forEach(line => {
			for (const part in line) {
				if(song[part] !== false) {
					if (line.hasOwnProperty(part)) {
						line[part].forEach(note => {
							if (note.n !== "r") {
								if (!recurrence[note.n]) {
									recurrence[note.n] = 0;
								}
								recurrence[note.n]++;
							}
						});
					}
				}
			}
		});
	};
	determineNoteRecurrence();

	const togglePart = e => {
		const title = e.target;
		const part = title.id.split("_")[1];
		song[part] = !(song[part] !== false);

		if (song[part]) {
			title.setAttribute("class", "part_title");
		} else {
			title.setAttribute("class", "part_title part_title_dim");
		}
		determineNoteRecurrence();
		clearBellGuide();
		setupBellGuide();
	};

	const getBellDescription = Bell => `${Bell.toUpperCase()}${Bells[Bell].name ? ` - ${Bells[Bell].name}` : ""}`
		+ (showRecurrence ? ` - ${cross}` + recurrence[Bell] : "");

	// Edit a bell's name in place: the pill turns into a small text box.
	// Enter or clicking away saves; Escape cancels.
	const setBellName = e => {
		const pill = e.currentTarget;
		if (pill.querySelector("input")) return;
		const Bell = pill.id;

		const input = document.createElement("input");
		input.type = "text";
		input.className = "bell_input";
		input.value = Bells[Bell].name || "";
		input.placeholder = "name";
		input.maxLength = 40;
		input.size = Math.max(6, input.value.length + 1);
		input.oninput = () => input.size = Math.max(6, input.value.length + 1);

		pill.textContent = `${Bell.toUpperCase()} - `;
		pill.appendChild(input);
		input.focus();
		input.select();

		let done = false;
		const finish = save => {
			if (done) return;
			done = true;
			if (save) {
				Bells[Bell].name = input.value.trim();
				localStorage.setItem(Bell, Bells[Bell].name);
			}
			pill.innerHTML = getBellDescription(Bell);
		};
		input.onkeydown = ev => {
			if (ev.key === "Enter") finish(true);
			else if (ev.key === "Escape") finish(false);
			ev.stopPropagation();
		};
		input.onblur = () => finish(true);
	};

	const clearBellGuide = () => {
		const bellGuide = document.getElementById("guide");
		while (bellGuide.firstChild) {
			bellGuide.removeChild(bellGuide.firstChild);
		}
	};

	// Set up the Bell Guide at the bottom
	const setupBellGuide = () => {
		for (const Bell in Bells) {
			if (Bells.hasOwnProperty(Bell)) {
				if (recurrence[Bell]) {
					const bell = document.createElement("div");

					if (!Bells[Bell].name) {
						Bells[Bell].name = localStorage.getItem(Bell);
					}

					const description = getBellDescription(Bell);
					bell.setAttribute("id", Bell);
					bell.setAttribute("class", "bell");
					bell.setAttribute("style", `cursor:pointer;background-color:rgb(${Bells[Bell].color});`);
					bell.innerHTML = description;
					document.getElementById("guide").appendChild(bell);
					document.getElementById(Bell).onclick = setBellName;
				}
			}
		}
	};
	setupBellGuide();
	
	// Set up the parts' titles
	const lines = song.length;
	song.forEach((line, lineIndex) => {
		for (const part in line) {
			if (line.hasOwnProperty(part)) {
				const thisPart = document.createElement("div");
				thisPart.setAttribute("class", "part");
				thisPart.setAttribute("style",
					`min-width:calc(var(--lane-w) / ${lines});left:calc(var(--lane-x) + var(--lane-w) * ${lineIndex / lines});`);
				
				const title = document.createElement("div");
				title.setAttribute("id", `part_${part}`);
				title.setAttribute("class", "part_title");
				title.setAttribute("style", "cursor:pointer;");
				//title.setAttribute("style", "left:10px;");
				title.innerHTML = part;

				document.getElementById("canvas").appendChild(thisPart);
				thisPart.appendChild(title);
				document.getElementById(`part_${part}`).onclick=togglePart;
			}
		}
	});
	
	// Set up a tempo buttons
	const tempoMinusButton = document.createElement("div");
	const tempoPlusButton = document.createElement("div");
	const tempoVal = document.createElement("div");
	tempoMinusButton.setAttribute("id", "tempoMinus");
	tempoMinusButton.setAttribute("class", "tempo tempo_minus");
	tempoMinusButton.innerHTML = "-";
	document.getElementById("canvas").appendChild(tempoMinusButton);	
	tempoPlusButton.setAttribute("id", "tempoPlus");
	tempoPlusButton.setAttribute("class", "tempo tempo_plus");
	tempoPlusButton.innerHTML = "+";
	document.getElementById("canvas").appendChild(tempoPlusButton);	
	tempoVal.setAttribute("id", "tempoVal");
	tempoVal.setAttribute("class", "tempo tempo_val");
	tempoVal.innerHTML = tempo;
	document.getElementById("canvas").appendChild(tempoVal);

	// Set up a paused button
	const pausedButton = document.createElement("div");
	pausedButton.setAttribute("id", "paused");
	pausedButton.setAttribute("class", "paused");
	pausedButton.innerHTML = `${paused ? redOctagon : greenCircle }`;
	document.getElementById("canvas").appendChild(pausedButton);

	// Set up a mute button
	const muteButton = document.createElement("div");
	muteButton.setAttribute("id", "mute");
	muteButton.setAttribute("class", "mute");
	muteButton.innerHTML = `${playSounds ? speaker : unSpeaker }`;
	document.getElementById("canvas").appendChild(muteButton);

	// Set up a recurrence button
	const recurrenceButton = document.createElement("div");
	recurrenceButton.setAttribute("id", "recurrence");
	recurrenceButton.setAttribute("class", "recurrence");
	recurrenceButton.innerHTML = "#";
	document.getElementById("canvas").appendChild(recurrenceButton);

	// Set up a reset button
	const resetButton = document.createElement("div");
	resetButton.setAttribute("id", "reset");
	resetButton.setAttribute("class", "reset");
	resetButton.innerHTML = "reset";
	document.getElementById("canvas").appendChild(resetButton);
	
	// Set up the effect toggles: one group for the notes, one for the goal bar (highlighted = on)
	const fxRow = document.createElement("div");
	fxRow.setAttribute("class", "fx");
	[["note", "Note effects"], ["goal", "Goal effects"]].forEach(([target, heading]) => {
		const group = document.createElement("div");
		group.setAttribute("class", "fx_group");
		const label = document.createElement("span");
		label.setAttribute("class", "fx_label");
		label.textContent = heading;
		group.appendChild(label);
		HIT_FX_INFO.forEach(info => {
			const button = document.createElement("button");
			button.setAttribute("type", "button");
			button.setAttribute("class", "fx_button");
			button.setAttribute("title", `${heading}: ${info.title}`);
			button.textContent = info.label;
			const show = () => {
				button.classList.toggle("on", HIT_FX[target][info.key]);
				button.setAttribute("aria-pressed", HIT_FX[target][info.key]);
			};
			button.onclick = () => {
				HIT_FX[target][info.key] = !HIT_FX[target][info.key];
				saveHitEffects(target);
				show();
			};
			show();
			group.appendChild(button);
		});
		fxRow.appendChild(group);
	});
	document.body.appendChild(fxRow);

	// Build the note queue from the song data
	const buildQueue = () => {
		const lines = song.length;
		const notes = [];
		const lyrics = [];
		song.forEach((line, lineIndex) => {
			let noteOffset = 250;
			const width = 90 / lines;
			const left = ((lineIndex * 2) + 1) * (10 / (lines * 2)) + (width * lineIndex);
			for (const part in line) {
				if (song[part] !== false) {
					if (line.hasOwnProperty(part)) {
						line[part].forEach((note, noteIndex) => {
							const ms = ((note.d * tempoBeat) * (60 / tempo)) * 1000;
							if (note.n !== "r") {
								notes.push(new Note((lineIndex * 1000) + noteIndex, note.n, Bells[note.n].color,
									Bells[note.n].name, Bells[note.n].freq, ms, width, left, noteOffset));
							}
							if (note.l && part === lyricPart) {
								lyrics.push({ text: note.l, start: noteOffset });
							}
							noteOffset += ms;
						});
					}
				}
			}
		});

		// Each lyric stays until the next (different) one lands, within reason
		lyrics.sort((a, b) => a.start - b.start);
		const shown = lyrics.filter((l, i) => i === 0 || l.start !== lyrics[i - 1].start || l.text !== lyrics[i - 1].text);
		shown.forEach((l, i) => {
			const next = shown.slice(i + 1).find(n => n.start > l.start + 1);
			const hold = Math.max(300, Math.min(next ? next.start - l.start : LYRIC_HOLD_MS, LYRIC_HOLD_MS));
			notes.push(new Lyric(l.text, l.start, hold));
		});

		return notes.sort((a, b) => a.start - b.start);
	};

	// Put notes on screen as the audio clock reaches their start time
	const tick = () => {
		const now = songTimeMs();
		while (queue.length && queue[0].start <= now) {
			const note = queue.shift();
			if (now - note.start < (note.length || FALL_MS)) {
				note.spawn();
			}
		}
		if (!queue.length) {
			clearInterval(scheduler);
			scheduler = null;
		}
	};

	const play = () => {
		reset();
		const id = ++runId;
		audioCtx.resume().then(() => {
			if (id !== runId) {
				return;
			}
			songStart = audioCtx.currentTime;
			queue = buildQueue();
			scheduler = setInterval(tick, TICK_MS);
			tick();
		});
	};

	const tempoMinus = () => {
		tempo = tempo - 10;
		document.getElementById("tempoVal").innerHTML = tempo;
	};

	const tempoPlus = () => {
		tempo = tempo + 10;
		document.getElementById("tempoVal").innerHTML = tempo;
	};

	const pausedToggle = () => {
		paused = !paused;
		document.getElementById("paused").innerHTML = `${paused ? redOctagon : greenCircle }`;
		if (paused) {
			audioCtx.suspend();
			activeNotes.forEach(note => note.pause());
		} else {
			audioCtx.resume().then(() => !paused && activeNotes.forEach(note => note.sync()));
		}
	}

	const muteToggle = () => {
		playSounds = !playSounds;
		localStorage.setItem("playSounds", playSounds);
		document.getElementById("mute").innerHTML = `${playSounds ? speaker : unSpeaker }`;
	};

	const recurrenceToggle = () => {
		showRecurrence = !showRecurrence;
		localStorage.setItem("showRecurrence", showRecurrence);
		clearBellGuide();
		setupBellGuide();
	};

	function reset() {
		runId++;
		clearInterval(scheduler);
		scheduler = null;
		queue = [];
		goalHits.clear();
		oscillators.forEach(oscillator => { try { oscillator.stop(); } catch (e) {} });
		activeNotes.forEach(note => note.erase());
		paused = true; pausedToggle();
	}

	document.getElementById("title").setAttribute("title", "Click to start");
	document.getElementById("title").onclick=play;
	document.getElementById("tempoMinus").onclick=tempoMinus;
	document.getElementById("tempoPlus").onclick=tempoPlus;
	document.getElementById("paused").onclick=pausedToggle;
	document.getElementById("mute").onclick=muteToggle;
	document.getElementById("recurrence").onclick=recurrenceToggle;
	document.getElementById("reset").onclick=reset;
}
