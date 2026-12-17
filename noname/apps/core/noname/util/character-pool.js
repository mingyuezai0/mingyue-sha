import { lib, game } from "noname";

/**
 * 武将池跨端口记忆。
 *
 * 背景：游戏配置存在 localStorage / IndexedDB，且**按 origin 隔离**（见 util/config.js 的 save()）。
 * 同一个游戏目录用 8081（vite dev）和 8089（静态 serve）打开是两个 origin，等于两套配置，
 * 于是在「武将」界面里禁/选好的武将池，换个端口打开就丢了。
 *
 * 这里把武将池（已启用武将包 / 禁将 / 收藏）快照到游戏资源目录下的
 * `userdata/character_pool.json`，启动时读回，从而跨 origin 共享同一份武将池。
 *
 * 全部文件操作都必须能静默降级：纯静态托管（没有 /readFile、/writeFile 接口）时
 * 只保留浏览器本地存储的行为，不抛错、不弹窗，最多 console.warn 一次。
 */

/** 相对资源目录（文件服务的 dirname）的路径 */
export const POOL_FILE = "userdata/character_pool.json";

const POOL_DIR = "userdata";
const POOL_NAME = "character_pool.json";
const POOL_VERSION = 1;
/** 读快照的超时：启动阶段不能因为文件服务挂起而卡住游戏 */
const READ_TIMEOUT = 2000;
/** 武将池变更后写盘的防抖时间 */
const SAVE_DEBOUNCE = 500;

/** @type { Set<string> } */
const warnedKeys = new Set();

/**
 * 同一个问题只告警一次，避免在热路径上刷屏
 * @param {string} key
 * @param {string} message
 * @param {any} [error]
 */
function warnOnce(key, message, error) {
	if (warnedKeys.has(key)) {
		return;
	}
	warnedKeys.add(key);
	if (typeof error == "undefined") {
		console.warn("[武将池记忆] " + message);
	} else {
		console.warn("[武将池记忆] " + message, error);
	}
}

/**
 * 当前环境是否提供了文件读写接口。
 *
 * 浏览器端只有在文件服务可用时 init/browser.js 才会安装 game.readFileAsText / game.writeFile；
 * 纯静态托管下这两个函数不存在，此时所有文件操作直接跳过。
 * @returns {boolean}
 */
function hasFileSystem() {
	return typeof game.readFileAsText == "function" && typeof game.writeFile == "function";
}

/**
 * 配置项 character_pool_memory 缺省视为开启（老存档里没有这个键）
 * @returns {boolean}
 */
function isPoolMemoryEnabled() {
	return !!lib.config && lib.config.character_pool_memory !== false;
}

/** applyPool 正在写回配置时为 true，用于屏蔽自动保存钩子 */
let applying = false;

/**
 * 写回配置。
 *
 * 用 saveConfig 是为了让改动同步进 localStorage，但必须屏蔽自动保存钩子，
 * 否则「读取快照 → 写回配置」会立刻把刚读出来的内容再写一遍（虽然不会递归，但是多余 IO）。
 * @param {string} key
 * @param {any} value
 */
function setConfigSilently(key, value) {
	lib.config[key] = value;
	applying = true;
	try {
		game.saveConfig(key, value);
	} finally {
		applying = false;
	}
}

/**
 * 判断两个字符串数组内容是否一致
 * @param {any} a
 * @param {any} b
 * @returns {boolean}
 */
function sameStringArray(a, b) {
	if (!Array.isArray(a) || !Array.isArray(b) || a.length != b.length) {
		return false;
	}
	for (let i = 0; i < a.length; i++) {
		if (a[i] !== b[i]) {
			return false;
		}
	}
	return true;
}

/**
 * 判断武将包是否还存在于当前版本的游戏里。
 *
 * 不能只查 lib.config.all.characters：扩展武将包是启动时由扩展注册到 lib.imported.character 的，
 * 并不在 game/package.js 的清单里，只看清单会把扩展包当成「已不存在」而误删。
 * @param {string} name
 * @returns {boolean}
 */
function isKnownCharacterPack(name) {
	if (typeof name != "string" || !name) {
		return false;
	}
	const all = lib.config?.all?.characters;
	if (Array.isArray(all) && all.includes(name)) {
		return true;
	}
	if (lib.imported?.character && lib.imported.character[name]) {
		return true;
	}
	if (lib.characterPack && lib.characterPack[name]) {
		return true;
	}
	return name.startsWith("mode_extension_");
}

