// 用 Edge headless + CDP 打开页面，通过动态 import('/noname.js') 拿到引擎模块，做数据级断言。
// 用法： node tools\verify-pack.mjs <url> <charId>
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const url = process.argv[2] || "http://127.0.0.1:8081/";
const charId = process.argv[3] || "xing_dianwei";
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PORT = Number(process.argv[4] || 9335);
const sleep = ms => new Promise(r => setTimeout(r, ms));

const profile = mkdtempSync(path.join(tmpdir(), "noname-e2e-"));
const proc = spawn(EDGE, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", `--user-data-dir=${profile}`, `--remote-debugging-port=${PORT}`, "about:blank"], { stdio: "ignore" });

try {
	let ver = null;
	for (let i = 0; i < 60; i++) {
		try {
			ver = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
			break;
		} catch {
			await sleep(500);
		}
	}
	if (!ver) throw new Error("CDP 未就绪");

	const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: "PUT" })).json();
	const ws = new WebSocket(target.webSocketDebuggerUrl);
	await new Promise((res, rej) => {
		ws.addEventListener("open", res, { once: true });
		ws.addEventListener("error", rej, { once: true });
	});
	let seq = 0;
	const pending = new Map();
	const logs = [];
	ws.addEventListener("message", ev => {
		const m = JSON.parse(ev.data);
		if (m.id && pending.has(m.id)) {
			pending.get(m.id)(m);
			pending.delete(m.id);
		} else if (m.method === "Page.javascriptDialogOpening") {
			ws.send(JSON.stringify({ id: ++seq, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
		} else if (m.method === "Runtime.exceptionThrown") {
			logs.push("EXC " + String(m.params.exceptionDetails?.text || "").slice(0, 200));
		}
	});
	const send = (method, params = {}) =>
		new Promise(res => {
			const id = ++seq;
			pending.set(id, res);
			ws.send(JSON.stringify({ id, method, params }));
		});
	await send("Runtime.enable");
	await send("Page.enable");
	await send("Page.navigate", { url });

	const evalJs = async (expr, awaitPromise = false) => {
		const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise });
		if (r.result?.exceptionDetails) return { __exc: r.result.exceptionDetails.text };
		return r.result?.result?.value;
	};

	let ready = false;
	const started = Date.now();
	while (Date.now() - started < 180000) {
		ready = await evalJs(`import('/noname.js').then(m => !!(m.lib && m.lib.character && Object.keys(m.lib.character).length > 50)).catch(() => false)`, true);
		if (ready === true) break;
		await sleep(1500);
	}

	const result = await evalJs(
		`(async () => {
			const m = await import('/noname.js');
			const lib = m.lib;
			const id = ${JSON.stringify(charId)};
			const out = { ready: !!(lib && lib.character) };
			out.inCharacterBeforeEnable = !!lib.character[id];
			out.characterCount = Object.keys(lib.character).length;
			out.imported = Object.keys(lib.imported.character || {});
			out.mingyueImported = !!(lib.imported.character && lib.imported.character.mingyue);
			out.mingyueImportedChars = out.mingyueImported ? Object.keys(lib.imported.character.mingyue.character || {}) : [];
			out.charactersInPoolBefore = (lib.config.characters || []).includes("mingyue");
			// 模拟用户在「武将」界面启用该包：写入 config.characters 后走引擎自己的 loadCharacter
			if (!(lib.config.characters || []).includes("mingyue")) {
				lib.config.characters.push("mingyue");
			}
			try {
				const loading = await import('/noname/init/loading.js');
				loading.loadCharacter(lib.imported.character.mingyue);
				out.enableCall = "ok";
			} catch (e) {
				out.enableCall = "fail: " + String(e && e.message || e);
			}
			out.inCharacterAfterEnable = !!lib.character[id];
			out.characterData = lib.character[id] ? { sex: lib.character[id][0], group: lib.character[id][1], hp: lib.character[id][2], skills: lib.character[id][3] } : null;
			out.characterTitle = (lib.characterTitle && lib.characterTitle[id]) || null;
			out.translate = {
				name: lib.translate[id] || null,
				prefix: lib.translate[id + "_prefix"] || null,
				skills: (lib.character[id] ? lib.character[id][3] : []).map(s => ({ id: s, name: lib.translate[s] || null, info: (lib.translate[s + "_info"] || "").slice(0, 60), hasSkill: !!lib.skill[s] })),
			};
			const pack = lib.characterPack && lib.characterPack.mingyue;
			out.pack = { exists: !!pack, chars: pack ? Object.keys(pack) : [], displayName: lib.translate["mingyue_character_config"] || lib.translate.mingyue || null, inAllCharacters: (lib.config.all.characters || []).includes("mingyue") };
			out.poolOption = { defined: !!(lib.configMenu && lib.configMenu.others && lib.configMenu.others.config && lib.configMenu.others.config.character_pool_memory), value: lib.config.character_pool_memory };
			out.skillKeys = Object.keys(lib.skill).filter(k => ["xingqiangxi", "xinghuzhu", "xinghuzhu_replace", "xinghuzhu_clear"].includes(k));
			out.characterCountAfter = Object.keys(lib.character).length;
			try { const pool = await import('/noname/util/character-pool.js'); out.savePool = await pool.savePool(); } catch (e) { out.savePool = 'fail: ' + String(e && e.message || e); }
			return out;
		})().catch(e => ({ error: String((e && e.stack) || e) }))`,
		true
	);
	result.logs = logs.slice(0, 15);
	console.log("RESULT_JSON=" + JSON.stringify(result, null, 2));
	ws.close();
} finally {
	proc.kill();
	await sleep(800);
	try {
		rmSync(profile, { recursive: true, force: true });
	} catch {}
}



