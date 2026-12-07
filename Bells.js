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
// HIT_MS must match the 0.45 offset in STOPS below.
const FALL_MS = 3500;
const HIT_MS = 1575;
const TICK_MS = 25;

// Fall profile: [offset through the fall, opacity, y as a fraction of viewport height].
// The note starts 100px above the top edge.
const STOPS = [[0.00, 0.5, null], [0.40, 0.5, 0.40], [0.45, 1.0, 0.55], [0.70, 1.0, 0.55], [1.00, 0.0, 0.55]];

const tablet = window.matchMedia("only screen and (min-device-width:768px) and (max-device-width:1024px)");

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

// A viewport-sized canvas that draws only the falling notes. The controls,
// title and bell guide stay DOM, so the canvas ignores pointer events.
const noteCanvas = document.createElement("canvas");
noteCanvas.setAttribute("style", "position:fixed;left:0;top:0;pointer-events:none;z-index:1;");
document.body.appendChild(noteCanvas);
const g = noteCanvas.getContext("2d");
let vw = 0, vh = 0;
let laneX = 0, laneW = 0;   // horizontal span of the goal bar's inner area, in px

const resizeCanvas = () => {
	const dpr = window.devicePixelRatio || 1;
	vw = document.documentElement.clientWidth;
	vh = document.documentElement.clientHeight;
	noteCanvas.width = Math.round(vw * dpr);
	noteCanvas.height = Math.round(vh * dpr);
	noteCanvas.style.width = vw + "px";
	noteCanvas.style.height = vh + "px";
	g.setTransform(dpr, 0, 0, dpr, 0, 0);

	// Lay the columns out inside the goal bar so notes never spill past its border.
	const goal = document.getElementById("goal");
	laneX = goal ? goal.getBoundingClientRect().left + goal.clientLeft : 0;
	laneW = goal ? goal.clientWidth : vw;
};
window.addEventListener("resize", resizeCanvas);
resizeCanvas();

// Opacity and y position (px) at progress p (0..1) through the fall.
const pose = p => {
	const y = i => STOPS[i][2] === null ? -100 : STOPS[i][2] * vh;
	for (let i = 1; i < STOPS.length; i++) {
		if (p <= STOPS[i][0]) {
			const f = (p - STOPS[i - 1][0]) / (STOPS[i][0] - STOPS[i - 1][0]);
			return {
				opacity: STOPS[i - 1][1] + (STOPS[i][1] - STOPS[i - 1][1]) * f,
				y: y(i - 1) + (y(i) - y(i - 1)) * f,
			};
		}
	}
	return { opacity: 0, y: y(STOPS.length - 1) };
};

const render = () => {
	g.clearRect(0, 0, vw, vh);
	const height = tablet.matches ? 60 : 100;
	g.font = `${tablet.matches ? 48 : 64}px serif`;
	g.textAlign = "center";
	g.textBaseline = "middle";
	g.lineJoin = "round";
	g.lineWidth = 3;
	g.strokeStyle = "black";
	g.fillStyle = "white";
	g.letterSpacing = "5px";

	const now = songTimeMs();
	activeNotes.forEach(note => {
		const p = (now - note.start) / FALL_MS;
		if (p >= 1) {
			activeNotes.delete(note);
		} else if (p >= 0) {
			note.draw(pose(p), height);
		}
	});
	requestAnimationFrame(render);
};
requestAnimationFrame(render);

// start: ms into the song at which the note appears at the top.
function Note(tone, color, name, freq, duration, width, left, start) {
	this.start = start;
	const label = name ? name : tone.toUpperCase();

	this.spawn = () => {
		activeNotes.add(this);
		this.scheduleTone();
	};

	this.draw = ({ opacity, y }, height) => {
		const x = laneX + left / 100 * laneW;
		const w = width / 100 * laneW;
		g.globalAlpha = opacity;
		g.fillStyle = `rgb(${color})`;
		g.beginPath();
		g.roundRect(x, y, w, height, height / 2);
		g.fill();
		g.fillStyle = "white";
		g.strokeText(label, x + w / 2, y + height / 2);
		g.fillText(label, x + w / 2, y + height / 2);
		g.globalAlpha = 1;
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

	this.erase = () => activeNotes.delete(this);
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
								notes.push(new Note(note.n, Bells[note.n].color,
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
		paused ? audioCtx.suspend() : audioCtx.resume();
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