/**
 * @param {string} mode
 * @returns {boolean}
 */
function isKnownMode(mode) {
	const all = lib.config?.all?.mode;
	return typeof mode == "string" && Array.isArray(all) && all.includes(mode);
}

/** @type { Set<string> | null } */
let knownCharacterIds = null;

/**
 * 收集「本版本游戏里存在」的全部角色 id。
 *
 * 用 lib.imported.character 而不是 lib.character：后者只包含**已启用**武将包的角色，
 * 用它校验会误删「来自当前被关闭的武将包」的禁将，等玩家重新开启那个包时禁将就白丢了。
 * @returns { Set<string> }
 */
function getKnownCharacterIds() {
	if (knownCharacterIds) {
		return knownCharacterIds;
	}
	knownCharacterIds = new Set();
	const imported = lib.imported?.character;
	if (imported) {
		for (const packName in imported) {
			const pack = imported[packName];
			if (pack && pack.character) {
				for (const id in pack.character) {
					knownCharacterIds.add(id);
				}
			}
		}
	}
	for (const id in lib.character ?? {}) {
		knownCharacterIds.add(id);
	}
	return knownCharacterIds;
}

/**
 * 过滤掉本机已不存在的角色 id
 * @param {any[]} list
 * @param {string} label 用于日志说明是哪个列表
 * @returns {string[]}
 */
function filterKnownCharacters(list, label) {
	const ids = getKnownCharacterIds();
	/** @type {string[]} */
	const result = [];
	const dropped = [];
	for (const name of list) {
		if (typeof name != "string" || !name) {
			continue;
		}
		if (ids.has(name)) {
			result.push(name);
		} else {
			dropped.push(name);
		}
	}
	if (dropped.length) {
		console.log(`[武将池记忆] ${label}中有 ${dropped.length} 个角色在本机已不存在，已跳过：`, dropped);
	}
	return [...new Set(result)];
}

/**
 * 生成当前武将池快照
 * @returns {{ version: number, characters: string[], banned: string[], favouriteCharacter: string[], modeBanned: Record<string, string[]>, mode: string | undefined, time: number }}
 */
export function snapshotPool() {
	const config = lib.config || {};
	/** @type {Record<string, string[]>} */
	const modeBanned = {};
	const allModes = Array.isArray(config.all?.mode) ? config.all.mode : [];
	for (const mode of allModes) {
		const banned = config[mode + "_banned"];
		if (Array.isArray(banned) && banned.length) {
			modeBanned[mode] = banned.slice();
		}
	}
	return {
		version: POOL_VERSION,
		characters: Array.isArray(config.characters) ? config.characters.slice() : [],
		banned: Array.isArray(config.banned) ? config.banned.slice() : [],
		favouriteCharacter: Array.isArray(config.favouriteCharacter) ? config.favouriteCharacter.slice() : [],
		modeBanned,
		mode: config.mode,
		time: Date.now(),
	};
}

/** @type { any } undefined = 还没读过，null = 读取失败/文件不存在，object = 快照 */
let poolFileCache;
/** @type { Promise<any> | null } */
let poolFileReading = null;

/**
 * 确保快照目录存在；失败不影响后续 writeFile（文件服务端会自己 mkdir）
 * @returns {Promise<void>}
 */
async function ensurePoolDir() {
	if (typeof game.createDir != "function") {
		return;
	}
	try {
		await game.promises.createDir(POOL_DIR);
	} catch (error) {
		// 目录已存在、或平台不支持递归创建：都不影响后面的 writeFile
	}
}

/**
 * 把当前武将池写入文件
 * @returns {Promise<boolean>} 是否写入成功
 */
export async function savePool() {
	if (!isPoolMemoryEnabled()) {
		return false;
	}
	if (!hasFileSystem()) {
		warnOnce("save-no-fs", `当前环境没有文件写入接口，${POOL_FILE} 未保存，仅使用浏览器本地存储`);
		return false;
	}
	try {
		const text = JSON.stringify(snapshotPool(), null, "\t");
		await ensurePoolDir();
		await game.promises.writeFile(text, POOL_DIR, POOL_NAME);
		// 文件已被覆盖，下次读取以磁盘为准
		poolFileCache = void 0;
		return true;
	} catch (error) {
		warnOnce("save-failed", `写入 ${POOL_FILE} 失败，已退回浏览器本地存储`, error);
		return false;
	}
}

