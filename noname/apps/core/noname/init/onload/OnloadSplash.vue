<template>
	<main class="my-lobby" @keydown.stop @keydown.esc="closePanel" @wheel.stop>
		<svg class="my-symbols" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
			<defs>
				<symbol id="my-公告" viewBox="0 0 48 48"><path d="M7 17H17L37 7V36L17 28H7ZM11 29L14 41H22L18 29M42 18V26M17 18V27" /></symbol>
				<symbol id="my-设置" viewBox="0 0 48 48">
					<path d="M19 5H29L31 11L37 10L43 19L38 24L43 29L37 38L31 37L29 43H19L17 37L11 38L5 29L10 24L5 19L11 10L17 11Z" />
					<circle cx="24" cy="24" r="7" fill="white" />
				</symbol>
				<symbol id="my-战绩" viewBox="0 0 48 48">
					<path d="M13 6H35V17Q35 28 24 31Q13 28 13 17ZM13 10H4Q4 24 15 24M35 10H44Q44 24 33 24M24 31V39M14 42V38H34V42Z" />
					<path fill="white" d="M24 10L27 15L31 16L27 19L28 24L24 21L20 24L21 19L17 16L21 15Z" />
				</symbol>
				<symbol id="my-好友" viewBox="0 0 48 48">
					<circle cx="32" cy="17" r="7" />
					<path d="M23 37Q23 24 33 24Q44 24 44 37Z" />
					<circle cx="17" cy="14" r="9" />
					<path d="M3 40Q2 24 17 24Q31 24 31 40Z" />
				</symbol>
				<symbol id="my-公会" viewBox="0 0 48 48">
					<path d="M6 10L24 4L42 10L38 31L24 43L10 31Z" />
					<path fill="white" d="M24 12L27 19L35 20L29 25L31 33L24 29L17 33L19 25L13 20L21 19Z" />
				</symbol>
				<symbol id="my-活动" viewBox="0 0 48 48">
					<path d="M23 17Q0 14 10 5Q18 0 23 17Q29 0 37 6Q45 15 23 17ZM7 23H41V42H7Z" />
					<path d="M4 16H44V25H4Z" />
					<path fill="white" d="M20 16H28V42H20Z" />
				</symbol>
				<symbol id="my-战令" viewBox="0 0 48 48">
					<path d="M5 7L24 16L43 7L37 25L24 32L11 25Z" />
					<path d="M24 8L36 21L24 36L12 21Z" fill="white" />
					<path d="M24 16L28 21L24 26L20 21Z" />
					<path d="M10 32L24 40L38 32" fill="none" />
				</symbol>
				<symbol id="my-商城" viewBox="0 0 48 48">
					<path d="M8 17H40V42H8Z" />
					<path fill="white" d="M17 28H30V42H17Z" />
					<path d="M4 17L10 6H38L44 17Q44 26 34 21Q28 26 24 21Q19 26 14 21Q3 25 4 17Z" />
					<path d="M16 7L13 18M31 7L34 18" />
				</symbol>
				<symbol id="my-皮肤" viewBox="0 0 48 48">
					<path d="M16 6Q24 16 32 6L45 14L38 25L34 22V41H14V22L10 25L3 14Z" />
					<path d="M24 16L26 22L32 25L26 27L24 33L22 27L16 25L22 22Z" fill="white" />
				</symbol>
				<symbol id="my-抽卡" viewBox="0 0 48 48">
					<path fill="white" d="M4 10L28 4L36 36L12 42Z" />
					<path d="M20 6L44 11L37 43L13 38Z" />
					<path d="M30 15L34 25L26 33L22 23Z" fill="white" />
				</symbol>
				<symbol id="my-其他" viewBox="0 0 48 48">
					<circle cx="24" cy="24" r="20" />
					<path d="M13 24h1m9 0h1m9 0h1" stroke-width="5" />
				</symbol>
				<symbol id="my-英雄" viewBox="0 0 48 48">
					<path d="M8 30V18Q24 -6 40 18V30L24 43Z" />
					<path fill="white" d="M3 6L24 18L45 6L39 20L24 27L9 20Z" />
					<path d="M15 27L20 30M33 27L28 30M24 7V16" />
				</symbol>
			</defs>
		</svg>
		<header class="my-top">
			<button class="my-account" aria-label="账号资料" @click="editProfile">
				<img :src="portrait(profile.avatar)" alt="" /><span
					><b>{{ profile.name }}</b
					><small>本地账号 ✎</small></span
				>
			</button>
			<span class="my-logo" role="img" aria-label="明月杀"></span>
		</header>
		<nav v-for="(items, position) in shortcuts" :key="position" :class="['my-nav', position]">
			<button v-for="item in items" :key="item" :data-item="item" @click="openShortcut(item)">
				<svg aria-hidden="true"><use :href="'#my-' + item" /></svg><b>{{ item }}</b>
			</button>
		</nav>
		<section :class="['my-modes', { 'my-extra-modes': modes.length > 5 }]" aria-label="游戏模式">
			<div role="button" tabindex="0" @keydown.enter.prevent="enter(mode, $event)" @keydown.space.prevent="enter(mode, $event)" v-for="mode in modes" :key="mode" :data-mode="mode" :data-cover="covers[mode]?.file" class="my-tile" @click="enter(mode, $event)">
				<img v-if="covers[mode]" :src="`${lib.assetURL}layout/mingyue/covers/${covers[mode].file}.svg`" alt="" />
				<span
					><b>{{ mode === "other" ? "其他" : get.translation(mode) }}</b
					><small>{{ covers[mode]?.label }}</small></span
				><i aria-hidden="true">➜</i>
			</div>
		</section>
		<button class="my-draw" data-item="抽卡" @click="openShortcut('抽卡')"><img :src="`${lib.assetURL}layout/mingyue/covers/connect.svg`" alt="" /><b>抽卡</b><small>DRAW</small><i aria-hidden="true">➜</i></button>
		<dialog ref="panel" class="my-panel" :class="{ 'my-gallery': section === '英雄' }" @click.self="closePanel" @close="section = ''" @touchmove.stop>
			<article>
				<header>
					<h2>{{ section }}</h2>
					<button aria-label="关闭" @click="closePanel">×</button>
				</header>
				<form v-if="section === '账号资料'" @submit.prevent="saveProfile">
					<label
						><img :src="portrait(draft.avatar)" alt="当前头像" /><span>昵称<input v-model="draft.name" maxlength="12" placeholder="输入昵称" autocomplete="off" /></span
					></label>
					<strong>选择头像</strong>
					<section class="my-avatars">
						<button v-for="(name, id) in avatars" :key="id" type="button" :aria-label="name" :aria-pressed="draft.avatar === id" @click="draft.avatar = id"><img :src="portrait(id)" :alt="name" /></button>
					</section>
					<p :class="{ 'my-error': error }" role="status">{{ error || "资料仅保存在此浏览器的当前站点。" }}</p>
					<button class="my-save" type="submit">保存资料</button>
				</form>
				<template v-else-if="section === '英雄'">
					<section class="my-filter">
						<input v-model="search" type="search" aria-label="搜索英雄或技能" placeholder="搜索英雄或技能" /><select v-model="pack" aria-label="武将包">
							<option value="">全部武将包</option>
							<option v-for="key in packKeys" :key="key" :value="key">{{ packName(key) }}</option></select
						><small>{{ filtered.length }} 位英雄</small>
					</section>
					<section class="my-collection">
						<section class="my-heroes" :key="search + pack">
							<button v-for="hero in filtered" :key="hero.key" :aria-pressed="hero.key === current?.key" @click="chosen = hero.key">
								<img loading="lazy" :src="hero.picture" alt="" @error="fallback($event, hero.sex)" /><b>{{ hero.name }}</b>
							</button>
							<p v-if="!filtered.length">没有找到匹配的英雄</p>
						</section>
						<aside v-if="current" :key="current.key">
							<img :src="current.picture" alt="" @error="fallback($event, current.sex)" />
							<h3>{{ current.name }}</h3>
							<small>{{ packName(current.pack) }} · {{ current.group }} · 体力 {{ current.hp }}</small
							><template v-for="skill in current.skills" :key="skill.id"
								><h4>{{ skill.name }}</h4>
								<p>{{ skill.info }}</p></template
							>
						</aside>
					</section>
				</template>
				<section v-else-if="section === '其他'" class="my-practice">
					<template v-if="!practiceMode">
						<h3>选择游戏模式</h3>
						<section class="practice-grid">
							<button v-for="id in practiceModes" :key="id" :data-practice="id" @click="practiceMode = id"><img :src="lib.assetURL + 'layout/mingyue/covers/' + covers[id].file + '.svg'" alt="" />{{ get.translation(id) }}</button>
						</section>
					</template>
					<template v-else>
						<button class="practice-back" @click="practiceMode = ''">← 重新选择</button>
						<h3>{{ get.translation(practiceMode) }}</h3>
						<button class="my-save" @click="startTraining">训练场</button>
						<button class="my-save" disabled>暂未开放</button>
					</template>
				</section>
				<section v-else class="my-soon">
					<svg aria-hidden="true"><use :href="'#my-' + section" /></svg><b>{{ section }}暂未开放</b><button class="my-save" @click="closePanel">返回大厅</button>
				</section>
			</article>
		</dialog>
	</main>
