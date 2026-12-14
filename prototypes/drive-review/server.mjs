// PROTOTYPE: throwaway, never merge. Answers one question: can Deliver review
// media that stays in Google Drive, with the drive.file scope only?
// Everything lives in memory; a restart forgets sessions, assets and comments.
// See README.md next to this file.
import http from 'node:http'
import { readFileSync, existsSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { Readable } from 'node:stream'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'

const here = dirname(fileURLToPath(import.meta.url))
// .env.google in the root of the main checkout, so it outlives this worktree
const mainCheckout = dirname(execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: here, encoding: 'utf8' }).trim())
const envFile = process.env.DRIVE_PROTO_ENV ?? join(mainCheckout, '.env.google')
const KEYS = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_API_KEY', 'GOOGLE_PROJECT_NUMBER', 'PORT', 'PUBLIC_URL']
const cfg = { PORT: '8796', PUBLIC_URL: 'http://localhost:8796', ...readEnv(envFile) }
for (const k of KEYS) if (process.env[k]) cfg[k] = process.env[k]
const missing = KEYS.slice(0, 4).filter(k => !cfg[k])
const SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/drive.file', 'https://www.googleapis.com/auth/drive.install']
const FIELDS = 'id,name,mimeType,size,md5Checksum,headRevisionId,version,modifiedTime,owners(emailAddress),videoMediaMetadata,contentRestrictions,capabilities(canModifyContent,canModifyContentRestriction)'

const sessions = new Map() // sid -> { email, token, scope }
const assets = new Map() // fileId -> asset
const links = new Map() // token -> fileId
const pending = new Map() // oauth state -> next path
const events = []

