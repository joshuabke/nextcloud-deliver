import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'media')
const ROOT = join(FIXTURES, '..', '..', '..')
/** WebM, because open-source Chromium builds carry no H.264 decoder */
export const CLIP = join(FIXTURES, 'clip-25fps.webm')

/** Twice the size of CLIP in each direction, as an original that has a smaller Proxy (story 192) */
export const FRAME_MASTER = join(FIXTURES, 'master-640-25fps.webm')

/** 280 Frames whose number is drawn into the picture, one box per bit; at 30 fps WebM's milliseconds round its duration down */
export const CODED = join(FIXTURES, 'coded-30fps.webm')

/** The same, its pictures 13 ms after the grid of its Frames, as in a file whose sound needs a run-up */
export const LATE = join(FIXTURES, 'coded-30fps-late.webm')

/** Long enough to skip ten seconds twice inside it */
export const LONG = join(FIXTURES, 'long-25fps.webm')

/** A Scrub Proxy of CLIP as ffmpeg makes it, for a server without ffmpeg to take one through the API (#169) */
export const CLIP_SCRUB = join(FIXTURES, 'clip-25fps-scrub.mp4')

/** A WAV, which plays as it is, so it goes up without ffmpeg too */
export const MIX = join(FIXTURES, 'mix.wav')
/** A concert of ten seconds from 100 s of the session, and a piece of three seconds cut from it at 103 s, as Broadcast WAVs (ADR 0026) */
export const CONCERT = join(FIXTURES, 'concert.wav')
export const PIECE = join(FIXTURES, 'piece.wav')
/** Six minutes of Opus, mono and low: long enough for the scrolling Waveform to zoom and scroll (story 180), yet tiny */
export const LONG_MIX = join(FIXTURES, 'long-mix.webm')
/** Five seconds of Ogg Opus, whose headers tell no length: without ffmpeg it comes with the Waveform */
export const TAKE = join(FIXTURES, 'take.ogg')
/** Two Versions of a mix to compare by ear (A2): 330 Hz swelling every 5 s against a softer 660 Hz swelling every 3 s */
export const MIX_A = join(FIXTURES, 'compare-mix-a.webm')
export const MIX_B = join(FIXTURES, 'compare-mix-b.webm')
/** Two cuts with different soundtracks, 440 Hz and 880 Hz */
export const CUT_A = join(FIXTURES, 'compare-cut-a.webm')
export const CUT_B = join(FIXTURES, 'compare-cut-b.webm')
/**
 * Each picture carries its number as sixteen black or white bars, the lowest bit first, with a click of 1 kHz every
 * second. The PCM sound in Matroska is what browsers do not play, so each gets a Proxy, and Matroska's times are whole
 * milliseconds, so no picture lies exactly on its Frame. In the third the picture comes 2½ Frames after the sound.
 */
export const NUMBERED = [
	{ file: join(FIXTURES, 'numbered-23976fps.mkv'), rate: '24000/1001', frames: 120, late: 0 },
	{ file: join(FIXTURES, 'numbered-5994fps.mkv'), rate: '60000/1001', frames: 142, late: 0 },
	{ file: join(FIXTURES, 'numbered-late-25fps.mkv'), rate: '25', frames: 75, late: 0.1 },
]
/** DNxHR in MOV: no browser decodes it, so without ffmpeg it is refused before it goes up (ADR 0019) */
export const DNXHR = join(FIXTURES, 'master-dnxhr.mov')
/** A Proxy of it as an editor renders it, with its Frames (ADR 0020) */
export const HAND_PROXY = join(FIXTURES, 'master-dnxhr-proxy.mp4')
/** The Proxy and Scrub Proxy an earlier Deliver made in a browser of the last of NUMBERED: its handler name, no mark (ADR 0020) */
export const OLD_PROXY = join(FIXTURES, 'numbered-late-25fps-old-proxy.mp4')
export const OLD_SCRUB = join(FIXTURES, 'numbered-late-25fps-old-scrub.mp4')

/**
 * Generates the media the browser tests play; committed fixtures would be binary noise.
 * The ffmpeg of the dev container makes them, in the app folder it mounts, so no
 * machine running the tests needs one of its own.
 */