/**
 * 判断错误是否是「文件不存在」
 * @param {any} error
 * @returns {boolean}
 */
function isNotFound(error) {
	if (!error) {
		return false;
	}
	if (error.code === "NOT_FOUND") {
		return true;
	}
	const text = String(error.detail || error.message || error);
	return /NOT_FOUND|ENOENT|no such file|not found|不存在/i.test(text);
}

/**
 * 给读取加超时，避免文件服务异常时卡住启动
 * @template T
 * @param {Promise<T>} promise
 * @param {number} ms
 * @returns {Promise<T>}
 */
function withTimeout(promise, ms) {
	/** @type {any} */
	let timer;
	const timeout = new Promise((resolve, reject) => {
		timer = setTimeout(() => reject(new Error("读取超时")), ms);
	});
	return Promise.race([Promise.resolve(promise).finally(() => clearTimeout(timer)), timeout]);
}

/**
 * 读取并解析快照文件（带缓存：一次启动只读一次）
 * @param {boolean} [force] 忽略缓存重新读取
 * @returns {Promise<any>} 快照对象，失败返回 null
 */
async function readPoolFile(force = false) {
	if (!force) {
		if (typeof poolFileCache != "undefined") {
			return poolFileCache;
		}
		if (poolFileReading) {
			return poolFileReading;
		}
	}
	if (!hasFileSystem()) {
		poolFileCache = null;
		warnOnce("read-no-fs", `当前环境没有文件读取接口，跳过 ${POOL_FILE} 的读取，仅使用浏览器本地存储`);
		return null;
	}
	poolFileReading = (async () => {
		try {
			const text = await withTimeout(game.promises.readFileAsText(POOL_FILE), READ_TIMEOUT);
			if (typeof text != "string" || !text.trim()) {
				return null;
			}
			const data = JSON.parse(text);
			if (!data || typeof data != "object" || Array.isArray(data)) {
				warnOnce("invalid-snapshot", `${POOL_FILE} 内容不是合法的武将池快照，已忽略`);
				return null;
			}
			return data;
		} catch (error) {
			// 第一次启动时文件本来就不存在，属于正常情况，不告警
			if (!isNotFound(error)) {
				warnOnce("read-failed", `读取 ${POOL_FILE} 失败，已退回浏览器本地存储`, error);
			}
			return null;
		}
	})();
	try {
		poolFileCache = await poolFileReading;
	} finally {
		poolFileReading = null;
	}
	return poolFileCache;
}

/**
 * 恢复「已启用的武将包」
 *
 * 必须在 init 里 `loadCharacter` 之前调用：loadCharacter 会用 lib.config.characters 过滤武将，
 * 恢复晚了这一局就还是旧池子，必须重启才生效。
 * @param {any} data
 */
function applyCharacterPacks(data) {
	if (!Array.isArray(data.characters)) {
		return;
	}
	const known = [];
	const dropped = [];
	for (const name of data.characters) {
		if (typeof name != "string" || !name) {
			continue;
		}
		if (isKnownCharacterPack(name)) {
			known.push(name);
		} else {
			dropped.push(name);
		}
	}
	if (dropped.length) {
		console.log(`[武将池记忆] 快照中有 ${dropped.length} 个武将包在本机已不存在，已跳过：`, dropped);
	}
	const next = [...new Set(known)];
	if (sameStringArray(lib.config.characters, next)) {
		return;
	}
	setConfigSilently("characters", next);
}

/**
 * 恢复禁将（各模式）与收藏武将
 *
 * 必须在 init 里 `loadCharacter` 之后调用：校验角色 id 需要武将已经注册进 lib.imported / lib.character。
 * @param {any} data
 */
