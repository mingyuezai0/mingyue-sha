// 精简结果核对：打开开发服务页面，动态 import('/noname.js') 取引擎模块，导出模式/卡牌包/武将包清单。
// 用法： node tools\verify-prune.mjs [url]
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const url = process.argv[2] || "http://127.0.0.1:8081/";
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PORT = 9337;
const sleep = ms => new Promise(r => setTimeout(r, ms));

const profile = mkdtempSync(path.join(tmpdir(), "noname-prune-"));
const proc = spawn(EDGE, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", `--user-data-dir=${profile}`, `--remote-debugging-port=${PORT}`, "about:blank"], { stdio: "ignore" });

try {
	let ver = null;
	for (let i = 0; i < 80; i++) {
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
	const errors = [];
	ws.addEventListener("message", ev => {
		const m = JSON.parse(ev.data);
		if (m.id && pending.has(m.id)) {
			pending.get(m.id)(m);
			pending.delete(m.id);
		} else if (m.method === "Page.javascriptDialogOpening") {
			ws.send(JSON.stringify({ id: ++seq, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
		} else if (m.method === "Runtime.exceptionThrown") {
			errors.push("EXC " + String(m.params.exceptionDetails?.text || "").slice(0, 200));
		} else if (m.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(m.params.type)) {
			errors.push(m.params.type + " " + JSON.stringify(m.params.args?.map(a => a.value ?? a.description ?? "")).slice(0, 240));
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
	while (Date.now() - started < 120000) {
		ready = await evalJs(`import('/noname.js').then(m => !!(m.lib && m.lib.character && Object.keys(m.lib.character).length > 50)).catch(() => false)`, true);
		if (ready) break;
		await sleep(1500);
	}

	const info = await evalJs(
		`import('/noname.js').then(m => {
			const lib = m.lib;
			return {
				ready: !!(lib && lib.character),
				modes: Object.keys(lib.mode).sort(),
				allModes: (lib.config.all.mode || []).slice().sort(),
				cardPacks: Object.keys(lib.cardPack || {}).sort(),
				characterPacks: Object.keys(lib.characterPack || {}).sort(),
				characterCount: Object.keys(lib.character).length,
				cardCount: Object.keys(lib.card).length,
				skillCount: Object.keys(lib.skill).length,
				translateHasRemoved: ["挑战", "战棋", "塔防", "炉石", "乱斗", "OL专属", "文德武备", "门阀士族", "群英荟萃", "限定专属", "外服武将", "联动卡", "线下武将", "江山如故", "蚀心入魔", "四象封印"].filter(t => {
					for (const k in lib.translate) if (lib.translate[k] === t) return true;
					return false;
				}),
				zhanfaPack: !!lib.cardPack.zhanfa,
				extensionMenuKeys: Object.keys(lib.extensionMenu || {}).sort(),
				olCharCount: Object.keys(lib.character).filter(id => lib.translate[id + "_prefix"] === "OL").length,
				identityEnhance: !!(lib.mode.identity && lib.mode.identity.config && lib.mode.identity.config.enhance_zhu),
				connectEnhance: !!(lib.mode.identity && lib.mode.identity.connect && lib.mode.identity.connect.connect_enhance_zhu),
				extensionPacks: Object.keys(lib.extensionPack || {}).sort(),
				stockextension: (lib.config.all.stockextension || []).slice(),
				diyPack: !!(lib.characterPack.diy),
				diyChars: lib.characterPack.diy ? Object.keys(lib.characterPack.diy) : null,
			};
		}).catch(e => ({ error: String((e && e.stack) || e) }))`,
		true
	);
	info.errors = errors.slice(0, 20);
	console.log("RESULT_JSON=" + JSON.stringify(info, null, 2));
	ws.close();
} finally {
	proc.kill();
	await sleep(800);
	try {
		rmSync(profile, { recursive: true, force: true });
	} catch {}
}