function readEnv(path) {
	if (!existsSync(path)) return {}
	const out = {}
	for (const line of readFileSync(path, 'utf8').split('\n')) {
		const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/)
		if (m) out[m[1]] = m[2].replace(/^['"]|['"]$/g, '')
	}
	return out
}

function log(msg, owner = null) {
	events.unshift({ at: new Date().toISOString(), owner, msg })
	events.length = Math.min(events.length, 200)
	console.log(new Date().toISOString(), msg)
}

async function tokenRequest(params) {
	const res = await fetch('https://oauth2.googleapis.com/token', {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams({ client_id: cfg.GOOGLE_CLIENT_ID, client_secret: cfg.GOOGLE_CLIENT_SECRET, ...params }),
	})
	const j = await res.json()
	if (!res.ok) throw new Error('token: ' + JSON.stringify(j))
	return { ...j, expires_at: Date.now() + j.expires_in * 1000 }
}

async function accessToken(sess) {
	if (sess.token.expires_at > Date.now() + 60_000) return sess.token.access_token
	sess.token = { ...sess.token, ...(await tokenRequest({ grant_type: 'refresh_token', refresh_token: sess.token.refresh_token })) }
	log('Access token refreshed for ' + sess.email, sess.email)
	return sess.token.access_token
}

async function drive(sess, path, init = {}) {
	const res = await fetch('https://www.googleapis.com/drive/v3/' + path, {
		...init,
		headers: { ...init.headers, authorization: 'Bearer ' + (await accessToken(sess)) },
	})
	if (!res.ok) throw new Error(`Drive ${res.status}: ${await res.text()}`)
	return res.json()
}

const metaPath = id => `files/${id}?fields=${FIELDS}&supportsAllDrives=true`

async function register(sess, fileId, via) {
	const meta = await drive(sess, metaPath(fileId))
	let a = assets.get(fileId)
	if (a && a.ownerEmail !== sess.email) throw new Error('this file was opened by another account first; one owner per file in the prototype')
	if (!a) {
		a = { fileId, owner: sess, ownerEmail: sess.email, via, fps: 25, comments: [], versions: [], metrics: [] }
		assets.set(fileId, a)
		log(`Asset "${meta.name}" added via ${via}`, sess.email)
	}
	a.owner = sess
	noteMeta(a, meta)
	return a
}

function noteMeta(a, meta) {
	a.meta = meta
	const last = a.versions[0]
	if (!last || last.headRevisionId !== meta.headRevisionId || last.md5Checksum !== meta.md5Checksum) {
		a.versions.unshift({ headRevisionId: meta.headRevisionId, md5Checksum: meta.md5Checksum, size: meta.size, modifiedTime: meta.modifiedTime, seenAt: new Date().toISOString() })
		if (last) log(`New version of "${meta.name}" detected (revision ${meta.headRevisionId})`, a.ownerEmail)
	}
}

async function poll() {
	for (const a of assets.values()) {
		try {
			noteMeta(a, await drive(a.owner, metaPath(a.fileId)))
		} catch (e) {
			log(`Poll ${a.fileId}: ${e.message}`, a.ownerEmail)
		}
	}
}
setInterval(poll, 30_000)
// For reading the run afterwards: the whole state, without tokens, in .scratch of this worktree
import { writeFileSync, mkdirSync } from 'node:fs'
const dumpDir = join(here, '../../.scratch')
mkdirSync(dumpDir, { recursive: true })
setInterval(() => writeFileSync(join(dumpDir, 'drive-proto-state.json'), JSON.stringify({ assets: [...assets.values()].map(publicAsset), events }, null, 2)), 10_000)

function publicAsset(a) {
	return {
		fileId: a.fileId,
		ownerEmail: a.ownerEmail,
		via: a.via,
		fps: a.fps,
		meta: a.meta,
		locked: !!a.meta?.contentRestrictions?.some(r => r.readOnly),
		comments: a.comments,
		versions: a.versions,
		metrics: a.metrics.slice(0, 30),
		links: [...links].filter(([, f]) => f === a.fileId).map(([t]) => cfg.PUBLIC_URL + '/r/' + t),
	}
}

async function media(req, res, a, by) {
	const t0 = performance.now()
	const ac = new AbortController()
	res.on('close', () => ac.abort())
	const headers = { authorization: 'Bearer ' + (await accessToken(a.owner)) }
	const range = req.headers.range
	if (range && !/^bytes=\d*-\d*$/.test(range)) { res.writeHead(416); return res.end() }
	if (range) headers.range = range
	let up
	try {
		up = await fetch(`https://www.googleapis.com/drive/v3/files/${a.fileId}?alt=media&supportsAllDrives=true`, { headers, signal: ac.signal })
	} catch (e) {
		if (!res.headersSent) { res.writeHead(502); res.end(String(e)) }
		return
	}
	const m = { at: new Date().toISOString(), by, range: range ?? '(none)', status: up.status, ttfbMs: Math.round(performance.now() - t0), bytes: 0, totalMs: null }
	a.metrics.unshift(m)
	a.metrics.length = Math.min(a.metrics.length, 100)
	if (!up.ok) log(`Media "${a.meta.name}": Drive answered ${up.status}`, a.ownerEmail)
	// Serve only audio and video, and never as a page on this origin
	const out = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "sandbox; default-src 'none'", 'content-disposition': 'inline; filename="media"' }
	const type = up.headers.get('content-type') ?? ''
	if (up.ok && !/^(video|audio)\//.test(type)) {
		ac.abort()
		res.writeHead(415, out)
		return res.end()
	}
	out['content-type'] = up.ok ? type : 'text/plain; charset=utf-8'
	for (const h of ['content-length', 'content-range', 'accept-ranges']) {
		const v = up.headers.get(h)
		if (v) out[h] = v
	}
	res.writeHead(up.status, out)
	if (!up.body) return res.end()
	const stream = Readable.fromWeb(up.body)
	stream.on('data', c => { m.bytes += c.length })
	stream.on('end', () => { m.totalMs = Math.round(performance.now() - t0) })
	stream.on('error', () => res.destroy())
	stream.pipe(res)
}