function applyBannedAndFavourite(data) {
	const config = lib.config;

	// 1) 各模式禁将（当前快照格式）
	if (data.modeBanned && typeof data.modeBanned == "object" && !Array.isArray(data.modeBanned)) {
		for (const mode in data.modeBanned) {
			if (!isKnownMode(mode)) {
				continue;
			}
			const list = data.modeBanned[mode];
			if (!Array.isArray(list)) {
				continue;
			}
			const next = filterKnownCharacters(list, `${mode} 禁将`);
			if (sameStringArray(config[mode + "_banned"], next)) {
				continue;
			}
			setConfigSilently(mode + "_banned", next);
		}
	}

	// 2) 兼容只记了「保存时那个模式」的旧快照
	if (Array.isArray(data.banned) && isKnownMode(data.mode) && !(data.modeBanned && Array.isArray(data.modeBanned[data.mode]))) {
		const next = filterKnownCharacters(data.banned, `${data.mode} 禁将`);
		if (!sameStringArray(config[data.mode + "_banned"], next)) {
			setConfigSilently(data.mode + "_banned", next);
		}
	}

	// 3) loadMode 时 lib.config.banned 指向 `<mode>_banned`，这里同步回内存快照
	const currentBanned = config[config.mode + "_banned"];
	if (Array.isArray(currentBanned)) {
		config.banned = currentBanned;
	}

	// 4) 收藏武将：不过滤 id，保持和浏览器本地存储一致的行为（失效收藏只是不显示）
	if (Array.isArray(data.favouriteCharacter)) {
		const next = [...new Set(data.favouriteCharacter.filter(name => typeof name == "string" && name))];
		if (!sameStringArray(config.favouriteCharacter, next)) {
			setConfigSilently("favouriteCharacter", next);
		}
	}
}

/**
 * 读取快照文件并应用到当前配置
 *
 * 分两个阶段是因为启动时序：
 * - `stage: "packs"`：只恢复已启用武将包，必须在 init 的 loadCharacter 之前；
 * - `stage: "characters"`：只恢复禁将/收藏，必须在 loadCharacter 之后；
 * - `stage: "all"`（默认）：两件事都做，供菜单等已经加载完毕的场景使用。
 *
 * @param {{ stage?: "all" | "packs" | "characters", force?: boolean }} [options]
 * @returns {Promise<boolean>} 是否读到并应用了快照（读不到文件不算失败）
 */
export async function applyPool(options = {}) {
	const { stage = "all", force = false } = options;
	if (!isPoolMemoryEnabled()) {
		return false;
	}
	if (!lib.config || !lib.config.all) {
		return false;
	}
	const data = await readPoolFile(force);
	if (!data) {
		return false;
	}
	if (stage !== "characters") {
		applyCharacterPacks(data);
	}
	if (stage !== "packs") {
		applyBannedAndFavourite(data);
	}
	return true;
}

/**
 * 需要触发快照保存的配置键
 * @param {any} key
 * @returns {boolean}
 */
function isPoolConfigKey(key) {
	if (typeof key != "string") {
		return false;
	}
	if (key == "characters" || key == "banned" || key == "favouriteCharacter") {
		return true;
	}
	// 禁将是按模式存的：identity_banned、guozhan_banned……（联机禁将不参与快照）
	return key.endsWith("_banned") && !key.startsWith("connect_");
}

/** @type { any } */
let saveTimer = null;

/**
 * 防抖写盘：武将池入口（全部开启/全部关闭/恢复默认/单包开关/单武将禁选/收藏）
 * 最终都会落到 game.saveConfig，所以这里统一挂钩，不会漏入口。
 */
function schedulePoolSave() {
	if (!isPoolMemoryEnabled() || !hasFileSystem()) {
		return;
	}
	if (saveTimer != null) {
		clearTimeout(saveTimer);
	}
	saveTimer = setTimeout(() => {
		saveTimer = null;
		// savePool 内部已全部 try/catch，不会产生未处理拒绝
		void savePool();
	}, SAVE_DEBOUNCE);
}

let autoSaveInstalled = false;

/**
 * 安装「武将池变更 → 自动写快照」钩子。
 *
 * 包住 game.saveConfig 而不是逐个改菜单入口：武将包开关、全部开启/关闭/恢复默认、
 * 单武将禁选（ui/click 里的禁用按钮）以及收藏走的是不同代码路径，逐个改必漏。
 * 钩子只做一次字符串判断，不同步 IO、不递归，不影响 saveConfig 热路径。
 */
export function installPoolAutoSave() {
	if (autoSaveInstalled || typeof game.saveConfig != "function") {
		return;
	}
	autoSaveInstalled = true;
	const originalSaveConfig = game.saveConfig;
	game.saveConfig = function (key, value, local, callback) {
		const result = originalSaveConfig.call(game, key, value, local, callback);
		// local 为真的写入是模式内配置（如 mode_config），和武将池快照无关
		if (!applying && !local && isPoolConfigKey(key)) {
			schedulePoolSave();
		}
		return result;
	};
}