</template>
<script setup lang="ts">
import { computed, ref } from "vue";
import { lib, get, ui, _status } from "noname";

const props = defineProps<{ handle: (mode: string) => string; click: (mode: string, node: HTMLElement) => void }>();
const shortcuts = { tools: ["公告", "设置"], left: ["公会", "好友", "战绩"], right: ["活动", "战令"], dock: ["商城", "皮肤", "英雄"] };
// 封面随原位置保留，点击与标题使用当前模式。
const covers: Record<string, { file: string; label: string }> = {
	identity: { file: "identity", label: "IDENTITY" },
	versus: { file: "guozhan", label: "VERSUS" },
	single: { file: "versus", label: "DUEL" },
	doudizhu: { file: "doudizhu", label: "LANDLORD" },
	other: { file: "single", label: "OTHER" },
};
const modes = [...Object.keys(covers).filter(id => id === "other" || lib.config.all.mode.includes(id)), ...lib.config.all.mode.filter((id: string) => !covers[id])];
let entering = false;
// 原生转场依赖 HTMLDivElement.listenTransition，入口保留 div 和键盘操作。
async function enter(mode: string, event: Event) {
	if (entering) return;
	if (mode === "other") return openShortcut("其他");
	const tile = event.currentTarget as HTMLElement;
	entering = true;
	const confirmed = mode === "identity" ? await ui.create.askIdentity() : await ui.create.ask("座位将随机分配，选定英雄后开始对局。", "开始" + get.translation(mode) + "模式？", "开始游戏");
	if (!confirmed) {
		entering = false;
		return;
	}
	props.click(mode, tile);
}
const section = ref("");
const panel = ref<HTMLDialogElement>();
const practiceMode = ref("");
const practiceModes = ["identity", "versus", "doudizhu", "single"].filter(id => modes.includes(id));
function launchFromLobby(mode: string) {
	const tile = document.querySelector<HTMLElement>(`.my-tile[data-mode="${CSS.escape(mode)}"]`);
	if (!tile || entering) return;
	entering = true;
	closePanel();
	props.click(mode, tile);
}
async function startTraining() {
	if (practiceMode.value === "identity" && !(await ui.create.askIdentity(true))) return;
	_status.training = true;
	launchFromLobby(practiceMode.value);
}
function openShortcut(label: string) {
	if (label === "战绩" || label === "设置") {
		_status.lobbyPage = label;
		launchFromLobby(practiceModes.includes(lib.config.mode) ? lib.config.mode : practiceModes[0]);
		return;
	}
	practiceMode.value = "";
	section.value = label;
	panel.value?.showModal();
}
function closePanel() {
	panel.value?.close();
}
const avatars: Record<string, string> = { sb_xiaoqiao: "谋小乔", pot_zhaoyun: "赵云", sb_guanyu: "谋关羽", sb_luxun: "谋陆逊", sb_diaochan: "谋貂蝉", sb_sunce: "谋孙策", re_xiaoqiao: "界小乔", re_caocao: "界曹操", sb_lvbu: "谋吕布", pot_zhouyu: "周瑜", sb_sunshangxiang: "谋孙尚香", re_simayi: "界司马懿" };
const portrait = (id: string) => `${lib.assetURL}image/character/${id}.jpg`;
const storageKey = "mingyue.lobby.profile.v1";
function readProfile() {
	try {
		const value = JSON.parse(localStorage.getItem(storageKey) || "null");
		if (typeof value?.name === "string" && value.name.trim() && Object.keys(avatars).includes(value.avatar)) return { name: value.name.slice(0, 12) as string, avatar: String(value.avatar) };
	} catch {
		/* 禁用存储时仍可进入大厅。 */
	}
	return { name: "明月少侠", avatar: "sb_xiaoqiao" };
}
const profile = ref(readProfile());
const draft = ref({ ...profile.value });
const error = ref("");
function editProfile() {
	draft.value = { ...profile.value };
	error.value = "";
	openShortcut("账号资料");
}
function saveProfile() {
	const name = draft.value.name.trim();
	if (!name) {
		error.value = "请填写昵称";
		return;
	}
	const value = { name, avatar: draft.value.avatar };
	try {
		localStorage.setItem(storageKey, JSON.stringify(value));
	} catch {
		error.value = "浏览器无法保存资料，请检查本地存储权限";
		return;
	}
	profile.value = value;
	closePanel();
}