function cookie(req, name) {
	const m = (req.headers.cookie ?? '').match(new RegExp('(?:^|; )' + name + '=([^;]+)'))
	return m?.[1]
}
function json(res, status, value) {
	res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
	res.end(JSON.stringify(value, null, 2))
}
function redirect(res, location) {
	res.writeHead(302, { location })
	res.end()
}
function page(res, name) {
	res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
	res.end(readFileSync(join(here, name)))
}
async function body(req) {
	let s = ''
	for await (const c of req) s += c
	return s ? JSON.parse(s) : {}
}

async function route(req, res) {
	const url = new URL(req.url, cfg.PUBLIC_URL)
	const p = url.pathname
	const sess = sessions.get(cookie(req, 'sid'))

	if (p === '/') return page(res, 'home.html')
	if (p.startsWith('/review/')) return sess ? page(res, 'review.html') : redirect(res, '/login?next=' + encodeURIComponent(p))
	if (p.startsWith('/r/')) return page(res, 'review.html')

	if (p === '/api/config') {
		return json(res, 200, {
			missing, envFile, signedIn: sess?.email ?? null, grantedScope: sess?.scope ?? null,
			origin: cfg.PUBLIC_URL, redirectUri: cfg.PUBLIC_URL + '/auth/callback', openUrl: cfg.PUBLIC_URL + '/open',
			apiKey: cfg.GOOGLE_API_KEY ?? null, appId: cfg.GOOGLE_PROJECT_NUMBER ?? null, scopes: SCOPES,
		})
	}
	if (p === '/api/state') {
		if (!sess) return json(res, 200, { signedIn: null, assets: [], events: [] })
		return json(res, 200, { signedIn: sess.email, assets: [...assets.values()].filter(a => a.ownerEmail === sess.email).map(publicAsset), events: events.filter(e => e.owner === sess.email) })
	}

	if (p === '/login') {
		if (missing.length) return json(res, 500, { error: 'missing config', missing, envFile })
		const state = randomBytes(16).toString('base64url')
		const target = new URL(url.searchParams.get('next') || '/', cfg.PUBLIC_URL)
		pending.set(state, target.origin === new URL(cfg.PUBLIC_URL).origin ? target.pathname.replace(/^[\/\\]+/, '/') + target.search : '/')
		const q = new URLSearchParams({
			client_id: cfg.GOOGLE_CLIENT_ID, redirect_uri: cfg.PUBLIC_URL + '/auth/callback', response_type: 'code',
			scope: SCOPES.join(' '), access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state,
		})
		if (url.searchParams.get('hint')) q.set('login_hint', url.searchParams.get('hint'))
		return redirect(res, 'https://accounts.google.com/o/oauth2/v2/auth?' + q)
	}
	if (p === '/auth/callback') {
		const next = pending.get(url.searchParams.get('state'))
		pending.delete(url.searchParams.get('state'))
		if (!next) return json(res, 400, { error: 'unknown state', detail: url.searchParams.get('error') })
		const token = await tokenRequest({ grant_type: 'authorization_code', code: url.searchParams.get('code'), redirect_uri: cfg.PUBLIC_URL + '/auth/callback' })
		const email = JSON.parse(Buffer.from(token.id_token.split('.')[1], 'base64url')).email
		const sid = randomBytes(24).toString('base64url')
		const s = { email, token, scope: token.scope }
		sessions.set(sid, s)
		for (const a of assets.values()) if (a.ownerEmail === email) a.owner = s
		log(`Signed in: ${email}, granted: ${token.scope}`, email)
		res.setHeader('set-cookie', `sid=${sid}; HttpOnly; Secure; SameSite=Lax; Path=/`)
		return redirect(res, next)
	}
	// Drive UI "Open with": Drive sends the browser here with ?state={"ids":[...],"action":"open","userId":"..."}
	if (p === '/open') {
		const state = JSON.parse(url.searchParams.get('state') ?? '{}')
		log('Open with: ' + JSON.stringify(state), sess?.email ?? null)
		if (!sess) return redirect(res, '/login?' + new URLSearchParams({ next: p + url.search, hint: state.userId ?? '' }))
		if (state.action !== 'open' || !state.ids?.length) return json(res, 400, { error: 'only "open" with file ids is handled', state })
		for (const id of state.ids) await register(sess, id, 'open-with')
		return redirect(res, '/review/' + state.ids[0])
	}
	if (p === '/api/token') return sess ? json(res, 200, { accessToken: await accessToken(sess) }) : json(res, 401, { error: 'sign in' })
	if (p === '/api/assets' && req.method === 'POST') {
		if (!sess) return json(res, 401, { error: 'sign in' })
		const { fileId } = await body(req)
		return json(res, 200, publicAsset(await register(sess, fileId, 'picker')))
	}
	const lm = p.match(/^\/api\/link\/([\w-]+)$/)
	if (lm) return links.has(lm[1]) ? json(res, 200, { fileId: links.get(lm[1]) }) : json(res, 404, { error: 'unknown link' })

	const m = p.match(/^\/(api\/assets|media)\/([\w-]+)(?:\/(\w+))?$/)
	if (m) {
		const a = assets.get(m[2])
		if (!a) return json(res, 404, { error: 'unknown asset' })
		const isOwner = sess?.email === a.ownerEmail
		const isReviewer = links.get(url.searchParams.get('link')) === a.fileId
		if (!isOwner && !isReviewer) return json(res, 403, { error: 'no access' })
		if (m[1] === 'media') return media(req, res, a, isOwner ? 'owner' : 'review link')
		const action = m[3]
		if (!action) return json(res, 200, publicAsset(a))
		if (action === 'comments' && req.method === 'POST') {
			const b = await body(req)
			a.comments.push({
				id: a.comments.length + 1, frame: Math.max(0, Math.floor(Number(b.frame) || 0)), text: String(b.text ?? '').slice(0, 2000),
				author: isOwner ? a.ownerEmail : String(b.author || 'Reviewer').slice(0, 80), revision: a.meta.headRevisionId, at: new Date().toISOString(),
			})
			a.comments.sort((x, y) => x.frame - y.frame)
			log(`Comment on "${a.meta.name}" at frame ${b.frame}`, a.ownerEmail)
			return json(res, 200, publicAsset(a))
		}
		if (!isOwner) return json(res, 403, { error: 'owner only' })
		if (action === 'fps' && req.method === 'POST') {
			a.fps = Number((await body(req)).fps) || 25
			return json(res, 200, publicAsset(a))
		}
		if (action === 'link' && req.method === 'POST') {
			const t = randomBytes(12).toString('base64url')
			links.set(t, a.fileId)
			log(`Review Link for "${a.meta.name}" created`, a.ownerEmail)
			return json(res, 200, publicAsset(a))
		}
		if (action === 'lock' && req.method === 'POST') {
			const { locked } = await body(req)
			const meta = await drive(a.owner, metaPath(a.fileId), {
				method: 'PATCH', headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ contentRestrictions: [locked ? { readOnly: true, reason: 'In review in Deliver' } : { readOnly: false }] }),
			})
			noteMeta(a, meta)
			log(`"${a.meta.name}" ${locked ? 'locked' : 'unlocked'} in Drive`, a.ownerEmail)
			return json(res, 200, publicAsset(a))
		}
		if (action === 'check' && req.method === 'POST') {
			noteMeta(a, await drive(a.owner, metaPath(a.fileId)))
			return json(res, 200, publicAsset(a))
		}
	}
	json(res, 404, { error: 'not found' })
}

http.createServer(async (req, res) => {
	try {
		await route(req, res)
	} catch (e) {
		log('Error: ' + e.message)
		if (!res.headersSent) json(res, 500, { error: e.message })
		else res.end()
	}
}).listen(Number(cfg.PORT), '127.0.0.1', () => {
	log(`Listening on 127.0.0.1:${cfg.PORT}, public ${cfg.PUBLIC_URL}${missing.length ? '; missing in ' + envFile + ': ' + missing.join(', ') : ''}`)
})
