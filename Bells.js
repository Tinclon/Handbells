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

	this.spawn = () => {
		// Lay the columns out inside the goal bar's border, not the whole viewport.
		const goal = document.getElementById("goal");
		const laneX = goal.getBoundingClientRect().left + goal.clientLeft;
		const laneW = goal.clientWidth;
		const px = pct => pct / 100 * laneW;

		const note = document.createElement("div");
		note.setAttribute("class", "note");
		note.setAttribute("style",
			`min-width:${px(width)}px;max-width:${px(width)}px;z-index:${id};left:${laneX + px(left)}px;` +
			`background-color:rgb(${color});`);
		note.innerHTML = name ? name : tone.toUpperCase();
		document.getElementById("canvas").appendChild(note);
		this.element = note;

		const h = document.documentElement.clientHeight;
		const at = y => `translateY(${y}px)`;
		this.animation = note.animate([
			{ offset: 0.00, opacity: 0.5, transform: at(-100) },
			{ offset: 0.40, opacity: 0.5, transform: at(h * 0.40) },
			{ offset: 0.45, opacity: 1.0, transform: at(h * 0.55) },
			{ offset: 0.70, opacity: 1.0, transform: at(h * 0.55) },
			{ offset: 1.00, opacity: 0.0, transform: at(h * 0.55) },
		], { duration: FALL_MS, easing: "linear", fill: "forwards" });
		this.animation.onfinish = this.erase;
		this.sync();
		activeNotes.add(this);
		this.scheduleTone();
	};

	// Align the animation with the audio clock, then play (unless paused).
	this.sync = () => {
		this.animation.currentTime = songTimeMs() - this.start;
		paused ? this.animation.pause() : this.animation.play();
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
		this.animation && this.animation.cancel();
		this.element && this.element.remove();
	};
}


function Song(title, song, tempo, tempoBeat) {
	document.getElementById("title").innerHTML = `${bell}&nbsp;&nbsp;&nbsp;&nbsp;${title}&nbsp;&nbsp;&nbsp;&nbsp;${bell}`;

	const backAnchor = document.createElement("a");
	backAnchor.setAttribute("style", "position:absolute");
	backAnchor.setAttribute("href", "../All.html");
	backAnchor.innerHTML = "&lt;&lt;";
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

	const setBellName = e => {
		const Bell = e.target.id;
		Bells[Bell].name = prompt("Name:", Bells[Bell].name || "") ?? Bells[Bell].name;
		e.target.innerHTML = getBellDescription(Bell);

		localStorage.setItem(Bell, Bells[Bell].name);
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
				thisPart.setAttribute("style", `min-width:${(100 / lines)}%;left:${((100 / lines) * lineIndex)}%;`);
				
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
	
	// Build the note queue from the song data
	const buildQueue = () => {
		const lines = song.length;
		const notes = [];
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
							noteOffset += ms;
						});
					}
				}
			}
		});
		return notes.sort((a, b) => a.start - b.start);
	};

	// Put notes on screen as the audio clock reaches their start time
	const tick = () => {
		const now = songTimeMs();
		while (queue.length && queue[0].start <= now) {
			const note = queue.shift();
			if (now - note.start < FALL_MS) {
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
			activeNotes.forEach(note => note.animation.pause());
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
		oscillators.forEach(oscillator => { try { oscillator.stop(); } catch (e) {} });
		activeNotes.forEach(note => note.erase());
		paused = true; pausedToggle();
	}

	document.getElementById("title").onclick=play;
	document.getElementById("tempoMinus").onclick=tempoMinus;
	document.getElementById("tempoPlus").onclick=tempoPlus;
	document.getElementById("paused").onclick=pausedToggle;
	document.getElementById("mute").onclick=muteToggle;
	document.getElementById("recurrence").onclick=recurrenceToggle;
	document.getElementById("reset").onclick=reset;
}