// 大厅阶段尚未合并武将包，只读取已导入的定义与翻译，避免提前注册技能。
type HeroData = { group?: string; hp?: string | number; maxHp?: number; skills?: string[]; sex?: string; img?: string; isUnseen?: boolean };
type Pack = { character?: Record<string, HeroData | [string, string, string | number, string[], string[]?]>; translate?: Record<string, string> };
const packs: Record<string, Pack> = lib.imported.character || {};
const packKeys = (lib.config.all.characters as string[]).filter(key => packs[key]?.character);
const packName = (key: string) => lib.translate[`${key}_character_config`] || key;
const search = ref("");
const pack = ref("");
const chosen = ref("");
const plain = (text: string) =>
	String(text || "")
		.replace(/<br\s*\/?>/gi, "\n")
		.replace(/<[^>]*>/g, "");
const catalog = computed(() => {
	const words = Object.assign(Object.create(null), lib.translate, ...packKeys.map(key => packs[key].translate));
	return packKeys.flatMap(key =>
		Object.entries(packs[key].character || {}).flatMap(([id, raw]) => {
			const data: HeroData = Array.isArray(raw) ? { sex: raw[0], group: raw[1], hp: raw[2], skills: raw[3], isUnseen: raw[4]?.includes("unseen") } : raw;
			if (!data || data.isUnseen) return [];
			const label = (term: string) => plain(packs[key].translate?.[term] || words[term]);
			const skills = (data.skills || []).map(code => ({ id: code, name: label(code) || code, info: label(code + "_info") || "暂无技能说明" }));
			const picture = data.img?.startsWith("image/") ? lib.assetURL + data.img : portrait(id);
			const hp = data.maxHp && data.maxHp !== data.hp ? `${data.hp}/${data.maxHp}` : data.hp;
			return [{ key: key + "/" + id, pack: key, name: label(id) || id, group: label(data.group || "") || data.group, hp, picture, sex: data.sex, skills }];
		})
	);
});
function fallback(e: Event, sex?: string) {
	const img = e.target as HTMLImageElement;
	const path = portrait("default_silhouette_" + (sex === "female" ? "female" : "male"));
	if (img.getAttribute("src") !== path) img.src = path;
}
const filtered = computed(() => {
	const query = search.value.trim().toLowerCase();
	return catalog.value.filter(hero => (!pack.value || hero.pack === pack.value) && (!query || hero.name.toLowerCase().includes(query) || hero.skills.some(s => s.name.toLowerCase().includes(query))));
});
const current = computed(() => filtered.value.find(h => h.key === chosen.value) || filtered.value[0]);
</script>