export default function globalSetup() {
	// The test users' passwords, one per run: the workers start after this and inherit them, so all of them log in alike (#337)
	process.env.DELIVER_E2E_PASSWORD ??= randomBytes(12).toString('hex')
	process.env.DELIVER_E2E_MATE_PASSWORD ??= randomBytes(12).toString('hex')
	mkdirSync(FIXTURES, { recursive: true })
	const make = (file, args) => existsSync(file) || execFileSync('docker', [
		'compose',
		'exec',
		'-T',
		'-u',
		String(process.getuid()),
		'-w',
		'/var/www/html/custom_apps/deliver',
		'nextcloud',
		'ffmpeg',
		'-loglevel',
		'error',
		'-y',
		...args,
		relative(ROOT, file),
	], { cwd: ROOT, stdio: 'inherit' })
	make(CLIP, ['-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=25:duration=4', '-c:v', 'libvpx-vp9', '-b:v', '200k'])
	make(FRAME_MASTER, ['-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=25:duration=4', '-c:v', 'libvpx-vp9', '-b:v', '400k'])
	const bits = Array.from({ length: 9 }, (_, bit) => `drawbox=x=${bit * 35 + 2}:y=60:w=30:h=60:color=white:t=fill:enable='gte(mod(n,${2 ** (bit + 1)}),${2 ** bit})'`)
	make(CODED, ['-f', 'lavfi', '-i', 'color=0x202020:size=320x180:rate=30', '-vf', bits.join(','), '-frames:v', '280', '-c:v', 'libvpx-vp9', '-b:v', '200k'])
	make(LATE, ['-itsoffset', '0.013', '-i', relative(ROOT, CODED), '-c', 'copy'])
	make(LONG, ['-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=25:duration=30', '-c:v', 'libvpx-vp9', '-b:v', '50k'])
	make(CLIP_SCRUB, ['-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=25:duration=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-b:v', '200k', '-g', '25', '-f', 'mp4'])
	make(MIX, ['-f', 'lavfi', '-i', 'sine=duration=1', '-f', 'wav'])
	make(CONCERT, ['-f', 'lavfi', '-i', 'sine=duration=10', '-ar', '8000', '-ac', '1', '-write_bext', '1', '-metadata', 'time_reference=800000', '-f', 'wav'])
	make(PIECE, ['-f', 'lavfi', '-i', 'sine=frequency=660:duration=3', '-ar', '8000', '-ac', '1', '-write_bext', '1', '-metadata', 'time_reference=824000', '-f', 'wav'])
	make(LONG_MIX, ['-f', 'lavfi', '-i', "aevalsrc=exprs='sin(2*PI*220*t)*(0.1+0.9*abs(sin(2*PI*t/7)))':s=8000:d=360", '-c:a', 'libopus', '-b:a', '6k', '-f', 'webm'])
	make(TAKE, ['-f', 'lavfi', '-i', 'sine=duration=5', '-c:a', 'libopus', '-b:a', '12k', '-f', 'ogg'])
	make(MIX_A, ['-f', 'lavfi', '-i', "aevalsrc=exprs='sin(2*PI*330*t)*(0.2+0.8*abs(sin(2*PI*t/10)))':s=16000:d=20", '-c:a', 'libopus', '-b:a', '12k', '-f', 'webm'])
	make(MIX_B, ['-f', 'lavfi', '-i', "aevalsrc=exprs='0.5*sin(2*PI*660*t)*(0.1+0.9*abs(sin(2*PI*t/6)))':s=16000:d=20", '-c:a', 'libopus', '-b:a', '12k', '-f', 'webm'])
	for (const [file, pitch, pattern] of [[CUT_A, 440, 'testsrc'], [CUT_B, 880, 'testsrc2']]) {
		make(file, ['-f', 'lavfi', '-i', `${pattern}=size=160x90:rate=25:duration=4`, '-f', 'lavfi', '-i', `sine=frequency=${pitch}:duration=4`, '-c:v', 'libvpx-vp9', '-b:v', '50k', '-c:a', 'libopus', '-b:a', '16k', '-f', 'webm'])
	}
	for (const { file, rate, frames, late } of NUMBERED) {
		make(file, ['-itsoffset', String(late), '-f', 'lavfi', '-i', `color=black:size=16x9:rate=${rate},format=gray,geq=lum='255*mod(floor(N/pow(2,X)),2)',scale=640:360:flags=neighbor,format=yuv420p`, '-f', 'lavfi', '-i', "aevalsrc=exprs='if(lt(mod(t,1),0.01),0.8*sin(2*PI*1000*t),0)':s=48000:d=20", '-frames:v', String(frames), '-shortest', '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '500k', '-c:a', 'pcm_s16le', '-f', 'matroska'])
	}
	make(DNXHR, ['-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=25:duration=1', '-c:v', 'dnxhd', '-profile:v', 'dnxhr_lb', '-pix_fmt', 'yuv422p', '-f', 'mov'])
	for (const [file, size, sound] of [[OLD_PROXY, '640x360', ['-f', 'lavfi', '-i', 'sine=duration=3', '-c:a', 'aac']], [OLD_SCRUB, '320x180', []]]) {
		make(file, ['-f', 'lavfi', '-i', `testsrc=size=${size}:rate=25:duration=3`, ...sound, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-b:v', '200k', '-g', '25', '-movflags', '+faststart', '-metadata:s:v', 'handler_name=MediabunnyVideoHandler', '-f', 'mp4'])
	}
	make(HAND_PROXY, ['-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=25:duration=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-f', 'mp4'])
}
